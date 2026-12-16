import csv
import io
import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from db.connection import DatabaseConnectionManager

ALLOWED_TABLES: dict[str, str] = {
    "agents": "Agents",
    "services": "Services / Sections",
    "grades": "Grades",
    "roles": "Rôles",
    "suppleances": "Suppléances",
    "types_positions": "Types de positions",
    "positions_administratives": "Positions administratives",
    "validations_suivi": "Suivi des validations",
    "repas_exclusions": "Exclusions repas",
    "anomalies": "Anomalies",
    "lieux_autorises": "Lieux autorisés",
    "parametres_application": "Paramètres application",
    "workflows": "Workflows",
    "workflow_etapes": "Étapes workflow",
    "historique_audit": "Historique d'audit",
}


def _quote_ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _check_secretariat_access(agent: dict) -> None:
    role = str((agent or {}).get("code_role") or "").strip().upper()
    if (
        role not in {"SECRETARIAT", "ADMIN"}
        and not bool((agent or {}).get("vue_globale"))
        and not bool((agent or {}).get("acces_admin"))
    ):
        raise HTTPException(
            status_code=403,
            detail="Accès réservé au secrétariat, à la vision globale ou à l'administration.",
        )


def build_secretariat_db_router(
    *,
    get_db_manager: Callable,
    get_current_agent: Callable,
    require_secretariat: Optional[Callable] = None,
) -> APIRouter:
    router = APIRouter()

    def _authorize(conn: sqlite3.Connection, agent: dict) -> None:
        _check_secretariat_access(agent)
        if require_secretariat is not None:
            require_secretariat(conn, agent)

    @router.get("/api/secretariat/database")
    def get_secretariat_database(
        table: Optional[str] = Query(default=None),
        limit: int = Query(default=200, ge=1, le=2000),
        agent: dict = Depends(get_current_agent),
        db_manager: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db_manager.connect() as conn:
            _authorize(conn, agent)
            conn.row_factory = sqlite3.Row

            existing_tables = {
                row["name"]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table';"
                ).fetchall()
            }

            tables_meta = []
            for tbl_name, label in ALLOWED_TABLES.items():
                if tbl_name not in existing_tables:
                    continue
                total_count = conn.execute(
                    f"SELECT COUNT(*) AS cnt FROM {_quote_ident(tbl_name)};"
                ).fetchone()["cnt"]
                tables_meta.append({
                    "name": tbl_name,
                    "label": label,
                    "count": total_count,
                })

            selected = table if table in ALLOWED_TABLES and table in existing_tables else (
                tables_meta[0]["name"] if tables_meta else None
            )

            rows = []
            columns = []
            if selected:
                q_tbl = _quote_ident(selected)
                fetched = conn.execute(
                    f"SELECT * FROM {q_tbl} LIMIT ?;",
                    (limit,),
                ).fetchall()
                rows = [dict(r) for r in fetched]
                if rows:
                    columns = list(rows[0].keys())
                else:
                    info = conn.execute(f"PRAGMA table_info({q_tbl});").fetchall()
                    columns = [col["name"] for col in info]

            return {
                "tables": tables_meta,
                "active_table": selected,
                "columns": columns,
                "rows": rows,
                "limit": limit,
            }

    @router.get("/api/secretariat/database/export/{table_name}")
    def export_secretariat_table_csv(
        table_name: str,
        agent: dict = Depends(get_current_agent),
        db_manager: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        if table_name not in ALLOWED_TABLES:
            raise HTTPException(status_code=404, detail="Table non autorisée ou introuvable.")

        with db_manager.connect() as conn:
            _authorize(conn, agent)
            conn.row_factory = sqlite3.Row

            exists = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?;",
                (table_name,),
            ).fetchone()
            if not exists:
                raise HTTPException(status_code=404, detail="Table absente de la base.")

            q_tbl = _quote_ident(table_name)
            fetched = conn.execute(f"SELECT * FROM {q_tbl};").fetchall()

            if fetched:
                headers = list(fetched[0].keys())
            else:
                info = conn.execute(f"PRAGMA table_info({q_tbl});").fetchall()
                headers = [col["name"] for col in info]

            buf = io.StringIO()
            writer = csv.writer(buf, delimiter=";", lineterminator="\r\n")
            writer.writerow(headers)
            for row in fetched:
                writer.writerow(["" if row[col] is None else str(row[col]) for col in headers])

            csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
            filename = f"secretariat_{table_name}.csv"

            return StreamingResponse(
                io.BytesIO(csv_bytes),
                media_type="text/csv; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="{filename}"'},
            )

    return router