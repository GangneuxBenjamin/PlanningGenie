-- 0008 : hiérarchie des sections et responsable de section.
--
-- * services.id_service_parent existe déjà (arbre des sections).
-- * services.id_responsable (agent qui dirige la section) est ajoutée par
--   SQL/migrate.py (_MIGRATION_COLUMNS) car SQLite n'a pas
--   ALTER TABLE ... ADD COLUMN IF NOT EXISTS.
-- * idx_agents_service est créé par SQL/migrate.py si agents.id_service existe.
--
-- Périmètre d'un responsable = sections qu'il dirige + toutes leurs sections
-- descendantes (voir services/manager_access.py).

CREATE INDEX IF NOT EXISTS idx_services_parent
    ON services(id_service_parent);

CREATE INDEX IF NOT EXISTS idx_services_responsable
    ON services(id_responsable);

-- Interdit qu'une section soit son propre parent ou qu'un déplacement crée une
-- boucle (A sous B sous C sous A). Un CHECK ne peut pas être ajouté par ALTER
-- et ne sait pas parcourir un arbre : on utilise un trigger.
CREATE TRIGGER IF NOT EXISTS trg_services_no_cycle
BEFORE UPDATE OF id_service_parent ON services
WHEN NEW.id_service_parent IS NOT NULL AND EXISTS (
    WITH RECURSIVE ancetres(id_service) AS (
        SELECT NEW.id_service_parent
        UNION
        SELECT s.id_service_parent
        FROM services s
        JOIN ancetres a ON s.id_service = a.id_service
        WHERE s.id_service_parent IS NOT NULL
    )
    SELECT 1 FROM ancetres WHERE id_service = NEW.id_service
)
BEGIN
    SELECT RAISE(ABORT, 'Hiérarchie des sections invalide : une section ne peut pas être son propre ancêtre.');
END;
