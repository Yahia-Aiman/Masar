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
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import catalog_engine
import grades_engine
import grading_leaderboard_engine
import sync_engine

SECURE_TOKEN_URL = "https://securetoken.googleapis.com/v1/token"
FIRESTORE_BASE = "https://firestore.googleapis.com/v1"
PUBLIC_CATALOG_DOC_PATH = "public/catalog"
PUBLIC_LEADERBOARD_DOC_PATH = "public/leaderboard"
ADMIN_CONFIG_DOC_PATH = "config/admins"
CLAIM_POLICY_DOC_PATH = "config/claim_policy"
PRIVATE_CLOUD_MANIFEST_SUBPATH = "masar/drive_manifest"
MAX_PUBLIC_CATALOG_BYTES = 900_000
MAX_PUBLIC_LEADERBOARD_BYTES = 900_000
MAX_PRIVATE_MANIFEST_BYTES = 850_000
STUDENT_GRADES_COLLECTION = "student_grades"
STUDENT_GRADE_LINKS_COLLECTION = "student_grade_links"
STUDENT_CLAIM_SECRETS_COLLECTION = "student_claim_secrets"
USER_PRESENCE_COLLECTION = "user_presence"
MAX_STUDENT_GRADES_BYTES = 180_000
MAX_GRADE_PUSH_STUDENTS = 5000
GRADE_COMMIT_BATCH_SIZE = 150
STUDENT_ID_DOC_RE = re.compile(r"^[A-Z0-9]{4,15}$")

SYNC_STATE_LOCK = threading.Lock()
_CACHED_ID_TOKEN = {"token": "", "expiresAt": 0.0, "refreshToken": "", "rotatedRefreshToken": ""}
_OVERSIZED_FILE_IDS = set()

# Local-only or truncated task fields excluded from cloud snapshot equality & payload size
LOCAL_ONLY_TASK_FIELDS = ("studyBlocks", "sentReminderKeys", "seenHashes")
COMPARE_IGNORE_FIELDS = ("originalMessage", "studyBlocks", "sentReminderKeys", "seenHashes", "contentHash")
MAX_CLOUD_FILE_BYTES = 600_000

# Settings keys safe to sync bidirectionally between PC and Mobile
SYNCABLE_SETTINGS_KEYS = (
    "language",
    "theme",
    "compact",
    "sort",
    "displayName",
    "studentProfile",
    "activeSemesterId",
    "soundEnabled",
    "freeSlots",
    "reminderRules",
    "monitoredWhatsAppGroups",
    "focusDuration",
    "uiPrefs",
    "updatedAt",
)

_STUDY_NOTES_CLOUD_BUDGET = 120_000
_NOTE_FORBIDDEN_KEYS = {"__proto__", "constructor", "prototype"}


_DEFAULT_UI_PREFS = {
    "bg": "glow",
    "density": "normal",
    "exam": True,
    "upcoming": True,
    "progress": True,
    "focus": True,
    "bigTimer": False,
    "flip": False,
    "reverse": False,
    "listMode": "day",
}
_VALID_FOCUS_DURATIONS = {15, 25, 45, 60}


def _normalize_ui_prefs_for_cloud(prefs, preserve_local_photo: bool = False):
    if not isinstance(prefs, dict):
        return dict(_DEFAULT_UI_PREFS)
    bg_raw = str(prefs.get("bg") or "").strip().lower()
    bg = bg_raw if bg_raw in {"plain", "glow", "aurora"} else "glow"
    if preserve_local_photo and bg == "glow":
        bg = "photo"
    dens_raw = str(prefs.get("density") or "").strip().lower()
    density = dens_raw if dens_raw in {"minimal", "normal", "compact"} else "normal"
    list_mode = "timeline" if str(prefs.get("listMode") or "").strip().lower() == "timeline" else "day"
    out = {
        "bg": bg,
        "density": density,
        "exam": bool(prefs.get("exam", True)),
        "upcoming": bool(prefs.get("upcoming", True)),
        "progress": bool(prefs.get("progress", True)),
        "focus": bool(prefs.get("focus", True)),
        "bigTimer": bool(prefs.get("bigTimer", False)),
        "flip": bool(prefs.get("flip", False)),
        "reverse": bool(prefs.get("reverse", False)),
        "listMode": list_mode,
    }
    return out


def _sanitize_ui_prefs_for_cloud(prefs):
    if not isinstance(prefs, dict):
        return None
    return _normalize_ui_prefs_for_cloud(prefs, preserve_local_photo=False)


def _normalize_focus_duration(val) -> int:
    try:
        n = int(val)
    except (TypeError, ValueError):
        return 25
    return n if n in _VALID_FOCUS_DURATIONS else 25


def _normalize_study_notes_local(raw_notes: dict) -> dict:
    if not isinstance(raw_notes, dict):
        return {}
    items = []
    for k, v in raw_notes.items():
        ck = str(k or "").strip()[:180]
        if not ck or ck.lower() in _NOTE_FORBIDDEN_KEYS or not isinstance(v, dict):
            continue
        items.append((ck, {
            "key": ck,
            "text": str(v.get("text") or "")[:20000],
            "courseId": str(v.get("courseId") or "")[:80],
            "docKey": str(v.get("docKey") or "")[:120],
            "updatedAt": str(v.get("updatedAt") or "")[:60],
        }))
    items.sort(key=lambda pair: parse_iso_ts(pair[1].get("updatedAt") or ""), reverse=True)
    return {ck: entry for ck, entry in items[:250]}


def _compact_study_notes_for_cloud(raw_notes: dict) -> dict:
    if not isinstance(raw_notes, dict):
        return {}
    items = []
    for k, v in raw_notes.items():
        ck = str(k or "").strip()[:180]
        if not ck or ck.lower() in _NOTE_FORBIDDEN_KEYS or not isinstance(v, dict):
            continue
        items.append((ck, {
            "key": ck,
            "text": str(v.get("text") or "")[:12000],
            "courseId": str(v.get("courseId") or "")[:80],
            "docKey": str(v.get("docKey") or "")[:120],
            "updatedAt": str(v.get("updatedAt") or "")[:60],
        }))
    items.sort(key=lambda pair: parse_iso_ts(pair[1].get("updatedAt") or ""), reverse=True)
    out = {}
    for ck, entry in items[:150]:
        out[ck] = entry
        if len(json.dumps(out, ensure_ascii=False).encode("utf-8")) > _STUDY_NOTES_CLOUD_BUDGET:
            out.pop(ck, None)
            break
    return out


def _merge_study_notes(local_notes: dict, cloud_notes: dict) -> tuple:
    loc = _normalize_study_notes_local(local_notes)
    cld = _normalize_study_notes_local(cloud_notes)
    merged = {}
    pulled = 0
    local_newer = False
    for k in set(loc.keys()) | set(cld.keys()):
        le = loc.get(k)
        ce = cld.get(k)
        if le and not ce:
            merged[k] = le
            local_newer = True
        elif ce and not le:
            merged[k] = ce
            pulled += 1
        else:
            lt = parse_iso_ts(le.get("updatedAt") or "")
            ct = parse_iso_ts(ce.get("updatedAt") or "")
            if ct > lt + 0.5:
                merged[k] = ce
                pulled += 1
            else:
                merged[k] = le
                if lt > ct + 0.5 or le.get("text") != ce.get("text"):
                    local_newer = True
    return merged, pulled, local_newer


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
    rotated_rtok = str(data.get("refresh_token") or "").strip()
    expires_in = int(data.get("expires_in") or 3600)
    if not id_token:
        raise RuntimeError("Firebase did not return an id_token")

    with SYNC_STATE_LOCK:
        _CACHED_ID_TOKEN["token"] = id_token
        _CACHED_ID_TOKEN["expiresAt"] = now + expires_in
        _CACHED_ID_TOKEN["refreshToken"] = rotated_rtok or refresh_token
        _CACHED_ID_TOKEN["rotatedRefreshToken"] = rotated_rtok if (rotated_rtok and rotated_rtok != refresh_token) else ""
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


def firestore_patch_doc(
    project_id: str,
    doc_path: str,
    id_token: str,
    fields: dict,
    update_time: str = "",
    update_mask=None,
) -> dict:
    """Writes/overwrites a Firestore document via PATCH (optional precondition & field updateMask)."""
    url = _firestore_doc_url(project_id, doc_path)
    qparams = []
    if update_time:
        qparams.append(f"currentDocument.updateTime={urllib.parse.quote(update_time, safe='')}")
    if update_mask:
        for fp in update_mask:
            if fp:
                qparams.append(f"updateMask.fieldPaths={urllib.parse.quote(str(fp), safe='')}")
    if qparams:
        url += "?" + "&".join(qparams)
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


def firestore_delete_doc(project_id: str, doc_path: str, id_token: str) -> bool:
    """Deletes a Firestore document via HTTP DELETE. Returns False if 404, True on success."""
    url = _firestore_doc_url(project_id, doc_path)
    req = urllib.request.Request(
        url,
        headers={"Authorization": f"Bearer {id_token}"},
        method="DELETE",
    )
    try:
        with urllib.request.urlopen(req, timeout=15):
            return True
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return False
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Firestore DELETE {e.code}: {detail}")


