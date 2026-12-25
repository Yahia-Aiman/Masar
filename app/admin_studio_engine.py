#!/usr/bin/env python3
"""
Masar Admin Studio Engine (stdlib-only)
Provides draft-first administration layered non-destructively over Masar's
existing JSON database (`db["catalog"]` and `db["gradeSheets"]`):
- Separate editable `draft` and published `live` snapshots per record
- Optimistic concurrency checks via monotonically increasing `revision`
- Persistent scheduled publishing executed by a background daemon worker
- Version history & selective rollback (restores affected records only)
- Soft-delete trash with dependency guards & restore tombstones
- Spreadsheet-style TSV paste with Arabic-Indic digit normalization & leading zeros
- Student-safe preview projection (zero private notes, seats, or grade sheets)
- Account-scoped autosave buffer for incomplete drawer edits
"""

import copy
import datetime
import json
import re
import secrets
from urllib.parse import urlparse

VALID_KINDS = frozenset(("courses", "content", "dates", "files", "grades"))
VALID_STATUSES = frozenset(("draft", "published"))
FORBIDDEN_KEYS = frozenset(("__proto__", "constructor", "prototype"))
PRIVATE_STUDENT_FIELDS = frozenset((
    "seatNumber", "studyNotes", "completed", "myGradesCache",
    "studentProfile", "firebaseRefreshToken", "syncToken",
    "geminiApiKey", "telegramBotToken", "adminPasscodeHash",
    "records", "rawUpload", "students",
))

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIME_HM_RE = re.compile(r"^(?:[01]\d|2[0-3]):[0-5]\d$")
SAFE_LOCAL_FILE_RE = re.compile(r"^/api/files/f_[a-f0-9]{12,24}$")
ARABIC_DIGITS_TRANS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")

DEFAULT_COLORS = (
    "#baa0ff", "#6edcc3", "#91b9fa", "#f6bb80", "#e799cb", "#75d4ed", "#a6abd9",
)

ALLOWED_DRAFT_FIELDS = {
    "courses": ("title", "code", "color", "instructor", "scheduleSummary", "notes", "mine"),
    "content": ("title", "type", "url", "instructor", "notes", "folder"),
    "dates": ("title", "type", "date", "endDate", "time", "location", "notes"),
    "files": ("title", "type", "url", "source", "sizeBytes", "notes", "folder"),
    "grades": ("title", "assessmentName", "maxScore", "notes"),
}

MAX_ACTIVITY_LOG = 250
MAX_VERSIONS = 80
MAX_SCHEDULES = 100
MAX_STUDIO_ITEMS = 2000
MAX_BATCH_IDS = 200
MAX_PASTE_BYTES = 262144
MAX_AUTOSAVE_SCOPES = 200
MAX_AUTOSAVE_BYTES = 32768


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_iso_utc(raw: str):
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.astimezone(datetime.timezone.utc)
    except Exception:
        return None


def _safe_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def _clean_str(val, max_len: int = 240) -> str:
    s = str(val if val is not None else "").replace("\x00", "").strip()
    s = re.sub(r"\s+", " ", s)
    return s[:max_len]


def _clean_multiline(val, max_len: int = 1500) -> str:
    s = str(val if val is not None else "").replace("\x00", "").replace("\r\n", "\n").strip()
    return s[:max_len]


def _safe_url(raw) -> str:
    u = str(raw or "").strip()
    if not u:
        return ""
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in u) or "\\" in u:
        return ""
    if SAFE_LOCAL_FILE_RE.match(u):
        return u
    try:
        p = urlparse(u)
        if p.scheme in ("http", "https") and p.netloc and p.hostname and not p.username and not p.password:
            return u[:1200]
    except Exception:
        pass
    return ""


def _safe_color(raw, idx: int = 0) -> str:
    c = str(raw or "").strip()
    return c if HEX_COLOR_RE.match(c) else DEFAULT_COLORS[idx % len(DEFAULT_COLORS)]


def _sanitize_field_map(kind: str, raw: dict) -> dict:
    """Keeps ONLY allowlisted safe shared fields; strips private student keys."""
    allowed = ALLOWED_DRAFT_FIELDS.get(kind, ())
    out = {}
    if not isinstance(raw, dict):
        return out
    for k in allowed:
        if k in FORBIDDEN_KEYS or k in PRIVATE_STUDENT_FIELDS:
            continue
        if k not in raw:
            continue
        v = raw[k]
        if k == "mine":
            out[k] = bool(v)
        elif k == "color":
            out[k] = _safe_color(v)
        elif k == "url":
            out[k] = _safe_url(v)
        elif k == "notes":
            out[k] = _clean_multiline(v, 1500)
        elif k == "date" or k == "endDate":
            ds = str(v or "").strip().translate(ARABIC_DIGITS_TRANS)[:10]
            out[k] = ds if (not ds or ISO_DATE_RE.match(ds)) else ""
        elif k == "time":
            ts = str(v or "").strip().translate(ARABIC_DIGITS_TRANS)[:5]
            out[k] = ts if (not ts or TIME_HM_RE.match(ts)) else ""
        elif k == "sizeBytes":
            try:
                out[k] = max(0, int(v or 0))
            except (TypeError, ValueError):
                out[k] = 0
        elif k == "maxScore":
            try:
                n = round(float(v), 2)
                out[k] = n if 0 < n <= 1000 else 10.0
            except (TypeError, ValueError):
                out[k] = 10.0
        else:
            out[k] = _clean_str(v, 240)
    return out


def default_studio_state() -> dict:
    return {
        "items": [],
        "versions": [],
        "schedules": [],
        "activityLog": [],
        "autosave": {},
        "updatedAt": "",
    }


