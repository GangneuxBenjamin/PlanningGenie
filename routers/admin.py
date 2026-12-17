"""Administration API adapted to the application's session and database architecture."""
import sqlite3
from typing import Callable

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from routers.admin_common import (ForcePosition, RoleUpdate, _require_admin)
from routers.admin_agents import build_admin_agents_router
from routers.admin_positions import build_admin_positions_router
from routers.spa_exchange import build_admin_spa_router
from routers.rationnaire_exchange import build_admin_rationnaire_router
from routers.admin_notifications import build_admin_notifications_router

from db.connection import DatabaseConnectionManager
from services.admin_csv import apply_agent_import, parse_agent_csv, stage_agent_import
from services.admin_dashboard import (
    DEFAULT_MAX_ABS_EXCEP_HEURES,
    build_admin_dashboard,
)


class AbsenceExcepParamUpdate(BaseModel):
    max_heures_par_jour: float = Field(gt=0, le=24)


class WorkflowLevelsUpdate(BaseModel):
    niveaux_validation: int = Field(ge=1, le=3)


class PositionTypeCreate(BaseModel):
    code_type: str = Field(min_length=1, max_length=32)
    libelle: str = Field(min_length=1, max_length=120)
    categorie: str = Field(min_length=1, max_length=64)
    couleur_hex: str = Field(default="#0369a1", pattern=r"^#[0-9A-Fa-f]{6}$")
    compte_rationnaire: int = Field(default=0, ge=0, le=1)
    necessite_validation: int = Field(default=1, ge=0, le=1)