def firestore_run_query(project_id: str, structured_query: dict, id_token: str) -> list:
    """Runs a Firestore structuredQuery via :runQuery and returns matched document dicts."""
    url = f"{FIRESTORE_BASE}/projects/{urllib.parse.quote(project_id.strip())}/databases/(default)/documents:runQuery"
    body = json.dumps({"structuredQuery": structured_query}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {id_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Firestore QUERY {e.code}: {detail}")
    out = []
    if isinstance(rows, list):
        for row in rows:
            if isinstance(row, dict) and isinstance(row.get("document"), dict):
                out.append(row["document"])
    return out


def firestore_list_docs(
    project_id: str,
    collection_id: str,
    id_token: str,
    page_size: int = 100,
    max_pages: int = 5,
) -> list:
    """Lists Firestore documents in a collection with bounded pagination."""
    docs = []
    page_token = ""
    safe_col = urllib.parse.quote(str(collection_id or "").strip("/"), safe="")
    ps = max(1, min(300, int(page_size or 100)))
    for _ in range(max(1, min(20, int(max_pages or 5)))):
        url = (
            f"{FIRESTORE_BASE}/projects/{urllib.parse.quote(project_id.strip())}"
            f"/databases/(default)/documents/{safe_col}?pageSize={ps}"
        )
        if page_token:
            url += f"&pageToken={urllib.parse.quote(page_token, safe='')}"
        req = urllib.request.Request(
            url,
            headers={"Authorization": f"Bearer {id_token}"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = e.read().decode("utf-8", errors="ignore")[:300]
            except Exception:
                pass
            raise RuntimeError(f"Firestore LIST {e.code}: {detail}")
        page_docs = data.get("documents")
        if isinstance(page_docs, list):
            docs.extend(page_docs)
        page_token = str(data.get("nextPageToken") or "").strip()
        if not page_token:
            break
    return docs


def _decode_firestore_value(val):
    if not isinstance(val, dict):
        return None
    if "stringValue" in val:
        return str(val["stringValue"])
    if "integerValue" in val:
        try:
            return int(val["integerValue"])
        except (TypeError, ValueError):
            return 0
    if "doubleValue" in val:
        try:
            return float(val["doubleValue"])
        except (TypeError, ValueError):
            return 0.0
    if "booleanValue" in val:
        return bool(val["booleanValue"])
    if "arrayValue" in val:
        vals = (val["arrayValue"] or {}).get("values") or []
        return [_decode_firestore_value(item) for item in vals if isinstance(item, dict)]
    return None


def push_desktop_presence(db: dict, id_token: str = "", latest_build: str = "") -> bool:
    """Best-effort lightweight presence heartbeat for the signed-in Desktop admin account."""
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (project_id and uid):
        return False
    tok = str(id_token or "").strip()
    if not tok:
        if not (api_key and refresh_token):
            return False
        try:
            tok = exchange_refresh_token(api_key, refresh_token, force=False)
        except Exception:
            return False
    try:
        cat = (db or {}).get("catalog") or {}
        cat_courses = [c for c in (cat.get("courses") or []) if isinstance(c, dict) and c.get("id")]
        cat_map = {str(c["id"]): str(c.get("name") or c.get("code") or c["id"])[:80] for c in cat_courses}
        enrolled_ids = [str(x).strip()[:80] for x in (db.get("enrolledCourseIds") or []) if str(x).strip()][:60]
        enrolled_names = [cat_map.get(cid, cid)[:80] for cid in enrolled_ids][:60]
        sp = settings.get("studentProfile") if isinstance(settings.get("studentProfile"), dict) else {}
        email = str(settings.get("firebaseEmail") or "").strip()[:160]
        display_name = str(sp.get("fullName") or (email.split("@")[0] if "@" in email else "Admin Desktop")).strip()[:120]
        now_s = utc_now_iso()[:40]
        fields = {
            "uid": {"stringValue": uid},
            "displayName": {"stringValue": display_name},
            "email": {"stringValue": email},
            "appBuild": {"stringValue": str(latest_build or "desktop")[:40]},
            "deviceType": {"stringValue": "Desktop"},
            "catalogVersion": {"integerValue": str(int(cat.get("version") or 1))},
            "enrolledCount": {"integerValue": str(len(enrolled_ids))},
            "enrolledCourseIds": {"arrayValue": {"values": [{"stringValue": x} for x in enrolled_ids]}},
            "enrolledCourseNames": {"arrayValue": {"values": [{"stringValue": x} for x in enrolled_names]}},
            "hasUniversityId": {"booleanValue": bool(str(sp.get("universityId") or "").strip())},
            "lastSeenAt": {"stringValue": now_s},
            "lastSyncAt": {"stringValue": str(settings.get("lastCloudSyncAt") or now_s)[:40]},
            "lastSyncError": {"stringValue": ""},
            "diagNote": {"stringValue": ""},
        }
        firestore_patch_doc(project_id, f"{USER_PRESENCE_COLLECTION}/{urllib.parse.quote(uid, safe='')}", tok, fields)
        return True
    except Exception:
        return False


def fetch_user_presence_list(db: dict, latest_build: str = "") -> dict:
    """Fetches admin-only lightweight user presence records and computes summary metrics."""
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "error": "الحساب السحابي غير متصل حالياً.", "users": [], "summary": {}}

    try:
        id_token = exchange_refresh_token(api_key, refresh_token, force=False)
        raw_docs = firestore_list_docs(project_id, USER_PRESENCE_COLLECTION, id_token, page_size=100, max_pages=5)
    except Exception as exc:
        msg = str(exc or "")
        if "403" in msg or "PERMISSION_DENIED" in msg.upper():
            return {
                "ok": False,
                "needsRulesUpdate": True,
                "error": "يلزم تحديث قواعد Firestore مرة واحدة للسماح للأدمن بقراءة user_presence.",
                "users": [],
                "summary": {},
            }
        return {"ok": False, "error": f"تعذر قراءة قائمة المستخدمين: {msg[:200]}", "users": [], "summary": {}}

    cat_courses = [c for c in ((db or {}).get("catalog") or {}).get("courses") or [] if isinstance(c, dict) and c.get("id")]
    cat_map = {str(c["id"]): c for c in cat_courses}

    now_ts = time.time()
    day_sec = 86400.0
    week_sec = 7.0 * day_sec
    latest_b = str(latest_build or "").strip()

    users = []
    course_counts = {}
    build_counts = {}
    active_today = 0
    active_7d = 0
    error_users = 0
    zero_course_users = 0
    outdated_users = 0

    for doc in raw_docs:
        if not isinstance(doc, dict):
            continue
        fields = doc.get("fields") if isinstance(doc.get("fields"), dict) else {}
        rec_raw = {k: _decode_firestore_value(v) for k, v in fields.items()}
        doc_name = str(doc.get("name") or "")
        doc_uid = str(rec_raw.get("uid") or (doc_name.rsplit("/", 1)[-1] if "/" in doc_name else "")).strip()
        if not doc_uid:
            continue

        raw_cids = rec_raw.get("enrolledCourseIds")
        cids = [str(x).strip() for x in raw_cids if str(x).strip()] if isinstance(raw_cids, list) else []
        raw_cnames = rec_raw.get("enrolledCourseNames")
        if isinstance(raw_cnames, list) and len(raw_cnames) == len(cids) and raw_cnames:
            cnames = [str(x).strip() or str(cat_map.get(cids[i], {}).get("name") or cids[i]) for i, x in enumerate(raw_cnames)]
        else:
            cnames = [str(cat_map.get(cid, {}).get("name") or cat_map.get(cid, {}).get("code") or cid) for cid in cids]

        enrolled_count = int(rec_raw.get("enrolledCount") if isinstance(rec_raw.get("enrolledCount"), int) else len(cids))
        if enrolled_count < len(cids):
            enrolled_count = len(cids)

        last_seen_at = str(rec_raw.get("lastSeenAt") or "").strip()
        last_seen_ts = parse_iso_ts(last_seen_at)
        app_build = str(rec_raw.get("appBuild") or "").strip()
        device_type = str(rec_raw.get("deviceType") or "").strip()
        last_sync_err = str(rec_raw.get("lastSyncError") or "").strip()

        if last_seen_ts > 0 and (now_ts - last_seen_ts) <= day_sec:
            active_today += 1
        if last_seen_ts > 0 and (now_ts - last_seen_ts) <= week_sec:
            active_7d += 1
        if last_sync_err:
            error_users += 1
        if enrolled_count == 0:
            zero_course_users += 1
        # MASAR_PRESENCE_FU_V3: numeric build compare so newer builds are never marked outdated
        def _bt(bv):
            return tuple(int(x) if x.isdigit() else 0 for x in str(bv or "").split("."))
        if latest_b and device_type != "Desktop" and (not app_build or _bt(app_build) < _bt(latest_b)):
            outdated_users += 1
        if app_build:
            build_counts[app_build] = build_counts.get(app_build, 0) + 1

        for idx, cid in enumerate(cids):
            if cid not in course_counts:
                meta = cat_map.get(cid) or {}
                course_counts[cid] = {
                    "id": cid,
                    "name": str(meta.get("name") or (cnames[idx] if idx < len(cnames) else cid)),
                    "code": str(meta.get("code") or ""),
                    "count": 0,
                }
            course_counts[cid]["count"] += 1

        users.append({
            "uid": doc_uid,
            "displayName": str(rec_raw.get("displayName") or "").strip(),
            "email": str(rec_raw.get("email") or "").strip(),
            "appBuild": app_build,
            "deviceType": device_type,
            "catalogVersion": int(rec_raw.get("catalogVersion") or 0),
            "enrolledCount": enrolled_count,
            "enrolledCourseIds": cids,
            "enrolledCourseNames": cnames,
            "hasUniversityId": bool(rec_raw.get("hasUniversityId")),
            "lastForceUpdateToken": (str(rec_raw.get("lastForceUpdateToken") or "").strip() or (str(rec_raw.get("diagNote") or "").split("[fu:", 1)[1].split("]", 1)[0].strip() if "[fu:" in str(rec_raw.get("diagNote") or "") and "]" in str(rec_raw.get("diagNote") or "").split("[fu:", 1)[1] else "")),
            "lastForceUpdateAt": str(rec_raw.get("lastForceUpdateAt") or "").strip(),
            "lastSeenAt": last_seen_at,
            "lastSyncAt": str(rec_raw.get("lastSyncAt") or "").strip(),
            "lastSyncError": last_sync_err,
            "diagNote": str(rec_raw.get("diagNote") or "").strip(),
        })

    users.sort(key=lambda u: parse_iso_ts(u.get("lastSeenAt") or ""), reverse=True)
    sorted_courses = sorted(course_counts.values(), key=lambda c: (-int(c["count"]), str(c["name"]).lower()))
    return {
        "ok": True,
        "users": users,
        "summary": {
            "totalUsers": len(users),
            "activeToday": active_today,
            "active7Days": active_7d,
            "errorUsers": error_users,
            "zeroCourseUsers": zero_course_users,
            "outdatedUsers": outdated_users,
            "latestBuild": latest_b,
            "courseCounts": sorted_courses,
            "buildCounts": build_counts,
        },
        "fetchedAt": utc_now_iso(),
    }


def _extract_admin_firebase_creds(db: dict) -> tuple:
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    return (
        str(cfg.get("apiKey") or "").strip(),
        str(cfg.get("projectId") or "").strip(),
        str(settings.get("firebaseUid") or "").strip(),
        str(settings.get("firebaseRefreshToken") or "").strip(),
    )


def inspect_student_grade_claim(db: dict, student_id: str) -> dict:
    """
    Admin-only lookup of which Google account claimed `student_grades/{studentId}`.
    Privacy-first: NEVER decodes or returns `payloadJson` or any scores.
    """
    sid = grades_engine.normalize_university_id(student_id)
    if not sid or not STUDENT_ID_DOC_RE.match(sid):
        return {"ok": False, "error": "الرقم الجامعي غير صالح (4 إلى 15 خانة)."}
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "error": "الحساب السحابي غير متصل حالياً."}

    try:
        id_token = exchange_refresh_token(api_key, refresh_token, force=False)
        try:
            doc = firestore_get_doc(project_id, f"{STUDENT_GRADES_COLLECTION}/{sid}", id_token)
        except Exception as exc:
            if "401" in str(exc) or "UNAUTHENTICATED" in str(exc).upper():
                id_token = exchange_refresh_token(api_key, refresh_token, force=True)
                doc = firestore_get_doc(project_id, f"{STUDENT_GRADES_COLLECTION}/{sid}", id_token)
            else:
                raise
    except Exception as exc:
        return {"ok": False, "error": f"تعذر فحص حالة الربط: {str(exc)[:200]}"}

    if not doc:
        return {
            "ok": True,
            "exists": False,
            "studentId": sid,
            "claimed": False,
            "claimedUid": "",
            "claimedEmail": "",
            "claimedName": "",
            "syncedAt": "",
        }

    fields = doc.get("fields") if isinstance(doc.get("fields"), dict) else {}
    claimed_uid = str(_decode_firestore_value(fields.get("claimedUid")) or "").strip()
    synced_at = str(_decode_firestore_value(fields.get("syncedAt")) or "").strip()
    claimed_email = ""
    claimed_name = ""

    if claimed_uid:
        try:
            p_doc = firestore_get_doc(project_id, f"{USER_PRESENCE_COLLECTION}/{claimed_uid}", id_token)
            if isinstance(p_doc, dict) and isinstance(p_doc.get("fields"), dict):
                pf = p_doc["fields"]
                claimed_email = str(_decode_firestore_value(pf.get("email")) or "").strip()
                claimed_name = str(_decode_firestore_value(pf.get("displayName")) or "").strip()
        except Exception:
            pass

    return {
        "ok": True,
        "exists": True,
        "studentId": sid,
        "claimed": bool(claimed_uid),
        "claimedUid": claimed_uid,
        "claimedEmail": claimed_email,
        "claimedName": claimed_name,
        "syncedAt": synced_at,
    }


def reset_student_grade_claim(db: dict, student_id: str) -> dict:
    """
    Admin-only unbind: atomically clears `claimedUid`/`claimedAt` on `student_grades/{studentId}`,
    queries `student_grade_links` where `universityId == sid` (plus `prev_claimed_uid` if any),
    deletes ALL matching link documents, and resets `student_claim_secrets/{sid}` claim status.
    """
    sid = grades_engine.normalize_university_id(student_id)
    if not sid or not STUDENT_ID_DOC_RE.match(sid):
        return {"ok": False, "error": "الرقم الجامعي غير صالح (4 إلى 15 خانة)."}
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "error": "الحساب السحابي غير متصل حالياً."}

    settings = (db or {}).get("settings") or {}
    allowed_admins = set(_normalize_admin_uids(settings.get("adminUids") or [], uid))
    allowed_admins.add(uid)

    try:
        id_token = exchange_refresh_token(api_key, refresh_token, force=False)
        try:
            doc = firestore_get_doc(project_id, f"{STUDENT_GRADES_COLLECTION}/{sid}", id_token)
        except Exception as exc:
            if "401" in str(exc) or "UNAUTHENTICATED" in str(exc).upper():
                id_token = exchange_refresh_token(api_key, refresh_token, force=True)
                doc = firestore_get_doc(project_id, f"{STUDENT_GRADES_COLLECTION}/{sid}", id_token)
            else:
                raise
        if not doc:
            return {
                "ok": False,
                "notFound": True,
                "error": f"لا توجد درجات منشورة على السحابة للرقم الجامعي {sid} بعد — انشر الدرجات أولاً.",
            }
        fields = doc.get("fields") if isinstance(doc.get("fields"), dict) else {}
        prev_claimed_uid = str(_decode_firestore_value(fields.get("claimedUid")) or "").strip()
        doc_owner_uid = str(_decode_firestore_value(fields.get("ownerUid")) or "").strip()
        if doc_owner_uid and doc_owner_uid != uid and uid not in allowed_admins:
            return {"ok": False, "error": "هذا السجل مملوك لحساب أدمن آخر."}

        # Query ALL orphaned links pointing to this studentId (plus prev_claimed_uid if different)
        link_uids = set()
        if prev_claimed_uid and re.match(r"^[A-Za-z0-9_\-]{1,128}$", prev_claimed_uid):
            link_uids.add(prev_claimed_uid)
        try:
            q_docs = firestore_run_query(
                project_id,
                {
                    "from": [{"collectionId": STUDENT_GRADE_LINKS_COLLECTION}],
                    "where": {
                        "fieldFilter": {
                            "field": {"fieldPath": "universityId"},
                            "op": "EQUAL",
                            "value": {"stringValue": sid},
                        }
                    },
                    "limit": 50,
                },
                id_token,
            )
            for qd in q_docs:
                dname = str(qd.get("name") or "")
                l_id = dname.rsplit("/", 1)[-1].strip() if "/" in dname else ""
                if l_id and re.match(r"^[A-Za-z0-9_\-]{1,128}$", l_id):
                    link_uids.add(l_id)
        except Exception:
            # Keep prev_claimed_uid deletion even if query index/mock isn't populated
            pass

        doc_base = f"projects/{project_id.strip()}/databases/(default)/documents"
        writes = [
            {
                "update": {
                    "name": f"{doc_base}/{STUDENT_GRADES_COLLECTION}/{sid}",
                    "fields": {"claimedUid": {"stringValue": ""}},
                },
                "updateMask": {"fieldPaths": ["claimedUid", "claimedAt"]},
            }
        ]
        for l_uid in sorted(link_uids):
            writes.append({"delete": f"{doc_base}/{STUDENT_GRADE_LINKS_COLLECTION}/{l_uid}"})

        # Reset claim secret claim status if present so legitimate student can re-claim
        try:
            sec_doc = firestore_get_doc(project_id, f"{STUDENT_CLAIM_SECRETS_COLLECTION}/{sid}", id_token)
            if sec_doc:
                writes.append({
                    "update": {
                        "name": f"{doc_base}/{STUDENT_CLAIM_SECRETS_COLLECTION}/{sid}",
                        "fields": {
                            "claimedByUid": {"stringValue": ""},
                            "verifiedCode": {"stringValue": ""},
                        },
                    },
                    "updateMask": {"fieldPaths": ["claimedByUid", "verifiedCode", "claimedAt"]},
                })
        except Exception:
            pass

        try:
            firestore_commit_writes(project_id, id_token, writes)
        except Exception as exc:
            if "401" in str(exc) or "UNAUTHENTICATED" in str(exc).upper():
                id_token = exchange_refresh_token(api_key, refresh_token, force=True)
                firestore_commit_writes(project_id, id_token, writes)
            else:
                raise
        deleted_links = sorted(link_uids)
    except Exception as exc:
        return {"ok": False, "error": f"تعذر فك ربط الرقم الجامعي: {str(exc)[:200]}"}

    return {
        "ok": True,
        "studentId": sid,
        "previousClaimedUid": prev_claimed_uid,
        "claimed": False,
        "claimedUid": "",
        "wasClaimed": bool(prev_claimed_uid or deleted_links),
        "linkDeleted": bool(deleted_links),
        "deletedLinkUids": deleted_links,
    }


_WA_FORBIDDEN_KEYS = frozenset(("__proto__", "constructor", "prototype"))
_WA_CLOUD_BYTE_BUDGET = 220_000


def _safe_members_count(val) -> int:
    if isinstance(val, bool) or val is None:
        return 0
    try:
        n = int(val)
    except (TypeError, ValueError):
        return 0
    return max(0, min(100000, n))


def _sanitize_cloud_url(u: str) -> str:
    s = str(u or "").strip()[:240]
    if not s.lower().startswith(("https://", "http://")):
        return ""
    try:
        p = urllib.parse.urlparse(s)
        if p.scheme in ("https", "http") and p.hostname and not p.username and not p.password:
            return s
    except Exception:
        pass
    return ""


_WA_CLOUD_COLOR_RE = re.compile(
    r"^(?:#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))\Z"
)


def _sanitize_wa_cloud_color(val) -> str:
    s = str(val or "").strip()
    return s if _WA_CLOUD_COLOR_RE.match(s) else ""


def _compact_wa_msg(m: dict, group_name: str, text_cap: int = 800) -> dict | None:
    if not isinstance(m, dict):
        return None
    direction = "out" if m.get("direction") == "out" else "in"
    st_raw = str(m.get("status") or "").lower()
    status = st_raw if (direction == "out" and st_raw in ("sent", "delivered", "read")) else ("delivered" if direction == "out" else "")
    text = str(m.get("text") or "").strip()[:text_cap]
    atts = []
    for a in (m.get("attachments") or [])[:4]:
        if not isinstance(a, dict):
            continue
        atts.append({
            "id": str(a.get("id") or "")[:60],
            "name": str(a.get("name") or "مرفق").strip()[:100],
            "originalUrl": _sanitize_cloud_url(a.get("originalUrl") or ""),
            **({"localFileId": str(a["localFileId"])[:80]} if a.get("localFileId") else {}),
        })
    if not text and not atts:
        return None
    return {
        "id": str(m.get("id") or "")[:80],
        "externalMessageId": str(m.get("externalMessageId") or "").strip()[:160],
        "groupName": group_name[:120],
        "sender": str(m.get("sender") or ("أنت" if direction == "out" else "عضو في الجروب")).strip()[:80],
        "senderColor": _sanitize_wa_cloud_color(m.get("senderColor")),
        "direction": direction,
        "status": status,
        "text": text,
        "timestamp": str(m.get("timestamp") or "").strip()[:60],
        "dateDivider": str(m.get("dateDivider") or "").strip()[:48],
        "quotedSender": str(m.get("quotedSender") or "").strip()[:60],
        "quotedText": str(m.get("quotedText") or "").strip()[:160],
        "attachments": atts,
        "linkedTaskId": str(m.get("linkedTaskId") or "").strip()[:80],
    }


def _compact_whatsapp_chats_for_cloud(raw_chats: dict) -> dict:
    if not isinstance(raw_chats, dict):
        return {}
    out = {}
    keys = sorted(
        (k for k in raw_chats.keys() if str(k).strip().lower() not in _WA_FORBIDDEN_KEYS),
        key=lambda k: str((raw_chats.get(k) or {}).get("lastSyncedAt") or ""),
        reverse=True,
    )[:20]
    for k in keys:
        entry = raw_chats.get(k)
        if not isinstance(entry, dict):
            continue
        clean_k = str(k).strip()[:120]
        if not clean_k:
            continue
        msgs = []
        for m in (entry.get("messages") or [])[-60:]:
            cm = _compact_wa_msg(m, clean_k, text_cap=1000)
            if cm:
                msgs.append(cm)
        out[clean_k] = {
            "groupName": str(entry.get("groupName") or clean_k)[:120],
            "subtitle": str(entry.get("subtitle") or "")[:120],
            "membersCount": _safe_members_count(entry.get("membersCount")),
            "lastSyncedAt": str(entry.get("lastSyncedAt") or "")[:60],
            "messages": msgs,
        }
    # Enforce hard byte budget so Firestore 1 MiB document limit is never exceeded
    while len(json.dumps(out, ensure_ascii=False).encode("utf-8")) > _WA_CLOUD_BYTE_BUDGET:
        dropped = False
        for k in list(out.keys()):
            if len(out[k]["messages"]) > 10:
                out[k]["messages"] = out[k]["messages"][10:]
                dropped = True
            elif out[k]["messages"]:
                out[k]["messages"] = out[k]["messages"][1:]
                dropped = True
        if not dropped:
            break
    return out


def _merge_whatsapp_chats(local_chats: dict, cloud_chats: dict) -> tuple:
    loc_map = local_chats if isinstance(local_chats, dict) else {}
    cld_map = cloud_chats if isinstance(cloud_chats, dict) else {}

    # Case-insensitive key normalization + prototype key rejection
    canonical = {}
    loc_by_low = {}
    cld_by_low = {}
    for k, v in loc_map.items():
        ck = str(k or "").strip()[:120]
        if not ck or ck.lower() in _WA_FORBIDDEN_KEYS or not isinstance(v, dict):
            continue
        low = ck.lower()
        canonical.setdefault(low, ck)
        loc_by_low[low] = v
    for k, v in cld_map.items():
        ck = str(k or "").strip()[:120]
        if not ck or ck.lower() in _WA_FORBIDDEN_KEYS or not isinstance(v, dict):
            continue
        low = ck.lower()
        canonical.setdefault(low, ck)
        cld_by_low[low] = v

    merged = {}
    pulled = 0
    local_newer = False
    status_rank = {"sent": 1, "delivered": 2, "read": 3}

    all_lows = sorted(
        canonical.keys(),
        key=lambda low: max(
            parse_iso_ts((loc_by_low.get(low) or {}).get("lastSyncedAt") or ""),
            parse_iso_ts((cld_by_low.get(low) or {}).get("lastSyncedAt") or ""),
        ),
        reverse=True,
    )[:25]

    for low in all_lows:
        k = canonical[low]
        le = loc_by_low.get(low)
        ce = cld_by_low.get(low)
        l_msgs = [_compact_wa_msg(m, k, text_cap=3000) for m in ((le or {}).get("messages") or [])[-150:]]
        l_msgs = [m for m in l_msgs if m]
        c_msgs = [_compact_wa_msg(m, k, text_cap=3000) for m in ((ce or {}).get("messages") or [])[-150:]]
        c_msgs = [m for m in c_msgs if m]

        if le is not None and ce is None:
            merged[k] = {
                "groupName": k,
                "subtitle": str(le.get("subtitle") or "")[:120],
                "membersCount": _safe_members_count(le.get("membersCount")),
                "lastSyncedAt": str(le.get("lastSyncedAt") or "")[:60],
                "messages": l_msgs,
            }
            local_newer = True
            continue

        by_key = {}
        order = []
        for src_label, lst in (("local", l_msgs), ("cloud", c_msgs)):
            for m in lst:
                mk = str(m.get("externalMessageId") or m.get("id") or "")
                if not mk:
                    continue
                if mk not in by_key:
                    by_key[mk] = dict(m)
                    order.append(mk)
                    if src_label == "cloud":
                        pulled += 1
                else:
                    ex = by_key[mk]
                    if src_label == "cloud":
                        if status_rank.get(str(m.get("status") or ""), 0) > status_rank.get(str(ex.get("status") or ""), 0):
                            ex["status"] = m["status"]
                            pulled += 1
                        if m.get("senderColor") and not ex.get("senderColor"):
                            ex["senderColor"] = m["senderColor"]
                            pulled += 1
                        if m.get("dateDivider") and not ex.get("dateDivider"):
                            ex["dateDivider"] = m["dateDivider"]
                            pulled += 1
        c_keys = {str(m.get("externalMessageId") or m.get("id") or "") for m in c_msgs}
        if any(str(m.get("externalMessageId") or m.get("id") or "") not in c_keys for m in l_msgs):
            local_newer = True
        final_msgs = sorted((by_key[x] for x in order), key=lambda x: parse_iso_ts(x.get("timestamp") or ""))[-150:]
        l_ts = parse_iso_ts((le or {}).get("lastSyncedAt") or "")
        c_ts = parse_iso_ts((ce or {}).get("lastSyncedAt") or "")
        merged[k] = {
            "groupName": k,
            "subtitle": str((ce or {}).get("subtitle") or (le or {}).get("subtitle") or "")[:120] if c_ts > l_ts else str((le or {}).get("subtitle") or (ce or {}).get("subtitle") or "")[:120],
            "membersCount": max(_safe_members_count((le or {}).get("membersCount")), _safe_members_count((ce or {}).get("membersCount"))),
            "lastSyncedAt": str((ce or {}).get("lastSyncedAt") if c_ts > l_ts else (le or {}).get("lastSyncedAt") or "")[:60],
            "messages": final_msgs,
        }
    return merged, pulled, local_newer


def build_cloud_snapshot(db: dict) -> dict:
    """Produces a clean, compact, secret-free JSON snapshot suitable for Cloud Firestore & Mobile PWA."""
    safe_settings = {}
    for k in SYNCABLE_SETTINGS_KEYS:
        if k in db.get("settings", {}):
            val = db["settings"][k]
            if k == "uiPrefs":
                cleaned = _sanitize_ui_prefs_for_cloud(val)
                if cleaned is not None:
                    safe_settings[k] = cleaned
            else:
                safe_settings[k] = val
    compact_tasks = []
    for t in (db.get("tasks") or []):
        ct = dict(t)
        # Strip heavy local-only caches/timelines so document stays compact & well under Firestore 1 MiB limit
        for lf in LOCAL_ONLY_TASK_FIELDS:
            ct.pop(lf, None)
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
        "courseGrades": list(db.get("courseGrades") or []),
        "whatsappChats": _compact_whatsapp_chats_for_cloud(db.get("whatsappChats") or {}),
        "studyNotes": _compact_study_notes_for_cloud(db.get("studyNotes") or {}),
        "catalog": catalog_engine.normalize_catalog(db.get("catalog")),
        "enrolledCourseIds": catalog_engine.normalize_enrolled_course_ids(db.get("enrolledCourseIds")),
        "enrolledUpdatedAt": str(db.get("enrolledUpdatedAt") or "")[:60],
        "myGradesCache": grades_engine.sanitize_personal_grades_cache(db.get("myGradesCache")),
        "deletedIds": dict(db.get("deletedIds") or {}),
    }


