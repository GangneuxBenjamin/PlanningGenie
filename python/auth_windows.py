import getpass
import os
import sqlite3
from typing import Optional


def normalize_windows_login(raw_login: Optional[str]) -> str:
    # Retourne une chaîne vide si aucune valeur n'est fournie
    if not raw_login:
        return ""
    # Supprime les espaces superflus autour de l'identifiant
    login = raw_login.strip()
    # Extrait le nom d'utilisateur après le séparateur de domaine si présent
    if "\\" in login:
        login = login.split("\\", 1)[1]
    # Extrait la partie locale avant l'arobase si le login est sous forme d'adresse
    if "@" in login:
        login = login.split("@", 1)[0]
    # Convertit l'identifiant en minuscules
    return login.lower()


def get_current_windows_session(override_login: Optional[str] = None) -> dict:
    # Lit la variable d'environnement indiquant si la surcharge de login est active
    allow_override = os.environ.get("ALLOW_LOGIN_OVERRIDE", "false").lower() == "true"

    # Récupère le nom d'utilisateur système courant
    raw_system_user = os.environ.get("USERNAME") or getpass.getuser()
    # Normalise l'identifiant système détecté
    system_login = normalize_windows_login(raw_system_user)

    # Sélectionne le login surchargé ou le login système selon la configuration
    if allow_override and override_login:
        active_login = normalize_windows_login(override_login)
        mode = "override_dev"
    else:
        active_login = system_login
        mode = "windows_session"

    # Retourne les informations de session sous forme de dictionnaire
    return {
        "login_windows": active_login,
        "system_login_windows": system_login,
        "raw_system_user": raw_system_user,
        "auth_mode": mode,
    }


def fetch_agent_by_login(conn: sqlite3.Connection, login_windows: str) -> Optional[dict]:
    # Permet d'accéder aux colonnes des lignes SQLite par nom
    conn.row_factory = sqlite3.Row
    # Crée un curseur d'exécution SQL
    cursor = conn.cursor()

    # Requête joignant les tables agents, roles et services sur l'identifiant Windows
    query = """
        SELECT
            a.id_agent,
            a.matricule,
            a.login_windows,
            a.nom,
            a.prenom,
            a.email,
            a.id_service,
            s.nom_service,
            s.code_section,
            a.id_responsable_n1,
            a.solde_conges,
            a.solde_rtt,
            a.actif,
            r.id_role,
            r.code_role,
            r.libelle AS libelle_role,
            r.peut_valider,
            r.vue_globale,
            r.acces_admin
        FROM agents a
        JOIN roles r ON a.id_role = r.id_role
        LEFT JOIN services s ON a.id_service = s.id_service
        WHERE LOWER(a.login_windows) = LOWER(?)
          AND a.actif = 1
    """
    # Exécute la requête paramétrée et récupère la première ligne
    row = cursor.execute(query, (login_windows,)).fetchone()
    # Convertit la ligne en dictionnaire ou retourne None si absent
    return dict(row) if row else None