import os
import sqlite3
from datetime import date
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from auth.windows_session import WindowsSessionResolver
from db.connection import DatabaseConnectionManager
from repositories.agent_repository import AgentRepository
from services.position_service import PositionService

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
HTML_DIR = BASE_DIR / "html"
DB_PATH = Path(os.environ.get("APP_DB_PATH", PROJECT_ROOT / "SQL" / "fichier.sqlite"))

db_manager = DatabaseConnectionManager(DB_PATH)
session_resolver = WindowsSessionResolver()

app = FastAPI(title="Gestion des Positions Administratives - API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Expose /html/... pour charger les scripts JS et fragments HTML de l'espace agent
app.mount("/html", StaticFiles(directory=HTML_DIR), name="html")


class PositionCreateRequest(BaseModel):
    code_type: str = Field(..., min_length=1)
    date_debut: date
    date_fin: date
    demi_journee_debut: str = Field(default="MATIN")
    demi_journee_fin: str = Field(default="APRES_MIDI")
    motif: Optional[str] = Field(default=None, max_length=500)


def get_current_agent(as_login: Optional[str] = Query(default=None)) -> dict:
    session_info = session_resolver.resolve(override_login=as_login)
    login = session_info["login_windows"]
    if not login:
        raise HTTPException(status_code=401, detail="Session Windows introuvable.")

    with db_manager.connect() as conn:
        agent = AgentRepository(conn).find_active_by_login(login)

    if not agent:
        raise HTTPException(
            status_code=403,
            detail={
                "message": "Session Windows non reconnue ou compte inactif.",
                "login_windows": login,
                "auth_mode": session_info["auth_mode"],
            },
        )
    agent["_session_info"] = session_info
    return agent


@app.get("/")
def serve_home():
    path = HTML_DIR / "index.html"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Fichier index.html introuvable.")
    return FileResponse(path)


@app.get("/dashboard/agent")
def serve_agent_dashboard():
    path = HTML_DIR / "agent" / "agent.html"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Fichier agent.html introuvable.")
    return FileResponse(path)


@app.get("/api/auth/session")
def get_session_and_profile(agent: dict = Depends(get_current_agent)):
    session_info = agent["_session_info"]
    role_code = agent["code_role"]

    default_route = "/dashboard/agent"
    if role_code == "ADMIN":
        default_route = "/admin"
    elif role_code == "SECRETARIAT":
        default_route = "/secretariat"
    elif role_code == "MANAGER":
        default_route = "/manager"

    return {
        "authenticated": True,
        "auth_mode": session_info["auth_mode"],
        "system_login_windows": session_info["system_login_windows"],
        "default_route": default_route,
        "user": {
            "id_agent": agent["id_agent"],
            "matricule": agent["matricule"],
            "login_windows": agent["login_windows"],
            "nom": agent["nom"],
            "prenom": agent["prenom"],
            "email": agent["email"],
            "service": {
                "id_service": agent["id_service"],
                "nom_service": agent["nom_service"],
                "code_section": agent["code_section"],
            },
            "id_responsable_n1": agent["id_responsable_n1"],
            "soldes": {
                "conges": agent["solde_conges"],
                "rtt": agent["solde_rtt"],
            },
            "role": {
                "id_role": agent["id_role"],
                "code_role": agent["code_role"],
                "libelle": agent["libelle_role"],
                "permissions": {
                    "peut_valider": bool(agent["peut_valider"]),
                    "vue_globale": bool(agent["vue_globale"]),
                    "acces_admin": bool(agent["acces_admin"]),
                },
            },
        },
    }


@app.get("/api/agent/dashboard")
def get_agent_dashboard(
    month: Optional[str] = Query(default=None, description="Format YYYY-MM"),
    agent: dict = Depends(get_current_agent),
):
    today = date.today()
    if month:
        year, m = map(int, month.split("-"))
    else:
        year, m = today.year, today.month

    month_start = date(year, m, 1).isoformat()
    month_end = date(year + 1, 1, 1).isoformat() if m == 12 else date(year, m + 1, 1).isoformat()

    with db_manager.connect() as conn:
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()

        types_positions = [
            dict(r)
            for r in cur.execute(
                """
                SELECT id_type_position, code_type, libelle, categorie, couleur_hex,
                       compte_rationnaire, necessite_validation, id_workflow_defaut
                FROM types_positions
                WHERE actif = 1
                ORDER BY id_type_position;
                """
            ).fetchall()
        ]

        positions = [
            dict(r)
            for r in cur.execute(
                """
                SELECT p.id_position, p.id_agent, p.id_type_position,
                       tp.code_type, tp.libelle AS type_libelle, tp.categorie, tp.couleur_hex,
                       p.date_debut, p.demi_journee_debut, p.date_fin, p.demi_journee_fin,
                       p.motif, p.statut_global, p.etape_courante, p.date_saisie
                FROM positions_administratives p
                JOIN types_positions tp ON p.id_type_position = tp.id_type_position
                WHERE p.id_agent = ?
                ORDER BY p.date_debut DESC, p.id_position DESC;
                """,
                (agent["id_agent"],),
            ).fetchall()
        ]

        planning_rows = [
            dict(r)
            for r in cur.execute(
                """
                SELECT p.id_position, tp.code_type, tp.libelle, tp.categorie, tp.couleur_hex,
                       p.date_debut, p.date_fin, p.statut_global
                FROM positions_administratives p
                JOIN types_positions tp ON p.id_type_position = tp.id_type_position
                WHERE p.id_agent = ?
                  AND p.statut_global NOT IN ('REFUSE', 'ANNULE')
                  AND p.date_debut < ?
                  AND p.date_fin >= ?
                ORDER BY p.date_debut;
                """,
                (agent["id_agent"], month_end, month_start),
            ).fetchall()
        ]

    return {
        "month": f"{year:04d}-{m:02d}",
        "user": agent,
        "types_positions": types_positions,
        "positions": positions,
        "planning": planning_rows,
    }


@app.post("/api/positions", status_code=201)
def create_position(
    payload: PositionCreateRequest,
    agent: dict = Depends(get_current_agent),
):
    with db_manager.connect() as conn:
        service = PositionService(conn)
        try:
            return service.create_position(
                agent=agent,
                code_type=payload.code_type,
                date_debut=payload.date_debut,
                date_fin=payload.date_fin,
                demi_journee_debut=payload.demi_journee_debut,
                demi_journee_fin=payload.demi_journee_fin,
                motif=payload.motif,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        except LookupError as exc:
            raise HTTPException(status_code=404, detail=str(exc))