def _strip_compare_fields(obj: dict) -> dict:
    return {k: v for k, v in obj.items() if k not in COMPARE_IGNORE_FIELDS}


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
                for lf in ("originalMessage", "contentHash", "seenHashes", "studyBlocks", "sentReminderKeys"):
                    if loc.get(lf) and not winner.get(lf):
                        winner[lf] = loc[lf]
                merged.append(winner)
                pulled += 1
            else:
                merged.append(loc)
                if loc_ts > cld_ts + 0.5 or json.dumps(_strip_compare_fields(loc), sort_keys=True) != json.dumps(_strip_compare_fields(cld), sort_keys=True):
                    local_newer = True

    return merged, pulled, local_newer


def _merge_course_teams_folders(local_tfs, cloud_tfs) -> tuple:
    """Unions teamsFolders lists by normalized lowercase path so cloud sync never wipes them."""
    merged = {}
    order = []
    iso_re = re.compile(r"^\d{4}-\d{2}-\d{2}")
    def _ingest_list(src_list, is_cloud: bool):
        nonlocal pulled, local_newer
        if not isinstance(src_list, list):
            return
        for tf in src_list[:200]:
            if not isinstance(tf, dict):
                continue
            raw_path = tf.get("path") if isinstance(tf.get("path"), list) else tf.get("folderPath")
            tf_str, tf_path = sync_engine.normalize_folder_path(str(tf.get("folder") or ""), raw_path)
            if not tf_path:
                continue
            if tf_path[0].lower() in ("class materials", "مواد الفئة"):
                tf_path = ["General", *tf_path][:8]
                tf_str = " / ".join(tf_path)[:300]
            key = "/".join(tf_path).lower()
            mod_at = str(tf.get("modifiedAt") or "").strip()[:80]
            mod_by = str(tf.get("modifiedBy") or "").strip()[:120]
            if key not in merged:
                if len(order) >= 200:
                    continue
                order.append(key)
                merged[key] = {"folder": tf_str, "path": tf_path, "modifiedAt": mod_at, "modifiedBy": mod_by}
                if is_cloud:
                    pulled = True
                else:
                    local_newer = True
            else:
                ex = merged[key]
                ex_at = str(ex.get("modifiedAt") or "")
                if mod_at and mod_at != ex_at and (not ex_at or (bool(iso_re.match(mod_at)) and not bool(iso_re.match(ex_at)))):
                    ex["modifiedAt"] = mod_at
                    if is_cloud:
                        pulled = True
                    else:
                        local_newer = True
                if mod_by and not ex.get("modifiedBy"):
                    ex["modifiedBy"] = mod_by
                    if is_cloud:
                        pulled = True
                    else:
                        local_newer = True
    pulled = False
    local_newer = False
    _ingest_list(local_tfs, False)
    _ingest_list(cloud_tfs, True)
    return [merged[k] for k in order], pulled, local_newer


