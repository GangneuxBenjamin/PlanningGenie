"""Manager dashboard and reference-data read endpoints."""

import sqlite3
from datetime import date, timedelta
from typing import Callable, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from db.connection import DatabaseConnectionManager
from services.manager_rationnaire import _build_rationnaire_forecast
from services.manager_access import (
    ManagerAccessError,
    get_manager_scope_agent_ids,
    require_manager_permission,
    resolve_manager_access,
)

_SQLITE_CHUNK_SIZE = 500


def _raise_http_access_error(exc: ManagerAccessError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail)


def _iter_chunks(items: list[int], chunk_size: int = _SQLITE_CHUNK_SIZE):
    for idx in range(0, len(items), chunk_size):
        yield items[idx : idx + chunk_size]


def build_manager_dashboard_router(
    *,
    get_db_manager: Callable,
    get_current_agent: Callable,
) -> APIRouter:
    router = APIRouter()

    @router.get("/api/manager/dashboard")
    def get_manager_dashboard(
        start_date: Optional[str] = Query(default=None, description="Format YYYY-MM-DD"),
        service_id: Optional[str] = Query(default=None, description="ID de section ou vide pour toutes"),
        agent: dict = Depends(get_current_agent),
        db_manager: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        try:
            access_day = date.today()
            access = None
            with db_manager.connect() as conn:
                access = resolve_manager_access(conn, int(agent["id_agent"]), access_day)
                titular_id = int(access["id_titulaire"])
                reference_day = date.fromisoformat(start_date) if start_date else access_day
                monday = reference_day - timedelta(days=reference_day.weekday())
                days = [(monday + timedelta(days=offset)).isoformat() for offset in range(7)]
                conn.row_factory = sqlite3.Row

                scoped_ids = sorted(
                    get_manager_scope_agent_ids(conn, titular_id, include_self=False)
                )
                members = []
                for chunk in _iter_chunks(scoped_ids):
                    marks = ",".join("?" for _ in chunk)
                    rows = conn.execute(
                        f"""
                        SELECT a.id_agent, a.matricule, a.login_windows, a.nom, a.prenom,
                               a.id_service, s.nom_service, s.code_section,
                               a.id_responsable_n1,
                               (n1.nom || ' ' || n1.prenom) AS responsable_n1_nom,
                               COALESCE(r.code_role, 'AGENT') AS code_role
                        FROM agents a
                        LEFT JOIN roles r ON r.id_role = a.id_role
                        LEFT JOIN services s ON s.id_service = a.id_service
                        LEFT JOIN agents n1 ON n1.id_agent = a.id_responsable_n1
                        WHERE COALESCE(a.actif, 1) = 1
                          AND a.id_agent IN ({marks});
                        """,
                        tuple(chunk),
                    ).fetchall()
                    members.extend(dict(row) for row in rows)

                members.sort(
                    key=lambda m: (
                        (m.get("nom") or "").lower(),
                        (m.get("prenom") or "").lower(),
                        int(m["id_agent"]),
                    )
                )

                # Récupère la section du manager N+2 ainsi que toutes ses sections enfants
                service_rows = conn.execute(
                    """
                    WITH RECURSIVE scope_services(id_service, nom_service, code_section, id_service_parent) AS (
                        SELECT s.id_service, s.nom_service, s.code_section, s.id_service_parent
                        FROM services s
                        WHERE s.id_responsable = ?
                           OR s.id_service IN (
                               SELECT DISTINCT id_service
                               FROM agents
                               WHERE id_agent = ? AND id_service IS NOT NULL
                           )
                        UNION ALL
                        SELECT child.id_service, child.nom_service, child.code_section, child.id_service_parent
                        FROM services child
                        JOIN scope_services parent ON child.id_service_parent = parent.id_service
                    )
                    SELECT DISTINCT id_service, nom_service, code_section
                    FROM scope_services
                    WHERE id_service IS NOT NULL;
                    """,
                    (titular_id, titular_id),
                ).fetchall()

                sections_by_id: dict[int, dict] = {}
                for row in service_rows:
                    sid_int = int(row["id_service"])
                    sections_by_id[sid_int] = {
                        "id_service": sid_int,
                        "nom_service": row["nom_service"] or f"Section #{sid_int}",
                        "code_section": row["code_section"],
                    }

                for member in members:
                    sid = member.get("id_service")
                    if sid is not None:
                        sid_int = int(sid)
                        if sid_int not in sections_by_id:
                            sections_by_id[sid_int] = {
                                "id_service": sid_int,
                                "nom_service": member.get("nom_service") or f"Section #{sid_int}",
                                "code_section": member.get("code_section"),
                            }

                sections = sorted(
                    sections_by_id.values(),
                    key=lambda s: (s.get("nom_service") or "").lower(),
                )

                selected_service_id: Optional[int] = None
                if service_id is not None and str(service_id).strip() != "":
                    selected_service_id = int(str(service_id).strip())
                    members = [
                        m for m in members
                        if m.get("id_service") is not None and int(m["id_service"]) == selected_service_id
                    ]

                team_ids = [int(member["id_agent"]) for member in members]

                types = [
                    dict(row) for row in conn.execute(
                        """
                        SELECT id_type_position, code_type, libelle, categorie, couleur_hex,
                               compte_rationnaire, necessite_validation
                        FROM types_positions
                        WHERE COALESCE(actif, 1) = 1
                        ORDER BY id_type_position;
                        """
                    ).fetchall()
                ]
                planning = []
                pending = []
                latest_position_by_agent = {}
                if team_ids:
                    for chunk in _iter_chunks(team_ids):
                        marks = ",".join("?" for _ in chunk)
                        today_positions = conn.execute(
                            f"""
                            SELECT p.id_agent, p.id_position, p.date_debut, tp.code_type
                            FROM positions_administratives p
                            JOIN types_positions tp ON tp.id_type_position = p.id_type_position
                            WHERE p.id_agent IN ({marks})
                              AND p.date_debut <= ? AND p.date_fin >= ?
                              AND UPPER(TRIM(COALESCE(p.statut_global, ''))) NOT IN
                                  ('REFUSE', 'REFUSÉ', 'REFUSEE', 'REFUSÉE', 'ANNULE', 'ANNULÉ')
                            ORDER BY p.date_debut, p.id_position;
                            """,
                            (*chunk, access_day.isoformat(), access_day.isoformat()),
                        ).fetchall()
                        for row in today_positions:
                            latest_position_by_agent[int(row["id_agent"])] = row

                        chunk_planning = conn.execute(
                            f"""
                            SELECT p.id_position, p.id_agent, p.id_type_position,
                                   tp.code_type, tp.libelle AS type_libelle, tp.categorie,
                                   tp.couleur_hex, p.date_debut, p.date_fin, p.emplacement,
                                   p.motif, p.statut_global, p.version
                            FROM positions_administratives p
                            JOIN types_positions tp ON tp.id_type_position = p.id_type_position
                            WHERE p.id_agent IN ({marks})
                              AND p.date_debut <= ? AND p.date_fin >= ?
                              AND UPPER(TRIM(COALESCE(p.statut_global, ''))) NOT IN
                                  ('REFUSE', 'REFUSÉ', 'REFUSEE', 'REFUSÉE', 'ANNULE', 'ANNULÉ')
                            ORDER BY p.date_debut, p.id_position;
                            """,
                            (*chunk, days[-1], days[0]),
                        ).fetchall()
                        planning.extend(dict(row) for row in chunk_planning)

                        chunk_pending = conn.execute(
                            f"""
                                                    SELECT p.id_position, p.id_agent, a.nom, a.prenom,
                                                           tp.code_type, tp.libelle AS type_libelle,
                                                           p.date_debut, p.date_fin, p.emplacement,
                                                           p.motif, p.statut_global, p.etape_courante
                                                    FROM positions_administratives p
                                                    JOIN agents a ON a.id_agent = p.id_agent
                                                    JOIN types_positions tp ON tp.id_type_position = p.id_type_position
                                                    WHERE p.id_agent IN ({marks})
                                                      AND UPPER(TRIM(COALESCE(p.statut_global, ''))) = 'EN_ATTENTE'
                                                      AND (
                                                          (
                                                              COALESCE(p.etape_courante, 1) <= 1
                                                              AND a.id_responsable_n1 = ?
                                                          )
                                                          OR (
                                                              COALESCE(p.etape_courante, 1) >= 2
                                                              AND COALESCE(a.id_responsable_n1, -1) <> ?
                                                          )
                                                      )
                                                    ORDER BY p.date_debut, p.id_position;
                                                    """,
                            (*chunk, titular_id, titular_id),
                        ).fetchall()
                        pending.extend(dict(row) for row in chunk_pending)

                present_today_ids = {
                    agent_id
                    for agent_id, row in latest_position_by_agent.items()
                    if str(row["code_type"] or "").strip().upper() == "PRESENT"
                }
                planning.sort(key=lambda p: (p.get("date_debut") or "", int(p["id_position"])))
                pending.sort(key=lambda p: (p.get("date_debut") or "", int(p["id_position"])))

                rationnaire_s1 = _build_rationnaire_forecast(conn, team_ids, access_day)
                return {
                    "id_titulaire_effectif": access["id_titulaire"],
                    "suppleance_en_cours": access if access["delegated"] else None,
                    "permissions": {
                        "validation": access["can_validate"],
                        "planning": access["can_edit_planning"],
                    },
                    "days": days,
                    "sections": sections,
                    "selected_service_id": selected_service_id,
                    "team_members": members,
                    "types_positions": types,
                    "planning": planning,
                    "pending_requests": pending,
                    "rationnaire_s1": rationnaire_s1,
                    "kpis": {
                        "total_equipe": len(members),
                        "presents_aujourd_hui": len(present_today_ids),
                        "demandes_en_attente": len(pending),
                    },
                }
        except ManagerAccessError as exc:
            _raise_http_access_error(exc)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail="Paramètre invalide (date attendue : YYYY-MM-DD, section : entier).",
            )

    @router.get("/api/manager/places")
    def list_manager_places(
        agent: dict = Depends(get_current_agent),
        db_manager: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        try:
            with db_manager.connect() as conn:
                access = resolve_manager_access(conn, int(agent["id_agent"]))
                require_manager_permission(access, "can_edit_planning")
                conn.row_factory = sqlite3.Row
                rows = conn.execute(
                    """
                    SELECT DISTINCT TRIM(emplacement) AS libelle
                    FROM positions_administratives
                    WHERE emplacement IS NOT NULL
                      AND TRIM(emplacement) <> ''
                    ORDER BY libelle COLLATE NOCASE;
                    """
                ).fetchall()
                return {
                    "places": [
                        {"id_lieu": idx + 1, "libelle": row["libelle"]}
                        for idx, row in enumerate(rows)
                    ]
                }
        except ManagerAccessError as exc:
            _raise_http_access_error(exc)

    return router