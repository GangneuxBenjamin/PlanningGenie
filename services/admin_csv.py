"""Parsing and validation helpers for the administrative agent CSV import.

This module contains no FastAPI dependencies; database lookups are performed
against the caller's existing transaction connection.
"""

import csv
import io
import json
import re
import sqlite3
import unicodedata


def build_agent_csv(conn: sqlite3.Connection) -> str:
    """Serialize every agent in the same semicolon-delimited contract accepted by import."""
    conn.row_factory = sqlite3.Row
    rows = conn.execute(
        """SELECT a.login_windows, a.nom, a.prenom, a.matricule, a.email,
                  g.code_grade AS grade, r.code_role, s.nom_service AS service,
                  s.code_section,
                  n1.login_windows AS responsable_n1, COALESCE(a.actif, 1) AS actif
           FROM agents a
           LEFT JOIN grades g ON g.id_grade = a.id_grade
           LEFT JOIN roles r ON r.id_role = a.id_role
           LEFT JOIN services s ON s.id_service = a.id_service
           LEFT JOIN agents n1 ON n1.id_agent = a.id_responsable_n1
           ORDER BY LOWER(a.nom), LOWER(a.prenom), a.id_agent"""
    ).fetchall()
    output = io.StringIO(newline="")
    writer = csv.writer(output, delimiter=";", lineterminator="\r\n")
    writer.writerow((
        "login_windows", "nom", "prenom", "matricule", "email", "grade",
        "code_role", "service", "code_section", "responsable_n1", "actif",
    ))
    for row in rows:
        writer.writerow([row[key] if row[key] is not None else "" for key in (
            "login_windows", "nom", "prenom", "matricule", "email", "grade",
            "code_role", "service", "code_section", "responsable_n1", "actif",
        )])
    return "\ufeff" + output.getvalue()


def normalize_csv_value(value):
    value = unicodedata.normalize("NFKD", str(value or ""))
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_")


def parse_agent_csv(raw: bytes) -> list[dict]:
    """Decode CSV bytes, detect the delimiter and normalize row keys."""
    try:
        decoded = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("Le fichier CSV doit être encodé en UTF-8.") from exc

    sample = "\n".join(decoded.splitlines()[:10])
    delimiter = ";" if sample.count(";") >= sample.count(",") else ","
    reader = csv.DictReader(io.StringIO(decoded), delimiter=delimiter)
    if not reader.fieldnames:
        raise ValueError("En-têtes CSV introuvables.")

    headers = {normalize_csv_value(header) for header in reader.fieldnames if header}
    if not ({"login_windows", "login"} & headers) or "nom" not in headers or "prenom" not in headers:
        raise ValueError("Colonnes obligatoires : login_windows (ou login), nom, prenom.")

    rows = []
    for line_no, raw_row in enumerate(reader, start=2):
        row = {
            normalize_csv_value(key): (value or "").strip()
            for key, value in raw_row.items()
            if key
        }
        rows.append((line_no, row))
    return rows


