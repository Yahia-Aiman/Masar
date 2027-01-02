#!/usr/bin/env python3
"""
Phase 0 Read-Only Zero-Data-Loss Backup & Firebase Cloud Export
- Copies data/masar_db.json to data/backups/masar_db_pre_supabase_<ts>.json and verifies SHA-256.
- Exports live Firestore documents (config/admins, config/claim_policy, public/catalog,
  user_presence, student_grade_links, and owner users/{uid}/masar/state) to
  data/backups/firebase_cloud_export_<ts>.json (strictly gitignored).
- Prints ONLY anonymized counts and SHA-256 hashes (ZERO PII, names, emails, IDs, or tokens).
"""

import datetime
import hashlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "app"
DATA_DIR = ROOT / "data"
BACKUP_DIR = DATA_DIR / "backups"
DB_PATH = DATA_DIR / "masar_db.json"

if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

import firebase_sync  # noqa: E402
import secret_store  # noqa: E402


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def decode_doc(doc: dict) -> dict:
    if not isinstance(doc, dict):
        return {}
    fields = doc.get("fields")
    if not isinstance(fields, dict):
        return {}
    out = {}
    for k, v in fields.items():
        if not isinstance(v, dict):
            continue
        if "stringValue" in v:
            out[k] = str(v["stringValue"])
        elif "integerValue" in v:
            try:
                out[k] = int(v["integerValue"])
            except (TypeError, ValueError):
                out[k] = 0
        elif "doubleValue" in v:
            try:
                out[k] = float(v["doubleValue"])
            except (TypeError, ValueError):
                out[k] = 0.0
        elif "booleanValue" in v:
            out[k] = bool(v["booleanValue"])
        elif "arrayValue" in v:
            vals = (v["arrayValue"] or {}).get("values") or []
            out[k] = [
                str(x.get("stringValue")) if "stringValue" in x else x
                for x in vals
                if isinstance(x, dict)
            ]
        elif "timestampValue" in v:
            out[k] = str(v["timestampValue"])
        else:
            out[k] = None
    return out