def normalize_studio_state(raw) -> dict:
    """Safely preserves & sanitizes DB['studio'] across restarts and admin restores."""
    base = default_studio_state()
    if not isinstance(raw, dict):
        return base
    clean_items = []
    seen = set()
    for it in (raw.get("items") or [])[:MAX_STUDIO_ITEMS]:
        if not isinstance(it, dict):
            continue
        iid = _clean_str(it.get("id") or "", 80)
        kind = str(it.get("kind") or "").strip().lower()
        if not iid or iid in seen or kind not in VALID_KINDS:
            continue
        seen.add(iid)
        draft = _sanitize_field_map(kind, it.get("draft") if isinstance(it.get("draft"), dict) else {})
        title = _clean_str(draft.get("title") or it.get("title") or "", 240)
        if not title:
            continue
        draft["title"] = title
        live = _sanitize_field_map(kind, it.get("live")) if isinstance(it.get("live"), dict) else None
        if isinstance(live, dict) and not live.get("title"):
            live["title"] = title
        try:
            rev = max(1, int(it.get("revision") or 1))
        except (TypeError, ValueError):
            rev = 1
        rec = {
            "id": iid,
            "kind": kind,
            "title": title,
            "courseId": iid if kind == "courses" else _clean_str(it.get("courseId") or "", 80),
            "status": "published" if (it.get("status") == "published" and live is not None) else "draft",
            "revision": rev,
            "pinned": bool(it.get("pinned", False)),
            "trash": bool(it.get("trash", False)),
            "deletedAt": _clean_str(it.get("deletedAt") or "", 64),
            "updatedAt": _clean_str(it.get("updatedAt") or "", 64),
            "draft": draft,
            "live": live,
            "sourceRef": _clean_str(it.get("sourceRef") or "", 80),
        }
        if kind == "files" and it.get("parentLectureId"):
            rec["parentLectureId"] = _clean_str(it.get("parentLectureId") or "", 80)
        clean_items.append(rec)
    base["items"] = clean_items
    if isinstance(raw.get("versions"), list):
        base["versions"] = [
            v for v in raw["versions"][:MAX_VERSIONS]
            if isinstance(v, dict) and v.get("id")
        ]
    if isinstance(raw.get("schedules"), list):
        pending_s = [s for s in raw["schedules"] if isinstance(s, dict) and s.get("id") and s.get("status") == "pending"]
        other_s = [s for s in raw["schedules"] if isinstance(s, dict) and s.get("id") and s.get("status") != "pending"]
        base["schedules"] = (pending_s + other_s)[:max(MAX_SCHEDULES, len(pending_s))]
    if isinstance(raw.get("activityLog"), list):
        base["activityLog"] = [
            e for e in raw["activityLog"][:MAX_ACTIVITY_LOG]
            if isinstance(e, dict) and e.get("id")
        ]
    if isinstance(raw.get("autosave"), dict):
        clean_auto = {}
        for sk, sv in list(raw["autosave"].items())[:MAX_AUTOSAVE_SCOPES]:
            c_scope = re.sub(r"[^A-Za-z0-9_:\-]", "", str(sk or ""))[:64]
            if not c_scope or not isinstance(sv, dict) or not isinstance(sv.get("data"), dict):
                continue
            s_data = {
                k: v for k, v in sv["data"].items()
                if k not in FORBIDDEN_KEYS and k not in PRIVATE_STUDENT_FIELDS
                and isinstance(v, (str, int, float, bool))
            }
            clean_auto[c_scope] = {"data": s_data, "savedAt": _clean_str(sv.get("savedAt") or "", 64)}
        base["autosave"] = clean_auto
    base["updatedAt"] = _clean_str(raw.get("updatedAt") or "", 64)
    return base


def _append_log(studio: dict, actor: str, action: str, summary: str, refs=None) -> None:
    log = studio.setdefault("activityLog", [])
    entry = {
        "id": _safe_id("log"),
        "actor": _clean_str(actor or "admin", 64),
        "action": _clean_str(action, 48),
        "summary": _clean_str(summary, 280),
        "refs": [str(r)[:80] for r in (refs or [])[:20]],
        "at": _iso_now(),
    }
    log.insert(0, entry)
    if len(log) > MAX_ACTIVITY_LOG:
        del log[MAX_ACTIVITY_LOG:]


def _hydrate_from_catalog(db: dict, studio: dict) -> bool:
    """Non-destructively seeds missing studio items from existing catalog & grade sheets."""
    changed = False
    existing_ids = {str(it.get("id") or "") for it in studio["items"] if isinstance(it, dict)}
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    now = _iso_now()

    for idx, c in enumerate(cat.get("courses") or []):
        if not isinstance(c, dict):
            continue
        cid = str(c.get("id") or "").strip()
        if not cid:
            continue
        if cid not in existing_ids:
            is_pub = bool(c.get("published", True))
            fields = _sanitize_field_map("courses", {
                "title": c.get("name") or c.get("title") or "مادة",
                "code": c.get("code") or "",
                "color": c.get("color") or DEFAULT_COLORS[idx % len(DEFAULT_COLORS)],
                "instructor": c.get("instructor") or "",
                "scheduleSummary": c.get("scheduleSummary") or "",
                "notes": c.get("notes") or "",
                "mine": True,
            })
            studio["items"].append({
                "id": cid,
                "kind": "courses",
                "title": fields.get("title", "مادة"),
                "courseId": cid,
                "status": "published" if is_pub else "draft",
                "revision": 1,
                "pinned": bool(c.get("pinned", False)),
                "trash": False,
                "deletedAt": "",
                "updatedAt": str(c.get("updatedAt") or now),
                "draft": copy.deepcopy(fields),
                "live": copy.deepcopy(fields) if is_pub else None,
                "sourceRef": cid,
            })
            existing_ids.add(cid)
            changed = True

        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict):
                continue
            lid = str(lec.get("id") or "").strip()
            if not lid or lid in existing_ids:
                continue
            l_pub = bool(lec.get("published", True))
            files = lec.get("files") if isinstance(lec.get("files"), list) else []
            first_url = ""
            if files and isinstance(files[0], dict):
                first_url = str(files[0].get("url") or "")
            fields = _sanitize_field_map("content", {
                "title": lec.get("title") or "محاضرة",
                "type": lec.get("type") or "محاضرة",
                "url": first_url,
                "instructor": lec.get("instructor") or "",
                "notes": lec.get("notes") or "",
                "folder": lec.get("folder") or "General",
            })
            studio["items"].append({
                "id": lid,
                "kind": "content",
                "title": fields.get("title", "محاضرة"),
                "courseId": cid,
                "status": "published" if l_pub else "draft",
                "revision": 1,
                "pinned": bool(lec.get("pinned", False)),
                "trash": False,
                "deletedAt": "",
                "updatedAt": str(lec.get("updatedAt") or now),
                "draft": copy.deepcopy(fields),
                "live": copy.deepcopy(fields) if l_pub else None,
                "sourceRef": lid,
            })
            existing_ids.add(lid)
            changed = True

            for fi, fobj in enumerate(files):
                if not isinstance(fobj, dict):
                    continue
                fid = str(fobj.get("id") or f"{lid}_f{fi}").strip()
                if not fid:
                    continue
                if fid in existing_ids:
                    ex_f = next((x for x in studio["items"] if isinstance(x, dict) and str(x.get("id") or "") == fid), None)
                    new_u = str(fobj.get("url") or "").strip()
                    if ex_f is not None and new_u and (
                        str((ex_f.get("draft") or {}).get("url") or "") != new_u
                        or str((ex_f.get("live") or {}).get("url") or "") != new_u
                    ):
                        is_drive_url = False
                        try:
                            from urllib.parse import urlparse as _up
                            _dh = (_up(new_u).hostname or "").lower()
                            is_drive_url = _dh in ("drive.google.com", "docs.google.com")
                        except Exception:
                            is_drive_url = False
                        if is_drive_url or not str((ex_f.get("draft") or {}).get("url") or ""):
                            ex_f.setdefault("draft", {})["url"] = new_u
                            if isinstance(ex_f.get("live"), dict):
                                ex_f["live"]["url"] = new_u
                            ex_f["updatedAt"] = now
                            changed = True
                    continue
                f_fields = _sanitize_field_map("files", {
                    "title": fobj.get("name") or "ملف",
                    "type": "PDF" if str(fobj.get("name") or "").lower().endswith(".pdf") else "FILE",
                    "url": fobj.get("url") or "",
                    "source": fobj.get("source") or lec.get("source") or "Catalog",
                    "sizeBytes": fobj.get("sizeBytes") or 0,
                    "folder": lec.get("folder") or "General",
                })
                studio["items"].append({
                    "id": fid,
                    "kind": "files",
                    "title": f_fields.get("title", "ملف"),
                    "courseId": cid,
                    "parentLectureId": lid,
                    "status": "published" if (l_pub and bool(fobj.get("published", True))) else "draft",
                    "revision": 1,
                    "pinned": False,
                    "trash": False,
                    "deletedAt": "",
                    "updatedAt": str(lec.get("updatedAt") or now),
                    "draft": copy.deepcopy(f_fields),
                    "live": copy.deepcopy(f_fields) if (l_pub and bool(fobj.get("published", True))) else None,
                    "sourceRef": fid,
                })
                existing_ids.add(fid)
                changed = True

        for sch in (c.get("schedule") or c.get("schedules") or []):
            if not isinstance(sch, dict):
                continue
            sid = str(sch.get("id") or "").strip()
            if not sid or sid in existing_ids:
                continue
            s_pub = bool(sch.get("published", True))
            due_iso = str(sch.get("dueAt") or "")
            d_part = due_iso[:10] if len(due_iso) >= 10 and ISO_DATE_RE.match(due_iso[:10]) else ""
            t_part = ""
            if "T" in due_iso and len(due_iso) >= 16 and TIME_HM_RE.match(due_iso[11:16]):
                t_part = due_iso[11:16]
            s_fields = _sanitize_field_map("dates", {
                "title": sch.get("title") or "موعد",
                "type": sch.get("type") or "assignment",
                "date": sch.get("date") or d_part,
                "endDate": sch.get("endDate") or "",
                "time": sch.get("time") or t_part,
                "location": sch.get("location") or "",
                "notes": sch.get("notes") or "",
            })
            studio["items"].append({
                "id": sid,
                "kind": "dates",
                "title": s_fields.get("title", "موعد"),
                "courseId": cid,
                "status": "published" if s_pub else "draft",
                "revision": 1,
                "pinned": False,
                "trash": False,
                "deletedAt": "",
                "updatedAt": str(sch.get("updatedAt") or now),
                "draft": copy.deepcopy(s_fields),
                "live": copy.deepcopy(s_fields) if s_pub else None,
                "sourceRef": sid,
            })
            existing_ids.add(sid)
            changed = True

    # Grade sheets metadata ONLY — never copy raw student rows into studio items
    for gs in (db.get("gradeSheets") or []):
        if not isinstance(gs, dict):
            continue
        gid = str(gs.get("id") or "").strip()
        if not gid or gid in existing_ids:
            continue
        g_fields = _sanitize_field_map("grades", {
            "title": gs.get("assessmentName") or "كشف درجات",
            "assessmentName": gs.get("assessmentName") or "كشف درجات",
            "maxScore": gs.get("maxScore") or 10.0,
            "notes": "",
        })
        studio["items"].append({
            "id": gid,
            "kind": "grades",
            "title": g_fields.get("title", "كشف درجات"),
            "courseId": str(gs.get("courseId") or ""),
            "status": "published",
            "revision": 1,
            "pinned": False,
            "trash": False,
            "deletedAt": "",
            "updatedAt": str(gs.get("updatedAt") or now),
            "draft": copy.deepcopy(g_fields),
            "live": copy.deepcopy(g_fields),
            "sourceRef": gid,
        })
        existing_ids.add(gid)
        changed = True

    return changed