def _deduplicate_courses_by_catalog_id(courses: list, tasks: list, deleted_ids: dict = None) -> tuple:
    """
    Collapses duplicate courses sharing the same `catalogCourseId` (preferring
    a canonical non-`crs_cat_` ID), merges their `teamsFolders`, remaps any
    tasks pointing to the dropped duplicate ID, and removes kept IDs from
    `deleted_ids`. Returns (deduped_courses, changed_bool).
    """
    by_cat = {}
    deduped = []
    remap = {}
    now_iso = utc_now_iso()
    for c in (courses or []):
        if not isinstance(c, dict):
            continue
        cat_ref = str(c.get("catalogCourseId") or "").strip()
        cid = str(c.get("id") or "").strip()
        if not cat_ref:
            deduped.append(c)
            continue
        if cat_ref not in by_cat:
            by_cat[cat_ref] = c
            deduped.append(c)
            continue
        ex = by_cat[cat_ref]
        ex_id = str(ex.get("id") or "").strip()
        ex_syn = ex_id.startswith("crs_cat_")
        cur_syn = cid.startswith("crs_cat_")
        if ex_syn and not cur_syn:
            winner, loser = c, ex
            idx = deduped.index(ex)
            deduped[idx] = winner
            by_cat[cat_ref] = winner
        else:
            winner, loser = ex, c
        loser_id = str(loser.get("id") or "").strip()
        winner_id = str(winner.get("id") or "").strip()
        if loser_id and winner_id and loser_id != winner_id:
            remap[loser_id] = winner_id
        ltfs = loser.get("teamsFolders")
        wtfs = winner.get("teamsFolders")
        if (isinstance(ltfs, list) and ltfs) or (isinstance(wtfs, list) and wtfs):
            merged_tfs, _, _ = _merge_course_teams_folders(wtfs, ltfs)
            winner["teamsFolders"] = merged_tfs
        winner["updatedAt"] = now_iso
        if isinstance(deleted_ids, dict) and winner_id in deleted_ids:
            deleted_ids.pop(winner_id, None)
    if not remap:
        return courses if isinstance(courses, list) else deduped, False
    for t in (tasks or []):
        if isinstance(t, dict):
            tcid = str(t.get("courseId") or "").strip()
            if tcid in remap:
                t["courseId"] = remap[tcid]
                t["updatedAt"] = now_iso
    return deduped, True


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
    loc_c_map = {str(c.get("id")): c for c in (local_db.get("courses") or []) if isinstance(c, dict) and c.get("id")}
    cld_c_map = {str(c.get("id")): c for c in (cloud_snap.get("courses") or []) if isinstance(c, dict) and c.get("id")}
    for c_obj in courses:
        cid_k = str(c_obj.get("id") or "")
        ltfs = (loc_c_map.get(cid_k) or {}).get("teamsFolders")
        ctfs = (cld_c_map.get(cid_k) or {}).get("teamsFolders")
        if (isinstance(ltfs, list) and ltfs) or (isinstance(ctfs, list) and ctfs):
            merged_tfs, tf_p, tf_n = _merge_course_teams_folders(ltfs, ctfs)
            old_tfs = c_obj.get("teamsFolders") if isinstance(c_obj.get("teamsFolders"), list) else []
            c_obj["teamsFolders"] = merged_tfs
            if tf_p and merged_tfs != old_tfs and not (isinstance(ctfs, list) and merged_tfs == ctfs):
                p2 += 1
            if tf_n and merged_tfs != (ctfs if isinstance(ctfs, list) else []):
                n2 = True
    tasks, p3, n3 = _merge_collection_by_id(local_db.get("tasks") or [], cloud_snap.get("tasks") or [], merged_del)
    courses, dedup_changed = _deduplicate_courses_by_catalog_id(courses, tasks, merged_del)
    if dedup_changed:
        n2 = True
    course_grades, p4, n4 = _merge_collection_by_id(local_db.get("courseGrades") or [], cloud_snap.get("courseGrades") or [], merged_del)
    wa_chats, p5, n5 = _merge_whatsapp_chats(local_db.get("whatsappChats") or {}, cloud_snap.get("whatsappChats") or {})
    study_notes, p6, n6 = _merge_study_notes(local_db.get("studyNotes") or {}, cloud_snap.get("studyNotes") or {})
    has_cloud_cat = isinstance(cloud_snap.get("catalog"), dict)
    merged_cat, p7, n7 = catalog_engine.merge_catalog_objects(local_db.get("catalog"), cloud_snap.get("catalog") if has_cloud_cat else None)
    loc_enrolled = catalog_engine.normalize_enrolled_course_ids(local_db.get("enrolledCourseIds"))
    has_cloud_enr = isinstance(cloud_snap.get("enrolledCourseIds"), list)
    cld_enrolled = catalog_engine.normalize_enrolled_course_ids(cloud_snap.get("enrolledCourseIds")) if has_cloud_enr else None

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
                if k == "uiPrefs":
                    keep_photo = isinstance(loc_set.get("uiPrefs"), dict) and loc_set["uiPrefs"].get("bg") == "photo"
                    loc_set[k] = _normalize_ui_prefs_for_cloud(cld_set[k], preserve_local_photo=keep_photo)
                elif k == "focusDuration":
                    loc_set[k] = _normalize_focus_duration(cld_set[k])
                else:
                    loc_set[k] = cld_set[k]
        pulled_settings = 1

    loc_enr_raw = str(local_db.get("enrolledUpdatedAt") or "")[:60]
    cld_enr_raw = str(cloud_snap.get("enrolledUpdatedAt") or "")[:60]
    loc_enr_ts = parse_iso_ts(loc_enr_raw)
    cld_enr_ts = parse_iso_ts(cld_enr_raw)
    merged_enr_ts = loc_enr_raw
    if cld_enrolled is None:
        merged_enrolled = loc_enrolled
        enr_pulled = 0
        enr_local_newer = bool(loc_enrolled)
    elif cld_enrolled == loc_enrolled:
        merged_enrolled = loc_enrolled
        enr_pulled = 0
        enr_local_newer = bool(loc_enr_ts > cld_enr_ts + 0.5)
        merged_enr_ts = cld_enr_raw if cld_enr_ts > loc_enr_ts else loc_enr_raw
    elif cld_enr_ts > 0 and loc_enr_ts == 0:
        merged_enrolled = cld_enrolled
        enr_pulled = 1
        enr_local_newer = False
        merged_enr_ts = cld_enr_raw
    elif loc_enr_ts > 0 and cld_enr_ts == 0:
        merged_enrolled = loc_enrolled
        enr_pulled = 0
        enr_local_newer = True
        merged_enr_ts = loc_enr_raw
    elif cld_enr_ts > loc_enr_ts + 0.5:
        merged_enrolled = cld_enrolled
        enr_pulled = 1
        enr_local_newer = False
        merged_enr_ts = cld_enr_raw
    elif loc_enr_ts > cld_enr_ts + 0.5:
        merged_enrolled = loc_enrolled
        enr_pulled = 0
        enr_local_newer = True
        merged_enr_ts = loc_enr_raw
    else:
        # Legacy tie (neither side stamped enrolledUpdatedAt): never silently shrink N -> 1
        if len(cld_enrolled) > len(loc_enrolled):
            merged_enrolled = cld_enrolled
            enr_pulled = 1
            enr_local_newer = False
        else:
            merged_enrolled = loc_enrolled
            enr_pulled = 0
            enr_local_newer = True
        merged_enr_ts = utc_now_iso()

    if not any(s.get("id") == loc_set.get("activeSemesterId") for s in sems) and sems:
        loc_set["activeSemesterId"] = sems[0]["id"]

    merged_db = dict(local_db)
    merged_db["settings"] = loc_set
    merged_db["semesters"] = sems
    merged_db["courses"] = courses
    merged_db["tasks"] = tasks
    merged_db["courseGrades"] = course_grades
    merged_db["whatsappChats"] = wa_chats
    merged_db["studyNotes"] = study_notes
    merged_db["catalog"] = merged_cat
    merged_db["enrolledCourseIds"] = merged_enrolled
    merged_db["enrolledUpdatedAt"] = merged_enr_ts
    if enr_pulled and merged_enrolled and (merged_cat.get("courses") or []):
        try:
            catalog_engine.merge_catalog_into_user_state(merged_db, merged_cat, merged_enrolled)
        except Exception:
            pass
    loc_mg = grades_engine.sanitize_personal_grades_cache(local_db.get("myGradesCache"))
    cld_mg = grades_engine.sanitize_personal_grades_cache(cloud_snap.get("myGradesCache"))
    loc_mg_ts = parse_iso_ts((loc_mg or {}).get("syncedAt") or (loc_mg or {}).get("profile", {}).get("updatedAt") or "")
    cld_mg_ts = parse_iso_ts((cld_mg or {}).get("syncedAt") or (cld_mg or {}).get("profile", {}).get("updatedAt") or "")
    merged_db["myGradesCache"] = cld_mg if (cld_mg and cld_mg_ts > loc_mg_ts + 0.5) else loc_mg
    merged_db["deletedIds"] = merged_del

    pulled_total = p1 + p2 + p3 + p4 + p5 + p6 + (1 if p7 else 0) + enr_pulled + pulled_settings
    need_push = bool(
        n1 or n2 or n3 or n4 or n5 or n6 or n7 or enr_local_newer
        or (merged_del != (cloud_snap.get("deletedIds") or {}))
        or (loc_set_ts > cld_set_ts + 0.5)
    )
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

    pending = [fid for fid in referenced_ids if fid not in synced_set and fid not in _OVERSIZED_FILE_IDS]
    for fid in pending[:25]:
        meta = files_meta.get(fid)
        if not meta:
            continue
        stored_name = str(meta.get("storedFileName") or meta.get("storedName") or "").strip()
        if not stored_name or Path(stored_name).name != stored_name:
            continue
        files_root = files_dir.resolve()
        fpath = (files_root / stored_name).resolve()
        if not fpath.is_relative_to(files_root) or not fpath.exists() or not fpath.is_file():
            continue
        try:
            if fpath.stat().st_size > MAX_CLOUD_FILE_BYTES:
                _OVERSIZED_FILE_IDS.add(fid)
                continue
            raw = fpath.read_bytes()
            if len(raw) > MAX_CLOUD_FILE_BYTES:
                _OVERSIZED_FILE_IDS.add(fid)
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


