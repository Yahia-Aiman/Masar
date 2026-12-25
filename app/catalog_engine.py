#!/usr/bin/env python3
"""
Masar Course Catalog, Delta Sync, Non-Destructive Merge, Extension Import,
and Admin Passcode/Token Security Engine (stdlib-only).

Zero sample data: default_catalog() starts empty.
"""

import datetime
import hashlib
import hmac
import re
import secrets
import time
from urllib.parse import urlparse

COURSE_COLORS = (
    "#7751ce",
    "#2563eb",
    "#059669",
    "#d97706",
    "#dc2626",
    "#0891b2",
    "#be185d",
    "#4f46e5",
)

COURSE_ICONS = (
    "book",
    "computer",
    "code",
    "database",
    "cpu",
    "network",
    "sigma",
    "flask",
)

FORBIDDEN_KEYS = frozenset(("__proto__", "constructor", "prototype"))

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
SAFE_LOCAL_FILE_URL_RE = re.compile(r"^/api/files/f_[a-f0-9]{12,24}$")
SCRYPT_HASH_RE = re.compile(r"^scrypt\$([0-9a-fA-F]{16,64})\$([0-9a-fA-F]{64})$")
COURSE_CODE_RE = re.compile(r"\b([A-Za-z]{2,5}\s?\d{2,4})\b")

ALLOWED_SCHEDULE_TYPES = frozenset(("exam", "quiz", "assignment", "project", "announcement"))
ALLOWED_PRIORITIES = frozenset(("low", "medium", "high"))

ADMIN_TOKEN_TTL_MS = 12 * 3600 * 1000
SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32