def ensure_studio_state(db: dict) -> dict:
    if not isinstance(db.get("studio"), dict):
        db["studio"] = default_studio_state()
    studio = db["studio"]
    for k, dv in default_studio_state().items():
        if k not in studio or not isinstance(studio[k], type(dv)):
            studio[k] = copy.deepcopy(dv)
    if _hydrate_from_catalog(db, studio):
        studio["updatedAt"] = _iso_now()
    return studio


def sync_catalog_urls_into_studio(db: dict) -> bool:
    """Refreshes studio file/content URLs & missing entries from DB['catalog'] after Drive mirror or General import."""
    studio = ensure_studio_state(db)
    cat = db.get("catalog") if isinstance(db.get("catalog"), dict) else {}
    now = _iso_now()
    changed = False
    file_url_by_id = {}
    for c in (cat.get("courses") or []):
        if not isinstance(c, dict):
            continue
        for lec in (c.get("lectures") or []):
            if not isinstance(lec, dict):
                continue
            for fobj in (lec.get("files") or []):
                if isinstance(fobj, dict) and fobj.get("id") and fobj.get("url"):
                    file_url_by_id[str(fobj["id"])] = str(fobj["url"])
    for it in (studio.get("items") or []):
        if not isinstance(it, dict) or it.get("kind") != "files":
            continue
        nu = file_url_by_id.get(str(it.get("id") or ""))
        if not nu:
            continue
        d = it.setdefault("draft", {})
        if d.get("url") != nu:
            d["url"] = nu
            if isinstance(it.get("live"), dict):
                it["live"]["url"] = nu
            it["updatedAt"] = now
            changed = True
    if changed:
        studio["updatedAt"] = now
    return changed


def _find_item(studio: dict, item_id: str):
    for it in studio.get("items") or []:
        if isinstance(it, dict) and str(it.get("id") or "") == str(item_id):
            return it
    return None