def build_public_catalog_snapshot(db: dict) -> dict:
    """Builds a student-safe, published-only snapshot of the catalog (zero drafts/grades/studio)."""
    cat = catalog_engine.normalize_catalog((db or {}).get("catalog"))
    pub_courses = []
    for c in (cat.get("courses") or []):
        if not isinstance(c, dict) or not c.get("published", True):
            continue
        clean_c = dict(c)
        clean_lecs = []
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            cl = dict(lec)
            clean_files = []
            for f in (lec.get("files") or []):
                if not isinstance(f, dict) or f.get("published") is False:
                    continue
                cf = dict(f)
                cf.pop("localFileId", None)
                cf_url = str(cf.get("url") or "").strip()
                if cf_url.startswith("/api/files/"):
                    cf["url"] = ""
                    cf["pendingDriveUpload"] = True
                clean_files.append(cf)
            cl["files"] = clean_files
            clean_lecs.append(cl)
        clean_c["lectures"] = clean_lecs
        clean_c["schedule"] = [
            catalog_engine.sanitize_public_schedule_item(s)
            for s in (c.get("schedule") or [])
            if isinstance(s, dict) and s.get("published") is not False
        ]
        pub_courses.append(clean_c)
    out = {
        "version": int(cat.get("version") or 1),
        "updatedAt": str(cat.get("updatedAt") or utc_now_iso()),
        "courses": pub_courses,
    }
    fu_cfg = ((db or {}).get("settings") or {}).get("forceUpdate")
    if isinstance(fu_cfg, dict) and fu_cfg.get("token"):
        out["forceUpdate"] = fu_cfg
    return out


def merge_public_catalog_into_local(local_cat, public_cat) -> tuple:
    """
    Merges published courses from public/catalog into local catalog, preserving
    local-only unpublished admin drafts. Returns (merged_catalog, pulled_bool).
    """
    loc = catalog_engine.normalize_catalog(local_cat)
    pub = catalog_engine.normalize_catalog(public_cat) if isinstance(public_cat, dict) else None
    if not pub or not pub.get("courses"):
        return loc, False

    loc_pub_courses = [c for c in loc["courses"] if c.get("published", True)]
    loc_ver = int(loc.get("version") or 1)
    pub_ver = int(pub.get("version") or 1)
    loc_ts = parse_iso_ts(loc.get("updatedAt") or "")
    pub_ts = parse_iso_ts(pub.get("updatedAt") or "")

    should_pull = (not loc_pub_courses) or (pub_ver > loc_ver) or (pub_ver == loc_ver and pub_ts > loc_ts + 0.5)
    if not should_pull:
        return loc, False

    pub_by_id = {c["id"]: c for c in pub["courses"] if c.get("published", True)}
    drafts_only = [c for c in loc["courses"] if not c.get("published", True) and c["id"] not in pub_by_id]
    merged_courses = list(pub_by_id.values()) + drafts_only
    merged = {
        "version": max(loc_ver, pub_ver),
        "updatedAt": str(pub.get("updatedAt") or loc.get("updatedAt") or utc_now_iso()),
        "courses": merged_courses,
    }
    return merged, True


def pull_public_catalog(project_id: str, id_token: str) -> tuple:
    """Reads public/catalog safely (no admin metadata). Returns (catalog_dict_or_None, owner_uid_from_config)."""
    if not (project_id and id_token):
        return None, ""
    owner_uid = ""
    try:
        adm_doc = firestore_get_doc(project_id, ADMIN_CONFIG_DOC_PATH, id_token)
        if isinstance(adm_doc, dict) and isinstance(adm_doc.get("fields"), dict):
            owner_uid = str((adm_doc["fields"].get("ownerUid") or {}).get("stringValue") or "").strip()
    except Exception:
        pass
    try:
        doc = firestore_get_doc(project_id, PUBLIC_CATALOG_DOC_PATH, id_token)
        if not doc or not isinstance(doc.get("fields"), dict):
            return None, owner_uid
        fields = doc["fields"]
        if not owner_uid:
            owner_uid = str((fields.get("ownerUid") or {}).get("stringValue") or "").strip()
        pj = str((fields.get("payloadJson") or {}).get("stringValue") or "")
        if not pj:
            return None, owner_uid
        parsed = json.loads(pj)
        if not isinstance(parsed, dict):
            return None, owner_uid
        return catalog_engine.normalize_catalog(parsed), owner_uid
    except Exception:
        return None, owner_uid


def _normalize_admin_uids(raw_list, owner_uid: str = "") -> list:
    out = []
    seen = set()
    owner_s = str(owner_uid or "").strip()
    if owner_s:
        seen.add(owner_s)
    if isinstance(raw_list, (list, tuple, set)):
        for item in raw_list:
            val = str(item or "").strip()
            if not val or len(val) > 128 or not re.match(r"^[A-Za-z0-9_\-]+$", val):
                continue
            if val in seen:
                continue
            seen.add(val)
            out.append(val)
            if len(out) >= 5:
                break
    return out


def sync_admin_config_doc(db: dict, id_token: str = "") -> dict:
    """Writes isolated admin metadata (`ownerUid`, `adminUids`, `updatedAt`) to `config/admins`."""
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (project_id and uid):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
    tok = str(id_token or "").strip()
    if not tok:
        if not (api_key and refresh_token):
            return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
        tok = exchange_refresh_token(api_key, refresh_token)
    settings = (db or {}).get("settings") or {}
    admin_uids = _normalize_admin_uids(settings.get("adminUids") or [], uid)
    fields = {
        "ownerUid": {"stringValue": uid},
        "adminUids": {"arrayValue": {"values": [{"stringValue": u} for u in admin_uids]}},
        "updatedAt": {"stringValue": utc_now_iso()[:40]},
    }
    try:
        firestore_patch_doc(project_id, ADMIN_CONFIG_DOC_PATH, tok, fields)
        return {"ok": True, "ownerUid": uid, "adminUids": admin_uids}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:200]}


def migrate_admin_config_doc(db: dict, id_token: str = "") -> dict:
    """
    Safely migrates `ownerUid` and `adminUids` out of `public/catalog` into `config/admins`:
    1) Reads existing `config/admins` and `public/catalog` to preserve `ownerUid` & `adminUids`.
    2) Writes `config/admins` and verifies via GET that it exists with matching `ownerUid`.
    3) Only AFTER verification, re-patches `public/catalog` with ONLY (`payloadJson`, `version`, `updatedAt`).
    """
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (project_id and uid):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
    tok = str(id_token or "").strip()
    if not tok:
        if not (api_key and refresh_token):
            return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
        tok = exchange_refresh_token(api_key, refresh_token)
    try:
        existing_cfg = firestore_get_doc(project_id, ADMIN_CONFIG_DOC_PATH, tok)
        pub_doc = firestore_get_doc(project_id, PUBLIC_CATALOG_DOC_PATH, tok)
        cfg_fields = (existing_cfg or {}).get("fields") or {}
        pub_fields = (pub_doc or {}).get("fields") or {}

        owner_uid = str(
            _decode_firestore_value(cfg_fields.get("ownerUid"))
            or _decode_firestore_value(pub_fields.get("ownerUid"))
            or uid
        ).strip()
        if owner_uid != uid:
            return {"ok": False, "error": "فقط المالك الأساسي (ownerUid) يمكنه تنفيذ الترحيل."}

        settings = (db or {}).get("settings") or {}
        combined_uids = []
        for src in (
            _decode_firestore_value(cfg_fields.get("adminUids")),
            _decode_firestore_value(pub_fields.get("adminUids")),
            settings.get("adminUids"),
        ):
            if isinstance(src, list):
                combined_uids.extend(src)
        admin_uids = _normalize_admin_uids(combined_uids, owner_uid)

        now_s = utc_now_iso()[:40]
        firestore_patch_doc(
            project_id,
            ADMIN_CONFIG_DOC_PATH,
            tok,
            {
                "ownerUid": {"stringValue": owner_uid},
                "adminUids": {"arrayValue": {"values": [{"stringValue": u} for u in admin_uids]}},
                "updatedAt": {"stringValue": now_s},
            },
        )
        # Verify config/admins exists and matches ownerUid before stripping public/catalog
        verify_doc = firestore_get_doc(project_id, ADMIN_CONFIG_DOC_PATH, tok)
        v_owner = str(_decode_firestore_value(((verify_doc or {}).get("fields") or {}).get("ownerUid")) or "").strip()
        if not verify_doc or v_owner != owner_uid:
            return {"ok": False, "error": "تعذر التحقق من إنشاء config/admins — لم تُحذف الحقول من public/catalog."}

        stripped_public = False
        if pub_doc and ("ownerUid" in pub_fields or "adminUids" in pub_fields):
            pj = str(_decode_firestore_value(pub_fields.get("payloadJson")) or "")
            ver = int(_decode_firestore_value(pub_fields.get("version")) or 1)
            upd = str(_decode_firestore_value(pub_fields.get("updatedAt")) or now_s)[:40]
            if pj:
                firestore_patch_doc(
                    project_id,
                    PUBLIC_CATALOG_DOC_PATH,
                    tok,
                    {
                        "payloadJson": {"stringValue": pj},
                        "version": {"integerValue": str(ver)},
                        "updatedAt": {"stringValue": upd},
                    },
                )
                stripped_public = True
        return {
            "ok": True,
            "ownerUid": owner_uid,
            "adminUids": admin_uids,
            "strippedPublicCatalog": stripped_public,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:220]}


