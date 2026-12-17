"""Admin and Manager endpoints for rationnaire CSV/XLSX exchange."""

import re
import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response

from db.connection import DatabaseConnectionManager
from routers.admin_common import _require_admin
from services.manager_access import (
    ManagerAccessError,
    get_manager_scope_agent_ids,
    require_manager_permission,
    resolve_manager_access,
)
from services.rationnaire_exchange import (
    apply_rationnaire_import,
    collect_rationnaire_export,
    parse_rationnaire_upload,
    stage_rationnaire_import,
)

_SQLITE_CHUNK_SIZE = 500


def _iter_chunks(items: list[int], chunk_size: int = _SQLITE_CHUNK_SIZE):
    for idx in range(0, len(items), chunk_size):
        yield items[idx : idx + chunk_size]


def _scope_label(conn: sqlite3.Connection, agent_ids: list[int]) -> str:
    if not agent_ids:
        return "SANS-AGENT"
    labels: list[str] = []
    for chunk in _iter_chunks(agent_ids):
        marks = ",".join("?" for _ in chunk)
        rows = conn.execute(
            f"""SELECT DISTINCT COALESCE(NULLIF(TRIM(s.code_section),''),s.nom_service) AS label
                FROM agents a LEFT JOIN services s ON s.id_service=a.id_service
                WHERE a.id_agent IN ({marks}) AND COALESCE(a.actif,1)=1
                  AND COALESCE(NULLIF(TRIM(s.code_section),''),s.nom_service,'')<>''
                ORDER BY label""",
            chunk,
        ).fetchall()
        for row in rows:
            val = str(row[0]).strip()
            if val and val not in labels:
                labels.append(val)
    labels.sort()
    return labels[0] if len(labels) == 1 else ("MULTI" if labels else "SANS-SECTION")


def _export_response(conn: sqlite3.Connection, agent_ids: list[int], fmt: str) -> Response:
    scope = _scope_label(conn, agent_ids)
    try:
        content, media_type, filename = collect_rationnaire_export(conn, agent_ids, scope, fmt)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    safe_filename = re.sub(r"[^a-zA-Z0-9_.-]+", "-", filename).strip(".-")
    return Response(
        content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{safe_filename}"'},
    )


def build_admin_rationnaire_router(
    *, get_db_manager: Callable, get_current_agent: Callable
) -> APIRouter:
    router = APIRouter()

    @router.get("/api/admin/rationnaire/export")
    def export_admin_rationnaire(
        format: str = "xlsx",
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        if format not in {"csv", "xlsx"}:
            raise HTTPException(status_code=400, detail="Format accepté : csv ou xlsx.")
        with db.connect() as conn:
            _require_admin(conn, agent)
            ids = [
                int(row[0])
                for row in conn.execute(
                    "SELECT id_agent FROM agents WHERE COALESCE(actif,1)=1 ORDER BY id_agent"
                ).fetchall()
            ]
            return _export_response(conn, ids, format)

    @router.post("/api/admin/rationnaire/import")
    async def import_admin_rationnaire(
        file: UploadFile = File(...),
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        filename = file.filename or ""
        if not filename.lower().endswith((".csv", ".xlsx")):
            raise HTTPException(status_code=400, detail="Formats acceptés : .csv ou .xlsx.")
        raw = await file.read(10 * 1024 * 1024 + 1)
        if len(raw) > 10 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Le fichier rationnaire dépasse la limite de 10 Mo.")
        if not raw:
            raise HTTPException(status_code=400, detail="Le fichier rationnaire est vide.")
        try:
            rows = parse_rationnaire_upload(raw, filename)
            with db.connect(immediate=True) as conn:
                actor_id = _require_admin(conn, agent)
                staged = stage_rationnaire_import(conn, rows)
                return apply_rationnaire_import(conn, staged, actor_id, filename)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=f"Import rationnaire annulé : {exc}") from exc
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail=f"Import rationnaire annulé : conflit de données. {exc}") from exc

    return router


def build_manager_rationnaire_router(
    *, get_db_manager: Callable, get_current_agent: Callable
) -> APIRouter:
    router = APIRouter()

    @router.get("/api/manager/rationnaire/export")
    def export_manager_rationnaire(
        format: str = "xlsx",
        service_id: Optional[str] = Query(default=None),
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        if format not in {"csv", "xlsx"}:
            raise HTTPException(status_code=400, detail="Format accepté : csv ou xlsx.")

        selected_service_id: Optional[int] = None
        if service_id is not None and str(service_id).strip() != "":
            try:
                selected_service_id = int(str(service_id).strip())
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Paramètre service_id invalide.") from exc

        with db.connect() as conn:
            try:
                access = resolve_manager_access(conn, int(agent["id_agent"]))
                require_manager_permission(access, "can_edit_planning")
            except ManagerAccessError as exc:
                raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

            scoped_ids = sorted(
                get_manager_scope_agent_ids(conn, int(access["id_titulaire"]), include_self=False)
            )
            ids: list[int] = []
            for chunk in _iter_chunks(scoped_ids):
                marks = ",".join("?" for _ in chunk)
                if selected_service_id is not None:
                    rows = conn.execute(
                        f"""SELECT id_agent FROM agents
                            WHERE COALESCE(actif,1)=1
                              AND id_agent IN ({marks})
                              AND id_service = ?
                            ORDER BY id_agent""",
                        (*chunk, selected_service_id),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        f"""SELECT id_agent FROM agents
                            WHERE COALESCE(actif,1)=1
                              AND id_agent IN ({marks})
                            ORDER BY id_agent""",
                        chunk,
                    ).fetchall()
                ids.extend(int(row[0]) for row in rows)

            return _export_response(conn, ids, format)

    return router