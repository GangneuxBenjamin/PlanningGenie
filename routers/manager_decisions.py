"""Manager request decision endpoint."""

import json
import sqlite3
from typing import Callable, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, model_validator

from db.connection import DatabaseConnectionManager
from services.manager_access import (
    ManagerAccessError,
    require_manager_permission,
    require_position_in_manager_scope,
    resolve_manager_access,
)


class ManagerDecisionRequest(BaseModel):
    action: str = Field(pattern=r"^(VALIDER|REFUSER)$")
    commentaire: Optional[str] = Field(default=None, max_length=500)
    motif_refus: Optional[str] = Field(default=None, max_length=500)

    @model_validator(mode="after")
    def validate_refusal_motif(self) -> "ManagerDecisionRequest":
        motif = (self.motif_refus if self.motif_refus is not None else self.commentaire) or ""
        motif = motif.strip()
        if self.action == "REFUSER" and not motif:
            raise ValueError("Le motif est obligatoire pour refuser une demande.")
        self.commentaire = motif or None
        self.motif_refus = motif if self.action == "REFUSER" else None
        return self


def _raise_http_access_error(exc: ManagerAccessError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail)


def _write_audit(
    cur: sqlite3.Cursor,
    *,
    actor_id: int,
    action: str,
    table: str,
    target_id: Optional[int],
    old_values: Optional[dict],
    new_values: Optional[dict],
    details: str,
) -> None:
    cur.execute(
        """
        INSERT INTO historique_audit (
            id_auteur, type_action, cible_table, id_enregistrement_cible,
            anciennes_valeurs, nouvelles_valeurs, details
        ) VALUES (?, ?, ?, ?, ?, ?, ?);
        """,
        (
            actor_id,
            action,
            table,
            target_id,
            json.dumps(old_values, ensure_ascii=False) if old_values is not None else None,
            json.dumps(new_values, ensure_ascii=False) if new_values is not None else None,
            details,
        ),
    )


def build_manager_decisions_router(
    *,
    get_db_manager: Callable,
    get_current_agent: Callable,
) -> APIRouter:
    router = APIRouter()

    @router.post("/api/manager/requests/{id_position}/decision")
    def decide_manager_request(
        id_position: int,
        payload: ManagerDecisionRequest,
        agent: dict = Depends(get_current_agent),
        db_manager: DatabaseConnectionManager = Depends(get_db_manager),
    ):
        try:
            with db_manager.connect(immediate=True) as conn:
                access = resolve_manager_access(conn, int(agent["id_agent"]))
                require_manager_permission(access, "can_validate")
                position = require_position_in_manager_scope(
                    conn, access["id_titulaire"], id_position
                )
                if str(position.get("statut_global") or "").strip().upper() != "EN_ATTENTE":
                    raise HTTPException(status_code=409, detail="Cette demande n'est plus en attente.")

                current_step = int(position.get("etape_courante") or 1)
                cur = conn.cursor()

                # Vérifie s'il existe une étape 2 (validation N+2) après l'étape 1 (N+1)
                has_step_2 = False
                if payload.action == "VALIDER" and current_step == 1:
                    step2_row = cur.execute(
                        """
                        SELECT 1
                        FROM validations_suivi
                        WHERE id_position = ? AND ordre_etape = 2
                        LIMIT 1;
                        """,
                        (id_position,),
                    ).fetchone()
                    has_step_2 = step2_row is not None

                if payload.action == "VALIDER" and has_step_2:
                    cur.execute(
                        """
                        UPDATE validations_suivi
                        SET statut_etape = 'VALIDE',
                            id_valideur_effectif = ?,
                            commentaire = ?,
                            date_decision = CURRENT_TIMESTAMP
                        WHERE id_position = ?
                          AND ordre_etape = 1
                          AND statut_etape = 'EN_ATTENTE';
                        """,
                        (agent["id_agent"], payload.commentaire, id_position),
                    )
                    cur.execute(
                        """
                        UPDATE positions_administratives
                        SET etape_courante = 2,
                            date_derniere_modif = CURRENT_TIMESTAMP,
                            version = version + 1
                        WHERE id_position = ? AND version = ?;
                        """,
                        (id_position, position["version"]),
                    )
                    if cur.rowcount != 1:
                        raise HTTPException(
                            status_code=409,
                            detail="La demande a été modifiée simultanément.",
                        )

                    _write_audit(
                        cur,
                        actor_id=int(agent["id_agent"]),
                        action="VALIDATION_N1",
                        table="positions_administratives",
                        target_id=id_position,
                        old_values={
                            "statut_global": position["statut_global"],
                            "etape_courante": current_step,
                        },
                        new_values={
                            "statut_global": position["statut_global"],
                            "etape_courante": 2,
                        },
                        details=(
                            f"Validation étape N+1 par agent #{agent['id_agent']}, "
                            "transmise à l'étape N+2."
                        ),
                    )
                    return {
                        "updated": True,
                        "id_position": id_position,
                        "statut_global": position["statut_global"],
                        "etape_courante": 2,
                    }

                new_status = "VALIDE" if payload.action == "VALIDER" else "REFUSE"
                cur.execute(
                    """
                    UPDATE positions_administratives
                    SET statut_global = ?,
                        date_derniere_modif = CURRENT_TIMESTAMP,
                        version = version + 1
                    WHERE id_position = ? AND version = ?;
                    """,
                    (new_status, id_position, position["version"]),
                )
                if cur.rowcount != 1:
                    raise HTTPException(status_code=409, detail="La demande a été modifiée simultanément.")

                cur.execute(
                    """
                    UPDATE validations_suivi
                    SET statut_etape = ?,
                        id_valideur_effectif = ?,
                        commentaire = ?,
                        date_decision = CURRENT_TIMESTAMP
                    WHERE id_position = ?
                      AND ordre_etape = ?
                      AND statut_etape = 'EN_ATTENTE';
                    """,
                    (
                        new_status,
                        agent["id_agent"],
                        payload.commentaire,
                        id_position,
                        current_step,
                    ),
                )

                new_values = {"statut_global": new_status}
                if new_status == "REFUSE":
                    audit_action = "REFUS"
                    details = f"Décision Manager par agent #{agent['id_agent']}."
                    if payload.commentaire:
                        new_values["motif_refus"] = payload.commentaire
                        details = (
                            f"Décision Manager par agent #{agent['id_agent']} "
                            f"— Motif du refus : {payload.commentaire}"
                        )
                else:
                    audit_action = "VALIDATION_N2" if current_step >= 2 else "VALIDATION_N1"
                    details = f"Décision Manager (étape {current_step}) par agent #{agent['id_agent']}."
                    if payload.commentaire:
                        new_values["commentaire"] = payload.commentaire

                _write_audit(
                    cur,
                    actor_id=int(agent["id_agent"]),
                    action=audit_action,
                    table="positions_administratives",
                    target_id=id_position,
                    old_values={"statut_global": position["statut_global"]},
                    new_values=new_values,
                    details=details,
                )
            return {
                "updated": True,
                "id_position": id_position,
                "statut_global": new_status,
                "etape_courante": current_step,
            }
        except ManagerAccessError as exc:
            _raise_http_access_error(exc)

    return router