def format_admin_cloud_email(username: str, auth_domain: str = "") -> str:
    raw = str(username or "").strip().lower()
    if not raw:
        return ""
    if "@" in raw:
        return raw if re.match(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$", raw) else ""
    if not catalog_engine.ADMIN_USERNAME_RE.match(raw):
        return ""
    dom = str(auth_domain or "").strip().lower()
    dom = re.sub(r"^https?://", "", dom).split("/", 1)[0].strip()
    if dom and re.match(r"^[a-z0-9.\-]+\.[a-z]{2,}$", dom):
        return f"{raw}@{dom}"
    return f"{raw}@masar-admin.invalid"


def revoke_refresh_tokens(db: dict, target_uid: str) -> dict:
    """
    Revokes Firebase Auth refresh tokens for `target_uid` when Firebase Admin SDK is initialized.
    Without Admin SDK / Service Account credentials, returns an explicit advisory status so
    the caller can inform the admin (never fails silently or pretends revocation happened).
    """
    uid = str(target_uid or "").strip()
    if not uid:
        return {"ok": False, "revoked": False, "method": "none", "warning": ""}
    try:
        import firebase_admin  # type: ignore
        from firebase_admin import auth as fb_admin_auth  # type: ignore

        if getattr(firebase_admin, "_apps", None):
            fb_admin_auth.revoke_refresh_tokens(uid)
            return {"ok": True, "revoked": True, "method": "firebase_admin", "uid": uid}
    except Exception as exc:
        if "ImportError" not in type(exc).__name__ and "ModuleNotFoundError" not in type(exc).__name__:
            return {
                "ok": False,
                "revoked": False,
                "method": "firebase_admin_error",
                "uid": uid,
                "warning": f"تعذر إبطال جلسات Firebase تلقائياً: {str(exc)[:160]}",
            }
    return {
        "ok": False,
        "revoked": False,
        "method": "manual_required",
        "uid": uid,
        "warning": "إبطال الجلسات السحابية عبر UID يتطلب Firebase Admin SDK على خادم موثوق أو تعطيل/حذف الحساب من Firebase Console.",
    }


def _identity_toolkit_post(api_key: str, endpoint: str, payload: dict) -> dict:
    url = f"https://identitytoolkit.googleapis.com/v1/accounts:{endpoint}?key={urllib.parse.quote(api_key, safe='')}"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def sync_cloud_admin_account(
    db: dict,
    username: str,
    new_password: str,
    current_password: str = "",
    previous_username: str = "",
    previous_cloud_uid: str = "",
    clear_username: bool = False,
) -> dict:
    """
    Manages the Firebase Email/Password admin account lifecycle:
    - Uses project authDomain (no hardcoded @masar.admin) when username has no '@'.
    - Enforces 12+ character password policy via catalog_engine.validate_admin_password.
    - On username change: creates/updates new account, deletes old Firebase Auth account
      (using old idToken), invokes revoke_refresh_tokens(old_uid), and reports removed UID.
    - On password change: rotates Firebase password (invalidates refresh tokens) + invokes revoke_refresh_tokens.
    - On clear_username: deletes old cloud username account & invokes revoke_refresh_tokens.
    """
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    auth_domain = str(cfg.get("authDomain") or "").strip()
    owner_uid = str(settings.get("firebaseUid") or "").strip()
    if not api_key:
        return {"ok": False, "skipped": True, "error": "إعدادات Firebase غير متصلة بعد."}

    def _err_msg(exc: urllib.error.HTTPError) -> str:
        try:
            body = json.loads(exc.read().decode("utf-8", errors="ignore"))
            return str(((body.get("error") or {}).get("message")) or "")
        except Exception:
            return ""

    def _cleanup_old_account(old_uname: str, old_pwd: str, old_uid_hint: str) -> dict:
        old_email = format_admin_cloud_email(old_uname, auth_domain) if old_uname else ""
        old_uid = str(old_uid_hint or "").strip()
        deleted = False
        revoked = None
        if old_email and old_pwd:
            try:
                old_auth = _identity_toolkit_post(
                    api_key,
                    "signInWithPassword",
                    {"email": old_email, "password": old_pwd, "returnSecureToken": True},
                )
                old_id = str(old_auth.get("localId") or "").strip()
                old_tok = str(old_auth.get("idToken") or "").strip()
                if old_id:
                    old_uid = old_id
                if old_uid and old_uid != owner_uid and old_tok:
                    _identity_toolkit_post(api_key, "delete", {"idToken": old_tok})
                    deleted = True
            except Exception:
                pass
        if old_uid and old_uid != owner_uid:
            revoked = revoke_refresh_tokens(db, old_uid)
        return {
            "removedUid": old_uid if (old_uid and old_uid != owner_uid) else "",
            "oldAccountDeleted": deleted,
            "oldTokensRevocation": revoked,
        }

    prev_u = str(previous_username or "").strip().lower()
    if clear_username:
        cleanup = _cleanup_old_account(prev_u, current_password, previous_cloud_uid)
        return {
            "ok": True,
            "cloudAdminUid": "",
            "cloudAdminEmail": "",
            "action": "cleared",
            **cleanup,
        }

    email = format_admin_cloud_email(username, auth_domain)
    if not email:
        return {"ok": False, "error": "اسم المستخدم غير صالح (3 إلى 32 حرفاً إنجليزياً صغيراً أو أرقاماً)."}
    pw_ok, pw_err = catalog_engine.validate_admin_password(new_password, username)
    if not pw_ok:
        return {"ok": False, "error": pw_err}

    norm_new_u = str(username or "").strip().lower()
    username_changed = bool(prev_u and prev_u != norm_new_u)

    try:
        try_pwd = current_password or new_password
        res_info = None
        try:
            res = _identity_toolkit_post(
                api_key,
                "signInWithPassword",
                {"email": email, "password": try_pwd, "returnSecureToken": True},
            )
            local_id = str(res.get("localId") or "").strip()
            id_token = str(res.get("idToken") or "").strip()
            if new_password and new_password != try_pwd and id_token:
                upd = _identity_toolkit_post(
                    api_key,
                    "update",
                    {"idToken": id_token, "password": new_password, "returnSecureToken": True},
                )
                local_id = str(upd.get("localId") or local_id).strip()
            res_info = {"ok": True, "cloudAdminUid": local_id, "cloudAdminEmail": email, "action": "updated"}
        except urllib.error.HTTPError as e1:
            msg1 = _err_msg(e1).upper()
            if "OPERATION_NOT_ALLOWED" in msg1:
                return {
                    "ok": False,
                    "needsEnableEmailAuth": True,
                    "error": "فعّل Email/Password مرة واحدة في Firebase Console → Authentication → Sign-in method ثم أعد الحفظ.",
                }
            if "EMAIL_NOT_FOUND" in msg1 or "USER_NOT_FOUND" in msg1:
                res_up = _identity_toolkit_post(
                    api_key,
                    "signUp",
                    {"email": email, "password": new_password, "returnSecureToken": True},
                )
                res_info = {
                    "ok": True,
                    "cloudAdminUid": str(res_up.get("localId") or "").strip(),
                    "cloudAdminEmail": email,
                    "action": "created",
                }
            elif "INVALID_PASSWORD" in msg1 or "INVALID_LOGIN_CREDENTIALS" in msg1:
                if new_password and new_password != try_pwd:
                    try:
                        res2 = _identity_toolkit_post(
                            api_key,
                            "signInWithPassword",
                            {"email": email, "password": new_password, "returnSecureToken": True},
                        )
                        res_info = {
                            "ok": True,
                            "cloudAdminUid": str(res2.get("localId") or "").strip(),
                            "cloudAdminEmail": email,
                            "action": "linked",
                        }
                    except urllib.error.HTTPError:
                        pass
                if res_info is None:
                    try:
                        res_up = _identity_toolkit_post(
                            api_key,
                            "signUp",
                            {"email": email, "password": new_password, "returnSecureToken": True},
                        )
                        res_info = {
                            "ok": True,
                            "cloudAdminUid": str(res_up.get("localId") or "").strip(),
                            "cloudAdminEmail": email,
                            "action": "created",
                        }
                    except urllib.error.HTTPError as e_up:
                        msg_up = _err_msg(e_up).upper()
                        if "OPERATION_NOT_ALLOWED" in msg_up:
                            return {
                                "ok": False,
                                "needsEnableEmailAuth": True,
                                "error": "فعّل Email/Password مرة واحدة في Firebase Console → Authentication → Sign-in method ثم أعد الحفظ.",
                            }
                        if "EMAIL_EXISTS" in msg_up:
                            return {
                                "ok": False,
                                "error": "تعذر مزامنة حساب الأدمن السحابي — تحقق من بيانات الدخول أو عطّل الحساب القديم من Firebase Auth.",
                            }
                        return {"ok": False, "error": f"تعذر إنشاء حساب الأدمن السحابي: {msg_up or e_up.code}"}
            else:
                return {"ok": False, "error": f"تعذر مزامنة حساب الأدمن السحابي: {msg1 or e1.code}"}

        if res_info and res_info.get("ok"):
            if res_info.get("action") == "updated" and res_info.get("cloudAdminUid"):
                res_info["tokensRevocation"] = revoke_refresh_tokens(db, res_info["cloudAdminUid"])
            if username_changed:
                cleanup = _cleanup_old_account(prev_u, current_password, previous_cloud_uid)
                res_info.update(cleanup)
        return res_info
    except Exception as exc:
        return {"ok": False, "error": f"تعذر مزامنة حساب الأدمن السحابي: {str(exc)[:180]}"}


def push_public_catalog(db: dict) -> dict:
    """Publishes ONLY non-sensitive catalog data to `public/catalog` and syncs `config/admins` separately."""
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}

    pub_snap = build_public_catalog_snapshot(db)
    pub_snap["updatedAt"] = utc_now_iso()
    payload_str = json.dumps(pub_snap, ensure_ascii=False)
    if len(payload_str.encode("utf-8")) > MAX_PUBLIC_CATALOG_BYTES:
        return {"ok": False, "error": "Public catalog exceeds Firestore 900KB limit"}

    admin_uids = _normalize_admin_uids(settings.get("adminUids") or [], uid)
    try:
        id_token = exchange_refresh_token(api_key, refresh_token)
        fields = {
            "payloadJson": {"stringValue": payload_str},
            "version": {"integerValue": str(int(pub_snap.get("version") or 1))},
            "updatedAt": {"stringValue": str(pub_snap.get("updatedAt") or utc_now_iso())[:40]},
        }
        firestore_patch_doc(project_id, PUBLIC_CATALOG_DOC_PATH, id_token, fields)
        # Keep isolated admin config updated separately in config/admins
        sync_admin_config_doc(db, id_token=id_token)
        return {
            "ok": True,
            "version": int(pub_snap.get("version") or 1),
            "courseCount": len(pub_snap["courses"]),
            "adminUids": admin_uids,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:200]}


def push_claim_policy(db: dict, id_token: str = "") -> dict:
    """Publishes `config/claim_policy` ({ requireClaimCode, updatedAt }) for Firestore Rules."""
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (project_id and uid):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
    tok = str(id_token or "").strip()
    if not tok:
        if not (api_key and refresh_token):
            return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}
        tok = exchange_refresh_token(api_key, refresh_token)
    req_flag = bool(((db or {}).get("settings") or {}).get("requireClaimCode"))
    try:
        firestore_patch_doc(
            project_id,
            CLAIM_POLICY_DOC_PATH,
            tok,
            {
                "requireClaimCode": {"booleanValue": req_flag},
                "updatedAt": {"stringValue": utc_now_iso()[:40]},
            },
        )
        return {"ok": True, "requireClaimCode": req_flag}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:200]}


def ensure_student_claim_codes(db: dict, student_ids) -> dict:
    """Ensures every normalized student ID has a persistent high-entropy claim code in db['studentClaimCodes']."""
    store = db.setdefault("studentClaimCodes", {})
    if not isinstance(store, dict):
        store = {}
        db["studentClaimCodes"] = store
    created = 0
    for rid in (student_ids or []):
        sid = grades_engine.normalize_university_id(rid)
        if not sid or not STUDENT_ID_DOC_RE.match(sid):
            continue
        cur = str(store.get(sid) or "").strip().upper()
        if not cur or len(cur) < 6:
            store[sid] = grades_engine.generate_claim_code(8)
            created += 1
    return {"codes": store, "created": created}