def stage_agent_import(rows: list[dict], conn: sqlite3.Connection) -> tuple[list[dict], list[str]]:
    """Resolve role/service/N+1 references and validate rows without writing."""
    def norm(value):
        return normalize_csv_value(value)

    roles = {}
    for row in conn.execute("SELECT id_role, code_role, libelle FROM roles"):
        for value in (row["code_role"], row["libelle"], str(row["id_role"])):
            roles[norm(value)] = int(row["id_role"])
    default_role = roles.get("agent")

    grades = {}
    for row in conn.execute("SELECT id_grade, code_grade, libelle FROM grades"):
        for value in (row["code_grade"], row["libelle"], str(row["id_grade"])):
            if value:
                grades[norm(value)] = int(row["id_grade"])

    services_by_key = {}
    services_by_id = set()
    for row in conn.execute("SELECT id_service, nom_service, code_section FROM services"):
        sid = int(row["id_service"])
        services_by_id.add(sid)
        for value in (row["nom_service"], row["code_section"], str(sid)):
            if value:
                services_by_key[norm(value)] = sid

    n1_lookup = {}
    for row in conn.execute("SELECT id_agent, login_windows, matricule, nom, prenom FROM agents"):
        for value in (
            row["login_windows"],
            row["matricule"],
            f'{row["nom"] or ""} {row["prenom"] or ""}',
            f'{row["prenom"] or ""} {row["nom"] or ""}',
        ):
            if value:
                n1_lookup.setdefault(norm(value), int(row["id_agent"]))

    staged = []
    errors = []
    seen_logins = set()
    for line_no, row in rows:
        if not any(row.values()):
            continue
        login = row.get("login_windows") or row.get("login") or ""
        nom, prenom = row.get("nom", ""), row.get("prenom", "")
        if not login or not nom or not prenom:
            errors.append(f"Ligne {line_no} : login_windows, nom et prenom sont obligatoires.")
            continue

        key = norm(login)
        if key in seen_logins:
            errors.append(f"Ligne {line_no} : login dupliqué dans la sélection de fichiers ({login}).")
            continue
        seen_logins.add(key)

        role_raw = row.get("code_role") or row.get("role") or row.get("profil") or row.get("id_role") or ""
        role_id = roles.get(norm(role_raw)) if role_raw else None
        if role_raw and role_id is None:
            errors.append(f"Ligne {line_no} : rôle inconnu ({role_raw}).")
            continue

        service_nom = row.get("service") or row.get("nom_service") or ""
        section_code = row.get("code_section") or row.get("section") or ""
        id_service_raw = row.get("id_service") or ""
        service_raw = service_nom or section_code or id_service_raw

        service_id = None
        new_service = None
        if service_raw:
            matched_id = services_by_key.get(norm(service_raw))
            if matched_id is not None:
                service_id = matched_id
            elif id_service_raw and not service_nom and not section_code:
                errors.append(f"Ligne {line_no} : service/section inconnu ({id_service_raw}).")
                continue
            else:
                new_service = {
                    "nom_service": (service_nom or section_code).strip(),
                    "code_section": (section_code or service_nom).strip() or None,
                }

        n1_raw = row.get("responsable_n1") or row.get("superieur_n1") or row.get("n1") or row.get("id_responsable_n1") or ""
        n1_id = n1_lookup.get(norm(n1_raw)) if n1_raw else None
        if n1_raw and n1_id is None:
            errors.append(f"Ligne {line_no} : responsable N+1 introuvable ({n1_raw}).")
            continue

        grade_raw = row.get("code_grade") or row.get("grade") or row.get("libelle_grade") or row.get("id_grade") or ""
        grade_id = grades.get(norm(grade_raw)) if grade_raw else None
        if grade_raw and grade_id is None:
            errors.append(f"Ligne {line_no} : grade inconnu ({grade_raw}).")
            continue

        actif_value = row.get("actif", "")
        actif_raw = norm(actif_value)
        actif = None if not actif_value.strip() else (
            0 if actif_raw in {"0", "false", "non", "inactif"} else 1
        )
        staged.append({
            "login": login,
            "nom": nom,
            "prenom": prenom,
            "matricule": row.get("matricule") or None,
            "email": row.get("email") or None,
            "role_id": role_id,
            "service_id": service_id,
            "new_service": new_service,
            "n1_id": n1_id,
            "actif": actif,
            "grade_id": grade_id,
            "default_role_id": default_role,
        })

    return staged, errors