def _project_item_into_catalog(db: dict, item: dict) -> None:
    """Projects ONLY the `live` snapshot of a non-grade studio item into `db["catalog"]`."""
    kind = item.get("kind")
    if kind == "grades":
        # Sync metadata ONLY back to matching grade sheet; NEVER touch raw student records
        if not item.get("trash") and isinstance(item.get("live"), dict):
            live_g = item["live"]
            for gs in (db.get("gradeSheets") or []):
                if isinstance(gs, dict) and str(gs.get("id") or "") == str(item.get("id") or ""):
                    if live_g.get("assessmentName") or live_g.get("title"):
                        gs["assessmentName"] = _clean_str(live_g.get("assessmentName") or live_g.get("title"), 160)
                    if live_g.get("maxScore") is not None:
                        try:
                            ms = round(float(live_g["maxScore"]), 2)
                            if 0 < ms <= 1000:
                                gs["maxScore"] = ms
                        except (TypeError, ValueError):
                            pass
                    gs["updatedAt"] = _iso_now()
                    break
        return
    if not isinstance(db.get("catalog"), dict):
        db["catalog"] = {"version": 0, "updatedAt": "", "courses": []}
    cat = db["catalog"]
    cat.setdefault("courses", [])
    now = _iso_now()
    item_id = str(item.get("id") or "")
    is_live_visible = bool(not item.get("trash") and isinstance(item.get("live"), dict))
    live = item.get("live") if is_live_visible else {}

    def _find_cat_course(cid: str):
        for c in cat["courses"]:
            if isinstance(c, dict) and str(c.get("id") or "") == cid:
                return c
        return None

    if kind == "courses":
        cobj = _find_cat_course(item_id)
        if not is_live_visible:
            if cobj is not None:
                cobj["published"] = False
                cobj["updatedAt"] = now
            return
        if cobj is None:
            cobj = {
                "id": item_id,
                "name": live.get("title") or "مادة",
                "code": live.get("code") or "",
                "color": _safe_color(live.get("color")),
                "instructor": live.get("instructor") or "",
                "scheduleSummary": live.get("scheduleSummary") or "",
                "notes": live.get("notes") or "",
                "published": True,
                "lectures": [],
                "schedule": [],
                "updatedAt": now,
            }
            cat["courses"].append(cobj)
        else:
            cobj["name"] = live.get("title") or cobj.get("name") or "مادة"
            cobj["code"] = live.get("code", cobj.get("code", ""))
            cobj["color"] = _safe_color(live.get("color", cobj.get("color")))
            cobj["instructor"] = live.get("instructor", cobj.get("instructor", ""))
            cobj["scheduleSummary"] = live.get("scheduleSummary", cobj.get("scheduleSummary", ""))
            cobj["notes"] = live.get("notes", cobj.get("notes", ""))
            cobj["published"] = True
            cobj["updatedAt"] = now
        return

    cid = str(item.get("courseId") or "")
    cobj = _find_cat_course(cid)
    if cobj is None and is_live_visible:
        return

    if kind == "content" and cobj is not None:
        lecs = cobj.setdefault("lectures", [])
        target = next((l for l in lecs if isinstance(l, dict) and str(l.get("id") or "") == item_id), None)
        if not is_live_visible:
            if target is not None:
                target["published"] = False
                target["updatedAt"] = now
            return
        prev_files = target.get("files", []) if isinstance(target, dict) else []
        prev_matched = next(
            (f for f in prev_files if isinstance(f, dict) and str(f.get("studioItemId") or "") == item_id),
            None,
        )
        files = [
            f for f in prev_files
            if isinstance(f, dict) and str(f.get("studioItemId") or "") != item_id
        ]
        if live.get("url") or prev_matched is not None:
            merged_url = live.get("url") or (prev_matched.get("url") if prev_matched else "") or ""
            prev_mime = str(prev_matched.get("mimeType") or "") if prev_matched else ""
            mime = "application/pdf" if str(merged_url).lower().endswith(".pdf") or str(live.get("title") or "").lower().endswith(".pdf") else (prev_mime or "application/octet-stream")
            f_entry = dict(prev_matched) if prev_matched else {}
            f_entry.update({
                "id": f_entry.get("id") or f"sf_{item_id[:20]}",
                "studioItemId": item_id,
                "name": live.get("title") or f_entry.get("name") or "مرفق",
                "url": merged_url,
                "sizeBytes": int(live.get("sizeBytes") or f_entry.get("sizeBytes") or 0),
                "mimeType": mime,
                "published": True,
            })
            files = [f_entry] + files
        if target is None:
            lecs.append({
                "id": item_id,
                "title": live.get("title") or "محاضرة",
                "type": live.get("type") or "محاضرة",
                "instructor": live.get("instructor") or "",
                "notes": live.get("notes") or "",
                "folder": live.get("folder") or "General",
                "files": files,
                "published": True,
                "updatedAt": now,
            })
        else:
            target["title"] = live.get("title") or target.get("title")
            target["type"] = live.get("type") or target.get("type", "محاضرة")
            target["instructor"] = live.get("instructor", target.get("instructor", ""))
            target["notes"] = live.get("notes", target.get("notes", ""))
            target["folder"] = live.get("folder") or target.get("folder", "General")
            target["files"] = files
            target["published"] = True
            target["updatedAt"] = now
        cobj["updatedAt"] = now
        return

    if kind == "dates" and cobj is not None:
        schs = cobj.setdefault("schedule", [])
        target = next((s for s in schs if isinstance(s, dict) and str(s.get("id") or "") == item_id), None)
        if not is_live_visible:
            if target is not None:
                target["published"] = False
                target["updatedAt"] = now
            return
        d_str = live.get("date") or ""
        t_str = live.get("time") or ""
        due_at = f"{d_str}T{t_str}:00" if (d_str and t_str) else (f"{d_str}T23:59:00" if d_str else "")
        if target is None:
            schs.append({
                "id": item_id,
                "title": live.get("title") or "موعد",
                "type": live.get("type") or "assignment",
                "date": d_str,
                "endDate": live.get("endDate") or "",
                "time": t_str,
                "dueAt": due_at,
                "location": live.get("location") or "",
                "notes": live.get("notes") or "",
                "published": True,
                "updatedAt": now,
            })
        else:
            target["title"] = live.get("title") or target.get("title")
            target["type"] = live.get("type") or target.get("type", "assignment")
            target["date"] = d_str
            target["endDate"] = live.get("endDate") or ""
            target["time"] = t_str
            target["dueAt"] = due_at
            target["location"] = live.get("location", "")
            target["notes"] = live.get("notes", "")
            target["published"] = True
            target["updatedAt"] = now
        cobj["updatedAt"] = now
        return

    if kind == "files" and cobj is not None:
        lecs = cobj.setdefault("lectures", [])
        parent_lid = str(item.get("parentLectureId") or "").strip()
        if parent_lid:
            parent_lec = next((l for l in lecs if isinstance(l, dict) and str(l.get("id") or "") == parent_lid), None)
            if parent_lec is not None:
                p_files = parent_lec.setdefault("files", [])
                target_f = next((f for f in p_files if isinstance(f, dict) and str(f.get("id") or "") == item_id), None)
                if not is_live_visible:
                    if target_f is not None:
                        target_f["published"] = False
                else:
                    mime = "application/pdf" if str(live.get("title") or "").lower().endswith(".pdf") else "application/octet-stream"
                    if target_f is None:
                        p_files.append({
                            "id": item_id,
                            "name": live.get("title") or "ملف",
                            "url": live.get("url") or "",
                            "source": live.get("source") or "Catalog",
                            "sizeBytes": int(live.get("sizeBytes") or 0),
                            "mimeType": mime,
                            "published": True,
                        })
                    else:
                        target_f["name"] = live.get("title") or target_f.get("name")
                        if live.get("url"):
                            target_f["url"] = live["url"]
                        target_f["source"] = live.get("source") or target_f.get("source", "Catalog")
                        target_f["sizeBytes"] = int(live.get("sizeBytes") or target_f.get("sizeBytes") or 0)
                        prev_mime = str(target_f.get("mimeType") or "")
                        target_f["mimeType"] = "application/pdf" if str(live.get("title") or "").lower().endswith(".pdf") else (prev_mime or mime)
                        target_f["published"] = True
                parent_lec["updatedAt"] = now
                cobj["updatedAt"] = now
                return
        target = next((l for l in lecs if isinstance(l, dict) and str(l.get("id") or "") == item_id), None)
        if not is_live_visible:
            if target is not None:
                target["published"] = False
                target["updatedAt"] = now
            return
        prev_f = None
        if isinstance(target, dict) and isinstance(target.get("files"), list):
            prev_f = next((f for f in target["files"] if isinstance(f, dict) and str(f.get("id") or "") == item_id), None) or (
                target["files"][0] if len(target["files"]) == 1 and isinstance(target["files"][0], dict) else None
            )
        fobj = dict(prev_f) if prev_f else {}
        prev_mime = str(fobj.get("mimeType") or "")
        fobj.update({
            "id": item_id,
            "name": live.get("title") or fobj.get("name") or "ملف",
            "url": live.get("url") or fobj.get("url") or "",
            "source": live.get("source") or fobj.get("source") or "Catalog",
            "sizeBytes": int(live.get("sizeBytes") or fobj.get("sizeBytes") or 0),
            "mimeType": "application/pdf" if str(live.get("title") or "").lower().endswith(".pdf") else (prev_mime or "application/octet-stream"),
            "published": True,
        })
        if target is None:
            lecs.append({
                "id": item_id,
                "title": live.get("title") or "ملف",
                "folder": live.get("folder") or "General",
                "notes": live.get("notes") or "",
                "files": [fobj],
                "published": True,
                "updatedAt": now,
            })
        else:
            target["title"] = live.get("title") or target.get("title")
            target["folder"] = live.get("folder") or target.get("folder", "General")
            target["notes"] = live.get("notes", "")
            target["files"] = [fobj]
            target["published"] = True
            target["updatedAt"] = now
        cobj["updatedAt"] = now


