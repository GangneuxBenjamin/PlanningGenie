"""Admin routes for sections (services): tree of sections and section head.

``id_service_parent`` says which section sits under which section and
``id_responsable`` says who heads a section. Together they define the Manager
scope (see ``services/manager_access.py``).
"""

import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from db.connection import DatabaseConnectionManager
from routers.admin_common import _audit, _require_admin

_SERVICE_COLUMNS = "id_service, nom_service, code_section, id_service_parent, id_responsable"


class ServiceCreate(BaseModel):
    nom_service: str = Field(min_length=1, max_length=120)
    code_section: Optional[str] = Field(default=None, max_length=32)
    id_service_parent: Optional[int] = Field(default=None, gt=0)
    id_responsable: Optional[int] = Field(default=None, gt=0)


class ServiceUpdate(BaseModel):
    """Only the fields present in the request are changed."""

    nom_service: Optional[str] = Field(default=None, min_length=1, max_length=120)
    code_section: Optional[str] = Field(default=None, max_length=32)
    id_service_parent: Optional[int] = Field(default=None, gt=0)
    id_responsable: Optional[int] = Field(default=None, gt=0)


def _clean_name(value: str) -> str:
    cleaned = " ".join(str(value or "").split())
    if not cleaned:
        raise HTTPException(status_code=422, detail="Le nom de la section ne peut pas être vide.")
    return cleaned


def _clean_code(value: Optional[str]) -> Optional[str]:
    cleaned = " ".join(str(value or "").split()).upper()
    return cleaned or None


def _get_service(conn: sqlite3.Connection, id_service: int) -> Optional[dict]:
    row = conn.execute(
        f"SELECT {_SERVICE_COLUMNS} FROM services WHERE id_service = ?;", (id_service,)
    ).fetchone()
    return dict(row) if row else None


def _check_parent(
    conn: sqlite3.Connection, id_service: Optional[int], parent_id: Optional[int]
) -> None:
    """The parent must exist and must not be the section itself or one of its descendants."""
    if parent_id is None:
        return
    if _get_service(conn, parent_id) is None:
        raise HTTPException(status_code=404, detail="Section parente introuvable.")
    if id_service is None:
        return
    seen: set[int] = set()
    cursor: Optional[int] = parent_id
    while cursor is not None and cursor not in seen:
        if cursor == id_service:
            raise HTTPException(
                status_code=409,
                detail="Hiérarchie invalide : une section ne peut pas être placée sous elle-même "
                "ni sous l'une de ses sections subordonnées.",
            )
        seen.add(cursor)
        row = conn.execute(
            "SELECT id_service_parent FROM services WHERE id_service = ?;", (cursor,)
        ).fetchone()
        cursor = row[0] if row else None


def _check_head(conn: sqlite3.Connection, head_id: Optional[int]) -> None:
    """A section head must be an active agent allowed to manage (Manager/Admin/validator)."""
    if head_id is None:
        return
    row = conn.execute(
        """
        SELECT COALESCE(a.actif, 1) AS actif, UPPER(COALESCE(r.code_role, '')) AS code_role,
               COALESCE(r.peut_valider, 0) AS peut_valider,
               COALESCE(r.acces_admin, 0) AS acces_admin
        FROM agents a LEFT JOIN roles r ON r.id_role = a.id_role
        WHERE a.id_agent = ?;
        """,
        (head_id,),
    ).fetchone()
    if row is None or not row["actif"]:
        raise HTTPException(status_code=404, detail="Responsable de section introuvable ou inactif.")
    if (
        row["code_role"] not in ("MANAGER", "ADMIN")
        and not row["peut_valider"]
        and not row["acces_admin"]
    ):
        raise HTTPException(
            status_code=422,
            detail="Le responsable d'une section doit avoir un rôle Manager ou Administrateur.",
        )


