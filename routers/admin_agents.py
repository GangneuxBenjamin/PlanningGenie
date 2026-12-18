"""Admin routes for agent account administration."""

import logging
import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from db.connection import DatabaseConnectionManager
from routers.admin_common import RoleUpdate, _audit, _require_admin
from services.admin_csv import build_agent_csv

logger = logging.getLogger(__name__)


class AgentUpdate(BaseModel):
    nom: str = Field(min_length=1, max_length=120)
    prenom: str = Field(min_length=1, max_length=120)
    matricule: Optional[str] = Field(default=None, max_length=64)
    email: Optional[str] = Field(default=None, max_length=180)
    id_grade: Optional[int] = None
    id_service: Optional[int] = None
    id_responsable_n1: Optional[int] = None
    code_role: str = Field(default="AGENT", min_length=1, max_length=32)
    actif: bool = True


class AgentDeletePayload(BaseModel):
    motif: str = Field(min_length=3, max_length=300)


def _table_has_agent_ref(
    conn: sqlite3.Connection,
    table: str,
    candidate_columns: tuple[str, ...],
    id_agent: int,
) -> bool:
    exists = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table,),
    ).fetchone()
    if exists is None:
        return False

    cols = {row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    present = [c for c in candidate_columns if c in cols]
    if not present:
        return False

    clause = " OR ".join(f"{col} = ?" for col in present)
    params = tuple(id_agent for _ in present)
    return (
        conn.execute(f"SELECT 1 FROM {table} WHERE {clause} LIMIT 1", params).fetchone()
        is not None
    )


def _has_historical_references(conn: sqlite3.Connection, id_agent: int) -> bool:
    checks = (
        ("positions_administratives", ("id_agent",)),
        ("validations_suivi", ("id_valideur", "id_agent")),
        ("suppleances", ("id_titulaire", "id_suppleant")),
    )
    return any(_table_has_agent_ref(conn, tbl, cols, id_agent) for tbl, cols in checks)


def build_admin_agents_router(*, get_db_manager: Callable, get_current_agent: Callable) -> APIRouter:
    router = APIRouter()

    @router.get("/api/admin/agents/export-csv")
    def export_agents_csv(
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect() as conn:
            _require_admin(conn, agent)
            return Response(
                content=build_agent_csv(conn),
                media_type="text/csv; charset=utf-8",
                headers={"Content-Disposition": 'attachment; filename="agents-planninggenie.csv"'},
            )

    @router.patch("/api/admin/agents/{id_agent}")
    def update_agent(
        id_agent: int,
        payload: AgentUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row

            target = conn.execute(
                """
                SELECT id_agent, matricule, login_windows, nom, prenom, email,
                       id_grade, id_role, id_service, id_responsable_n1, COALESCE(actif, 1) AS actif
                FROM agents
                WHERE id_agent = ?
                """,
                (id_agent,),
            ).fetchone()
            if target is None:
                raise HTTPException(status_code=404, detail="Agent introuvable.")

            role = conn.execute(
                "SELECT id_role, code_role FROM roles WHERE UPPER(code_role) = UPPER(?)",
                (payload.code_role.strip(),),
            ).fetchone()
            if role is None:
                raise HTTPException(status_code=404, detail="Rôle introuvable.")

            if payload.id_grade is not None:
                grade_row = conn.execute(
                    "SELECT id_grade FROM grades WHERE id_grade = ?",
                    (payload.id_grade,),
                ).fetchone()
                if grade_row is None:
                    raise HTTPException(status_code=404, detail="Grade introuvable.")

            if payload.id_service is not None:
                srv_row = conn.execute(
                    "SELECT id_service FROM services WHERE id_service = ?",
                    (payload.id_service,),
                ).fetchone()
                if srv_row is None:
                    raise HTTPException(status_code=404, detail="Service / section introuvable.")

            if payload.id_responsable_n1 is not None:
                if int(payload.id_responsable_n1) == int(id_agent):
                    raise HTTPException(status_code=400, detail="Un agent ne peut pas être son propre N+1.")
                n1_row = conn.execute(
                    "SELECT id_agent FROM agents WHERE id_agent = ?",
                    (payload.id_responsable_n1,),
                ).fetchone()
                if n1_row is None:
                    raise HTTPException(status_code=404, detail="Supérieur N+1 introuvable.")

            old = dict(target)
            matricule_clean = payload.matricule.strip() if payload.matricule and payload.matricule.strip() else None
            email_clean = payload.email.strip() if payload.email and payload.email.strip() else None
            actif_int = 1 if payload.actif else 0

            try:
                conn.execute(
                    """
                    UPDATE agents
                    SET nom = ?,
                        prenom = ?,
                        matricule = ?,
                        email = ?,
                        id_grade = ?,
                        id_role = ?,
                        id_service = ?,
                        id_responsable_n1 = ?,
                        actif = ?
                    WHERE id_agent = ?
                    """,
                    (
                        payload.nom.strip(),
                        payload.prenom.strip(),
                        matricule_clean,
                        email_clean,
                        payload.id_grade,
                        role["id_role"],
                        payload.id_service,
                        payload.id_responsable_n1,
                        actif_int,
                        id_agent,
                    ),
                )
            except sqlite3.IntegrityError as exc:
                raise HTTPException(
                    status_code=409,
                    detail=f"Conflit de données (matricule déjà utilisé) : {exc}",
                ) from exc

            new_values = {
                "id_agent": id_agent,
                "nom": payload.nom.strip(),
                "prenom": payload.prenom.strip(),
                "matricule": matricule_clean,
                "email": email_clean,
                "id_grade": payload.id_grade,
                "id_role": role["id_role"],
                "code_role": role["code_role"],
                "id_service": payload.id_service,
                "id_responsable_n1": payload.id_responsable_n1,
                "actif": actif_int,
            }
            _audit(
                conn,
                actor,
                "MODIFICATION_AGENT",
                "agents",
                id_agent,
                old,
                new_values,
                "Modification des informations, du grade, du rôle ou de l'affectation d'un agent.",
            )
            return {"updated": True, **new_values}

    @router.delete("/api/admin/agents/{id_agent}")
    def delete_agent(
        id_agent: int,
        payload: AgentDeletePayload,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        motif = payload.motif.strip()
        if len(motif) < 3:
            raise HTTPException(status_code=400, detail="Le motif de suppression est obligatoire.")

        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row

            target = conn.execute(
                """
                SELECT id_agent, matricule, login_windows, nom, prenom, email,
                       id_grade, id_role, id_service, id_responsable_n1, COALESCE(actif, 1) AS actif
                FROM agents
                WHERE id_agent = ?
                """,
                (id_agent,),
            ).fetchone()
            if target is None:
                raise HTTPException(status_code=404, detail="Agent introuvable.")

            actor_id = actor.get("id_agent") if isinstance(actor, dict) else actor
            if actor_id is not None and int(actor_id) == int(id_agent):
                raise HTTPException(status_code=400, detail="Vous ne pouvez pas supprimer votre propre compte.")
            old = dict(target)

            try:
                conn.execute(
                    "UPDATE agents SET id_responsable_n1 = NULL WHERE id_responsable_n1 = ?",
                    (id_agent,),
                )

                if _has_historical_references(conn, id_agent):
                    conn.execute(
                        "UPDATE agents SET actif = 0 WHERE id_agent = ?",
                        (id_agent,),
                    )
                    mode = "archived"
                    new_values = {**old, "actif": 0, "motif_suppression": motif}
                else:
                    try:
                        conn.execute(
                            "DELETE FROM agents WHERE id_agent = ?",
                            (id_agent,),
                        )
                        mode = "deleted"
                        new_values = {"id_agent": id_agent, "deleted": True, "motif_suppression": motif}
                    except sqlite3.IntegrityError:
                        # Repli en archivage si une autre FK bloque la suppression physique
                        conn.execute(
                            "UPDATE agents SET actif = 0 WHERE id_agent = ?",
                            (id_agent,),
                        )
                        mode = "archived"
                        new_values = {**old, "actif": 0, "motif_suppression": motif}

                label = (
                    f"{old.get('nom') or ''} {old.get('prenom') or ''}".strip()
                    or old.get("login_windows")
                    or f"#{id_agent}"
                )
                _audit(
                    conn,
                    actor,
                    "SUPPRESSION_AGENT",
                    "agents",
                    id_agent,
                    old,
                    new_values,
                    f"Suppression de l'agent {label} — Motif : {motif}",
                )
            except sqlite3.Error as exc:
                logger.exception("Erreur SQLite lors de la suppression de l'agent %s", id_agent)
                raise HTTPException(
                    status_code=500,
                    detail=f"Erreur base de données lors de la suppression : {exc}",
                ) from exc

            return {
                "deleted": True,
                "mode": mode,
                "id_agent": id_agent,
                "motif": motif,
            }

    @router.patch("/api/admin/agents/{id_agent}/role")
    def update_agent_role(
        id_agent: int,
        payload: RoleUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row
            target = conn.execute(
                "SELECT id_agent, id_role, login_windows FROM agents WHERE id_agent=? AND COALESCE(actif,1)=1",
                (id_agent,),
            ).fetchone()
            role = conn.execute(
                "SELECT id_role, code_role FROM roles WHERE UPPER(code_role)=UPPER(?)",
                (payload.code_role.strip(),),
            ).fetchone()
            if target is None or role is None:
                raise HTTPException(status_code=404, detail="Agent actif ou rôle introuvable.")
            old = dict(target)
            conn.execute("UPDATE agents SET id_role=? WHERE id_agent=?", (role["id_role"], id_agent))
            _audit(
                conn,
                actor,
                "MODIFICATION_ROLE_AGENT",
                "agents",
                id_agent,
                old,
                {"id_agent": id_agent, "id_role": role["id_role"], "code_role": role["code_role"]},
                "Modification du rôle d'un agent.",
            )
            return {"updated": True, "id_agent": id_agent, "code_role": role["code_role"]}

    return router