def main() -> int:
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    ts = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d_%H%M%S")

    if not DB_PATH.is_file():
        print("ERROR: data/masar_db.json not found")
        return 1

    db_backup_path = BACKUP_DIR / f"masar_db_pre_supabase_{ts}.json"
    shutil.copy2(DB_PATH, db_backup_path)
    src_hash = sha256_file(DB_PATH)
    dst_hash = sha256_file(db_backup_path)
    if src_hash != dst_hash:
        print("ERROR: Local DB backup SHA-256 mismatch")
        return 2

    raw_db = json.loads(DB_PATH.read_text(encoding="utf-8"))
    settings = raw_db.get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    owner_uid = str(settings.get("firebaseUid") or "").strip()
    enc_rt = str(settings.get("firebaseRefreshToken") or "").strip()
    refresh_token = secret_store.unprotect_secret(enc_rt)

    print("LOCAL_DB_BACKUP=OK")
    print(f"LOCAL_DB_BACKUP_FILE={db_backup_path.name}")
    print(f"LOCAL_DB_SHA256={src_hash}")
    print(f"LOCAL_COURSES={len(raw_db.get('courses') or [])}")
    print(f"LOCAL_CATALOG_COURSES={len((raw_db.get('catalog') or {}).get('courses') or [])}")
    print(f"LOCAL_GRADE_SHEETS={len(raw_db.get('gradeSheets') or [])}")
    print(f"LOCAL_TASKS={len(raw_db.get('tasks') or [])}")

    export_obj = {
        "exportedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "localDbSha256": src_hash,
        "localDbBackupFile": db_backup_path.name,
        "collections": {},
        "emailMigrationMap": {},
        "errors": [],
    }

    if not (api_key and project_id and refresh_token):
        export_obj["errors"].append("Firebase credentials missing or not signed in")
        print("CLOUD_EXPORT=SKIPPED_NO_CREDS")
    else:
        try:
            id_token = firebase_sync.exchange_refresh_token(api_key, refresh_token, force=False)
        except Exception as exc:
            export_obj["errors"].append(f"Token exchange failed: {type(exc).__name__}")
            id_token = ""
            print(f"CLOUD_EXPORT=TOKEN_ERROR ({type(exc).__name__})")

        if id_token:
            for doc_path in ("config/admins", "config/claim_policy", "public/catalog"):
                try:
                    doc = firebase_sync.firestore_get_doc(project_id, doc_path, id_token)
                    export_obj["collections"][doc_path] = decode_doc(doc) if doc else None
                    print(f"EXPORTED_DOC[{doc_path}]={'OK' if doc else 'MISSING'}")
                except Exception as exc:
                    export_obj["errors"].append(f"{doc_path}: {type(exc).__name__}")
                    print(f"EXPORTED_DOC[{doc_path}]=ERROR ({type(exc).__name__})")

            for col_name in ("user_presence", "student_grade_links"):
                try:
                    docs = firebase_sync.firestore_list_docs(project_id, col_name, id_token, page_size=200, max_pages=10)
                    decoded = []
                    for d in docs:
                        dname = str(d.get("name") or "")
                        doc_id = dname.rsplit("/", 1)[-1] if "/" in dname else ""
                        row = decode_doc(d)
                        row["_docId"] = doc_id
                        decoded.append(row)
                    export_obj["collections"][col_name] = decoded
                    print(f"EXPORTED_COL[{col_name}]={len(decoded)}")
                except Exception as exc:
                    export_obj["errors"].append(f"{col_name}: {type(exc).__name__}")
                    print(f"EXPORTED_COL[{col_name}]=ERROR ({type(exc).__name__})")

            if owner_uid:
                try:
                    st_doc = firebase_sync.firestore_get_doc(project_id, f"users/{owner_uid}/masar/state", id_token)
                    export_obj["collections"]["owner_state"] = decode_doc(st_doc) if st_doc else None
                    print(f"EXPORTED_DOC[owner_state]={'OK' if st_doc else 'MISSING'}")
                except Exception as exc:
                    export_obj["errors"].append(f"owner_state: {type(exc).__name__}")
                    print(f"EXPORTED_DOC[owner_state]=ERROR ({type(exc).__name__})")

            uid_to_email = {}
            for row in (export_obj["collections"].get("user_presence") or []):
                u = str(row.get("uid") or row.get("_docId") or "").strip()
                em = str(row.get("email") or "").strip().lower()
                if u and em:
                    uid_to_email[u] = em
            links_by_uid = {}
            for row in (export_obj["collections"].get("student_grade_links") or []):
                u = str(row.get("uid") or row.get("_docId") or "").strip()
                sid = str(row.get("universityId") or "").strip().upper()
                if u and sid:
                    links_by_uid[u] = sid
            for u, em in uid_to_email.items():
                export_obj["emailMigrationMap"][em] = {
                    "firebaseUid": u,
                    "universityId": links_by_uid.get(u, ""),
                }
            for u, sid in links_by_uid.items():
                if u not in uid_to_email:
                    export_obj["emailMigrationMap"][f"__uid_only__:{u}"] = {
                        "firebaseUid": u,
                        "universityId": sid,
                    }
            print(f"EMAIL_MIGRATION_ENTRIES={len(export_obj['emailMigrationMap'])}")
            print(f"LINKED_GRADES_COUNT={len(links_by_uid)}")

    export_path = BACKUP_DIR / f"firebase_cloud_export_{ts}.json"
    export_path.write_text(json.dumps(export_obj, ensure_ascii=False, indent=2), encoding="utf-8")
    exp_hash = sha256_file(export_path)
    print(f"CLOUD_EXPORT_FILE={export_path.name}")
    print(f"CLOUD_EXPORT_SHA256={exp_hash}")
    print(f"EXPORT_ERRORS={len(export_obj['errors'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