def _get_or_create_service(
    conn: sqlite3.Connection,
    new_service: dict,
    created_cache: dict[tuple[str, str], int],
    created_labels: list[str],
) -> int:
    nom = str(new_service.get("nom_service") or "").strip()
    section = str(new_service.get("code_section") or "").strip()
    cache_key = (normalize_csv_value(nom), normalize_csv_value(section))
    if cache_key in created_cache:
        return created_cache[cache_key]

    existing = conn.execute(
        """SELECT id_service FROM services
           WHERE LOWER(TRIM(COALESCE(nom_service, ''))) = LOWER(?)
             AND LOWER(TRIM(COALESCE(code_section, ''))) = LOWER(?)
           LIMIT 1""",
        (nom, section),
    ).fetchone()
    if existing:
        service_id = int(existing["id_service"])
    else:
        cols = {
            str(col["name"])
            for col in conn.execute("PRAGMA table_info(services);").fetchall()
        }
        insert_cols = ["nom_service"]
        insert_vals = [nom]
        if "code_section" in cols:
            insert_cols.append("code_section")
            insert_vals.append(section or None)
        if "actif" in cols:
            insert_cols.append("actif")
            insert_vals.append(1)

        placeholders = ", ".join("?" for _ in insert_cols)
        cursor = conn.execute(
            f"INSERT INTO services ({', '.join(insert_cols)}) VALUES ({placeholders})",
            insert_vals,
        )
        service_id = int(cursor.lastrowid)
        label = f"{nom} ({section})" if section and section != nom else nom
        if label and label not in created_labels:
            created_labels.append(label)

    created_cache[cache_key] = service_id
    return service_id


def apply_agent_import(
    conn: sqlite3.Connection,
    staged: list[dict],
    actor_id: int,
    filename: str,
) -> tuple[int, int, list[str]]:
    """Apply validated rows and write the audit entry in the caller's transaction."""
    conn.row_factory = sqlite3.Row
    created = updated = 0
    service_cache: dict[tuple[str, str], int] = {}
    created_sections: list[str] = []

    for row in staged:
        service_id = row["service_id"]
        if service_id is None and row.get("new_service"):
            service_id = _get_or_create_service(
                conn,
                row["new_service"],
                service_cache,
                created_sections,
            )

        existing = conn.execute(
            "SELECT id_agent FROM agents WHERE LOWER(login_windows)=LOWER(?)",
            (row["login"],),
        ).fetchone()
        if existing:
            conn.execute(
                """UPDATE agents SET matricule=COALESCE(?,matricule), nom=?, prenom=?,
                   email=COALESCE(?,email), id_grade=COALESCE(?,id_grade),
                   id_role=COALESCE(?,id_role), id_service=COALESCE(?,id_service),
                   id_responsable_n1=COALESCE(?,id_responsable_n1),
                   actif=COALESCE(?,actif) WHERE id_agent=?""",
                (
                    row["matricule"], row["nom"], row["prenom"], row["email"],
                    row["grade_id"], row["role_id"], service_id, row["n1_id"],
                    row["actif"], int(existing["id_agent"]),
                ),
            )
            updated += 1
        else:
            conn.execute(
                """INSERT INTO agents
                    (matricule,login_windows,nom,prenom,email,id_grade,id_role,id_service,
                    id_responsable_n1,actif,date_import)
                   VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)""",
                (
                    row["matricule"], row["login"], row["nom"], row["prenom"],
                    row["email"], row["grade_id"], row["role_id"] or row["default_role_id"],
                    service_id, row["n1_id"], row["actif"] if row["actif"] is not None else 1,
                ),
            )
            created += 1

    conn.execute(
        """INSERT INTO historique_audit
           (id_auteur, type_action, cible_table, id_enregistrement_cible,
            anciennes_valeurs, nouvelles_valeurs, details)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            actor_id, "IMPORT_CSV", "agents", None, None,
            json.dumps(
                {
                    "created": created,
                    "updated": updated,
                    "created_sections": created_sections,
                    "rows": len(staged),
                },
                ensure_ascii=False,
            ),
            f"Import CSV atomique ({filename}) : {created} création(s), {updated} mise(s) à jour.",
        ),
    )
    return created, updated, created_sections