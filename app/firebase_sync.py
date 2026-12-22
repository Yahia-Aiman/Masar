#!/usr/bin/env python3
"""
Masar Cloud Sync Engine (Firebase Auth + Cloud Firestore REST API)
Zero-dependency Python 3 stdlib implementation:
- Exchanges Firebase refreshToken for short-lived ID token via Google Secure Token API
- Reads & writes user-scoped Firestore document: users/{uid}/masar/state
- Uploads small local attachments (<= 650 KB) to users/{uid}/files/{fileId} so Mobile PWA can open them
- Conflict-free bidirectional merge (per-item updatedAt + deletedIds tombstones)
- Never uploads desktop-only secrets (syncToken, refreshToken, API keys)
"""

import base64
import datetime
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SECURE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token"
FIRESTORE_BASE = "https://firestore.googleapis.com/v1"

SYNC_STATE_LOCK = threading.Lock()
_CACHED_ID_TOKEN = {"token": "", "expiresAt": 0.0, "refreshToken": ""}

# Settings keys safe to sync bidirectionally between PC and Mobile
SYNCABLE_SETTINGS_KEYS = (
    "language",
    "theme",
    "compact",
    "sort",
    "displayName",
    "activeSemesterId",
    "soundEnabled",
    "freeSlots",
    "reminderRules",
    "monitoredWhatsAppGroups",
    "updatedAt",
)


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def parse_iso_ts(val: str) -> float:
    if not val or not isinstance(val, str):
        return 0.0
    try:
        s = val.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        return datetime.datetime.fromisoformat(s).timestamp()
    except Exception:
        return 0.0


def exchange_refresh_token(api_key: str, refresh_token: str, force: bool = False) -> str:
    """Exchanges a Firebase Auth refresh token for a valid 1-hour ID token."""
    now = time.time()
    with SYNC_STATE_LOCK:
        if (
            not force
            and _CACHED_ID_TOKEN["token"]
            and _CACHED_ID_TOKEN["refreshToken"] == refresh_token
            and now < _CACHED_ID_TOKEN["expiresAt"] - 120
        ):
            return _CACHED_ID_TOKEN["token"]

    url = f"{SECURE_TOKEN_URL}?key={urllib.parse.quote(api_key.strip())}"
    body = urllib.parse.urlencode({
        "grant_type": "refresh_token",
        "refresh_token": refresh_token.strip(),
    }).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    id_token = str(data.get("id_token") or "")
    expires_in = int(data.get("expires_in") or 3600)
    if not id_token:
        raise RuntimeError("Firebase did not return an id_token")

    with SYNC_STATE_LOCK:
        _CACHED_ID_TOKEN["token"] = id_token
        _CACHED_ID_TOKEN["expiresAt"] = now + expires_in
        _CACHED_ID_TOKEN["refreshToken"] = refresh_token
    return id_token


def _firestore_doc_url(project_id: str, doc_path: str) -> str:
    return f"{FIRESTORE_BASE}/projects/{urllib.parse.quote(project_id.strip())}/databases/(default)/documents/{doc_path.lstrip('/')}"


def firestore_get_doc(project_id: str, doc_path: str, id_token: str):
    """Returns parsed Firestore document dict or None if 404."""
    url = _firestore_doc_url(project_id, doc_path)
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {id_token}"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Firestore GET {e.code}: {detail}")


def firestore_patch_doc(project_id: str, doc_path: str, id_token: str, fields: dict) -> dict:
    """Writes/overwrites a Firestore document via PATCH."""
    url = _firestore_doc_url(project_id, doc_path)
    body = json.dumps({"fields": fields}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {id_token}",
            "Content-Type": "application/json",
        },
        method="PATCH",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Firestore PATCH {e.code}: {detail}")


def build_cloud_snapshot(db: dict) -> dict:
    """Produces a clean, compact, secret-free JSON snapshot suitable for Cloud Firestore & Mobile PWA."""
    safe_settings = {k: db.get("settings", {}).get(k) for k in SYNCABLE_SETTINGS_KEYS if k in db.get("settings", {})}
    compact_tasks = []
    for t in (db.get("tasks") or []):
        ct = dict(t)
        # Trim large raw Teams scrape blobs so document stays compact & fast on mobile
        if ct.get("originalMessage") and len(str(ct["originalMessage"])) > 1200:
            ct["originalMessage"] = str(ct["originalMessage"])[:1200]
        compact_tasks.append(ct)

    return {
        "schemaVersion": 3,
        "updatedAt": utc_now_iso(),
        "settings": safe_settings,
        "semesters": list(db.get("semesters") or []),
        "courses": list(db.get("courses") or []),
        "tasks": compact_tasks,
        "deletedIds": dict(db.get("deletedIds") or {}),
    }


