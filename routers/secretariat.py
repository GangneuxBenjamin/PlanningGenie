"""Secretariat API router."""
import sqlite3
from typing import Callable

from fastapi import APIRouter, HTTPException

from db.connection import DatabaseConnectionManager
from routers.secretariat_db import build_secretariat_db_router


def _default_require_secretariat(conn: sqlite3.Connection, agent: dict) -> dict:
    """Verify that the current agent has SECRETARIAT, ADMIN, or vue_globale privileges."""
    row_factory_prev = conn.row_factory
    conn.row_factory = sqlite3.Row
    try:
        agent_id = agent.get("id_agent") if isinstance(agent, dict) else None
        row = None
        if agent_id is not None:
            row = conn.execute(
                """
                SELECT a.id_agent, a.login_windows,
                       COALESCE(r.code_role, '') AS code_role,
                       COALESCE(r.acces_admin, 0) AS acces_admin,
                       COALESCE(r.vue_globale, 0) AS vue_globale
                FROM agents a
                LEFT JOIN roles r ON r.id_role = a.id_role
                WHERE a.id_agent = ?
                """,
                (agent_id,),
            ).fetchone()
        elif isinstance(agent, dict) and agent.get("login_windows"):
            row = conn.execute(
                """
                SELECT a.id_agent, a.login_windows,
                       COALESCE(r.code_role, '') AS code_role,
                       COALESCE(r.acces_admin, 0) AS acces_admin,
                       COALESCE(r.vue_globale, 0) AS vue_globale
                FROM agents a
                LEFT JOIN roles r ON r.id_role = a.id_role
                WHERE UPPER(a.login_windows) = UPPER(?)
                """,
                (agent["login_windows"],),
            ).fetchone()

        if not row:
            raise HTTPException(status_code=401, detail="Session agent introuvable.")

        code_role = str(row["code_role"] or "").upper()
        if (
            code_role not in {"SECRETARIAT", "ADMIN"}
            and not bool(row["acces_admin"])
            and not bool(row["vue_globale"])
        ):
            raise HTTPException(status_code=403, detail="Accès réservé au secrétariat.")

        return dict(row)
    finally:
        conn.row_factory = row_factory_prev


def build_secretariat_router(
    *,
    get_db_manager: Callable,
    get_current_agent: Callable,
    require_secretariat: Callable | None = None,
) -> APIRouter:
    router = APIRouter()
    sec_guard = require_secretariat or _default_require_secretariat

    router.include_router(
        build_secretariat_db_router(
            get_db_manager=get_db_manager,
            get_current_agent=get_current_agent,
            require_secretariat=sec_guard,
        )
    )

    return router