def _iso_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _safe_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def _norm_text(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def _sanitize_hex_color(raw_color, default: str = "#7751ce") -> str:
    c = str(raw_color or "").strip()
    return c if HEX_COLOR_RE.match(c) else default


def _sanitize_url(raw_url) -> str:
    u = str(raw_url or "").strip()
    if not u:
        return ""
    if SAFE_LOCAL_FILE_URL_RE.match(u):
        return u
    try:
        parsed = urlparse(u)
        if (
            parsed.scheme in ("http", "https")
            and parsed.netloc
            and not parsed.username
            and not parsed.password
        ):
            return u[:1200]
    except Exception:
        pass
    return ""


def _parse_iso_ts(val: str) -> float:
    s = str(val or "").strip()
    if not s:
        return 0.0
    try:
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        return dt.timestamp()
    except Exception:
        return 0.0


def _is_finite_num(val) -> bool:
    if isinstance(val, bool) or val is None:
        return False
    try:
        n = float(val)
        return n == n and abs(n) != float("inf")
    except (ValueError, TypeError):
        return False


def default_catalog() -> dict:
    """Returns an empty Course Catalog (zero sample data)."""
    return {
        "version": 1,
        "updatedAt": _iso_now(),
        "courses": [],
    }


def _safe_entity_id(raw_id, prefix: str) -> str:
    cand = str(raw_id or "").strip()[:80]
    if not cand or cand.lower() in FORBIDDEN_KEYS:
        return _safe_id(prefix)
    return cand


def _normalize_file(rf: dict, now_iso: str):
    if not isinstance(rf, dict):
        return None
    name = str(rf.get("name") or "").strip()[:160]
    if not name:
        return None
    out = {
        "id": _safe_entity_id(rf.get("id"), "cat_pdf"),
        "name": name,
        "url": _sanitize_url(rf.get("url")),
        "mimeType": str(rf.get("mimeType") or "application/pdf").strip()[:100],
        "sizeBytes": max(0, int(rf.get("sizeBytes") or 0)) if _is_finite_num(rf.get("sizeBytes")) else 0,
        "addedAt": str(rf.get("addedAt") or now_iso).strip()[:60],
        "published": bool(rf.get("published", True)),
    }
    if rf.get("source"):
        out["source"] = str(rf.get("source") or "").strip()[:60]
    if rf.get("studioItemId"):
        out["studioItemId"] = _safe_entity_id(rf.get("studioItemId"), "sl")
    return out


def _normalize_lecture(rl: dict, idx: int, now_iso: str):
    if not isinstance(rl, dict):
        return None
    title = str(rl.get("title") or "").strip()[:200]
    if not title:
        return None
    raw_files = rl.get("files") if isinstance(rl.get("files"), list) else []
    files = []
    for rf in raw_files[:12]:
        nf = _normalize_file(rf, now_iso)
        if nf is not None:
            files.append(nf)
    raw_num = rl.get("number")
    number = int(raw_num) if _is_finite_num(raw_num) and int(raw_num) >= 1 else idx + 1
    out = {
        "id": _safe_entity_id(rl.get("id"), "cat_lec"),
        "title": title,
        "number": number,
        "notes": str(rl.get("notes") or "").strip()[:2000],
        "files": files,
        "published": bool(rl.get("published", True)),
        "updatedAt": str(rl.get("updatedAt") or now_iso).strip()[:60],
    }
    for extra_k, max_len in (("type", 40), ("instructor", 120), ("folder", 120)):
        if rl.get(extra_k):
            out[extra_k] = str(rl.get(extra_k) or "").strip()[:max_len]
    if "pinned" in rl:
        out["pinned"] = bool(rl.get("pinned"))
    return out


def _normalize_schedule_item(rs: dict, now_iso: str):
    if not isinstance(rs, dict):
        return None
    title = str(rs.get("title") or "").strip()[:200]
    if not title:
        return None
    s_type = str(rs.get("type") or "assignment").strip().lower()
    if s_type not in ALLOWED_SCHEDULE_TYPES:
        s_type = "assignment"
    prio = str(rs.get("priority") or "medium").strip().lower()
    if prio not in ALLOWED_PRIORITIES:
        prio = "medium"
    out = {
        "id": _safe_entity_id(rs.get("id"), "cat_sch"),
        "title": title,
        "type": s_type,
        "dueAt": str(rs.get("dueAt") or "").strip()[:60],
        "location": str(rs.get("location") or "").strip()[:200],
        "notes": str(rs.get("notes") or "").strip()[:2000],
        "priority": prio,
        "published": bool(rs.get("published", True)),
        "updatedAt": str(rs.get("updatedAt") or now_iso).strip()[:60],
    }
    for extra_k, max_len in (("date", 16), ("endDate", 16), ("time", 12)):
        if rs.get(extra_k):
            out[extra_k] = str(rs.get(extra_k) or "").strip()[:max_len]
    return out


def normalize_catalog(raw) -> dict:
    """Sanitizes a catalog dict while preserving empty courses list (zero sample data)."""
    now_iso = _iso_now()
    if not isinstance(raw, dict):
        return default_catalog()
    raw_courses = raw.get("courses") if isinstance(raw.get("courses"), list) else []
    courses = []
    for rc in raw_courses[:80]:
        if not isinstance(rc, dict):
            continue
        cid = str(rc.get("id") or _safe_id("cat")).strip()[:64]
        name = str(rc.get("name") or "").strip()[:120]
        if not cid or not name or cid.lower() in FORBIDDEN_KEYS:
            continue
        raw_lectures = rc.get("lectures") if isinstance(rc.get("lectures"), list) else []
        lectures = []
        for idx, rl in enumerate(raw_lectures[:80]):
            nl = _normalize_lecture(rl, idx, now_iso)
            if nl is not None:
                lectures.append(nl)
        raw_sched = rc.get("schedule") if isinstance(rc.get("schedule"), list) else []
        schedule = []
        for rs in raw_sched[:60]:
            ns = _normalize_schedule_item(rs, now_iso)
            if ns is not None:
                schedule.append(ns)
        raw_ver = rc.get("version")
        c_ver = max(1, int(raw_ver)) if _is_finite_num(raw_ver) else 1
        idx_c = len(courses)
        courses.append({
            "id": cid,
            "code": str(rc.get("code") or "").strip().upper()[:24],
            "name": name,
            "instructor": str(rc.get("instructor") or "").strip()[:120],
            "department": str(rc.get("department") or "").strip()[:120],
            "color": _sanitize_hex_color(rc.get("color"), COURSE_COLORS[idx_c % len(COURSE_COLORS)]),
            "icon": str(rc.get("icon") or COURSE_ICONS[idx_c % len(COURSE_ICONS)]).strip()[:40],
            "teamsChannel": str(rc.get("teamsChannel") or "").strip()[:120],
            "whatsappGroup": str(rc.get("whatsappGroup") or "").strip()[:120],
            "scheduleSummary": str(rc.get("scheduleSummary") or "").strip()[:240],
            "published": bool(rc.get("published", True)),
            "version": c_ver,
            "updatedAt": str(rc.get("updatedAt") or now_iso).strip()[:60],
            "lectures": lectures,
            "schedule": schedule,
        })

    raw_cat_ver = raw.get("version")
    cat_ver = max(1, int(raw_cat_ver)) if _is_finite_num(raw_cat_ver) else 1
    return {
        "version": cat_ver,
        "updatedAt": str(raw.get("updatedAt") or now_iso).strip()[:60],
        "courses": courses,
    }


def normalize_enrolled_course_ids(raw) -> list:
    if not isinstance(raw, list):
        return []
    out = []
    seen = set()
    for item in raw[:100]:
        cid = str(item or "").strip()[:64]
        if not cid or cid.lower() in FORBIDDEN_KEYS or cid in seen:
            continue
        seen.add(cid)
        out.append(cid)
    return out


def compute_catalog_delta(local_course_versions: dict, catalog: dict, enrolled_course_ids: list) -> dict:
    """Computes which enrolled courses have a newer version in the central catalog."""
    cat = catalog if isinstance(catalog, dict) else default_catalog()
    loc_vers = local_course_versions if isinstance(local_course_versions, dict) else {}
    enrolled_set = set(normalize_enrolled_course_ids(enrolled_course_ids))
    changed_ids = []
    for course in cat.get("courses") or []:
        cid = str(course.get("id") or "")
        if cid not in enrolled_set:
            continue
        local_ver_raw = loc_vers.get(cid, 0)
        local_ver = int(local_ver_raw) if _is_finite_num(local_ver_raw) else 0
        remote_ver = int(course.get("version") or 1) if _is_finite_num(course.get("version")) else 1
        if remote_ver > local_ver:
            changed_ids.append(cid)
    return {
        "needsUpdate": len(changed_ids) > 0,
        "changedCourseIds": changed_ids,
        "catalogVersion": int(cat.get("version") or 1),
        "updatedAt": str(cat.get("updatedAt") or _iso_now()),
    }


def _find_or_create_user_course(db: dict, cat_course: dict, sem_id: str, now_iso: str) -> tuple:
    courses = db.setdefault("courses", [])
    cat_id = cat_course["id"]
    cat_code = _norm_text(cat_course.get("code"))
    cat_name = _norm_text(cat_course.get("name"))
    user_course = None
    for c in courses:
        if not isinstance(c, dict):
            continue
        if (
            c.get("catalogCourseId") == cat_id
            or (cat_code and _norm_text(c.get("code")) == cat_code)
            or (cat_name and _norm_text(c.get("name")) == cat_name)
        ):
            user_course = c
            break
    if user_course is None:
        idx = len(courses)
        user_course = {
            "id": _safe_id("crs"),
            "semesterId": sem_id,
            "name": cat_course["name"],
            "code": cat_course.get("code") or "",
            "color": cat_course.get("color") or COURSE_COLORS[idx % len(COURSE_COLORS)],
            "icon": cat_course.get("icon") or COURSE_ICONS[idx % len(COURSE_ICONS)],
            "teamsChannel": cat_course.get("teamsChannel") or "",
            "whatsappGroup": cat_course.get("whatsappGroup") or "",
            "catalogCourseId": cat_id,
            "catalogVersion": int(cat_course.get("version") or 1),
            "createdAt": now_iso,
            "updatedAt": now_iso,
        }
        courses.append(user_course)
        return user_course, True
    user_course["catalogCourseId"] = cat_id
    user_course["catalogVersion"] = int(cat_course.get("version") or 1)
    if not user_course.get("teamsChannel") and cat_course.get("teamsChannel"):
        user_course["teamsChannel"] = cat_course["teamsChannel"]
    if not user_course.get("whatsappGroup") and cat_course.get("whatsappGroup"):
        user_course["whatsappGroup"] = cat_course["whatsappGroup"]
    user_course["updatedAt"] = now_iso
    return user_course, False


def _merge_lecture(tasks: list, user_course: dict, cat_course: dict, lec: dict, sem_id: str, now_iso: str) -> str:
    lec_id = lec.get("id") or ""
    cat_atts = [
        {
            "id": f.get("id") or _safe_id("att"),
            "name": f.get("name") or "file.pdf",
            "originalUrl": f.get("url") or "",
            "mimeType": f.get("mimeType") or "application/pdf",
            "sizeBytes": int(f.get("sizeBytes") or 0),
        }
        for f in (lec.get("files") or [])
    ]
    existing = None
    for t in tasks:
        if not isinstance(t, dict):
            continue
        if (lec_id and t.get("catalogItemId") == lec_id) or (
            t.get("courseId") == user_course["id"]
            and t.get("type") == "material"
            and t.get("title") == lec.get("title")
        ):
            existing = t
            break
    if existing is not None:
        existing["catalogCourseId"] = cat_course["id"]
        existing["catalogItemId"] = lec_id
        existing["title"] = lec.get("title") or existing.get("title") or ""
        if lec.get("notes") and not existing.get("notes"):
            existing["notes"] = lec["notes"]
        atts = existing.setdefault("attachments", [])
        seen_keys = {a.get("originalUrl") or a.get("name") for a in atts if isinstance(a, dict)}
        for att in cat_atts:
            key = att.get("originalUrl") or att.get("name")
            if key and key not in seen_keys:
                atts.append(att)
                seen_keys.add(key)
        existing["updatedAt"] = now_iso
        return "updated"

    src_name = f"كتالوج {cat_course.get('code') or cat_course.get('name')}"
    tasks.append({
        "id": _safe_id("tsk"),
        "semesterId": user_course.get("semesterId") or sem_id,
        "courseId": user_course["id"],
        "title": lec.get("title") or "",
        "author": cat_course.get("instructor") or "كتالوج مسار",
        "type": "material",
        "status": "todo",
        "priority": "low",
        "dueAt": "",
        "location": "",
        "seatNumber": "",
        "reviewed": False,
        "notes": lec.get("notes") or "",
        "originalMessage": "",
        "sourceType": "catalog",
        "sourceName": src_name,
        "whatsappGroup": cat_course.get("whatsappGroup") or "",
        "externalMessageId": f"catalog:{lec_id}",
        "catalogCourseId": cat_course["id"],
        "catalogItemId": lec_id,
        "sources": [{"sourceType": "catalog", "sourceName": src_name, "capturedAt": now_iso}],
        "requirements": [],
        "attachments": cat_atts,
        "studyBlocks": [],
        "estimatedMinutes": 60,
        "snoozedUntil": "",
        "sentReminderKeys": [],
        "completedAt": "",
        "createdAt": now_iso,
        "updatedAt": now_iso,
    })
    return "added"


def _merge_schedule_item(
    tasks: list,
    user_course: dict,
    cat_course: dict,
    item: dict,
    sem_id: str,
    free_slots: list,
    now_iso: str,
    generate_blocks_fn=None,
) -> str:
    item_id = item.get("id") or ""
    existing = next((t for t in tasks if isinstance(t, dict) and item_id and t.get("catalogItemId") == item_id), None)
    if existing is not None:
        existing["title"] = item.get("title") or existing.get("title") or ""
        if item.get("location"):
            existing["location"] = item["location"]
        if item.get("notes") and not existing.get("notes"):
            existing["notes"] = item["notes"]
        new_due = str(item.get("dueAt") or "").strip()
        old_due = str(existing.get("dueAt") or "").strip()
        if new_due and new_due != old_due:
            if old_due:
                hist = existing.setdefault("deadlineHistory", [])
                hist.append({
                    "previousDueAt": old_due,
                    "newDueAt": new_due,
                    "changedAt": now_iso,
                    "sourceName": "تحديث كتالوج مسار",
                })
            existing["dueAt"] = new_due
            if existing.get("status") != "done" and callable(generate_blocks_fn):
                existing["studyBlocks"] = generate_blocks_fn(existing, free_slots)
        existing["updatedAt"] = now_iso
        return "updated"

    item_type = item.get("type") or "assignment"
    prio = item.get("priority") or ("high" if item_type in ("exam", "quiz") else "medium")
    src_name = f"كتالوج {cat_course.get('code') or cat_course.get('name')}"
    new_task = {
        "id": _safe_id("tsk"),
        "semesterId": user_course.get("semesterId") or sem_id,
        "courseId": user_course["id"],
        "title": item.get("title") or "",
        "author": cat_course.get("instructor") or "كتالوج مسار",
        "type": item_type,
        "status": "todo",
        "priority": prio,
        "dueAt": item.get("dueAt") or "",
        "location": item.get("location") or "",
        "seatNumber": "",
        "reviewed": False,
        "notes": item.get("notes") or "",
        "originalMessage": "",
        "sourceType": "catalog",
        "sourceName": src_name,
        "whatsappGroup": cat_course.get("whatsappGroup") or "",
        "externalMessageId": f"catalog:{item_id}",
        "catalogCourseId": cat_course["id"],
        "catalogItemId": item_id,
        "sources": [{"sourceType": "catalog", "sourceName": src_name, "capturedAt": now_iso}],
        "requirements": [],
        "attachments": [],
        "deadlineHistory": [],
        "studyBlocks": [],
        "estimatedMinutes": 240 if item_type == "exam" else 120,
        "snoozedUntil": "",
        "sentReminderKeys": [],
        "completedAt": "",
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    if new_task["dueAt"] and callable(generate_blocks_fn):
        new_task["studyBlocks"] = generate_blocks_fn(new_task, free_slots)
    tasks.append(new_task)
    return "added"


def merge_catalog_into_user_state(
    db: dict,
    catalog: dict,
    enrolled_course_ids: list,
    generate_blocks_fn=None,
) -> dict:
    """
    Non-destructively merges enrolled catalog courses, lectures, PDFs, and schedules
    into db. NEVER overwrites personal progress (reviewed, status, completedAt,
    studyNotes, courseGrades, or user-created tasks/attachments).
    """
    now_iso = _iso_now()
    settings = db.get("settings") or {}
    semesters = db.get("semesters") or []
    default_sem = semesters[0]["id"] if semesters and isinstance(semesters[0], dict) else "sem_current"
    sem_id = settings.get("activeSemesterId") or default_sem
    free_slots = settings.get("freeSlots") or []

    prev_enrolled = set(normalize_enrolled_course_ids(db.get("enrolledCourseIds")))
    clean_enrolled = normalize_enrolled_course_ids(enrolled_course_ids)
    enrolled_set = set(clean_enrolled)
    db["enrolledCourseIds"] = clean_enrolled

    catalog_by_id = {
        c["id"]: c
        for c in ((catalog or {}).get("courses") or [])
        if isinstance(c, dict) and c.get("id")
    }
    unenrolled_cat_ids = (prev_enrolled | set(catalog_by_id.keys())) - enrolled_set
    unenrolled_course_id_hints = {f"crs_cat_{cid}" for cid in unenrolled_cat_ids}

    deleted_ids = db.get("deletedIds")
    if not isinstance(deleted_ids, dict):
        deleted_ids = {}
        db["deletedIds"] = deleted_ids

    courses_list = db.setdefault("courses", [])
    removed_course_ids = set()
    kept_courses = []
    courses_removed = 0
    for c in courses_list:
        if not isinstance(c, dict):
            continue
        cid_val = str(c.get("id") or "")
        cat_ref = str(c.get("catalogCourseId") or "")
        if (cat_ref and cat_ref in unenrolled_cat_ids) or (cid_val in unenrolled_course_id_hints):
            if cid_val:
                removed_course_ids.add(cid_val)
                deleted_ids[cid_val] = now_iso
            courses_removed += 1
        else:
            kept_courses.append(c)
    db["courses"] = kept_courses

    tasks = db.setdefault("tasks", [])
    kept_tasks = []
    items_removed = 0
    for t in tasks:
        if not isinstance(t, dict):
            continue
        tid_val = str(t.get("id") or "")
        t_cat_ref = str(t.get("catalogCourseId") or "")
        t_cid = str(t.get("courseId") or "")
        if (t_cat_ref and t_cat_ref in unenrolled_cat_ids) or (t_cid and t_cid in removed_course_ids):
            if tid_val:
                deleted_ids[tid_val] = now_iso
            items_removed += 1
        else:
            kept_tasks.append(t)
    db["tasks"] = kept_tasks
    tasks = db["tasks"]

    courses_added = 0
    courses_updated = 0
    items_added = 0
    items_updated = 0

    for cat_id in clean_enrolled:
        cat_course = catalog_by_id.get(cat_id)
        if not cat_course:
            continue
        user_course, created = _find_or_create_user_course(db, cat_course, sem_id, now_iso)
        if user_course.get("id"):
            deleted_ids.pop(str(user_course["id"]), None)
        if created:
            courses_added += 1
        else:
            courses_updated += 1

        for lec in cat_course.get("lectures") or []:
            if not isinstance(lec, dict) or lec.get("published") is False:
                continue
            pub_lec = dict(lec)
            pub_lec["files"] = [
                f for f in (lec.get("files") or [])
                if isinstance(f, dict) and f.get("published") is not False
            ]
            res = _merge_lecture(tasks, user_course, cat_course, pub_lec, sem_id, now_iso)
            lec_id = str(pub_lec.get("id") or "")
            if lec_id:
                deleted_ids.pop(f"tsk_cat_{lec_id}", None)
                for mt in tasks:
                    if isinstance(mt, dict) and mt.get("catalogItemId") == lec_id and mt.get("id"):
                        deleted_ids.pop(str(mt["id"]), None)
            if res == "added":
                items_added += 1
            else:
                items_updated += 1

        for item in cat_course.get("schedule") or []:
            if not isinstance(item, dict) or item.get("published") is False:
                continue
            res = _merge_schedule_item(
                tasks, user_course, cat_course, item, sem_id, free_slots, now_iso, generate_blocks_fn
            )
            sch_id = str(item.get("id") or "")
            if sch_id:
                deleted_ids.pop(f"tsk_cat_{sch_id}", None)
                for mt in tasks:
                    if isinstance(mt, dict) and mt.get("catalogItemId") == sch_id and mt.get("id"):
                        deleted_ids.pop(str(mt["id"]), None)
            if res == "added":
                items_added += 1
            else:
                items_updated += 1

    if courses_removed > 0 or items_removed > 0 or prev_enrolled != enrolled_set:
        db.setdefault("settings", {})["updatedAt"] = now_iso

    return {
        "coursesAdded": courses_added,
        "coursesUpdated": courses_updated,
        "coursesRemoved": courses_removed,
        "itemsAdded": items_added,
        "itemsUpdated": items_updated,
        "itemsRemoved": items_removed,
        "totalEnrolled": len(clean_enrolled),
    }


def merge_catalog_objects(local_catalog, cloud_catalog) -> tuple:
    """
    Merges two catalog objects, preferring higher version, then newer updatedAt.
    Returns (merged_catalog, pulled_bool, local_newer_bool).
    """
    loc = normalize_catalog(local_catalog)
    cld = normalize_catalog(cloud_catalog) if isinstance(cloud_catalog, dict) else None
    if cld is None:
        return loc, False, bool(loc.get("courses"))

    loc_has = bool(loc.get("courses"))
    cld_has = bool(cld.get("courses"))
    if loc_has and not cld_has:
        return loc, False, True
    if cld_has and not loc_has:
        return cld, True, False

    loc_ver = int(loc.get("version") or 1)
    cld_ver = int(cld.get("version") or 1)
    if cld_ver > loc_ver:
        return cld, True, False
    if loc_ver > cld_ver:
        return loc, False, True

    loc_ts = _parse_iso_ts(loc.get("updatedAt") or "")
    cld_ts = _parse_iso_ts(cld.get("updatedAt") or "")
    if cld_ts > loc_ts + 0.5:
        return cld, True, False
    if loc_ts > cld_ts + 0.5:
        return loc, False, True
    return loc, False, False


def _match_catalog_course(courses: list, raw_name: str, code: str):
    n_name = _norm_text(raw_name)
    n_code = _norm_text(code)
    for c in courses:
        if (
            _norm_text(c.get("name")) == n_name
            or (n_code and _norm_text(c.get("code")) == n_code)
            or (c.get("teamsChannel") and _norm_text(c.get("teamsChannel")) == n_name)
        ):
            return c
    return None


def import_extension_courses_to_catalog(
    catalog: dict,
    incoming_courses: list,
    default_published: bool = True,
) -> dict:
    """
    Idempotently imports courses/lectures/files pulled by the browser extension into catalog.
    Mutates catalog in place and bumps version only on change.
    """
    now_iso = _iso_now()
    courses = catalog.setdefault("courses", [])
    courses_created = 0
    courses_updated = 0
    lectures_added = 0
    pdfs_added = 0
    catalog_mutated = False

    for raw_course in (incoming_courses or [])[:40]:
        if not isinstance(raw_course, dict):
            continue
        raw_name = str(raw_course.get("name") or "").strip()[:120]
        if not raw_name:
            continue
        raw_code = str(raw_course.get("code") or "").strip().upper()[:24]
        match = COURSE_CODE_RE.search(raw_name)
        code = raw_code or (re.sub(r"\s+", "", match.group(1)).upper() if match else "")

        target = _match_catalog_course(courses, raw_name, code)
        course_created_now = False
        course_changed = False

        if target is None:
            idx = len(courses)
            slug = (
                f"cat_{re.sub(r'[^a-z0-9]+', '', code.lower())}_{secrets.token_hex(2)}"
                if code
                else _safe_id("cat")
            )
            target = {
                "id": slug,
                "code": code or f"CRS{100 + idx}",
                "name": raw_name,
                "instructor": "",
                "department": "مزامنة من إضافة Teams",
                "color": COURSE_COLORS[idx % len(COURSE_COLORS)],
                "icon": COURSE_ICONS[idx % len(COURSE_ICONS)],
                "teamsChannel": str(raw_course.get("teamsChannel") or raw_name).strip()[:120],
                "whatsappGroup": "",
                "scheduleSummary": "",
                "published": bool(default_published),
                "version": 1,
                "updatedAt": now_iso,
                "lectures": [],
                "schedule": [],
            }
            courses.append(target)
            courses_created += 1
            course_created_now = True
            course_changed = True

        target_lectures = target.setdefault("lectures", [])
        for raw_lec in (raw_course.get("lectures") or [])[:120]:
            if not isinstance(raw_lec, dict):
                continue
            lec_title = str(raw_lec.get("title") or "").strip()[:200]
            if not lec_title:
                continue
            incoming_files = []
            for rf in (raw_lec.get("files") or [])[:10]:
                if not isinstance(rf, dict):
                    continue
                fname = str(rf.get("name") or "").strip()[:160]
                if not fname:
                    continue
                safe_u = _sanitize_url(rf.get("url"))
                if not safe_u:
                    continue
                default_mime = "application/pdf" if fname.lower().endswith(".pdf") else "application/octet-stream"
                incoming_files.append({
                    "id": _safe_id("cat_pdf"),
                    "name": fname,
                    "url": safe_u,
                    "mimeType": str(rf.get("mimeType") or default_mime).strip()[:100],
                    "sizeBytes": max(0, int(rf.get("sizeBytes") or 0)) if _is_finite_num(rf.get("sizeBytes")) else 0,
                    "addedAt": now_iso,
                })

            existing_lec = next(
                (l for l in target_lectures if _norm_text(l.get("title")) == _norm_text(lec_title)),
                None,
            )
            if existing_lec is not None:
                lec_files = existing_lec.setdefault("files", [])
                seen = {f.get("url") or _norm_text(f.get("name")) for f in lec_files}
                lec_changed = False
                for nf in incoming_files:
                    fkey = nf.get("url") or _norm_text(nf.get("name"))
                    if fkey not in seen:
                        lec_files.append(nf)
                        seen.add(fkey)
                        pdfs_added += 1
                        lec_changed = True
                        course_changed = True
                if lec_changed:
                    existing_lec["updatedAt"] = now_iso
            else:
                folder = str(raw_lec.get("folder") or "").strip()
                notes = str(raw_lec.get("notes") or (f"المجلد: {folder}" if folder else "")).strip()[:1000]
                target_lectures.append({
                    "id": _safe_id("cat_lec"),
                    "number": len(target_lectures) + 1,
                    "title": lec_title,
                    "notes": notes,
                    "files": incoming_files,
                    "updatedAt": now_iso,
                })
                lectures_added += 1
                pdfs_added += len(incoming_files)
                course_changed = True

        if course_changed:
            if not course_created_now:
                target["version"] = int(target.get("version") or 1) + 1
                courses_updated += 1
            target["updatedAt"] = now_iso
            catalog_mutated = True

    if catalog_mutated:
        catalog["version"] = int(catalog.get("version") or 1) + 1
        catalog["updatedAt"] = now_iso

    return {
        "coursesCreated": courses_created,
        "coursesUpdated": courses_updated,
        "lecturesAdded": lectures_added,
        "pdfsAdded": pdfs_added,
        "catalogVersion": int(catalog.get("version") or 1),
    }


def _match_catalog_for_user_course(courses: list, user_course: dict):
    cat_id = str(user_course.get("catalogCourseId") or "").strip()
    if cat_id:
        found = next((c for c in courses if c.get("id") == cat_id), None)
        if found is not None:
            return found
    return _match_catalog_course(courses, user_course.get("name") or "", user_course.get("code") or "")


def _attachment_to_catalog_file(att: dict, now_iso: str):
    if not isinstance(att, dict):
        return None
    name = str(att.get("name") or "").strip()[:160]
    if not name:
        return None
    local_fid = str(att.get("localFileId") or "").strip()
    candidate_url = f"/api/files/{local_fid}" if local_fid else str(att.get("originalUrl") or "")
    safe_u = _sanitize_url(candidate_url) or _sanitize_url(att.get("originalUrl"))
    if not safe_u:
        return None
    default_mime = "application/pdf" if name.lower().endswith(".pdf") else "application/octet-stream"
    return {
        "id": _safe_id("cat_pdf"),
        "name": name,
        "url": safe_u,
        "mimeType": str(att.get("mimeType") or default_mime).strip()[:100],
        "sizeBytes": max(0, int(att.get("sizeBytes") or 0)) if _is_finite_num(att.get("sizeBytes")) else 0,
        "addedAt": now_iso,
    }


def summarize_local_courses_for_catalog(db: dict) -> list:
    """Summarizes user's local courses so Admin can publish them in one click."""
    catalog_courses = ((db or {}).get("catalog") or {}).get("courses") or []
    tasks = (db or {}).get("tasks") or []
    out = []
    for uc in (db or {}).get("courses") or []:
        if not isinstance(uc, dict) or not uc.get("id"):
            continue
        uid = str(uc["id"])
        c_tasks = [t for t in tasks if isinstance(t, dict) and str(t.get("courseId") or "") == uid]
        mat_count = 0
        pdf_count = 0
        sched_count = 0
        for t in c_tasks:
            t_type = str(t.get("type") or "").lower()
            atts = t.get("attachments") if isinstance(t.get("attachments"), list) else []
            if t_type == "material" or atts:
                mat_count += 1
                pdf_count += sum(
                    1 for a in atts
                    if isinstance(a, dict) and str(a.get("name") or "").lower().endswith(".pdf")
                )
            if t_type in ALLOWED_SCHEDULE_TYPES:
                sched_count += 1
        matched = _match_catalog_for_user_course(catalog_courses, uc)
        out.append({
            "id": uid,
            "semesterId": str(uc.get("semesterId") or ""),
            "code": str(uc.get("code") or ""),
            "name": str(uc.get("name") or ""),
            "color": _sanitize_hex_color(uc.get("color"), "#7751ce"),
            "materialsCount": mat_count,
            "pdfsCount": pdf_count,
            "scheduleCount": sched_count,
            "alreadyInCatalog": matched is not None,
            "catalogCourseId": str(matched.get("id") or "") if matched else "",
            "catalogPublished": bool(matched.get("published", True)) if matched else False,
        })
    return out


def publish_local_courses_to_catalog(
    db: dict,
    course_ids: list,
    include_materials: bool = True,
    include_schedule: bool = True,
    published: bool = True,
    task_ids: list = None,
) -> dict:
    """
    Publishes selected local user courses (with optional materials/PDFs & schedule items)
    into the central catalog idempotently. Never mutates user's personal progress.
    """
    now_iso = _iso_now()
    catalog = db.setdefault("catalog", default_catalog())
    cat_courses = catalog.setdefault("courses", [])
    user_courses = db.get("courses") or []
    all_tasks = db.get("tasks") or []
    wanted_course_ids = {str(x or "").strip() for x in (course_ids or []) if str(x or "").strip()}
    wanted_task_ids = (
        {str(x or "").strip() for x in task_ids if str(x or "").strip()}
        if isinstance(task_ids, list) and len(task_ids) > 0
        else None
    )

    courses_created = 0
    courses_updated = 0
    lectures_added = 0
    pdfs_added = 0
    schedule_added = 0
    catalog_mutated = False

    for uc in user_courses:
        if not isinstance(uc, dict):
            continue
        uid = str(uc.get("id") or "")
        if uid not in wanted_course_ids:
            continue
        target = _match_catalog_for_user_course(cat_courses, uc)
        created_now = False
        changed = False
        if target is None:
            idx = len(cat_courses)
            code = str(uc.get("code") or "").strip().upper()[:24]
            clean_slug = re.sub(r"[^a-z0-9]+", "", code.lower())
            cid = f"cat_{clean_slug}_{secrets.token_hex(2)}" if clean_slug else _safe_id("cat")
            target = {
                "id": cid,
                "code": code or f"CRS{100 + idx}",
                "name": str(uc.get("name") or "").strip()[:120],
                "instructor": "",
                "department": "نُشر من موادي",
                "color": _sanitize_hex_color(uc.get("color"), COURSE_COLORS[idx % len(COURSE_COLORS)]),
                "icon": str(uc.get("icon") or COURSE_ICONS[idx % len(COURSE_ICONS)]).strip()[:40],
                "teamsChannel": str(uc.get("teamsChannel") or "").strip()[:120],
                "whatsappGroup": str(uc.get("whatsappGroup") or "").strip()[:120],
                "scheduleSummary": "",
                "published": bool(published),
                "version": 1,
                "updatedAt": now_iso,
                "lectures": [],
                "schedule": [],
            }
            cat_courses.append(target)
            courses_created += 1
            created_now = True
            changed = True
        elif bool(target.get("published", True)) != bool(published):
            target["published"] = bool(published)
            changed = True

        uc["catalogCourseId"] = target["id"]
        target_lecs = target.setdefault("lectures", [])
        target_sched = target.setdefault("schedule", [])

        for t in all_tasks:
            if not isinstance(t, dict) or str(t.get("courseId") or "") != uid:
                continue
            tid = str(t.get("id") or "")
            if wanted_task_ids is not None and tid not in wanted_task_ids:
                continue
            t_type = str(t.get("type") or "").lower()
            title = str(t.get("title") or "").strip()[:200]
            if not title:
                continue
            atts = t.get("attachments") if isinstance(t.get("attachments"), list) else []

            if include_materials and (t_type == "material" or atts):
                cat_files = [
                    cf for cf in (_attachment_to_catalog_file(a, now_iso) for a in atts[:12])
                    if cf is not None
                ]
                existing_lec = next(
                    (l for l in target_lecs if _norm_text(l.get("title")) == _norm_text(title)),
                    None,
                )
                if existing_lec is not None:
                    lec_files = existing_lec.setdefault("files", [])
                    seen_f = {f.get("url") or _norm_text(f.get("name")) for f in lec_files}
                    lec_changed = False
                    for cf in cat_files:
                        fkey = cf.get("url") or _norm_text(cf.get("name"))
                        if fkey not in seen_f:
                            lec_files.append(cf)
                            seen_f.add(fkey)
                            pdfs_added += 1
                            lec_changed = True
                            changed = True
                    if lec_changed:
                        existing_lec["updatedAt"] = now_iso
                else:
                    target_lecs.append({
                        "id": _safe_id("cat_lec"),
                        "number": len(target_lecs) + 1,
                        "title": title,
                        "notes": str(t.get("notes") or "").strip()[:2000],
                        "files": cat_files,
                        "updatedAt": now_iso,
                    })
                    lectures_added += 1
                    pdfs_added += len(cat_files)
                    changed = True

            if include_schedule and t_type in ALLOWED_SCHEDULE_TYPES:
                cat_item_id = str(t.get("catalogItemId") or "").strip()
                existing_s = next(
                    (
                        s for s in target_sched
                        if (cat_item_id and s.get("id") == cat_item_id)
                        or (s.get("type") == t_type and _norm_text(s.get("title")) == _norm_text(title))
                    ),
                    None,
                )
                new_due = str(t.get("dueAt") or "").strip()[:60]
                new_loc = str(t.get("location") or "").strip()[:200]
                new_notes = str(t.get("notes") or "").strip()[:2000]
                if existing_s is not None:
                    if new_due and new_due != str(existing_s.get("dueAt") or ""):
                        existing_s["dueAt"] = new_due
                        existing_s["updatedAt"] = now_iso
                        changed = True
                    if new_loc and new_loc != str(existing_s.get("location") or ""):
                        existing_s["location"] = new_loc
                        existing_s["updatedAt"] = now_iso
                        changed = True
                else:
                    prio = str(t.get("priority") or "").lower()
                    if prio not in ALLOWED_PRIORITIES:
                        prio = "high" if t_type == "exam" else "medium"
                    target_sched.append({
                        "id": _safe_id("cat_sch"),
                        "title": title,
                        "type": t_type,
                        "dueAt": new_due,
                        "location": new_loc,
                        "notes": new_notes,
                        "priority": prio,
                        "updatedAt": now_iso,
                    })
                    schedule_added += 1
                    changed = True

        if changed:
            if not created_now:
                target["version"] = int(target.get("version") or 1) + 1
                courses_updated += 1
            target["updatedAt"] = now_iso
            catalog_mutated = True
        uc["catalogVersion"] = int(target.get("version") or 1)

    if catalog_mutated:
        catalog["version"] = int(catalog.get("version") or 1) + 1
        catalog["updatedAt"] = now_iso

    return {
        "coursesCreated": courses_created,
        "coursesUpdated": courses_updated,
        "lecturesAdded": lectures_added,
        "pdfsAdded": pdfs_added,
        "scheduleAdded": schedule_added,
        "catalogVersion": int(catalog.get("version") or 1),
    }


# =========================================================
# ADMIN PASSCODE SECURITY (SCRYPT + HMAC BEARER TOKENS)
# =========================================================

def hash_admin_passcode(passcode: str, salt_hex: str = None) -> str:
    clean = str(passcode or "")
    salt = salt_hex if salt_hex else secrets.token_hex(16)
    derived = hashlib.scrypt(
        clean.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    ).hex()
    return f"scrypt${salt}${derived}"


def verify_admin_passcode(passcode: str, stored_hash: str) -> bool:
    m = SCRYPT_HASH_RE.match(str(stored_hash or "").strip())
    if not m:
        return False
    salt, expected_hex = m.group(1), m.group(2)
    try:
        derived = hashlib.scrypt(
            str(passcode or "").encode("utf-8"),
            salt=salt.encode("utf-8"),
            n=SCRYPT_N,
            r=SCRYPT_R,
            p=SCRYPT_P,
            dklen=SCRYPT_DKLEN,
        )
        expected = bytes.fromhex(expected_hex)
        return hmac.compare_digest(derived, expected)
    except Exception:
        return False


def verify_constant_time_secret(candidate: str, expected: str) -> bool:
    a = hashlib.sha256(str(candidate or "").encode("utf-8")).digest()
    b = hashlib.sha256(str(expected or "").encode("utf-8")).digest()
    return hmac.compare_digest(a, b)


def sign_admin_token(secret: str, ttl_ms: int = ADMIN_TOKEN_TTL_MS, now_ms: int = None) -> str:
    sec = str(secret or "")
    if not sec:
        raise ValueError("Admin signing secret must not be empty")
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    exp = now + int(ttl_ms)
    nonce = secrets.token_hex(12)
    payload = f"{exp}.{nonce}"
    sig = hmac.new(sec.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"adm_{payload}.{sig}"


def verify_admin_token(token: str, secret: str, now_ms: int = None) -> bool:
    sec = str(secret or "")
    if not sec:
        return False
    raw = str(token or "").strip()
    if not raw.startswith("adm_"):
        return False
    parts = raw[4:].split(".")
    if len(parts) != 3:
        return False
    exp_str, nonce, sig_hex = parts
    if not nonce or len(sig_hex) != 64:
        return False
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    now = int(now_ms if now_ms is not None else time.time() * 1000)
    if exp <= now:
        return False
    try:
        expected_hex = hmac.new(
            str(secret).encode("utf-8"),
            f"{exp_str}.{nonce}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        return hmac.compare_digest(bytes.fromhex(sig_hex), bytes.fromhex(expected_hex))
    except Exception:
        return False
