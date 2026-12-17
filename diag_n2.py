python3 -c '
import sqlite3
from app import app  # adapte selon le module contenant `app`
from auth.dependencies import get_db_manager
from services.manager_access import resolve_manager_access, require_manager_permission
from services.spa_exchange import collect_spa_export

db = next(app.dependency_overrides.get(get_db_manager, lambda: iter([app.state.db_manager]))())
with db.connect() as conn:
    conn.row_factory = sqlite3.Row
    # remplace 1 par un id_agent manager actif de ta base :
    access = resolve_manager_access(conn, 1)
    require_manager_permission(access, "can_edit_planning")
    ids = [int(r[0]) for r in conn.execute("SELECT id_agent FROM agents WHERE id_responsable_n1=? AND COALESCE(actif,1)=1", (access["id_titulaire"],)).fetchall()]
    content, mime, fname = collect_spa_export(conn, ids, "TEST", "xlsx")
    print("OK:", fname, mime, len(content))
'