def _bump_catalog_version(db: dict) -> int:
    if not isinstance(db.get("catalog"), dict):
        db["catalog"] = {"version": 0, "updatedAt": "", "courses": []}
    ver = int(db["catalog"].get("version") or 0) + 1
    db["catalog"]["version"] = ver
    db["catalog"]["updatedAt"] = _iso_now()
    return ver


def upsert_studio_item(db: dict, payload: dict, item_id: str = "", actor: str = "admin") -> dict:
    """Creates or updates an item's `draft` ONLY. Never silently publishes."""
    studio = ensure_studio_state(db)
    if not isinstance(payload, dict):
        return {"ok": False, "status": 400, "error": "بيانات غير صالحة."}

    target_id = _clean_str(item_id or payload.get("id") or "", 80)
    existing = _find_item(studio, target_id) if target_id else None

    if existing is not None:
        if "expectedRevision" in payload and payload.get("expectedRevision") is not None:
            try:
                exp_rev = int(payload["expectedRevision"])
            except (TypeError, ValueError):
                return {"ok": False, "status": 400, "error": "رقم الإصدار غير صالح."}
            if exp_rev != int(existing.get("revision") or 1):
                return {
                    "ok": False,
                    "status": 409,
                    "conflict": True,
                    "error": "تم تعديل العنصر من نافذة أخرى — راجع النسخة الأحدث قبل الحفظ.",
                    "serverItem": copy.deepcopy(existing),
                }
        kind = existing["kind"]
        raw_fields = payload.get("draft") if isinstance(payload.get("draft"), dict) else payload
        merged_draft = copy.deepcopy(existing.get("draft") or {})
        merged_draft.update(_sanitize_field_map(kind, raw_fields))
        if not merged_draft.get("title"):
            return {"ok": False, "status": 400, "error": "العنوان مطلوب."}
        existing["draft"] = merged_draft
        existing["title"] = merged_draft["title"]
        if "courseId" in payload and kind != "courses":
            existing["courseId"] = _clean_str(payload.get("courseId") or "", 80)
        if "pinned" in payload:
            existing["pinned"] = bool(payload.get("pinned"))
        existing["revision"] = int(existing.get("revision") or 1) + 1
        existing["updatedAt"] = _iso_now()
        if existing.get("live") is None or existing["draft"] != existing["live"]:
            existing["status"] = "draft"
        studio["updatedAt"] = existing["updatedAt"]
        _append_log(studio, actor, "edit_draft", f"تعديل مسودة: {existing['title']}", [existing["id"]])
        return {"ok": True, "item": copy.deepcopy(existing), "created": False}

    if len(studio["items"]) >= MAX_STUDIO_ITEMS:
        return {"ok": False, "status": 400, "error": "تم الوصول إلى الحد الأقصى لعدد العناصر."}
    kind = str(payload.get("kind") or "").strip().lower()
    if kind not in VALID_KINDS:
        return {"ok": False, "status": 400, "error": "نوع العنصر غير مدعوم."}
    raw_fields = payload.get("draft") if isinstance(payload.get("draft"), dict) else payload
    clean_draft = _sanitize_field_map(kind, raw_fields)
    if not clean_draft.get("title"):
        return {"ok": False, "status": 400, "error": "العنوان مطلوب."}

    prefix = {"courses": "sc", "content": "sl", "dates": "sd", "files": "sf", "grades": "sg"}[kind]
    new_id = target_id if (target_id and re.match(r"^[A-Za-z0-9_\-]{3,64}$", target_id)) else _safe_id(prefix)
    cid = new_id if kind == "courses" else _clean_str(payload.get("courseId") or "", 80)
    now = _iso_now()
    new_item = {
        "id": new_id,
        "kind": kind,
        "title": clean_draft["title"],
        "courseId": cid,
        "status": "draft",
        "revision": 1,
        "pinned": bool(payload.get("pinned", False)),
        "trash": False,
        "deletedAt": "",
        "updatedAt": now,
        "draft": clean_draft,
        "live": None,
        "sourceRef": new_id,
    }
    studio["items"].append(new_item)
    studio["updatedAt"] = now
    _append_log(studio, actor, "create_draft", f"إنشاء مسودة: {new_item['title']}", [new_id])
    return {"ok": True, "item": copy.deepcopy(new_item), "created": True}


def bulk_edit_studio_items(db: dict, ids: list, patch: dict, actor: str = "admin") -> dict:
    """Applies compatible patch fields row-by-row, reporting partial failures cleanly."""
    studio = ensure_studio_state(db)
    if not isinstance(ids, list) or not ids:
        return {"ok": False, "status": 400, "error": "لم يتم تحديد أي عناصر."}
    if not isinstance(patch, dict):
        return {"ok": False, "status": 400, "error": "التعديلات غير صالحة."}

    prefix = _clean_str(patch.get("titlePrefix") or "", 60)
    new_course_id = _clean_str(patch.get("courseId") or "", 80) if "courseId" in patch else ""
    new_instructor = _clean_str(patch.get("instructor") or "", 120) if patch.get("instructor") else ""
    new_location = _clean_str(patch.get("location") or "", 120) if patch.get("location") else ""
    shift_days = 0
    if patch.get("shiftDays") not in (None, "", 0, "0"):
        try:
            shift_days = int(patch["shiftDays"])
            if abs(shift_days) > 365:
                return {"ok": False, "status": 400, "error": "إزاحة الأيام يجب أن تكون بين -365 و365."}
        except (TypeError, ValueError):
            return {"ok": False, "status": 400, "error": "قيمة إزاحة الأيام غير صالحة."}

    updated_ids = []
    failed = []
    for raw_id in ids[:200]:
        iid = str(raw_id or "").strip()
        it = _find_item(studio, iid)
        if not it or it.get("trash"):
            failed.append({"id": iid, "error": "العنصر غير موجود أو في سلة المحذوفات."})
            continue
        try:
            row_patch = copy.deepcopy(it.get("draft") or {})
            if prefix and not str(row_patch.get("title") or "").startswith(prefix):
                row_patch["title"] = (prefix + " " + str(row_patch.get("title") or "")).strip()[:240]
            if new_instructor and it["kind"] in ("courses", "content"):
                row_patch["instructor"] = new_instructor
            if new_location and it["kind"] == "dates":
                row_patch["location"] = new_location
            if shift_days and it["kind"] == "dates":
                for dk in ("date", "endDate"):
                    dv = str(row_patch.get(dk) or "")
                    if ISO_DATE_RE.match(dv):
                        dt = datetime.date.fromisoformat(dv) + datetime.timedelta(days=shift_days)
                        row_patch[dk] = dt.isoformat()
            req = {"draft": row_patch}
            if new_course_id and it["kind"] != "courses":
                req["courseId"] = new_course_id
            if "pinned" in patch and patch["pinned"] is not None:
                req["pinned"] = bool(patch["pinned"])
            res = upsert_studio_item(db, req, item_id=iid, actor=actor)
            if res.get("ok"):
                updated_ids.append(iid)
            else:
                failed.append({"id": iid, "error": res.get("error", "تعذر التحديث.")})
        except Exception:
            failed.append({"id": iid, "error": "تعذر تحديث هذا العنصر."})

    return {"ok": True, "updatedIds": updated_ids, "failed": failed}


