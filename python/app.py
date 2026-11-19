import os
import sqlite3
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

from auth_windows import fetch_agent_by_login, get_current_windows_session

# Répertoire du dossier python/ et racine du projet
BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent

# Chemin vers la base SQLite
DB_PATH = Path(os.environ.get("APP_DB_PATH", PROJECT_ROOT / "SQL" / "BDD.sqlite"))

# Création de l'instance FastAPI avant d'enregistrer les routes
app = FastAPI(title="Gestion des Positions Administratives - API")

# Configuration CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db_connection() -> sqlite3.Connection:
    # Ouvre une connexion SQLite avec clés étrangères activées
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@app.get("/")
def serve_home():
    # Cherche index.html dans python/ puis à la racine du projet
    html_path = BASE_DIR / "html/index.html"
    if not html_path.exists():
        html_path = PROJECT_ROOT / "html/index.html"
    if not html_path.exists():
        raise HTTPException(status_code=404, detail="Fichier index.html introuvable.")
    return FileResponse(html_path)


@app.get("/api/auth/session")
def get_session_and_profile(as_login: Optional[str] = Query(default=None)):
    # Récupère la session Windows courante (ou simulée si autorisé)
    session_info = get_current_windows_session(override_login=as_login)
    login = session_info["login_windows"]

    if not login:
        raise HTTPException(
            status_code=401,
            detail="Impossible de déterminer la session Windows de l'utilisateur.",
        )

    # Recherche l'agent actif correspondant dans SQLite
    with get_db_connection() as conn:
        agent = fetch_agent_by_login(conn, login)

    if not agent:
        raise HTTPException(
            status_code=403,
            detail={
                "message": "Session Windows non reconnue ou compte inactif dans l'application.",
                "login_windows": login,
                "auth_mode": session_info["auth_mode"],
            },
        )

    # Détermine la route cible selon le rôle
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