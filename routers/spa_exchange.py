"""Admin and Manager endpoints for the SPA exchange files."""

import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from db.connection import DatabaseConnectionManager
from routers.admin_common import _require_admin
from services.manager_access import (
    ManagerAccessError,
    get_manager_scope_agent_ids,
    require_manager_permission,
    resolve_manager_access,
)
from services.spa_exchange import (
    collect_spa_export,
    get_grade_map,
    parse_spa_upload,
    save_grade_map,
    stage_spa_import,
    apply_spa_import,
)

_MAX_SPA_UPLOAD_BYTES = 10 * 1024 * 1024
_SQLITE_CHUNK_SIZE = 500


def _iter_chunks(items: list[int], chunk_size: int = _SQLITE_CHUNK_SIZE):
    for idx in range(0, len(items), chunk_size):
        yield items[idx : idx + chunk_size]


class SpaGradeMapUpdate(BaseModel):
    grade_map: dict[str, str]


def _scope_label(conn: sqlite3.Connection, ids: list[int]) -> str:
    if not ids:
        return "SANS-AGENT"
    codes: list[str] = []
    for chunk in _iter_chunks(ids):
        marks = ",".join("?" for _ in chunk)
        rows = conn.execute(
            f"""SELECT DISTINCT s.code_section FROM agents a
                LEFT JOIN services s ON s.id_service=a.id_service
                WHERE a.id_agent IN ({marks}) AND COALESCE(a.actif,1)=1
                  AND COALESCE(s.code_section,'')<>'' ORDER BY s.code_section""",
            chunk,
        ).fetchall()
        for row in rows:
            code = str(row[0]).strip()
            if code and code not in codes:
                codes.append(code)
    codes.sort()
    if not codes:
        return "SANS-SECTION"
    return "-".join(codes)


def _export_response(conn: sqlite3.Connection, ids: list[int], export_format: str) -> Response:
    conn.row_factory = sqlite3.Row
    try:
        content, media_type, filename = collect_spa_export(
            conn, ids, _scope_label(conn, ids), export_format
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    except sqlite3.Error as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Erreur base de données lors de l'export SPA : {exc}",
        ) from exc
    return Response(
        content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def build_admin_spa_router(*, get_db_manager: Callable, get_current_agent: Callable) -> APIRouter:
    router = APIRouter()

    @router.get("/api/admin/spa/export")
    def export_admin_spa(
        export_format: str = Query(default="xlsx", alias="format"),
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        if export_format not in {"xlsx", "csv"}:
            raise HTTPException(status_code=400, detail="Format accepté : xlsx ou csv.")
        with db.connect() as conn:
            conn.row_factory = sqlite3.Row
            _require_admin(conn, agent)
            ids = [
                int(row[0])
                for row in conn.execute(
                    "SELECT id_agent FROM agents WHERE COALESCE(actif,1)=1 ORDER BY id_agent"
                ).fetchall()
            ]
            return _export_response(conn, ids, export_format)

    @router.get("/api/admin/spa/grade-map")
    def read_spa_grade_map(
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect() as conn:
            conn.row_factory = sqlite3.Row
            _require_admin(conn, agent)
            return {"grade_map": get_grade_map(conn)}

    @router.put("/api/admin/spa/grade-map")
    def update_spa_grade_map(
        payload: SpaGradeMapUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            conn.row_factory = sqlite3.Row
            actor_id = _require_admin(conn, agent)
            try:
                return {"grade_map": save_grade_map(conn, payload.grade_map, actor_id)}
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc

    @router.post("/api/admin/spa/import")
    async def import_admin_spa(
        file: UploadFile = File(...),
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        filename = file.filename or ""
        if not filename.lower().endswith((".csv", ".xlsx")):
            raise HTTPException(status_code=400, detail="Formats acceptés : .csv ou .xlsx.")
        raw = await file.read(_MAX_SPA_UPLOAD_BYTES + 1)
        if len(raw) > _MAX_SPA_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="Le fichier SPA dépasse la limite de 10 Mo.")
        if not raw:
            raise HTTPException(status_code=400, detail="Le fichier SPA est vide.")
        try:
            rows = parse_spa_upload(raw, filename)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        if not rows:
            raise HTTPException(status_code=422, detail="Aucune ligne agent exploitable dans ce fichier SPA.")
        try:
            with db.connect(immediate=True) as conn:
                conn.row_factory = sqlite3.Row
                actor_id = _require_admin(conn, agent)
                staged = stage_spa_import(conn, rows)
                return apply_spa_import(conn, staged, actor_id, filename)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=f"Import annulé : {exc}") from exc
        except sqlite3.IntegrityError as exc:
            raise HTTPException(status_code=409, detail=f"Import SPA annulé : conflit de données. {exc}") from exc

    return router


def build_manager_spa_router(*, get_db_manager: Callable, get_current_agent: Callable) -> APIRouter:
    router = APIRouter()

    @router.get("/api/manager/spa/export")
    def export_manager_spa(
        export_format: str = Query(default="xlsx", alias="format"),
        service_id: Optional[str] = Query(default=None),
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        if export_format not in {"xlsx", "csv"}:
            raise HTTPException(status_code=400, detail="Format accepté : xlsx ou csv.")

        selected_service_id: Optional[int] = None
        if service_id is not None and str(service_id).strip() != "":
            try:
                selected_service_id = int(str(service_id).strip())
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="Paramètre service_id invalide.") from exc

        with db.connect() as conn:
            conn.row_factory = sqlite3.Row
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

            return _export_response(conn, ids, export_format)

    return router