def parse_studio_paste(kind: str, raw_text: str) -> dict:
    """Parses spreadsheet-style TSV/line-separated paste preserving leading zeros."""
    k = str(kind or "").strip().lower()
    if k not in VALID_KINDS:
        return {"ok": False, "error": "نوع البيانات غير مدعوم."}
    raw_str = str(raw_text or "")
    if len(raw_str.encode("utf-8", errors="ignore")) > MAX_PASTE_BYTES:
        return {"ok": False, "error": "حجم النص الملصق يتجاوز الحد المسموح (256 كيلوبايت)."}
    text = raw_str.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    valid = []
    rejected = []
    header_re = re.compile(r"^(?:name|title|course|الاسم|العنوان|المادة|id|student\s*id|الرقم\s*الجامعي)\b", re.IGNORECASE)
    seen_grade_ids = set()

    for line_no, raw_line in enumerate(lines[:500], 1):
        line = raw_line.strip("\n")
        if not line.strip():
            continue
        cols = [c.strip() for c in line.split("\t")]
        if line_no == 1 and len(cols) >= 1 and header_re.match(cols[0].translate(ARABIC_DIGITS_TRANS)):
            if k != "grades" or not re.match(r"^\d", cols[0].translate(ARABIC_DIGITS_TRANS)):
                continue
        if k == "courses":
            title = _clean_str(cols[0], 160)
            if not title:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "اسم المادة فارغ"})
                continue
            valid.append({
                "title": title,
                "code": _clean_str(cols[1], 32) if len(cols) > 1 else "",
                "instructor": _clean_str(cols[2], 120) if len(cols) > 2 else "",
            })
        elif k == "content":
            title = _clean_str(cols[0], 180)
            if not title:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "عنوان المحتوى فارغ"})
                continue
            valid.append({"title": title, "type": _clean_str(cols[1], 40) if len(cols) > 1 and cols[1] else "محاضرة"})
        elif k == "dates":
            title = _clean_str(cols[0], 180)
            d_str = cols[1].translate(ARABIC_DIGITS_TRANS).strip() if len(cols) > 1 else ""
            t_str = cols[2].translate(ARABIC_DIGITS_TRANS).strip() if len(cols) > 2 else ""
            loc = _clean_str(cols[3], 120) if len(cols) > 3 else ""
            if not title:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "عنوان الموعد فارغ"})
                continue
            if d_str and not ISO_DATE_RE.match(d_str):
                rejected.append({"line": line_no, "raw": line[:160], "reason": "صيغة التاريخ يجب أن تكون YYYY-MM-DD"})
                continue
            if t_str and not TIME_HM_RE.match(t_str):
                rejected.append({"line": line_no, "raw": line[:160], "reason": "صيغة الوقت يجب أن تكون HH:mm"})
                continue
            valid.append({"title": title, "date": d_str, "time": t_str, "location": loc, "type": "assignment"})
        elif k == "files":
            title = _clean_str(cols[0], 180)
            url = _safe_url(cols[1]) if len(cols) > 1 else ""
            if not title:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "اسم الملف فارغ"})
                continue
            if len(cols) > 1 and cols[1] and not url:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "الرابط غير صالح (استخدم https://)"})
                continue
            valid.append({"title": title, "url": url, "source": "Paste"})
        elif k == "grades":
            if len(cols) < 2:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "المطلوب: الرقم الجامعي<Tab>الاسم<Tab>الدرجة"})
                continue
            uid = re.sub(r"[^A-Za-z0-9]", "", cols[0].translate(ARABIC_DIGITS_TRANS)).upper()
            if not uid or len(uid) < 3:
                rejected.append({"line": line_no, "raw": line[:160], "reason": "الرقم الجامعي غير صالح"})
                continue
            if uid in seen_grade_ids:
                rejected.append({"line": line_no, "raw": line[:160], "reason": f"رقم جامعي مكرر: {uid}"})
                continue
            sname = _clean_str(cols[1], 140)
            raw_sc = cols[2].translate(ARABIC_DIGITS_TRANS).strip() if len(cols) > 2 else ""
            if raw_sc == "":
                status, score_val = "ungraded", None
            elif raw_sc.lower() in ("غ", "غائب", "غائبة", "absent", "ab", "abs", "-", "—"):
                status, score_val = "absent", None
            else:
                try:
                    n = round(float(raw_sc), 2)
                    if n < 0 or n > 1000:
                        rejected.append({"line": line_no, "raw": line[:160], "reason": "الدرجة خارج النطاق المسموح (0–1000)"})
                        continue
                    status, score_val = "graded", n
                except ValueError:
                    rejected.append({"line": line_no, "raw": line[:160], "reason": f"درجة غير صالحة: {raw_sc}"})
                    continue
            seen_grade_ids.add(uid)
            valid.append({"studentId": uid, "studentName": sname, "score": score_val, "absent": status == "absent", "status": status})

    return {"ok": True, "kind": k, "validRows": valid, "rejectedRows": rejected}


