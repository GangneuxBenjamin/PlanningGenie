PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS grades_new (
    id_grade INTEGER PRIMARY KEY AUTOINCREMENT,
    code_grade VARCHAR(10) NOT NULL UNIQUE,
    libelle VARCHAR(100) NOT NULL,
    categorie_spa VARCHAR(10) NOT NULL CHECK (categorie_spa IN ('OFF', 'S/OFF', 'EVAT', 'CIVIL')),
    categorie_libelle VARCHAR(100) NOT NULL CHECK (categorie_libelle IN (
        'Officier',
        'Sous-officier',
        'Engagé volontaire de l''armée de terre',
        'Personnel civil'
    )),
    ordre_hierarchique INTEGER NOT NULL
);

INSERT OR IGNORE INTO grades_new (
    id_grade,
    code_grade,
    libelle,
    categorie_spa,
    categorie_libelle,
    ordre_hierarchique
)
SELECT
    id_grade,
    code_grade,
    libelle,
    CASE
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('OFF', 'OFFICIER') THEN 'OFF'
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('S/OFF', 'SOUS_OFFICIER', 'SOUS-OFFICIER') THEN 'S/OFF'
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('EVAT', 'MDR') THEN 'EVAT'
        ELSE 'CIVIL'
    END,
    CASE
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('OFF', 'OFFICIER') THEN 'Officier'
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('S/OFF', 'SOUS_OFFICIER', 'SOUS-OFFICIER') THEN 'Sous-officier'
        WHEN UPPER(TRIM(COALESCE(categorie, ''))) IN ('EVAT', 'MDR') THEN 'Engagé volontaire de l''armée de terre'
        ELSE 'Personnel civil'
    END,
    COALESCE(ordre_hierarchique, 0)
FROM grades;

DROP TABLE grades;
ALTER TABLE grades_new RENAME TO grades;

INSERT INTO grades (code_grade, libelle, categorie_spa, categorie_libelle, ordre_hierarchique) VALUES
    ('CIVIL', 'Personnel civil', 'CIVIL', 'Personnel civil', 0),
    ('SAP', 'Sapeur', 'EVAT', 'Engagé volontaire de l''armée de terre', 10),
    ('1CL', 'Sapeur de 1re classe', 'EVAT', 'Engagé volontaire de l''armée de terre', 15),
    ('CPL', 'Caporal', 'EVAT', 'Engagé volontaire de l''armée de terre', 20),
    ('CCH', 'Caporal-chef', 'EVAT', 'Engagé volontaire de l''armée de terre', 30),
    ('CC1', 'Caporal-chef de 1re classe', 'EVAT', 'Engagé volontaire de l''armée de terre', 35),
    ('EVSO', 'Élève sous-officier', 'S/OFF', 'Sous-officier', 38),
    ('SGT', 'Sergent', 'S/OFF', 'Sous-officier', 40),
    ('SCH', 'Sergent-chef', 'S/OFF', 'Sous-officier', 50),
    ('ADJ', 'Adjudant', 'S/OFF', 'Sous-officier', 60),
    ('ADC', 'Adjudant-chef', 'S/OFF', 'Sous-officier', 70),
    ('MAJ', 'Major', 'S/OFF', 'Sous-officier', 80),
    ('EO', 'Élève-officier', 'OFF', 'Officier', 85),
    ('ASP', 'Aspirant', 'OFF', 'Officier', 90),
    ('SLT', 'Sous-lieutenant', 'OFF', 'Officier', 100),
    ('LTN', 'Lieutenant', 'OFF', 'Officier', 110),
    ('CNE', 'Capitaine', 'OFF', 'Officier', 120),
    ('CBA', 'Chef de bataillon', 'OFF', 'Officier', 125),
    ('CDT', 'Commandant', 'OFF', 'Officier', 130),
    ('LCL', 'Lieutenant-colonel', 'OFF', 'Officier', 140),
    ('COL', 'Colonel', 'OFF', 'Officier', 150),
    ('GBR', 'Général de brigade', 'OFF', 'Officier', 160),
    ('GDI', 'Général de division', 'OFF', 'Officier', 170),
    ('GCA', 'Général de corps d''armée', 'OFF', 'Officier', 180),
    ('GA', 'Général d''armée', 'OFF', 'Officier', 190)
ON CONFLICT(code_grade) DO UPDATE SET
    libelle = excluded.libelle,
    categorie_spa = excluded.categorie_spa,
    categorie_libelle = excluded.categorie_libelle,
    ordre_hierarchique = excluded.ordre_hierarchique;

CREATE INDEX IF NOT EXISTS idx_grades_ordre ON grades(ordre_hierarchique);

PRAGMA foreign_keys = ON;