def _merge_collection_by_id(local_list: list, cloud_list: list, deleted_ids: dict) -> tuple:
    """
    Merges two lists of dict entities by 'id' using updatedAt timestamps & deletedIds tombstones.
    Returns (merged_list, pulled_changes_count, local_had_newer).
    """
    local_map = {str(x["id"]): x for x in (local_list or []) if isinstance(x, dict) and x.get("id")}
    cloud_map = {str(x["id"]): x for x in (cloud_list or []) if isinstance(x, dict) and x.get("id")}
    all_ids = list(dict.fromkeys([*local_map.keys(), *cloud_map.keys()]))

    merged = []
    pulled = 0
    local_newer = False

    for eid in all_ids:
        loc = local_map.get(eid)
        cld = cloud_map.get(eid)
        del_ts = parse_iso_ts(deleted_ids.get(eid, ""))

        loc_ts = parse_iso_ts((loc or {}).get("updatedAt") or (loc or {}).get("createdAt") or "")
        cld_ts = parse_iso_ts((cld or {}).get("updatedAt") or (cld or {}).get("createdAt") or "")

        if del_ts > 0 and del_ts >= max(loc_ts, cld_ts):
            if loc is not None:
                pulled += 1
            continue

        if loc is not None and cld is None:
            merged.append(loc)
            local_newer = True
        elif cld is not None and loc is None:
            merged.append(cld)
            pulled += 1
        else:
            if cld_ts > loc_ts + 0.5:
                # Cloud (Mobile) is newer -> accept cloud but preserve local-only metadata if missing
                winner = dict(cld)
                if loc.get("originalMessage") and not winner.get("originalMessage"):
                    winner["originalMessage"] = loc["originalMessage"]
                if loc.get("contentHash") and not winner.get("contentHash"):
                    winner["contentHash"] = loc["contentHash"]
                if loc.get("seenHashes") and not winner.get("seenHashes"):
                    winner["seenHashes"] = loc["seenHashes"]
                merged.append(winner)
                pulled += 1
            else:
                merged.append(loc)
                if loc_ts > cld_ts + 0.5 or json.dumps(loc, sort_keys=True) != json.dumps(cld, sort_keys=True):
                    local_newer = True

    return merged, pulled, local_newer


def merge_cloud_into_local(local_db: dict, cloud_snap: dict) -> tuple:
    """
    Bidirectionally merges cloud_snap into local_db (in memory, returns new merged db).
    Returns (merged_db, pulled_count, need_push).
    """
    if not isinstance(cloud_snap, dict):
        return local_db, 0, True

    # Merge deletedIds tombstones (keep latest deletion timestamp; prune > 60 days old)
    cutoff = time.time() - 60 * 86400
    merged_del = {}
    for src in (local_db.get("deletedIds") or {}, cloud_snap.get("deletedIds") or {}):
        if not isinstance(src, dict):
            continue
        for k, v in src.items():
            ts = parse_iso_ts(v)
            if ts > cutoff and ts > parse_iso_ts(merged_del.get(k, "")):
                merged_del[str(k)] = str(v)

    sems, p1, n1 = _merge_collection_by_id(local_db.get("semesters") or [], cloud_snap.get("semesters") or [], merged_del)
    courses, p2, n2 = _merge_collection_by_id(local_db.get("courses") or [], cloud_snap.get("courses") or [], merged_del)
    tasks, p3, n3 = _merge_collection_by_id(local_db.get("tasks") or [], cloud_snap.get("tasks") or [], merged_del)

    # Ensure at least 1 semester exists
    if not sems:
        sems = list(local_db.get("semesters") or [])

    # Merge safe settings if cloud settings are newer
    loc_set = dict(local_db.get("settings") or {})
    cld_set = cloud_snap.get("settings") or {}
    loc_set_ts = parse_iso_ts(loc_set.get("updatedAt") or "")
    cld_set_ts = parse_iso_ts(cld_set.get("updatedAt") or "")
    pulled_settings = 0
    if cld_set_ts > loc_set_ts + 0.5:
        for k in SYNCABLE_SETTINGS_KEYS:
            if k in cld_set and cld_set[k] is not None:
                loc_set[k] = cld_set[k]
        pulled_settings = 1

    if not any(s.get("id") == loc_set.get("activeSemesterId") for s in sems) and sems:
        loc_set["activeSemesterId"] = sems[0]["id"]

    merged_db = dict(local_db)
    merged_db["settings"] = loc_set
    merged_db["semesters"] = sems
    merged_db["courses"] = courses
    merged_db["tasks"] = tasks
    merged_db["deletedIds"] = merged_del

    pulled_total = p1 + p2 + p3 + pulled_settings
    need_push = bool(n1 or n2 or n3 or (len(merged_del) != len(cloud_snap.get("deletedIds") or {})) or (loc_set_ts > cld_set_ts + 0.5))
    return merged_db, pulled_total, need_push