def publish_studio_items(db: dict, ids: list, actor: str = "admin", schedule_at_iso: str = "") -> dict:
    """Publishes ONLY selected item IDs immediately, or queues a persistent future schedule."""
    studio = ensure_studio_state(db)
    target_ids = list(dict.fromkeys(str(i or "").strip() for i in (ids or [])[:MAX_BATCH_IDS] if str(i or "").strip()))
    if not target_ids:
        return {"ok": False, "status": 400, "error": "حدد عنصراً واحداً على الأقل للنشر."}

    targets = []
    for iid in target_ids:
        it = _find_item(studio, iid)
        if it and not it.get("trash"):
            targets.append(it)
    if not targets:
        return {"ok": False, "status": 404, "error": "لم يتم العثور على عناصر صالحة للنشر."}

    # Publish courses first so child items can validate parent existence
    targets.sort(key=lambda x: 0 if x.get("kind") == "courses" else 1)

    sched_raw = str(schedule_at_iso or "").strip()
    if sched_raw:
        sched_dt = _parse_iso_utc(sched_raw)
        if sched_dt is None:
            return {"ok": False, "status": 400, "error": "تاريخ ووقت الجدولة غير صالح (ISO-8601)."}
        if sched_dt <= datetime.datetime.now(datetime.timezone.utc):
            return {"ok": False, "status": 400, "error": "وقت الجدولة يجب أن يكون في المستقبل."}
        sched = {
            "id": _safe_id("sch"),
            "itemIds": [t["id"] for t in targets],
            "expectedRevisions": {t["id"]: int(t.get("revision") or 1) for t in targets},
            "scheduledAt": sched_dt.isoformat().replace("+00:00", "Z"),
            "status": "pending",
            "createdAt": _iso_now(),
            "createdBy": _clean_str(actor or "admin", 64),
            "executedAt": "",
            "error": "",
        }
        studio["schedules"].insert(0, sched)
        # Never evict still-pending schedules; prune completed/cancelled first
        if len(studio["schedules"]) > MAX_SCHEDULES:
            pending_s = [s for s in studio["schedules"] if isinstance(s, dict) and s.get("status") == "pending"]
            other_s = [s for s in studio["schedules"] if isinstance(s, dict) and s.get("status") != "pending"]
            keep_other = max(0, MAX_SCHEDULES - len(pending_s))
            studio["schedules"] = pending_s + other_s[:keep_other]
        studio["updatedAt"] = _iso_now()
        _append_log(studio, actor, "schedule_publish", f"جدولة نشر {len(targets)} عنصر في {sched['scheduledAt']}", sched["itemIds"])
        return {"ok": True, "scheduled": True, "schedule": copy.deepcopy(sched)}

    cat_courses_ids = {
        str(c.get("id") or "") for c in ((db.get("catalog") or {}).get("courses") or [])
        if isinstance(c, dict) and c.get("published", True)
    }
    publishing_course_ids = {t["id"] for t in targets if t.get("kind") == "courses"}
    for t in targets:
        if t.get("kind") in ("content", "dates", "files"):
            parent_cid = str(t.get("courseId") or "")
            if parent_cid not in cat_courses_ids and parent_cid not in publishing_course_ids:
                return {
                    "ok": False,
                    "status": 409,
                    "error": f"لا يمكن نشر «{t.get('title', '')}» قبل نشر المادة التابعة لها أولاً.",
                }

    now = _iso_now()
    before_snap = []
    published_ids = []
    for it in targets:
        before_snap.append({
            "id": it["id"],
            "title": it.get("title", ""),
            "courseId": it.get("courseId", ""),
            "status": it.get("status", "draft"),
            "live": copy.deepcopy(it.get("live")),
            "draft": copy.deepcopy(it.get("draft")),
        })
        it["live"] = _sanitize_field_map(it["kind"], it.get("draft") or {})
        it["status"] = "published"
        it["updatedAt"] = now
        _project_item_into_catalog(db, it)
        published_ids.append(it["id"])

    cat_ver = _bump_catalog_version(db)
    version_entry = {
        "id": _safe_id("ver"),
        "at": now,
        "actor": _clean_str(actor or "admin", 64),
        "catalogVersion": cat_ver,
        "itemIds": published_ids,
        "before": before_snap,
    }
    studio["versions"].insert(0, version_entry)
    if len(studio["versions"]) > MAX_VERSIONS:
        del studio["versions"][MAX_VERSIONS:]
    studio["updatedAt"] = now
    _append_log(studio, actor, "publish", f"نشر {len(published_ids)} عنصر (v{cat_ver})", published_ids)
    return {
        "ok": True,
        "scheduled": False,
        "publishedIds": published_ids,
        "catalogVersion": cat_ver,
        "version": copy.deepcopy(version_entry),
    }


def process_due_schedules(db: dict) -> int:
    """Executes pending persistent schedules whose timestamp has passed. Returns count fired."""
    studio = ensure_studio_state(db)
    now_dt = datetime.datetime.now(datetime.timezone.utc)
    fired = 0
    for sched in studio.get("schedules") or []:
        if not isinstance(sched, dict) or sched.get("status") != "pending":
            continue
        due_dt = _parse_iso_utc(sched.get("scheduledAt"))
        if due_dt is None or due_dt > now_dt:
            continue
        exp_revs = sched.get("expectedRevisions") if isinstance(sched.get("expectedRevisions"), dict) else {}
        valid_ids = []
        conflicts = []
        for iid in (sched.get("itemIds") or []):
            it = _find_item(studio, iid)
            if not it or it.get("trash"):
                continue
            if iid in exp_revs and int(it.get("revision") or 1) != int(exp_revs[iid]):
                conflicts.append(iid)
                continue
            valid_ids.append(iid)
        if conflicts:
            sched["status"] = "failed"
            sched["error"] = f"تم إلغاء التنفيذ لوجود تعارض إصدار في {len(conflicts)} عنصر."
            sched["executedAt"] = _iso_now()
            _append_log(studio, "scheduler", "schedule_failed", sched["error"], conflicts)
            fired += 1
            continue
        if not valid_ids:
            sched["status"] = "failed"
            sched["error"] = "العناصر المجدولة غير متاحة أو محذوفة."
            sched["executedAt"] = _iso_now()
            fired += 1
            continue
        res = publish_studio_items(db, valid_ids, actor=f"scheduler:{sched.get('createdBy', 'admin')}")
        sched["executedAt"] = _iso_now()
        if res.get("ok"):
            sched["status"] = "executed"
            if conflicts:
                sched["error"] = f"تم تخطي {len(conflicts)} عنصر لتغير إصداره."
        else:
            sched["status"] = "failed"
            sched["error"] = str(res.get("error") or "تعذر التنفيذ.")
        fired += 1
    return fired


def manage_schedule(db: dict, sched_id: str, action: str, new_iso: str = "", actor: str = "admin") -> dict:
    studio = ensure_studio_state(db)
    sched = next((s for s in studio["schedules"] if isinstance(s, dict) and s.get("id") == sched_id), None)
    if not sched:
        return {"ok": False, "status": 404, "error": "الجدولة غير موجودة."}
    if sched.get("status") != "pending":
        return {"ok": False, "status": 400, "error": "لا يمكن تعديل جدولة تم تنفيذها أو إلغاؤها بالفعل."}
    if action == "cancel":
        sched["status"] = "cancelled"
        sched["executedAt"] = _iso_now()
        _append_log(studio, actor, "schedule_cancel", "إلغاء نشر مجدول", sched.get("itemIds"))
        return {"ok": True, "schedule": copy.deepcopy(sched)}
    if action == "reschedule":
        dt = _parse_iso_utc(new_iso)
        if dt is None or dt <= datetime.datetime.now(datetime.timezone.utc):
            return {"ok": False, "status": 400, "error": "وقت إعادة الجدولة يجب أن يكون في المستقبل."}
        sched["scheduledAt"] = dt.isoformat().replace("+00:00", "Z")
        _append_log(studio, actor, "schedule_update", f"إعادة جدولة إلى {sched['scheduledAt']}", sched.get("itemIds"))
        return {"ok": True, "schedule": copy.deepcopy(sched)}
    return {"ok": False, "status": 400, "error": "إجراء غير مدعوم."}