def push_student_claim_secrets(db: dict, target_student_ids=None, id_token: str = "") -> dict:
    """Publishes admin-only claim codes to `student_claim_secrets/{studentId}` preserving any existing claim."""
    api_key, project_id, uid, refresh_token = _extract_admin_firebase_creds(db)
    if not (project_id and uid):
        return {"ok": False, "skipped": True, "pushedCount": 0}
    tok = str(id_token or "").strip()
    if not tok:
        if not (api_key and refresh_token):
            return {"ok": False, "skipped": True, "pushedCount": 0}
        tok = exchange_refresh_token(api_key, refresh_token)
    codes_map = (db or {}).get("studentClaimCodes") or {}
    if target_student_ids is not None:
        sids = [grades_engine.normalize_university_id(x) for x in target_student_ids]
    else:
        sids = list(codes_map.keys())
    valid = []
    seen = set()
    now_s = utc_now_iso()[:40]
    for sid in sids:
        if not sid or sid in seen or not STUDENT_ID_DOC_RE.match(sid):
            continue
        code = str(codes_map.get(sid) or "").strip().upper()
        if not code:
            continue
        seen.add(sid)
        valid.append((sid, code))
    if not valid:
        return {"ok": True, "pushedCount": 0}
    mask = ["universityId", "claimCode", "updatedAt"]
    doc_prefix = f"projects/{project_id.strip()}/databases/(default)/documents/{STUDENT_CLAIM_SECRETS_COLLECTION}/"
    pushed = 0
    for i in range(0, len(valid), GRADE_COMMIT_BATCH_SIZE):
        chunk = valid[i : i + GRADE_COMMIT_BATCH_SIZE]
        writes = [
            {
                "update": {
                    "name": f"{doc_prefix}{sid}",
                    "fields": {
                        "universityId": {"stringValue": sid},
                        "claimCode": {"stringValue": code},
                        "updatedAt": {"stringValue": now_s},
                    },
                },
                "updateMask": {"fieldPaths": mask},
            }
            for sid, code in chunk
        ]
        try:
            firestore_commit_writes(project_id, tok, writes)
            pushed += len(chunk)
        except Exception:
            break
    return {"ok": pushed == len(valid), "pushedCount": pushed}


def build_per_student_grade_payloads(db: dict, target_student_ids=None) -> dict:
    """
    Builds strictly isolated per-student grade payloads keyed by normalized University ID.
    NEVER includes any other student's ID, name, score, or raw sheet data.
    """
    grade_sheets = (db or {}).get("gradeSheets") or []
    combined_courses = []
    seen_cids = set()
    seen_cat_ids = set()
    seen_names = set()

    def _add_course(c: dict) -> None:
        if not isinstance(c, dict):
            return
        cid = str(c.get("id") or "").strip()
        cat_id = str(c.get("catalogCourseId") or "").strip()
        cname = grades_engine.normalize_course_key(c.get("name") or "")
        if (
            (cid and (cid in seen_cids or cid in seen_cat_ids))
            or (cat_id and (cat_id in seen_cids or cat_id in seen_cat_ids))
            or (cname and cname in seen_names)
        ):
            return
        if not (cid or cname):
            return
        combined_courses.append(c)
        if cid:
            seen_cids.add(cid)
        if cat_id:
            seen_cat_ids.add(cat_id)
        if cname:
            seen_names.add(cname)

    for c in ((db or {}).get("courses") or []):
        _add_course(c)
    for c in (((db or {}).get("catalog") or {}).get("courses") or []):
        if isinstance(c, dict) and not c.get("published", True):
            continue
        _add_course(c)
    courses = combined_courses
    if target_student_ids is not None:
        raw_ids = target_student_ids
    else:
        raw_ids = []
        for sh in grade_sheets:
            if isinstance(sh, dict) and isinstance(sh.get("records"), dict):
                raw_ids.extend(sh["records"].keys())
    clean_ids = []
    seen = set()
    for rid in raw_ids:
        sid = grades_engine.normalize_university_id(rid)
        if not sid or sid in seen or not STUDENT_ID_DOC_RE.match(sid):
            continue
        seen.add(sid)
        clean_ids.append(sid)
        if len(clean_ids) >= MAX_GRADE_PUSH_STUDENTS:
            break

    overrides = ((db or {}).get("settings") or {}).get("courseGradeConfigs")
    if not isinstance(overrides, dict):
        overrides = {}
    assess_cats = ((db or {}).get("settings") or {}).get("assessmentCategories")
    if not isinstance(assess_cats, dict):
        assess_cats = {}
    lb = grading_leaderboard_engine.compute_leaderboard_from_masar_sheets(
        grade_sheets, courses=courses, user_overrides=overrides, assessment_categories=assess_cats
    )
    shared_meta = {}
    student_metrics_map = {}
    for cres in (lb.get("courses") or []):
        cid = cres["canonicalCourseId"]
        shared_meta[cid] = {
            "config": cres["config"],
            "stats": cres["stats"],
        }
        smap = {}
        for rec in (cres.get("records") or []):
            nid = grading_leaderboard_engine.normalize_student_id(rec.get("_realId") or rec.get("studentId") or "")
            if not nid:
                continue
            smap[nid] = {
                "rawScore": rec.get("rawScore"),
                "effectiveScore": rec.get("effectiveScore"),
                "effectiveMax": rec.get("effectiveMax"),
                "overflowBonus": rec.get("overflowBonus"),
                "finalScore": rec.get("finalScore"),
                "officialFinalScore": rec.get("officialFinalScore"),
                "totalOfficialCourseScore": rec.get("totalOfficialCourseScore"),
                "totalOfficialCourseMax": rec.get("totalOfficialCourseMax"),
                "courseRank": rec.get("courseRank"),
                "courseCohortSize": rec.get("courseCohortSize"),
                "coursePercentile": rec.get("coursePercentile"),
                "deltaFromEffectiveAvg": rec.get("deltaFromEffectiveAvg"),
                "warnings": list(rec.get("warnings") or [])[:10],
            }
        student_metrics_map[cid] = smap

    clean_overrides = {}
    for k, v in list(overrides.items())[:50]:
        ck = re.sub(r"[^a-z0-9_-]+", "-", str(k or "").lower()).strip("-")[:80]
        if not ck or not isinstance(v, dict):
            continue
        try:
            cw = float(v.get("officialCourseworkMax"))
            fn = float(v.get("officialFinalMax"))
        except (TypeError, ValueError):
            continue
        if cw > 0 and cw <= 1000 and fn >= 0 and fn <= 1000:
            clean_overrides[ck] = {
                "officialCourseworkMax": grading_leaderboard_engine.round2(cw),
                "officialFinalMax": grading_leaderboard_engine.round2(fn),
            }

    out = {}
    for sid in clean_ids:
        res = grades_engine.build_student_personal_grades(
            grade_sheets, {"fullName": "", "universityId": sid}, courses
        )
        sid_courses = res.get("courses") or []
        for card in sid_courses:
            card["canonicalCourseId"] = grading_leaderboard_engine.resolve_canonical_course_id(
                card.get("courseName"), card.get("courseCode"), card.get("courseId")
            )
        norm_sid = grading_leaderboard_engine.normalize_student_id(sid)
        personal_analytics = {}
        for cid, meta in shared_meta.items():
            personal_analytics[cid] = {
                "config": meta["config"],
                "stats": meta["stats"],
                "student": student_metrics_map.get(cid, {}).get(norm_sid),
            }
        out[sid] = {
            "ok": True,
            "needsOnboarding": False,
            "courses": sid_courses,
            "summary": res.get("summary") or {
                "totalEarned": 0, "totalGradedMax": 0, "percentage": 0, "assessmentCount": 0, "courseCount": 0
            },
            "courseGradeConfigs": clean_overrides,
            "assessmentCategories": {str(k)[:80]: v for k, v in list(assess_cats.items())[:500] if v in ("coursework", "final")},
            "courseAnalytics": personal_analytics,
            "overallRankSummary": grading_leaderboard_engine.build_student_overall_rank_summary(lb, norm_sid),
            "syncedAt": str(res.get("syncedAt") or utc_now_iso())[:40],
        }
    return out


def firestore_commit_writes(project_id: str, id_token: str, writes: list) -> dict:
    """Commits a batch of Firestore document writes atomically via documents:commit."""
    url = f"{FIRESTORE_BASE}/projects/{urllib.parse.quote(project_id.strip())}/databases/(default)/documents:commit"
    body = json.dumps({"writes": writes}, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {id_token}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Firestore COMMIT {e.code}: {detail}")


def _collect_combined_courses_for_grades(db: dict) -> list:
    combined_courses = []
    seen_cids = set()
    seen_cat_ids = set()
    seen_names = set()

    def _add_course(c: dict) -> None:
        if not isinstance(c, dict):
            return
        cid = str(c.get("id") or "").strip()
        cat_id = str(c.get("catalogCourseId") or "").strip()
        cname = grades_engine.normalize_course_key(c.get("name") or "")
        if (
            (cid and (cid in seen_cids or cid in seen_cat_ids))
            or (cat_id and (cat_id in seen_cids or cat_id in seen_cat_ids))
            or (cname and cname in seen_names)
        ):
            return
        if not (cid or cname):
            return
        combined_courses.append(c)
        if cid:
            seen_cids.add(cid)
        if cat_id:
            seen_cat_ids.add(cat_id)
        if cname:
            seen_names.add(cname)

    for c in ((db or {}).get("courses") or []):
        _add_course(c)
    for c in (((db or {}).get("catalog") or {}).get("courses") or []):
        if isinstance(c, dict) and not c.get("published", True):
            continue
        _add_course(c)
    return combined_courses


def build_public_leaderboard_payload(db: dict) -> dict:
    """Builds scrubbed compact leaderboard payload suitable for `public/leaderboard`."""
    settings = (db or {}).get("settings") or {}
    overrides = settings.get("courseGradeConfigs") if isinstance(settings.get("courseGradeConfigs"), dict) else {}
    anon_ids = settings.get("anonymousStudentIds") if isinstance(settings.get("anonymousStudentIds"), list) else []
    assess_cats = settings.get("assessmentCategories") if isinstance(settings.get("assessmentCategories"), dict) else {}
    payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
        (db or {}).get("gradeSheets") or [],
        courses=_collect_combined_courses_for_grades(db),
        user_overrides=overrides,
        anonymous_ids=anon_ids,
        assessment_categories=assess_cats,
    )
    payload["generatedAt"] = utc_now_iso()[:40]
    if bool(settings.get("leaderboardPeersHidden")):
        payload = grading_leaderboard_engine.strip_peers_from_leaderboard_payload(payload)
    else:
        payload["peersHidden"] = False
    return payload


def push_public_leaderboard_to_cloud(db: dict, id_token: str = "") -> dict:
    """Publishes the scrubbed compact leaderboard payload to Firestore `public/leaderboard`."""
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and refresh_token):
        return {"ok": False, "skipped": True, "error": "Cloud sync not signed in"}

    payload = build_public_leaderboard_payload(db)
    p_str = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    raw_bytes = len(p_str.encode("utf-8"))
    if raw_bytes > MAX_PUBLIC_LEADERBOARD_BYTES:
        return {"ok": False, "error": f"Leaderboard payload too large ({raw_bytes} bytes > {MAX_PUBLIC_LEADERBOARD_BYTES})"}

    try:
        tok = id_token or exchange_refresh_token(api_key, refresh_token)
        fields = {
            "payloadJson": {"stringValue": p_str},
            "version": {"integerValue": str(int(payload.get("v") or 1))},
            "updatedAt": {"stringValue": payload["generatedAt"]},
        }
        try:
            firestore_patch_doc(project_id, PUBLIC_LEADERBOARD_DOC_PATH, tok, fields)
        except Exception as exc:
            msg = str(exc)
            if "401" in msg or "UNAUTHENTICATED" in msg.upper():
                tok = exchange_refresh_token(api_key, refresh_token, force=True)
                firestore_patch_doc(project_id, PUBLIC_LEADERBOARD_DOC_PATH, tok, fields)
            else:
                raise
        return {"ok": True, "bytes": raw_bytes, "updatedAt": payload["generatedAt"]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:200]}