def _check_unique(
    conn: sqlite3.Connection,
    id_service: Optional[int],
    nom: Optional[str],
    code: Optional[str],
) -> None:
    if nom is not None:
        if id_service is None:
            clash = conn.execute(
                "SELECT 1 FROM services WHERE LOWER(TRIM(nom_service)) = LOWER(?);",
                (nom,),
            ).fetchone()
        else:
            clash = conn.execute(
                "SELECT 1 FROM services WHERE LOWER(TRIM(nom_service)) = LOWER(?) AND id_service != ?;",
                (nom, id_service),
            ).fetchone()
        if clash:
            raise HTTPException(status_code=409, detail="Une section porte déjà ce nom.")

    if code is not None:
        if id_service is None:
            clash = conn.execute(
                """
                SELECT 1 FROM services
                WHERE code_section IS NOT NULL AND UPPER(TRIM(code_section)) = ?;
                """,
                (code,),
            ).fetchone()
        else:
            clash = conn.execute(
                """
                SELECT 1 FROM services
                WHERE code_section IS NOT NULL AND UPPER(TRIM(code_section)) = ? AND id_service != ?;
                """,
                (code, id_service),
            ).fetchone()
        if clash:
            raise HTTPException(status_code=409, detail="Une section porte déjà ce code.")


def build_admin_services_router(
    *, get_db_manager: Callable, get_current_agent: Callable
) -> APIRouter:
    router = APIRouter()

    @router.post("/api/admin/services", status_code=201)
    def create_service(
        payload: ServiceCreate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row
            nom = _clean_name(payload.nom_service)
            code = _clean_code(payload.code_section)
            _check_unique(conn, None, nom, code)
            _check_parent(conn, None, payload.id_service_parent)
            _check_head(conn, payload.id_responsable)
            try:
                new_id = conn.execute(
                    """
                    INSERT INTO services (nom_service, code_section, id_service_parent, id_responsable)
                    VALUES (?, ?, ?, ?);
                    """,
                    (nom, code, payload.id_service_parent, payload.id_responsable),
                ).lastrowid
            except sqlite3.IntegrityError as exc:
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            created = _get_service(conn, new_id)
            _audit(
                conn,
                actor,
                "CREATION_SERVICE",
                "services",
                new_id,
                None,
                created,
                f"Création de la section « {nom} » par agent #{actor}.",
            )
            return created

    @router.patch("/api/admin/services/{id_service}")
    def update_service(
        id_service: int,
        payload: ServiceUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row
            current = _get_service(conn, id_service)
            if current is None:
                raise HTTPException(status_code=404, detail="Section introuvable.")

            sent = payload.model_fields_set
            new = dict(current)
            if "nom_service" in sent and payload.nom_service is not None:
                new["nom_service"] = _clean_name(payload.nom_service)
            if "code_section" in sent:
                new["code_section"] = _clean_code(payload.code_section)
            if "id_service_parent" in sent:
                new["id_service_parent"] = payload.id_service_parent
            if "id_responsable" in sent:
                new["id_responsable"] = payload.id_responsable

            _check_unique(
                conn,
                id_service,
                new["nom_service"] if new["nom_service"] != current["nom_service"] else None,
                new["code_section"] if new["code_section"] != current["code_section"] else None,
            )
            if new["id_service_parent"] != current["id_service_parent"]:
                _check_parent(conn, id_service, new["id_service_parent"])
            if new["id_responsable"] != current["id_responsable"]:
                _check_head(conn, new["id_responsable"])

            if new == current:
                return current
            try:
                conn.execute(
                    """
                    UPDATE services
                    SET nom_service = ?, code_section = ?, id_service_parent = ?, id_responsable = ?
                    WHERE id_service = ?;
                    """,
                    (
                        new["nom_service"],
                        new["code_section"],
                        new["id_service_parent"],
                        new["id_responsable"],
                        id_service,
                    ),
                )
            except sqlite3.IntegrityError as exc:  # trg_services_no_cycle, last line of defence
                raise HTTPException(status_code=409, detail=str(exc)) from exc
            _audit(
                conn,
                actor,
                "MODIF_SERVICE",
                "services",
                id_service,
                current,
                new,
                f"Modification de la section « {new['nom_service']} » par agent #{actor}.",
            )
            return new

    return router