def rollback_studio_version(db: dict, version_id: str, actor: str = "admin") -> dict:
    """Restores ONLY the affected records of a prior version as a new audited revision."""
    studio = ensure_studio_state(db)
    ver = next((v for v in studio["versions"] if isinstance(v, dict) and v.get("id") == version_id), None)
    if not ver:
        return {"ok": False, "status": 404, "error": "الإصدار المطلوب غير موجود."}

    now = _iso_now()
    before_snap = []
    restored_ids = []
    for snap in (ver.get("before") or []):
        it = _find_item(studio, snap.get("id"))
        if not it or it.get("trash"):
            continue
        before_snap.append({
            "id": it["id"],
            "title": it.get("title", ""),
            "courseId": it.get("courseId", ""),
            "status": it.get("status", "draft"),
            "live": copy.deepcopy(it.get("live")),
            "draft": copy.deepcopy(it.get("draft")),
        })
        had_pending_draft = (it.get("live") is not None and it.get("draft") != it.get("live"))
        raw_prev_live = snap.get("live")
        prev_live = _sanitize_field_map(it["kind"], raw_prev_live) if isinstance(raw_prev_live, dict) else None
        if snap.get("courseId") and it.get("kind") != "courses":
            it["courseId"] = _clean_str(snap.get("courseId"), 80)
        it["live"] = prev_live
        if isinstance(prev_live, dict):
            if not had_pending_draft:
                it["draft"] = copy.deepcopy(prev_live)
                it["title"] = prev_live.get("title") or it["title"]
            it["status"] = "draft" if (it.get("draft") != prev_live) else "published"
        else:
            it["status"] = "draft"
        it["revision"] = int(it.get("revision") or 1) + 1
        it["updatedAt"] = now
        _project_item_into_catalog(db, it)
        restored_ids.append(it["id"])

    cat_ver = _bump_catalog_version(db)
    if restored_ids:
        rb_ver = {
            "id": _safe_id("ver"),
            "at": now,
            "actor": _clean_str(actor or "admin", 64),
            "catalogVersion": cat_ver,
            "itemIds": restored_ids,
            "before": before_snap,
            "rollbackOf": version_id,
        }
        studio["versions"].insert(0, rb_ver)
        if len(studio["versions"]) > MAX_VERSIONS:
            del studio["versions"][MAX_VERSIONS:]
    studio["updatedAt"] = now
    _append_log(studio, actor, "rollback", f"استعادة الإصدار {version_id} ({len(restored_ids)} عنصر)", restored_ids)
    return {"ok": True, "restoredIds": restored_ids, "catalogVersion": cat_ver}


def soft_delete_studio_items(db: dict, ids: list, actor: str = "admin") -> dict:
    studio = ensure_studio_state(db)
    id_set = {str(i or "").strip() for i in (ids or [])[:MAX_BATCH_IDS] if str(i or "").strip()}
    if not id_set:
        return {"ok": False, "status": 400, "error": "لم يتم تحديد عناصر."}

    # Dependency guard: refuse trashing a course with active children not in id_set
    for iid in id_set:
        it = _find_item(studio, iid)
        if it and it.get("kind") == "courses" and not it.get("trash"):
            active_children = [
                ch["id"] for ch in studio["items"]
                if isinstance(ch, dict) and not ch.get("trash")
                and ch.get("kind") != "courses" and ch.get("courseId") == iid
                and ch["id"] not in id_set
            ]
            if active_children:
                return {
                    "ok": False,
                    "status": 409,
                    "error": f"المادة «{it['title']}» تحتوي على {len(active_children)} عناصر مرتبطة. انقلها أو حددها أولاً.",
                    "blockingIds": active_children[:20],
                }

    now = _iso_now()
    trashed = []
    for iid in id_set:
        it = _find_item(studio, iid)
        if not it or it.get("trash"):
            continue
        it["trash"] = True
        it["deletedAt"] = now
        it["updatedAt"] = now
        it["revision"] = int(it.get("revision") or 1) + 1
        _project_item_into_catalog(db, it)
        trashed.append(iid)
    if trashed:
        _bump_catalog_version(db)
        studio["updatedAt"] = now
        _append_log(studio, actor, "trash", f"نقل {len(trashed)} عنصر إلى سلة المحذوفات", trashed)
    return {"ok": True, "trashedIds": trashed}


def restore_studio_items(db: dict, ids: list, actor: str = "admin") -> dict:
    studio = ensure_studio_state(db)
    now = _iso_now()
    restored = []
    for raw_id in (ids or [])[:MAX_BATCH_IDS]:
        it = _find_item(studio, str(raw_id or "").strip())
        if not it or not it.get("trash"):
            continue
        it["trash"] = False
        it["deletedAt"] = ""
        it["updatedAt"] = now
        it["revision"] = int(it.get("revision") or 1) + 1
        if isinstance(it.get("live"), dict):
            _project_item_into_catalog(db, it)
        restored.append(it["id"])
    if restored:
        _bump_catalog_version(db)
        studio["updatedAt"] = now
        _append_log(studio, actor, "restore", f"استعادة {len(restored)} عنصر من السلة", restored)
    return {"ok": True, "restoredIds": restored}


def build_student_safe_preview(db: dict, ids=None) -> dict:
    """Returns ONLY student-safe live projections (zero grades/private notes/seats)."""
    studio = ensure_studio_state(db)
    filter_set = {str(x) for x in ids} if isinstance(ids, list) and ids else None
    out = []
    for it in studio.get("items") or []:
        if not isinstance(it, dict) or it.get("trash"):
            continue
        if it.get("kind") == "grades":
            continue
        if filter_set is not None and it["id"] not in filter_set:
            continue
        live = it.get("live")
        if not isinstance(live, dict):
            continue
        safe_fields = _sanitize_field_map(it["kind"], live)
        out.append({
            "id": it["id"],
            "kind": it["kind"],
            "courseId": it.get("courseId", ""),
            "title": safe_fields.get("title", ""),
            "fields": safe_fields,
        })
    return {"ok": True, "items": out, "count": len(out)}


def save_autosave_buffer(db: dict, scope: str, payload: dict) -> dict:
    studio = ensure_studio_state(db)
    clean_scope = re.sub(r"[^A-Za-z0-9_:\-]", "", str(scope or "default"))[:64] or "default"
    if payload is None or payload == {}:
        studio["autosave"].pop(clean_scope, None)
        return {"ok": True, "cleared": True}
    if not isinstance(payload, dict):
        return {"ok": False, "error": "بيانات المسودة غير صالحة."}
    if clean_scope not in studio["autosave"] and len(studio["autosave"]) >= MAX_AUTOSAVE_SCOPES:
        oldest_key = next(iter(studio["autosave"].keys()), None)
        if oldest_key:
            studio["autosave"].pop(oldest_key, None)
    all_allowed = set().union(*ALLOWED_DRAFT_FIELDS.values()) | {"courseId"}
    sanitized = {
        k: (v[:1500] if isinstance(v, str) else v)
        for k, v in payload.items()
        if k in all_allowed
        and k not in FORBIDDEN_KEYS
        and k not in PRIVATE_STUDENT_FIELDS
        and isinstance(v, (str, int, float, bool))
    }
    if len(json.dumps(sanitized, ensure_ascii=False).encode("utf-8")) > MAX_AUTOSAVE_BYTES:
        return {"ok": False, "error": "حجم المسودة المؤقتة يتجاوز الحد المسموح."}
    studio["autosave"][clean_scope] = {"data": sanitized, "savedAt": _iso_now()}
    return {"ok": True, "savedAt": studio["autosave"][clean_scope]["savedAt"]}
