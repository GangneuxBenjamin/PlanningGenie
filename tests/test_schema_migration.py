import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

from SQL.migrate import MIGRATION_VERSION, run_migrations


class SchemaMigrationTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.temp_dir.name) / "legacy.sqlite"
        with closing(sqlite3.connect(self.db_path)) as conn:
            with conn:
                conn.execute("PRAGMA foreign_keys = ON;")
                conn.execute(
                    """
                    CREATE TABLE agents (
                        id_agent INTEGER PRIMARY KEY
                    );
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE positions_administratives (
                        id_position INTEGER PRIMARY KEY
                    );
                    """
                )

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_migration_adds_version_and_lock_tables_to_legacy_database(self):
        self.assertTrue(run_migrations(self.db_path))

        with closing(sqlite3.connect(self.db_path)) as conn:
            columns = {
                row[1] for row in conn.execute(
                    "PRAGMA table_info(positions_administratives);"
                )
            }
            self.assertIn("version", columns)
            self.assertIn("emplacement", columns)

            agent_columns = {
                row[1] for row in conn.execute("PRAGMA table_info(agents);")
            }
            self.assertIn("id_grade", agent_columns)

            grade_columns = {
                row[1] for row in conn.execute("PRAGMA table_info(grades);")
            }
            self.assertIn("categorie_spa", grade_columns)
            self.assertIn("categorie_libelle", grade_columns)
            self.assertNotIn("categorie", grade_columns)

            grade_row = conn.execute(
                """
                SELECT libelle, categorie_spa, categorie_libelle, ordre_hierarchique
                FROM grades
                WHERE code_grade = 'CPL';
                """
            ).fetchone()
            self.assertEqual(
                grade_row,
                ("Caporal", "EVAT", "Engagé volontaire de l'armée de terre", 20),
            )

            conn.execute(
                "INSERT INTO positions_administratives (id_position) VALUES (7);"
            )
            self.assertEqual(
                conn.execute(
                    "SELECT version FROM positions_administratives WHERE id_position = 7;"
                ).fetchone()[0],
                1,
            )

            tables = {
                row[0] for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type = 'table';"
                )
            }
            self.assertIn("auth_sessions", tables)
            self.assertIn("active_edit_locks", tables)
            self.assertIn("repas_exclusions", tables)
            self.assertNotIn("lieux_autorises", tables)

            versions = {
                row[0] for row in conn.execute(
                    "SELECT version FROM schema_migrations ORDER BY version;"
                )
            }
            self.assertIn(MIGRATION_VERSION, versions)
            self.assertIn("0002_add_meal_exclusions_and_places", versions)
            self.assertIn("0004_add_agent_grades", versions)
            self.assertIn("0005_update_grades_spa", versions)

    def test_migration_is_idempotent(self):
        self.assertTrue(run_migrations(self.db_path))
        self.assertFalse(run_migrations(self.db_path))

    def test_grades_spa_categories_and_hierarchy_are_seeded(self):
        run_migrations(self.db_path)

        with closing(sqlite3.connect(self.db_path)) as conn:
            categories = {
                row[0] for row in conn.execute("SELECT DISTINCT categorie_spa FROM grades;")
            }
            self.assertEqual(categories, {"OFF", "S/OFF", "EVAT", "CIVIL"})

            cba_row = conn.execute(
                """
                SELECT categorie_spa, categorie_libelle, ordre_hierarchique
                FROM grades
                WHERE code_grade = 'CBA';
                """
            ).fetchone()
            self.assertEqual(cba_row, ("OFF", "Officier", 125))

    def test_lock_constraints_enforce_agent_and_position_uniqueness(self):
        run_migrations(self.db_path)

        with closing(sqlite3.connect(self.db_path)) as conn:
            with conn:
                conn.execute("PRAGMA foreign_keys = ON;")
                conn.execute("INSERT INTO agents (id_agent) VALUES (1), (2);")
                conn.execute(
                    "INSERT INTO positions_administratives (id_position) VALUES (10), (20);"
                )
                conn.execute(
                    """
                    INSERT INTO auth_sessions (session_id_hash, id_agent, expires_at)
                    VALUES (?, 1, '2099-01-01 00:00:00');
                    """,
                    ("a" * 64,),
                )
                conn.execute(
                    """
                    INSERT INTO active_edit_locks
                        (id_agent, id_position, session_id_hash, expires_at)
                    VALUES (1, 10, ?, '2099-01-01 00:05:00');
                    """,
                    ("a" * 64,),
                )

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    """
                    INSERT INTO active_edit_locks
                        (id_agent, id_position, session_id_hash, expires_at)
                    VALUES (1, 20, ?, '2099-01-01 00:05:00');
                    """,
                    ("a" * 64,),
                )

            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    """
                    INSERT INTO active_edit_locks
                        (id_agent, id_position, session_id_hash, expires_at)
                    VALUES (2, 20, ?, '2099-01-01 00:05:00');
                    """,
                    ("a" * 64,),
                )


if __name__ == "__main__":
    unittest.main()