def _save_max_abs_excep_heures_db(conn: sqlite3.Connection, hours: float) -> float:
    normalized = round(float(hours), 2)
    value_str = str(normalized)

    cols = {
        row[1]
        for row in conn.execute("PRAGMA table_info(parametres_application);").fetchall()
    }

    if {"cle", "valeur"}.issubset(cols):
        if "date_maj" in cols:
            conn.execute(
                """
                INSERT INTO parametres_application (cle, valeur, date_maj)
                VALUES ('max_heures_abs_excep_jour', ?, CURRENT_TIMESTAMP)
                ON CONFLICT(cle) DO UPDATE SET
                    valeur = excluded.valeur,
                    date_maj = CURRENT_TIMESTAMP;
                """,
                (value_str,),
            )
        else:
            conn.execute(
                """
                INSERT INTO parametres_application (cle, valeur)
                VALUES ('max_heures_abs_excep_jour', ?)
                ON CONFLICT(cle) DO UPDATE SET
                    valeur = excluded.valeur;
                """,
                (value_str,),
            )
    elif {"cle_parametre", "valeur_parametre"}.issubset(cols):
        existing = conn.execute(
            "SELECT 1 FROM parametres_application WHERE cle_parametre = 'max_heures_abs_excep_jour';"
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE parametres_application
                SET valeur_parametre = ?
                WHERE cle_parametre = 'max_heures_abs_excep_jour';
                """,
                (value_str,),
            )
        else:
            type_col = ", type_donnee" if "type_donnee" in cols else ""
            type_val = ", 'FLOAT'" if "type_donnee" in cols else ""
            desc_col = ", description" if "description" in cols else ""
            desc_val = (
                ", 'Limite journalière des absences exceptionnelles (heures)'"
                if "description" in cols
                else ""
            )
            conn.execute(
                f"""
                INSERT INTO parametres_application (
                    cle_parametre, valeur_parametre{type_col}{desc_col}
                ) VALUES ('max_heures_abs_excep_jour', ?{type_val}{desc_val});
                """,
                (value_str,),
            )
    else:
        raise HTTPException(
            status_code=500,
            detail="Structure de la table parametres_application non reconnue.",
        )

    return normalized


def _save_workflow_levels_db(conn: sqlite3.Connection, levels: int) -> int:
    value_str = str(int(levels))
    cols = {
        row[1]
        for row in conn.execute("PRAGMA table_info(parametres_application);").fetchall()
    }

    if {"cle", "valeur"}.issubset(cols):
        if "date_maj" in cols:
            conn.execute(
                """
                INSERT INTO parametres_application (cle, valeur, date_maj)
                VALUES ('workflow_niveaux_validation', ?, CURRENT_TIMESTAMP)
                ON CONFLICT(cle) DO UPDATE SET
                    valeur = excluded.valeur,
                    date_maj = CURRENT_TIMESTAMP;
                """,
                (value_str,),
            )
        else:
            conn.execute(
                """
                INSERT INTO parametres_application (cle, valeur)
                VALUES ('workflow_niveaux_validation', ?)
                ON CONFLICT(cle) DO UPDATE SET
                    valeur = excluded.valeur;
                """,
                (value_str,),
            )
    elif {"cle_parametre", "valeur_parametre"}.issubset(cols):
        existing = conn.execute(
            "SELECT 1 FROM parametres_application WHERE cle_parametre = 'workflow_niveaux_validation';"
        ).fetchone()
        if existing:
            conn.execute(
                """
                UPDATE parametres_application
                SET valeur_parametre = ?
                WHERE cle_parametre = 'workflow_niveaux_validation';
                """,
                (value_str,),
            )
        else:
            type_col = ", type_donnee" if "type_donnee" in cols else ""
            type_val = ", 'INT'" if "type_donnee" in cols else ""
            desc_col = ", description" if "description" in cols else ""
            desc_val = (
                ", 'Nombre de niveaux de validation requis (1 à 3)'"
                if "description" in cols
                else ""
            )
            conn.execute(
                f"""
                INSERT INTO parametres_application (
                    cle_parametre, valeur_parametre{type_col}{desc_col}
                ) VALUES ('workflow_niveaux_validation', ?{type_val}{desc_val});
                """,
                (value_str,),
            )
    else:
        raise HTTPException(
            status_code=500,
            detail="Structure de la table parametres_application non reconnue.",
        )

    return int(levels)


def build_admin_router(*, get_db_manager: Callable, get_current_agent: Callable) -> APIRouter:
    router = APIRouter()
    router.include_router(build_admin_agents_router(
        get_db_manager=get_db_manager, get_current_agent=get_current_agent
    ))
    router.include_router(build_admin_positions_router(
        get_db_manager=get_db_manager, get_current_agent=get_current_agent
    ))
    router.include_router(build_admin_spa_router(
        get_db_manager=get_db_manager, get_current_agent=get_current_agent
    ))
    router.include_router(build_admin_rationnaire_router(
        get_db_manager=get_db_manager, get_current_agent=get_current_agent
    ))
    router.include_router(build_admin_notifications_router(
        get_db_manager=get_db_manager, get_current_agent=get_current_agent
    ))

    @router.get("/api/admin/dashboard")
    def admin_dashboard(agent: dict = Depends(get_current_agent),
                        db: DatabaseConnectionManager = Depends(get_db_manager)):
        with db.connect() as conn:
            _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row
            return build_admin_dashboard(conn)

    @router.patch("/api/admin/parametres/absence-exceptionnelle")
    def update_absence_excep_max_hours(
        payload: AbsenceExcepParamUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            _require_admin(conn, agent)
            saved = _save_max_abs_excep_heures_db(conn, payload.max_heures_par_jour)
        return {
            "status": "ok",
            "max_heures_abs_excep_jour": saved,
            "default_max_heures_abs_excep_jour": DEFAULT_MAX_ABS_EXCEP_HEURES,
        }

    @router.put("/api/admin/workflow/levels")
    def update_workflow_levels(
        payload: WorkflowLevelsUpdate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        with db.connect(immediate=True) as conn:
            _require_admin(conn, agent)
            saved = _save_workflow_levels_db(conn, payload.niveaux_validation)
        return {
            "status": "ok",
            "niveaux_validation": saved,
        }

    @router.post("/api/admin/types-positions")
    def create_position_type(
        payload: PositionTypeCreate,
        agent: dict = Depends(get_current_agent),
        db: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        code_clean = payload.code_type.strip().upper()
        libelle_clean = payload.libelle.strip()
        categorie_clean = payload.categorie.strip().upper()
        if not code_clean or not libelle_clean or not categorie_clean:
            raise HTTPException(status_code=400, detail="Code, libellé et catégorie sont obligatoires.")

        with db.connect(immediate=True) as conn:
            _require_admin(conn, agent)
            existing = conn.execute(
                "SELECT id_type_position FROM types_positions WHERE UPPER(code_type) = ?",
                (code_clean,),
            ).fetchone()
            if existing:
                raise HTTPException(status_code=409, detail=f"Le code '{code_clean}' existe déjà.")

            cur = conn.execute(
                """
                INSERT INTO types_positions (
                    code_type, libelle, categorie, couleur_hex,
                    compte_rationnaire, necessite_validation, actif
                ) VALUES (?, ?, ?, ?, ?, ?, 1);
                """,
                (
                    code_clean,
                    libelle_clean,
                    categorie_clean,
                    payload.couleur_hex,
                    payload.compte_rationnaire,
                    payload.necessite_validation,
                ),
            )
            return {
                "status": "ok",
                "id_type_position": cur.lastrowid,
                "code_type": code_clean,
                "libelle": libelle_clean,
            }

    @router.post("/api/admin/agents/import-csv")
    async def import_agents_csv(file: UploadFile = File(...),
                                agent: dict = Depends(get_current_agent),
                                db: DatabaseConnectionManager = Depends(get_db_manager)):
        if not file.filename or not file.filename.lower().endswith(".csv"):
            raise HTTPException(status_code=400, detail="Veuillez sélectionner un fichier .csv.")
        raw = await file.read(5 * 1024 * 1024 + 1)
        if len(raw) > 5 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Le fichier CSV dépasse la limite de 5 Mo.")
        if not raw:
            raise HTTPException(status_code=400, detail="Le fichier CSV est vide.")
        try:
            rows = parse_agent_csv(raw)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        with db.connect(immediate=True) as conn:
            actor = _require_admin(conn, agent)
            conn.row_factory = sqlite3.Row
            staged, errors = stage_agent_import(rows, conn)
            if errors:
                raise HTTPException(status_code=422, detail={"message": "Import annulé : corrigez les lignes signalées.", "errors": errors[:100]})
            if not staged:
                raise HTTPException(status_code=400, detail="Aucune ligne exploitable dans le fichier CSV.")

            try:
                created, updated = apply_agent_import(conn, staged, actor, file.filename)
            except sqlite3.IntegrityError as exc:
                raise HTTPException(status_code=409, detail=f"Import annulé : conflit de données (login ou matricule unique). {exc}")
            return {"status": "ok", "created": created, "updated": updated,
                    "created_sections": [], "created_roles": [], "errors": []}

    return router