def sync_small_local_files(project_id: str, uid: str, id_token: str, db: dict, files_dir: Path) -> int:
    """Uploads any small PC-attached local files (<= 650 KB) not yet mirrored to Firestore so Mobile can open them."""
    uploaded = 0
    files_meta = db.get("filesMeta") or {}
    synced_set = set(db.setdefault("cloudSyncedFileIds", []))

    referenced_ids = set()
    for t in (db.get("tasks") or []):
        for a in (t.get("attachments") or []):
            fid = str(a.get("localFileId") or "").strip()
            if fid:
                referenced_ids.add(fid)

    for fid in list(referenced_ids)[:25]:
        if fid in synced_set:
            continue
        meta = files_meta.get(fid)
        if not meta:
            continue
        stored_name = meta.get("storedFileName") or meta.get("storedName") or ""
        fpath = files_dir / stored_name
        if not fpath.exists() or not fpath.is_file():
            continue
        try:
            raw = fpath.read_bytes()
            if len(raw) > 650_000:
                continue
            b64 = base64.b64encode(raw).decode("ascii")
            firestore_patch_doc(
                project_id,
                f"users/{uid}/files/{fid}",
                id_token,
                {
                    "name": {"stringValue": str(meta.get("originalName") or stored_name)[:180]},
                    "mimeType": {"stringValue": str(meta.get("mimeType") or "application/octet-stream")[:100]},
                    "base64Data": {"stringValue": b64},
                    "updatedAt": {"stringValue": utc_now_iso()},
                },
            )
            synced_set.add(fid)
            db["cloudSyncedFileIds"] = list(synced_set)
            uploaded += 1
        except Exception:
            continue
    return uploaded


def perform_bidirectional_sync(db: dict, files_dir: Path) -> dict:
    """
    Runs a full pull -> merge -> push cycle against Firebase Firestore.
    Returns { ok, mergedDb, pulled, pushed, filesUploaded, syncedAt, error }.
    """
    settings = db.get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()

    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}

    id_token = exchange_refresh_token(api_key, refresh_token)
    doc_path = f"users/{uid}/masar/state"

    # 1. Pull cloud state
    remote_doc = firestore_get_doc(project_id, doc_path, id_token)
    cloud_snap = None
    if remote_doc and isinstance(remote_doc.get("fields"), dict):
        pj = ((remote_doc["fields"].get("payloadJson") or {}).get("stringValue")) or ""
        if pj:
            try:
                cloud_snap = json.loads(pj)
            except Exception:
                cloud_snap = None

    # 2. Merge cloud & local
    if cloud_snap is None:
        merged_db = db
        pulled = 0
        need_push = True
    else:
        merged_db, pulled, need_push = merge_cloud_into_local(db, cloud_snap)

    # 3. Push merged snapshot if local had newer items or cloud was empty
    pushed = False
    now_iso = utc_now_iso()
    if need_push:
        snap = build_cloud_snapshot(merged_db)
        snap["updatedAt"] = now_iso
        firestore_patch_doc(
            project_id,
            doc_path,
            id_token,
            {
                "payloadJson": {"stringValue": json.dumps(snap, ensure_ascii=False)},
                "updatedAt": {"stringValue": now_iso},
                "deviceName": {"stringValue": "Masar Desktop (PC)"},
            },
        )
        pushed = True

    # 4. Mirror small PC-uploaded attachments to Firestore subcollection for Mobile access
    files_uploaded = sync_small_local_files(project_id, uid, id_token, merged_db, files_dir)

    return {
        "ok": True,
        "mergedDb": merged_db,
        "pulled": pulled,
        "pushed": pushed,
        "filesUploaded": files_uploaded,
        "syncedAt": now_iso,
        "error": "",
    }
