
INSERT INTO workflows (id_workflow, nom_workflow, description, actif)
VALUES (2, 'Circuit Court N+1', 'Validation directe par le responsable N+1', 1);

INSERT INTO workflow_etapes (id_workflow, ordre_etape, type_valideur, id_role_cible)
VALUES (2, 1, 'N+1', NULL);