def push_student_grades_to_cloud(db: dict, target_student_ids=None, include_leaderboard: bool = False) -> dict:
    """
    Publishes isolated per-student grade documents to student_grades/{studentId}.
    Uses updateMask so any student-claimed `claimedUid` binding is preserved.
    Batches >5 students via Firestore :commit chunks for fast full-cohort uploads.
    """
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "skipped": True, "pushedCount": 0, "failedCount": 0, "totalCount": 0, "error": "Cloud sync not signed in"}

    payloads = build_per_student_grade_payloads(db, target_student_ids)
    if not payloads:
        return {"ok": True, "pushedCount": 0, "failedCount": 0, "totalCount": 0, "error": ""}

    try:
        id_token = exchange_refresh_token(api_key, refresh_token)
    except Exception as exc:
        return {"ok": False, "pushedCount": 0, "failedCount": len(payloads), "totalCount": len(payloads), "error": str(exc)[:200]}

    pushed = 0
    failed = 0
    last_err = ""
    now_iso = utc_now_iso()[:40]
    mask = ["universityId", "ownerUid", "payloadJson", "syncedAt"]

    valid_items = []
    for sid, payload in payloads.items():
        p_str = json.dumps(payload, ensure_ascii=False)
        if len(p_str.encode("utf-8")) > MAX_STUDENT_GRADES_BYTES:
            failed += 1
            last_err = f"Payload too large for {sid}"
            continue
        fields = {
            "universityId": {"stringValue": sid},
            "ownerUid": {"stringValue": uid},
            "payloadJson": {"stringValue": p_str},
            "syncedAt": {"stringValue": str(payload.get("syncedAt") or now_iso)[:40]},
        }
        valid_items.append((sid, fields))

    def _patch_one(sid_val: str, flds: dict, tok: str) -> None:
        firestore_patch_doc(
            project_id,
            f"{STUDENT_GRADES_COLLECTION}/{sid_val}",
            tok,
            flds,
            update_mask=mask,
        )

    if len(valid_items) <= 5:
        for sid, fields in valid_items:
            try:
                _patch_one(sid, fields, id_token)
                pushed += 1
            except Exception as exc:
                failed += 1
                last_err = str(exc)[:200]
    else:
        doc_prefix = f"projects/{project_id.strip()}/databases/(default)/documents/{STUDENT_GRADES_COLLECTION}/"
        for i in range(0, len(valid_items), GRADE_COMMIT_BATCH_SIZE):
            chunk = valid_items[i : i + GRADE_COMMIT_BATCH_SIZE]
            writes = [
                {
                    "update": {"name": f"{doc_prefix}{sid}", "fields": fields},
                    "updateMask": {"fieldPaths": mask},
                }
                for sid, fields in chunk
            ]
            try:
                try:
                    firestore_commit_writes(project_id, id_token, writes)
                except Exception as exc:
                    msg = str(exc)
                    if "401" in msg or "UNAUTHENTICATED" in msg.upper():
                        id_token = exchange_refresh_token(api_key, refresh_token, force=True)
                        firestore_commit_writes(project_id, id_token, writes)
                    else:
                        raise
                pushed += len(chunk)
            except Exception as batch_exc:
                last_err = str(batch_exc)[:200]
                for sid, fields in chunk:
                    try:
                        _patch_one(sid, fields, id_token)
                        pushed += 1
                    except Exception as one_exc:
                        failed += 1
                        last_err = str(one_exc)[:200]

    # Ensure per-student claim codes exist locally; push secrets + policy when requireClaimCode is enabled
    if isinstance(db, dict):
        ensure_student_claim_codes(db, payloads.keys())
        if bool(((db.get("settings") or {}).get("requireClaimCode"))):
            push_student_claim_secrets(db, list(payloads.keys()), id_token=id_token)
            push_claim_policy(db, id_token=id_token)

    lb_pushed = False
    if include_leaderboard and pushed > 0:
        try:
            lb_res = push_public_leaderboard_to_cloud(db, id_token=id_token)
            lb_pushed = bool(lb_res.get("ok"))
        except Exception:
            lb_pushed = False

    return {
        "ok": failed == 0,
        "pushedCount": pushed,
        "failedCount": failed,
        "totalCount": len(payloads),
        "leaderboardPushed": lb_pushed,
        "error": last_err,
    }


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

    def _with_401_retry(fn):
        nonlocal id_token
        try:
            return fn(id_token)
        except Exception as e:
            if "401" in str(e) or "UNAUTHENTICATED" in str(e):
                id_token = exchange_refresh_token(api_key, refresh_token, force=True)
                return fn(id_token)
            raise

    # 1. Pull cloud state
    remote_doc = _with_401_retry(lambda tok: firestore_get_doc(project_id, doc_path, tok))
    remote_update_time = str((remote_doc or {}).get("updateTime") or "")
    cloud_snap = None
    if remote_doc and isinstance(remote_doc.get("fields"), dict):
        pj = ((remote_doc["fields"].get("payloadJson") or {}).get("stringValue")) or ""
        if pj:
            try:
                cloud_snap = json.loads(pj)
            except Exception as exc:
                return {"ok": False, "error": f"بيانات السحابة تالفة ({str(exc)[:120]}) — تم إلغاء الكتابة لحماية النسخة السحابية."}

    # 2. Merge cloud & local
    if cloud_snap is None:
        merged_db = db
        pulled = 0
        need_push = True
    else:
        merged_db, pulled, need_push = merge_cloud_into_local(db, cloud_snap)

    # 3. Push merged snapshot with optimistic concurrency precondition if local had newer items or cloud was empty
    pushed = False
    now_iso = utc_now_iso()
    if need_push:
        snap = build_cloud_snapshot(merged_db)
        snap["updatedAt"] = now_iso
        fields = {
            "payloadJson": {"stringValue": json.dumps(snap, ensure_ascii=False)},
            "updatedAt": {"stringValue": now_iso},
            "deviceName": {"stringValue": "Masar Desktop (PC)"},
        }
        try:
            _with_401_retry(lambda tok: firestore_patch_doc(project_id, doc_path, tok, fields, update_time=remote_update_time))
        except Exception as pe:
            if "412" in str(pe) or "FAILED_PRECONDITION" in str(pe):
                remote_doc2 = _with_401_retry(lambda tok: firestore_get_doc(project_id, doc_path, tok))
                remote_update_time2 = str((remote_doc2 or {}).get("updateTime") or "")
                pj2 = (((remote_doc2 or {}).get("fields") or {}).get("payloadJson") or {}).get("stringValue") or ""
                if pj2:
                    try:
                        cloud_snap2 = json.loads(pj2)
                    except json.JSONDecodeError as je:
                        return {"ok": False, "error": f"Remote conflict snapshot JSON corrupted; aborting retry: {je}"}
                    merged_db, pulled2, _ = merge_cloud_into_local(merged_db, cloud_snap2)
                    pulled += pulled2
                snap2 = build_cloud_snapshot(merged_db)
                snap2["updatedAt"] = now_iso
                fields2 = {
                    "payloadJson": {"stringValue": json.dumps(snap2, ensure_ascii=False)},
                    "updatedAt": {"stringValue": now_iso},
                    "deviceName": {"stringValue": "Masar Desktop (PC)"},
                }
                _with_401_retry(lambda tok: firestore_patch_doc(project_id, doc_path, tok, fields2, update_time=remote_update_time2))
            else:
                raise
        pushed = True

    # 4. Sync Shared Public Catalog (read for all signed-in students; write only if owner)
    try:
        pub_cat, pub_owner = pull_public_catalog(project_id, id_token)
        if pub_cat and pub_cat.get("courses"):
            merged_cat, cat_pulled = merge_public_catalog_into_local(merged_db.get("catalog"), pub_cat)
            if cat_pulled:
                merged_db["catalog"] = merged_cat
                pulled += 1
        local_pub = build_public_catalog_snapshot(merged_db)
        if local_pub.get("courses") and (not pub_owner or pub_owner == uid):
            pub_ver = int((pub_cat or {}).get("version") or 0)
            pub_ts = parse_iso_ts((pub_cat or {}).get("updatedAt") or "")
            loc_ver = int(local_pub.get("version") or 1)
            loc_ts = parse_iso_ts(local_pub.get("updatedAt") or "")
            if (pub_cat is None) or (loc_ver > pub_ver) or (loc_ver == pub_ver and loc_ts > pub_ts + 0.5):
                p_str = json.dumps(local_pub, ensure_ascii=False)
                if len(p_str.encode("utf-8")) <= MAX_PUBLIC_CATALOG_BYTES:
                    pub_fields = {
                        "payloadJson": {"stringValue": p_str},
                        "version": {"integerValue": str(loc_ver)},
                        "updatedAt": {"stringValue": str(local_pub.get("updatedAt") or now_iso)[:40]},
                    }
                    firestore_patch_doc(project_id, PUBLIC_CATALOG_DOC_PATH, id_token, pub_fields)
                    sync_admin_config_doc(merged_db, id_token=id_token)
    except Exception:
        pass

    # 5. Mirror small PC-uploaded attachments to Firestore subcollection for Mobile access
    files_uploaded = sync_small_local_files(project_id, uid, id_token, merged_db, files_dir)

    # 6. Best-effort lightweight presence heartbeat for the Desktop admin account
    try:
        push_desktop_presence(merged_db, id_token=id_token)
    except Exception:
        pass

    with SYNC_STATE_LOCK:
        rotated = _CACHED_ID_TOKEN.get("rotatedRefreshToken", "")
        _CACHED_ID_TOKEN["rotatedRefreshToken"] = ""

    return {
        "ok": True,
        "mergedDb": merged_db,
        "pulled": pulled,
        "pushed": pushed,
        "filesUploaded": files_uploaded,
        "rotatedRefreshToken": rotated,
        "syncedAt": now_iso,
        "error": "",
    }


def clear_cached_id_token() -> None:
    """Clears the cached short-lived Firebase ID token (used on disconnect/account switch)."""
    with SYNC_STATE_LOCK:
        _CACHED_ID_TOKEN["token"] = ""
        _CACHED_ID_TOKEN["expiresAt"] = 0.0
        _CACHED_ID_TOKEN["refreshToken"] = ""
        _CACHED_ID_TOKEN["rotatedRefreshToken"] = ""


def push_private_cloud_manifest(db: dict, manifest: dict) -> dict:
    """
    Stores the recoverable private cloud file manifest strictly under
    `users/{uid}/masar/drive_manifest` (NEVER in `public/catalog`).
    """
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "skipped": True, "error": "سجّل الدخول بحساب Google أولاً لحفظ بيان السحابة الخاص."}
    if not isinstance(manifest, dict):
        return {"ok": False, "error": "بيان السحابة غير صالح."}
    payload_str = json.dumps(manifest, ensure_ascii=False)
    if len(payload_str.encode("utf-8")) > MAX_PRIVATE_MANIFEST_BYTES:
        return {"ok": False, "error": "حجم بيان السحابة تجاوز الحد الآمن (850 KB)."}
    try:
        id_token = exchange_refresh_token(api_key, refresh_token, force=False)
        doc_path = f"users/{urllib.parse.quote(uid, safe='')}/{PRIVATE_CLOUD_MANIFEST_SUBPATH}"
        fields = {
            "payloadJson": {"stringValue": payload_str},
            "manifestVersion": {"integerValue": str(int(manifest.get("manifestVersion") or 1))},
            "updatedAt": {"stringValue": str(manifest.get("updatedAt") or utc_now_iso())[:40]},
            "fileCount": {"integerValue": str(len(manifest.get("files") or []))},
        }
        firestore_patch_doc(project_id, doc_path, id_token, fields)
        return {"ok": True, "fileCount": len(manifest.get("files") or []), "updatedAt": manifest.get("updatedAt") or ""}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:220]}


def pull_private_cloud_manifest(db: dict) -> dict:
    """Retrieves the user's private recoverable cloud manifest from `users/{uid}/masar/drive_manifest`."""
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("firebaseConfig") or {}
    api_key = str(cfg.get("apiKey") or "").strip()
    project_id = str(cfg.get("projectId") or "").strip()
    uid = str(settings.get("firebaseUid") or "").strip()
    refresh_token = str(settings.get("firebaseRefreshToken") or "").strip()
    if not (api_key and project_id and uid and refresh_token):
        return {"ok": False, "error": "سجّل الدخول بحساب Google أولاً لاستعادة الكتالوج السحابي."}
    try:
        id_token = exchange_refresh_token(api_key, refresh_token, force=False)
        doc_path = f"users/{urllib.parse.quote(uid, safe='')}/{PRIVATE_CLOUD_MANIFEST_SUBPATH}"
        doc = firestore_get_doc(project_id, doc_path, id_token)
        if not doc or not isinstance(doc.get("fields"), dict):
            return {"ok": False, "notFound": True, "error": "لا يوجد بيان كتالوج سحابي محفوظ لهذا الحساب بعد."}
        raw_json = str(((doc["fields"].get("payloadJson") or {}).get("stringValue")) or "")
        if not raw_json.strip():
            return {"ok": False, "notFound": True, "error": "بيان الكتالوج السحابي فارغ."}
        manifest = json.loads(raw_json)
        return {"ok": True, "manifest": manifest}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:220]}
