#!/usr/bin/env python3
"""
Masar Supabase Cloud Sync Engine (Python stdlib-only)
Zero-dependency REST client for Supabase GoTrue Auth, PostgREST, Postgres RPC,
and Supabase Storage (`user-files`).
Mirrors `firebase_sync.py`'s public API and reuses all proven local/cloud merge helpers
(`build_cloud_snapshot`, `merge_cloud_into_local`, `build_public_catalog_snapshot`,
`build_per_student_grade_payloads`, `build_public_leaderboard_payload`) so ZERO merge
logic changes during the migration.
"""

import datetime
import json
import mimetypes
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import firebase_sync
import grading_leaderboard_engine

STUDENT_ID_DOC_RE = firebase_sync.STUDENT_ID_DOC_RE
MAX_STUDENT_GRADES_BYTES = firebase_sync.MAX_STUDENT_GRADES_BYTES
MAX_PUBLIC_CATALOG_BYTES = firebase_sync.MAX_PUBLIC_CATALOG_BYTES
MAX_PUBLIC_LEADERBOARD_BYTES = firebase_sync.MAX_PUBLIC_LEADERBOARD_BYTES
MAX_PRIVATE_MANIFEST_BYTES = firebase_sync.MAX_PRIVATE_MANIFEST_BYTES
MAX_CLOUD_FILE_BYTES = firebase_sync.MAX_CLOUD_FILE_BYTES
STORAGE_BUCKET = "user-files"
GRADE_UPSERT_BATCH_SIZE = 150

_TOKEN_LOCK = threading.Lock()
_CACHED_SESSION = {
    "accessToken": "",
    "refreshToken": "",
    "rotatedRefreshToken": "",
    "expiresAt": 0.0,
    "url": "",
}


def utc_now_iso() -> str:
    return firebase_sync.utc_now_iso()


_DEFAULT_SB_CONFIG_CACHE = {"loaded": False, "url": "", "publishableKey": ""}


def load_default_supabase_config() -> dict:
    """Reads public URL & publishable key from mobile/supabase-config.js as fallback."""
    if _DEFAULT_SB_CONFIG_CACHE["loaded"]:
        return {
            "url": _DEFAULT_SB_CONFIG_CACHE["url"],
            "publishableKey": _DEFAULT_SB_CONFIG_CACHE["publishableKey"],
        }
    url = ""
    key = ""
    try:
        cfg_path = Path(__file__).resolve().parent.parent / "mobile" / "supabase-config.js"
        if cfg_path.is_file():
            raw = cfg_path.read_text(encoding="utf-8", errors="ignore")
            m_u = re.search(r'"url"\s*:\s*"([^"]+)"', raw)
            m_k = re.search(r'"publishableKey"\s*:\s*"([^"]+)"', raw)
            if m_u:
                url = m_u.group(1).strip().rstrip("/")
            if m_k:
                key = m_k.group(1).strip()
    except Exception:
        pass
    _DEFAULT_SB_CONFIG_CACHE["loaded"] = True
    _DEFAULT_SB_CONFIG_CACHE["url"] = url
    _DEFAULT_SB_CONFIG_CACHE["publishableKey"] = key
    return {"url": url, "publishableKey": key}


def _supabase_creds(db: dict) -> tuple:
    settings = (db or {}).get("settings") or {}
    cfg = settings.get("supabaseConfig") if isinstance(settings.get("supabaseConfig"), dict) else {}
    url = str(cfg.get("url") or "").strip().rstrip("/")
    api_key = str(cfg.get("publishableKey") or cfg.get("anonKey") or "").strip()
    if not (url and api_key):
        defaults = load_default_supabase_config()
        url = url or defaults.get("url", "")
        api_key = api_key or defaults.get("publishableKey", "")
    uid = str(settings.get("supabaseUid") or "").strip()
    refresh_token = str(settings.get("supabaseRefreshToken") or "").strip()
    return url, api_key, uid, refresh_token


def clear_cached_id_token() -> None:
    with _TOKEN_LOCK:
        _CACHED_SESSION["accessToken"] = ""
        _CACHED_SESSION["refreshToken"] = ""
        _CACHED_SESSION["rotatedRefreshToken"] = ""
        _CACHED_SESSION["expiresAt"] = 0.0
        _CACHED_SESSION["url"] = ""


def pop_rotated_refresh_token(expected_old: str = "") -> str:
    with _TOKEN_LOCK:
        new_rt = str(_CACHED_SESSION.get("rotatedRefreshToken") or "").strip()
        if not new_rt:
            return ""
        if expected_old and new_rt == expected_old:
            _CACHED_SESSION["rotatedRefreshToken"] = ""
            return ""
        _CACHED_SESSION["rotatedRefreshToken"] = ""
        return new_rt


def _http_json(
    url: str,
    method: str = "GET",
    headers: dict = None,
    body_obj=None,
    timeout: int = 20,
    allow_empty: bool = False,
):
    hdrs = dict(headers or {})
    data = None
    if body_obj is not None:
        data = json.dumps(body_obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace").strip()
            if not raw:
                return None if allow_empty else {}
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        raise RuntimeError(f"Supabase {method} {e.code}: {detail}")


def _base_headers(api_key: str, access_token: str = "", extra: dict = None) -> dict:
    hdrs = {
        "apikey": api_key,
        "Authorization": f"Bearer {access_token or api_key}",
    }
    if extra:
        hdrs.update(extra)
    return hdrs


def exchange_refresh_token(url: str, api_key: str, refresh_token: str, force: bool = False) -> str:
    base = str(url or "").strip().rstrip("/")
    rt = str(refresh_token or "").strip()
    if not (base and api_key and rt):
        raise RuntimeError("Missing Supabase credentials")
    now = time.time()
    with _TOKEN_LOCK:
        if (
            not force
            and _CACHED_SESSION["accessToken"]
            and _CACHED_SESSION["url"] == base
            and _CACHED_SESSION["refreshToken"] == rt
            and _CACHED_SESSION["expiresAt"] > now + 60
        ):
            return _CACHED_SESSION["accessToken"]

    res = _http_json(
        f"{base}/auth/v1/token?grant_type=refresh_token",
        method="POST",
        headers={"apikey": api_key, "Content-Type": "application/json"},
        body_obj={"refresh_token": rt},
        timeout=15,
    )
    access_tok = str((res or {}).get("access_token") or "").strip()
    new_rt = str((res or {}).get("refresh_token") or rt).strip()
    expires_in = int((res or {}).get("expires_in") or 3600)
    if not access_tok:
        raise RuntimeError("Supabase token refresh returned empty access_token")
    with _TOKEN_LOCK:
        _CACHED_SESSION["accessToken"] = access_tok
        _CACHED_SESSION["refreshToken"] = rt
        _CACHED_SESSION["url"] = base
        _CACHED_SESSION["expiresAt"] = time.time() + max(120, expires_in)
        if new_rt and new_rt != rt:
            _CACHED_SESSION["rotatedRefreshToken"] = new_rt
    return access_tok


def sign_in_with_password(url: str, api_key: str, email: str, password: str) -> dict:
    base = str(url or "").strip().rstrip("/")
    res = _http_json(
        f"{base}/auth/v1/token?grant_type=password",
        method="POST",
        headers={"apikey": api_key, "Content-Type": "application/json"},
        body_obj={"email": str(email or "").strip(), "password": str(password or "")},
        timeout=15,
    )
    user = (res or {}).get("user") or {}
    return {
        "ok": bool((res or {}).get("access_token")),
        "uid": str(user.get("id") or "").strip(),
        "email": str(user.get("email") or email or "").strip(),
        "accessToken": str((res or {}).get("access_token") or "").strip(),
        "refreshToken": str((res or {}).get("refresh_token") or "").strip(),
    }


def _persist_rotated_token_if_any(db: dict) -> None:
    old_rt = str(((db or {}).get("settings") or {}).get("supabaseRefreshToken") or "").strip()
    new_rt = pop_rotated_refresh_token(old_rt)
    if new_rt and isinstance((db or {}).get("settings"), dict):
        db["settings"]["supabaseRefreshToken"] = new_rt


def _rest_select(url: str, api_key: str, access_token: str, table: str, query: str = "") -> list:
    qs = f"?{query}" if query else ""
    res = _http_json(
        f"{url}/rest/v1/{table}{qs}",
        method="GET",
        headers=_base_headers(api_key, access_token),
        allow_empty=True,
    )
    return res if isinstance(res, list) else []


def _rest_upsert(url: str, api_key: str, access_token: str, table: str, rows, on_conflict: str = ""):
    qs = f"?on_conflict={urllib.parse.quote(on_conflict, safe=',')}" if on_conflict else ""
    return _http_json(
        f"{url}/rest/v1/{table}{qs}",
        method="POST",
        headers=_base_headers(
            api_key,
            access_token,
            extra={"Prefer": "resolution=merge-duplicates,return=minimal"},
        ),
        body_obj=rows,
        timeout=30,
        allow_empty=True,
    )


def _rest_patch(url: str, api_key: str, access_token: str, table: str, query: str, body_obj: dict):
    qs = f"?{query}" if query else ""
    return _http_json(
        f"{url}/rest/v1/{table}{qs}",
        method="PATCH",
        headers=_base_headers(
            api_key,
            access_token,
            extra={"Prefer": "return=representation"},
        ),
        body_obj=body_obj,
        timeout=25,
        allow_empty=True,
    )


def _rpc(url: str, api_key: str, access_token: str, fn_name: str, payload: dict = None):
    return _http_json(
        f"{url}/rest/v1/rpc/{urllib.parse.quote(fn_name, safe='')}",
        method="POST",
        headers=_base_headers(api_key, access_token),
        body_obj=payload or {},
        timeout=25,
        allow_empty=True,
    )


def _with_token(db: dict, id_token: str, fn):
    url, api_key, uid, rt = _supabase_creds(db)
    if not (url and api_key and rt):
        return None, "Supabase cloud sync not signed in"
    tok = id_token or exchange_refresh_token(url, api_key, rt)
    try:
        out = fn(url, api_key, uid, tok)
    except Exception as exc:
        msg = str(exc)
        if " 401:" in msg or "JWT expired" in msg:
            tok = exchange_refresh_token(url, api_key, rt, force=True)
            out = fn(url, api_key, uid, tok)
        else:
            raise
    _persist_rotated_token_if_any(db)
    return out, ""


def sync_admin_config_doc(db: dict, id_token: str = "") -> dict:
    url, api_key, uid, rt = _supabase_creds(db)
    if not (url and api_key and uid and rt):
        return {"ok": False, "skipped": True, "error": "Supabase not signed in"}
    try:
        admin_uids = [
            str(x).strip()
            for x in (((db or {}).get("settings") or {}).get("adminCloudUids") or [])
            if str(x).strip() and str(x).strip() != uid
        ][:5]

        def _run(u, k, my_uid, tok):
            try:
                _rpc(u, k, tok, "ensure_owner_bootstrap")
            except Exception:
                pass
            existing = _rest_select(u, k, tok, "admin_config", "id=eq.1&select=owner_uid,admin_uids")
            now_s = utc_now_iso()
            if existing:
                _http_json(
                    f"{u}/rest/v1/admin_config?id=eq.1",
                    method="PATCH",
                    headers=_base_headers(k, tok, {"Prefer": "return=minimal"}),
                    body_obj={"admin_uids": admin_uids, "updated_at": now_s},
                    allow_empty=True,
                )
            else:
                _rest_upsert(
                    u,
                    k,
                    tok,
                    "admin_config",
                    [{"id": 1, "owner_uid": my_uid, "admin_uids": admin_uids, "updated_at": now_s}],
                    on_conflict="id",
                )
            return {"ok": True, "ownerUid": my_uid, "adminUids": admin_uids}

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_public_catalog(db: dict, id_token: str = "") -> dict:
    snap = firebase_sync.build_public_catalog_snapshot(db)
    raw_bytes = len(json.dumps(snap, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_PUBLIC_CATALOG_BYTES:
        return {"ok": False, "error": f"Public catalog too large ({raw_bytes} bytes > {MAX_PUBLIC_CATALOG_BYTES})"}
    try:
        def _run(u, k, _uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "public_catalog",
                [{
                    "id": 1,
                    "payload": snap,
                    "version": int(snap.get("version") or 1),
                    "updated_at": str(snap.get("updatedAt") or utc_now_iso())[:40],
                }],
                on_conflict="id",
            )
            return {"ok": True, "bytes": raw_bytes, "version": int(snap.get("version") or 1)}

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "skipped": True, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def pull_public_catalog(url: str, api_key: str, access_token: str) -> tuple:
    rows = _rest_select(url, api_key, access_token, "public_catalog", "id=eq.1&select=payload,version,updated_at")
    if not rows:
        return None, 0
    row = rows[0]
    payload = row.get("payload") if isinstance(row.get("payload"), dict) else None
    return payload, int(row.get("version") or 0)


def push_claim_policy(db: dict, id_token: str = "") -> dict:
    req = bool(((db or {}).get("settings") or {}).get("requireClaimCode", False))
    try:
        def _run(u, k, _uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "app_config",
                [{"key": "claim_policy", "value": {"requireClaimCode": req}, "updated_at": utc_now_iso()}],
                on_conflict="key",
            )
            return {"ok": True, "requireClaimCode": req}

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "skipped": True, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_leaderboard_privacy_policy(db: dict, id_token: str = "") -> dict:
    hidden = bool(((db or {}).get("settings") or {}).get("leaderboardPeersHidden", False))
    try:
        def _run(u, k, _uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "app_config",
                [{"key": "leaderboard_privacy", "value": {"peersHidden": hidden}, "updated_at": utc_now_iso()}],
                on_conflict="key",
            )
            return {"ok": True, "peersHidden": hidden}

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "skipped": True, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_student_claim_secrets(db: dict, target_student_ids=None, id_token: str = "") -> dict:
    codes_map = (db or {}).get("studentClaimCodes") or {}
    if not isinstance(codes_map, dict) or not codes_map:
        return {"ok": True, "pushedCount": 0}
    target_set = {str(x).strip().upper() for x in target_student_ids} if target_student_ids is not None else None
    items = []
    for sid, code in codes_map.items():
        csid = str(sid or "").strip().upper()
        ccode = str(code or "").strip().upper()
        if not STUDENT_ID_DOC_RE.match(csid) or len(ccode) < 4:
            continue
        if target_set is not None and csid not in target_set:
            continue
        items.append({"universityId": csid, "claimCode": ccode})
    if not items:
        return {"ok": True, "pushedCount": 0}
    try:
        def _run(u, k, _uid, tok):
            return _rpc(u, k, tok, "admin_upsert_claim_secrets", {"p_items": items})

        res, err = _with_token(db, id_token, _run)
        if err:
            return {"ok": False, "skipped": True, "error": err}
        return {"ok": bool((res or {}).get("ok", True)), "pushedCount": int((res or {}).get("upserted") or 0)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_legacy_migration_map(db: dict, migration_map: dict, id_token: str = "") -> dict:
    if not isinstance(migration_map, dict) or not migration_map:
        return {"ok": True, "upserted": 0}
    items = []
    for email, info in migration_map.items():
        em = str(email or "").strip().lower()
        if not em or em.startswith("__uid_only__:") or "@" not in em:
            continue
        info_d = info if isinstance(info, dict) else {}
        items.append({
            "email": em,
            "universityId": str(info_d.get("universityId") or "").strip().upper(),
            "firebaseUid": str(info_d.get("firebaseUid") or "").strip(),
        })
    if not items:
        return {"ok": True, "upserted": 0}
    try:
        def _run(u, k, _uid, tok):
            return _rpc(u, k, tok, "admin_upsert_legacy_migrations", {"p_items": items})

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_public_leaderboard_to_cloud(db: dict, id_token: str = "") -> dict:
    """
    Publishes BOTH:
    1) `public_leaderboard` (strictly stripped of ALL peer names/IDs/rows when `leaderboardPeersHidden` is True)
    2) `admin_leaderboard` (always full scrubbed payload, readable strictly by admins via RLS)
    """
    settings = (db or {}).get("settings") or {}
    peers_hidden = bool(settings.get("leaderboardPeersHidden", False))
    overrides = settings.get("courseGradeConfigs") if isinstance(settings.get("courseGradeConfigs"), dict) else {}
    anon_ids = settings.get("anonymousStudentIds") if isinstance(settings.get("anonymousStudentIds"), list) else []
    assess_cats = settings.get("assessmentCategories") if isinstance(settings.get("assessmentCategories"), dict) else {}
    full_payload = grading_leaderboard_engine.build_compact_leaderboard_payload(
        (db or {}).get("gradeSheets") or [],
        courses=firebase_sync._collect_combined_courses_for_grades(db),
        user_overrides=overrides,
        anonymous_ids=anon_ids,
        assessment_categories=assess_cats,
    )
    full_payload["generatedAt"] = utc_now_iso()[:40]
    full_payload["peersHidden"] = False
    public_payload = (
        grading_leaderboard_engine.strip_peers_from_leaderboard_payload(full_payload)
        if peers_hidden
        else full_payload
    )
    pub_bytes = len(json.dumps(public_payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if pub_bytes > MAX_PUBLIC_LEADERBOARD_BYTES:
        return {"ok": False, "error": f"Leaderboard payload too large ({pub_bytes} bytes > {MAX_PUBLIC_LEADERBOARD_BYTES})"}

    try:
        def _run(u, k, _uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "admin_leaderboard",
                [{
                    "id": 1,
                    "payload": full_payload,
                    "version": int(full_payload.get("v") or 1),
                    "updated_at": full_payload["generatedAt"],
                }],
                on_conflict="id",
            )
            _rest_upsert(
                u,
                k,
                tok,
                "public_leaderboard",
                [{
                    "id": 1,
                    "payload": public_payload,
                    "peers_hidden": peers_hidden,
                    "version": int(public_payload.get("v") or 1),
                    "updated_at": full_payload["generatedAt"],
                }],
                on_conflict="id",
            )
            _rest_upsert(
                u,
                k,
                tok,
                "app_config",
                [{"key": "leaderboard_privacy", "value": {"peersHidden": peers_hidden}, "updated_at": full_payload["generatedAt"]}],
                on_conflict="key",
            )
            return {
                "ok": True,
                "bytes": pub_bytes,
                "peersHidden": peers_hidden,
                "updatedAt": full_payload["generatedAt"],
            }

        res, err = _with_token(db, id_token, _run)
        return res if err == "" else {"ok": False, "skipped": True, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_student_grades_to_cloud(db: dict, target_student_ids=None, include_leaderboard: bool = False) -> dict:
    """
    Bulk-upserts isolated per-student grade rows into `public.student_grades` via PostgREST.
    NEVER touches `claimed_uid` / `claimed_at`, preserving existing 1-to-1 student bindings.
    """
    url, api_key, uid, rt = _supabase_creds(db)
    if not (url and api_key and uid and rt):
        return {"ok": False, "skipped": True, "pushedCount": 0, "failedCount": 0, "totalCount": 0, "error": "Supabase not signed in"}

    payloads = firebase_sync.build_per_student_grade_payloads(db, target_student_ids)
    if not payloads:
        out = {"ok": True, "pushedCount": 0, "failedCount": 0, "totalCount": 0, "error": ""}
        if include_leaderboard:
            out["leaderboard"] = push_public_leaderboard_to_cloud(db)
        return out

    rows = []
    failed = 0
    last_err = ""
    now_iso = utc_now_iso()[:40]
    for sid, payload in payloads.items():
        p_str = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        if len(p_str.encode("utf-8")) > MAX_STUDENT_GRADES_BYTES:
            failed += 1
            last_err = f"Payload too large for {sid}"
            continue
        rows.append({
            "university_id": sid,
            "owner_uid": uid,
            "payload": payload,
            "synced_at": str(payload.get("syncedAt") or now_iso)[:40],
        })

    pushed = 0
    try:
        tok = exchange_refresh_token(url, api_key, rt)
        for i in range(0, len(rows), GRADE_UPSERT_BATCH_SIZE):
            chunk = rows[i : i + GRADE_UPSERT_BATCH_SIZE]
            try:
                _rest_upsert(url, api_key, tok, "student_grades", chunk, on_conflict="university_id")
                pushed += len(chunk)
            except Exception as exc:
                msg = str(exc)
                if " 401:" in msg:
                    tok = exchange_refresh_token(url, api_key, rt, force=True)
                    _rest_upsert(url, api_key, tok, "student_grades", chunk, on_conflict="university_id")
                    pushed += len(chunk)
                else:
                    failed += len(chunk)
                    last_err = msg[:240]
        _persist_rotated_token_if_any(db)
        res = {
            "ok": failed == 0,
            "pushedCount": pushed,
            "failedCount": failed,
            "totalCount": len(payloads),
            "error": last_err,
        }
        if include_leaderboard:
            res["leaderboard"] = push_public_leaderboard_to_cloud(db, id_token=tok)
        return res
    except Exception as exc:
        return {
            "ok": False,
            "pushedCount": pushed,
            "failedCount": len(payloads) - pushed,
            "totalCount": len(payloads),
            "error": str(exc)[:240],
        }


def inspect_student_grade_claim(db: dict, student_id: str) -> dict:
    """Admin-only lookup in Supabase (`student_identities` + legacy `student_grades`), privacy-safe (no scores)."""
    sid = str(student_id or "").strip().upper()
    if not STUDENT_ID_DOC_RE.match(sid):
        return {"ok": False, "error": "الرقم الجامعي غير صالح (4 إلى 15 خانة)."}
    try:
        def _run(u, k, _uid, tok):
            q_sid = urllib.parse.quote(sid, safe="")
            si_rows = _rest_select(
                u, k, tok, "student_identities",
                f"select=id,university_id,full_name,bound_user_id,bound_at,updated_at&university_id=eq.{q_sid}&limit=1",
            )
            sg_rows = _rest_select(
                u, k, tok, "student_grades",
                f"select=university_id,claimed_uid,claimed_at,synced_at&university_id=eq.{q_sid}&limit=1",
            )
            si = si_rows[0] if isinstance(si_rows, list) and si_rows else None
            sg = sg_rows[0] if isinstance(sg_rows, list) and sg_rows else None
            if not si and not sg:
                return {
                    "ok": True,
                    "exists": False,
                    "studentId": sid,
                    "claimed": False,
                    "claimedUid": "",
                    "claimedEmail": "",
                    "claimedName": "",
                    "claimedAt": "",
                    "syncedAt": "",
                    "studentIdentityId": "",
                }
            bound_uid = str((si or {}).get("bound_user_id") or (sg or {}).get("claimed_uid") or "").strip()
            claimed_email = ""
            claimed_name = ""
            if bound_uid:
                prof_rows = _rest_select(
                    u, k, tok, "user_profiles",
                    f"select=email,display_name&user_id=eq.{urllib.parse.quote(bound_uid, safe='')}&limit=1",
                )
                if isinstance(prof_rows, list) and prof_rows:
                    claimed_email = str(prof_rows[0].get("email") or "").strip()
                    claimed_name = str(prof_rows[0].get("display_name") or "").strip()
            return {
                "ok": True,
                "exists": True,
                "studentId": sid,
                "claimed": bool(bound_uid),
                "claimedUid": bound_uid,
                "claimedEmail": claimed_email,
                "claimedName": claimed_name,
                "claimedAt": str((si or {}).get("bound_at") or (sg or {}).get("claimed_at") or ""),
                "syncedAt": str((sg or {}).get("synced_at") or (si or {}).get("updated_at") or ""),
                "studentIdentityId": str((si or {}).get("id") or ""),
            }

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": f"تعذر فحص حالة الربط: {str(exc)[:200]}"}


def admin_unlink_student_grade_claim(db: dict, student_id: str) -> dict:
    sid = str(student_id or "").strip().upper()
    if not STUDENT_ID_DOC_RE.match(sid):
        return {"ok": False, "error": "الرقم الجامعي غير صالح."}
    try:
        def _run(u, k, _uid, tok):
            q_sid = urllib.parse.quote(sid, safe="")
            si_rows = _rest_select(
                u, k, tok, "student_identities",
                f"select=id,bound_user_id&university_id=eq.{q_sid}&limit=1",
            )
            si_id = str(si_rows[0].get("id") or "") if isinstance(si_rows, list) and si_rows else ""
            if si_id:
                res_p1 = _rpc(
                    u, k, tok, "admin_unbind_student_identity",
                    {"p_student_identity_id": si_id, "p_reason": "Desktop Grade Claim Reset"},
                )
                if isinstance(res_p1, dict) and res_p1.get("ok"):
                    out = dict(res_p1)
                    out["studentId"] = sid
                    return out
            res_leg = _rpc(u, k, tok, "admin_unlink_student_grade", {"p_university_id": sid})
            out = dict(res_leg) if isinstance(res_leg, dict) else {"ok": True}
            out["studentId"] = sid
            return out

        res, err = _with_token(db, "", _run)
        if err:
            return {"ok": False, "error": err}
        return res if isinstance(res, dict) else {"ok": True, "studentId": sid}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def push_desktop_presence(db: dict, id_token: str = "", latest_build: str = "") -> bool:
    settings = (db or {}).get("settings") or {}
    cat = (db or {}).get("catalog") or {}
    cat_courses = [c for c in (cat.get("courses") or []) if isinstance(c, dict) and c.get("id")]
    cat_map = {str(c["id"]): str(c.get("name") or c.get("code") or c["id"])[:80] for c in cat_courses}
    enrolled_ids = [str(x).strip()[:80] for x in (db.get("enrolledCourseIds") or []) if str(x).strip()][:60]
    enrolled_names = [cat_map.get(cid, cid)[:80] for cid in enrolled_ids][:60]
    sp = settings.get("studentProfile") if isinstance(settings.get("studentProfile"), dict) else {}
    email = str(settings.get("supabaseEmail") or "").strip()[:160]
    display_name = str(sp.get("fullName") or (email.split("@")[0] if "@" in email else "Admin Desktop")).strip()[:120]
    now_s = utc_now_iso()[:40]
    try:
        def _run(u, k, my_uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "user_presence",
                [{
                    "user_id": my_uid,
                    "display_name": display_name,
                    "email": email,
                    "app_build": str(latest_build or "desktop")[:40],
                    "device_type": "Desktop",
                    "catalog_version": int(cat.get("version") or 1),
                    "enrolled_count": len(enrolled_ids),
                    "enrolled_course_ids": enrolled_ids,
                    "enrolled_course_names": enrolled_names,
                    "has_university_id": bool(str(sp.get("universityId") or "").strip()),
                    "last_seen_at": now_s,
                    "last_sync_at": str(settings.get("lastCloudSyncAt") or now_s)[:40],
                    "last_sync_error": "",
                    "diag_note": "",
                }],
                on_conflict="user_id",
            )
            return True

        res, err = _with_token(db, id_token, _run)
        return bool(res) and not err
    except Exception:
        return False


def fetch_user_presence_list(db: dict, latest_build: str = "") -> dict:
    try:
        def _run(u, k, _uid, tok):
            return _rest_select(
                u,
                k,
                tok,
                "user_presence",
                "select=*&order=last_seen_at.desc&limit=500",
            )

        rows, err = _with_token(db, "", _run)
        if err:
            return {"ok": False, "error": err, "users": [], "summary": {}}
    except Exception as exc:
        return {"ok": False, "error": f"تعذر قراءة قائمة المستخدمين: {str(exc)[:200]}", "users": [], "summary": {}}

    cat_courses = [c for c in ((db or {}).get("catalog") or {}).get("courses") or [] if isinstance(c, dict) and c.get("id")]
    cat_map = {str(c["id"]): c for c in cat_courses}
    now_ts = time.time()
    latest_b = str(latest_build or "").strip()

    def _bt(bv):
        return tuple(int(x) if x.isdigit() else 0 for x in str(bv or "").split("."))

    users = []
    course_counts = {}
    build_counts = {}
    active_today = 0
    active_7d = 0
    error_users = 0
    zero_course_users = 0
    outdated_users = 0

    for r in (rows or []):
        if not isinstance(r, dict):
            continue
        doc_uid = str(r.get("user_id") or "").strip()
        if not doc_uid:
            continue
        cids = [str(x).strip() for x in (r.get("enrolled_course_ids") or []) if str(x).strip()]
        raw_cnames = r.get("enrolled_course_names") or []
        cnames = [
            str(raw_cnames[i]).strip() if i < len(raw_cnames) and str(raw_cnames[i]).strip()
            else str(cat_map.get(cid, {}).get("name") or cat_map.get(cid, {}).get("code") or cid)
            for i, cid in enumerate(cids)
        ]
        enrolled_count = max(int(r.get("enrolled_count") or 0), len(cids))
        last_seen_at = str(r.get("last_seen_at") or "").strip()
        last_seen_ts = firebase_sync.parse_iso_ts(last_seen_at)
        app_build = str(r.get("app_build") or "").strip()
        device_type = str(r.get("device_type") or "").strip()
        last_sync_err = str(r.get("last_sync_error") or "").strip()

        if last_seen_ts > 0 and (now_ts - last_seen_ts) <= 86400.0:
            active_today += 1
        if last_seen_ts > 0 and (now_ts - last_seen_ts) <= 7 * 86400.0:
            active_7d += 1
        if last_sync_err:
            error_users += 1
        if enrolled_count == 0:
            zero_course_users += 1
        if latest_b and device_type != "Desktop" and (not app_build or _bt(app_build) < _bt(latest_b)):
            outdated_users += 1
        if app_build:
            build_counts[app_build] = build_counts.get(app_build, 0) + 1
        for i, cid in enumerate(cids):
            if cid not in course_counts:
                meta = cat_map.get(cid) or {}
                course_counts[cid] = {
                    "id": cid,
                    "name": str(meta.get("name") or (cnames[i] if i < len(cnames) else cid)),
                    "code": str(meta.get("code") or ""),
                    "count": 0,
                }
            course_counts[cid]["count"] += 1

        users.append({
            "uid": doc_uid,
            "displayName": str(r.get("display_name") or "").strip(),
            "email": str(r.get("email") or "").strip(),
            "appBuild": app_build,
            "deviceType": device_type,
            "catalogVersion": int(r.get("catalog_version") or 0),
            "enrolledCount": enrolled_count,
            "enrolledCourseIds": cids,
            "enrolledCourseNames": cnames,
            "hasUniversityId": bool(r.get("has_university_id")),
            "lastForceUpdateToken": str(r.get("last_force_update_token") or "").strip(),
            "lastForceUpdateAt": str(r.get("last_force_update_at") or "").strip(),
            "lastSeenAt": last_seen_at,
            "lastSyncAt": str(r.get("last_sync_at") or "").strip(),
            "lastSyncError": last_sync_err,
            "diagNote": str(r.get("diag_note") or "").strip(),
        })

    return {
        "ok": True,
        "users": users,
        "summary": {
            "totalUsers": len(users),
            "activeToday": active_today,
            "active7d": active_7d,
            "errorUsers": error_users,
            "zeroCourseUsers": zero_course_users,
            "outdatedUsers": outdated_users,
            "latestBuild": latest_b,
            "buildCounts": build_counts,
            "courses": sorted(course_counts.values(), key=lambda c: (-int(c["count"]), str(c["name"]).lower())),
        },
    }


def _sync_small_files_to_storage(url: str, api_key: str, uid: str, access_token: str, db: dict, files_dir: Path) -> int:
    if not files_dir or not files_dir.is_dir():
        return 0
    uploaded = 0
    files_meta = (db or {}).get("filesMeta") or {}
    synced_ids = set(db.get("cloudSyncedFileIds") or [])
    for fid, meta in list(files_meta.items())[:80]:
        if fid in synced_ids or not isinstance(meta, dict):
            continue
        if not fid.startswith("f_") or len(fid) < 14:
            continue
        stored = str(meta.get("storedFileName") or "").strip()
        if not stored or Path(stored).name != stored:
            continue
        cand = files_dir / stored
        if not cand.is_file() or cand.is_symlink():
            continue
        size = cand.stat().st_size
        if size <= 0 or size > MAX_CLOUD_FILE_BYTES:
            continue
        data = cand.read_bytes()
        mime = str(meta.get("mimeType") or mimetypes.guess_type(stored)[0] or "application/octet-stream")[:120]
        obj_path = f"{uid}/{fid}"
        try:
            req = urllib.request.Request(
                f"{url}/storage/v1/object/{STORAGE_BUCKET}/{urllib.parse.quote(obj_path, safe='/')}",
                data=data,
                headers={
                    "apikey": api_key,
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": mime,
                    "x-upsert": "true",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=25):
                pass
            _rest_upsert(
                url,
                api_key,
                access_token,
                "user_files",
                [{
                    "user_id": uid,
                    "file_id": fid,
                    "storage_path": obj_path,
                    "name": str(meta.get("originalName") or stored)[:240],
                    "mime_type": mime,
                    "byte_size": size,
                    "updated_at": utc_now_iso(),
                }],
                on_conflict="user_id,file_id",
            )
            synced_ids.add(fid)
            uploaded += 1
        except Exception:
            continue
    db["cloudSyncedFileIds"] = sorted(synced_ids)
    return uploaded


def perform_bidirectional_sync(db: dict, files_dir: Path) -> dict:
    url, api_key, uid, rt = _supabase_creds(db)
    if not (url and api_key and uid and rt):
        return {"ok": False, "skipped": True, "error": "Supabase cloud sync not signed in"}
    try:
        tok = exchange_refresh_token(url, api_key, rt)
        rows = _rest_select(url, api_key, tok, "user_states", f"user_id=eq.{urllib.parse.quote(uid)}&select=payload,updated_at")
        cloud_snap = rows[0].get("payload") if (rows and isinstance(rows[0].get("payload"), dict)) else None
        changed_local = False
        if cloud_snap:
            changed_local = bool(firebase_sync.merge_cloud_into_local(db, cloud_snap)[0])

        # Also merge public_catalog from Supabase
        try:
            pub_cat, _ver = pull_public_catalog(url, api_key, tok)
            if pub_cat and isinstance(pub_cat, dict):
                cat_changed, merged_cat = firebase_sync.merge_public_catalog_into_local(db.get("catalog"), pub_cat)
                if cat_changed:
                    db["catalog"] = merged_cat
                    changed_local = True
        except Exception:
            pass

        local_snap = firebase_sync.build_cloud_snapshot(db)
        _rest_upsert(
            url,
            api_key,
            tok,
            "user_states",
            [{
                "user_id": uid,
                "payload": local_snap,
                "device_name": "Masar Desktop",
                "updated_at": utc_now_iso(),
            }],
            on_conflict="user_id",
        )
        uploaded_files = _sync_small_files_to_storage(url, api_key, uid, tok, db, files_dir)
        push_desktop_presence(db, id_token=tok)
        _persist_rotated_token_if_any(db)
        db["settings"]["lastCloudSyncAt"] = utc_now_iso()
        db["settings"]["lastCloudSyncError"] = ""
        return {
            "ok": True,
            "provider": "supabase",
            "changedLocal": changed_local,
            "uploadedFiles": uploaded_files,
            "syncedAt": db["settings"]["lastCloudSyncAt"],
        }
    except Exception as exc:
        msg = str(exc)[:240]
        db["settings"]["lastCloudSyncError"] = msg
        return {"ok": False, "provider": "supabase", "error": msg}


def push_private_cloud_manifest(db: dict, manifest: dict) -> dict:
    raw_bytes = len(json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    if raw_bytes > MAX_PRIVATE_MANIFEST_BYTES:
        return {"ok": False, "error": f"Manifest too large ({raw_bytes} bytes > {MAX_PRIVATE_MANIFEST_BYTES})"}
    try:
        def _run(u, k, my_uid, tok):
            _rest_upsert(
                u,
                k,
                tok,
                "user_drive_manifests",
                [{
                    "user_id": my_uid,
                    "payload": manifest,
                    "manifest_version": int(manifest.get("version") or 1),
                    "file_count": len(manifest.get("files") or []),
                    "updated_at": utc_now_iso(),
                }],
                on_conflict="user_id",
            )
            return {"ok": True, "bytes": raw_bytes}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def pull_private_cloud_manifest(db: dict) -> dict:
    try:
        def _run(u, k, my_uid, tok):
            rows = _rest_select(u, k, tok, "user_drive_manifests", f"user_id=eq.{urllib.parse.quote(my_uid)}&select=payload")
            if not rows or not isinstance(rows[0].get("payload"), dict):
                return {"ok": True, "manifest": None}
            return {"ok": True, "manifest": rows[0]["payload"]}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err, "manifest": None}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240], "manifest": None}


# ---------------------------------------------------------------------------
# Phase 1 — Supabase-Native RPC & Admin Control Center Proxy Helpers
# ---------------------------------------------------------------------------

def _call_phase1_rpc(db: dict, fn_name: str, payload: dict = None) -> dict:
    try:
        def _run(u, k, _uid, tok):
            out = _rpc(u, k, tok, fn_name, payload or {})
            return out if isinstance(out, dict) else {"ok": True, "data": out}

        res, err = _with_token(db, "", _run)
        if err:
            return {"ok": False, "error": err}
        return res if isinstance(res, dict) else {"ok": False, "error": "Empty RPC response"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_get_context(db: dict) -> dict:
    return _call_phase1_rpc(db, "get_my_phase1_context", {})


def phase1_bind_student_id(db: dict, program_id: str, university_id: str) -> dict:
    return _call_phase1_rpc(
        db,
        "bind_my_student_id",
        {"p_program_id": str(program_id or ""), "p_university_id": str(university_id or "").strip()},
    )


def phase1_set_anonymity(db: dict, is_anonymous: bool) -> dict:
    return _call_phase1_rpc(db, "set_my_anonymity", {"p_is_anonymous": bool(is_anonymous)})


def phase1_get_course_leaderboard(db: dict, offering_id: str, view_scope: str = None, section_filter: str = None) -> dict:
    return _call_phase1_rpc(
        db,
        "get_course_leaderboard",
        {
            "p_offering_id": str(offering_id or ""),
            "p_view_scope": view_scope or None,
            "p_section_filter": section_filter or None,
        },
    )


def phase1_get_overall_leaderboard(db: dict, term_id: str, view_scope: str = None, section_filter: str = None) -> dict:
    return _call_phase1_rpc(
        db,
        "get_overall_leaderboard",
        {
            "p_term_id": str(term_id or ""),
            "p_view_scope": view_scope or None,
            "p_section_filter": section_filter or None,
        },
    )


def phase1_update_course_config(db: dict, offering_id: str, config: dict) -> dict:
    try:
        def _run(u, k, my_uid, tok):
            body = {
                "course_offering_id": str(offering_id or ""),
                "official_coursework_max": float(config.get("official_coursework_max")),
                "official_final_max": float(config.get("official_final_max")),
                "bonus_input_mode": "separate" if config.get("bonus_input_mode") == "separate" else "merged",
                "course_rank_metric": "effective" if config.get("course_rank_metric") == "effective" else "raw",
                "leaderboard_mode_override": config.get("leaderboard_mode_override") or None,
                "is_default_fallback": bool(config.get("is_default_fallback", False)),
                "coursework_components_json": config.get("coursework_components_json") if isinstance(config.get("coursework_components_json"), list) else [],
                "updated_by": my_uid or None,
                "updated_at": utc_now_iso(),
            }
            _rest_upsert(u, k, tok, "course_grade_configs", [body], on_conflict="course_offering_id")
            return {"ok": True, "config": body}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_update_app_settings(db: dict, settings_id: str, cohort_id: str, updates: dict) -> dict:
    try:
        def _run(u, k, my_uid, tok):
            mode = str(updates.get("default_leaderboard_mode") or "rank_only")
            if mode not in ("rank_only", "bound_only", "all_graded", "both_student_toggle"):
                return {"ok": False, "error": "Invalid leaderboard mode"}
            raw_min = updates.get("min_courses_for_official_rank")
            min_courses = None if raw_min in (None, "", "null") else max(1, int(raw_min))
            body = {
                "default_leaderboard_mode": mode,
                "min_courses_for_official_rank": min_courses,
                "squads_enabled": bool(updates.get("squads_enabled", True)),
                "max_squad_members": max(2, min(100, int(updates.get("max_squad_members") or 15))),
                "max_squads_per_student": max(1, min(50, int(updates.get("max_squads_per_student") or 5))),
                "max_pending_invites_per_squad": max(1, min(100, int(updates.get("max_pending_invites_per_squad") or 20))),
                "updated_by": my_uid or None,
                "updated_at": utc_now_iso(),
            }
            if settings_id:
                rows = _rest_patch(u, k, tok, "app_settings", f"id=eq.{urllib.parse.quote(settings_id)}", body)
                return {"ok": True, "app_settings": rows[0] if isinstance(rows, list) and rows else body}
            ins = dict(body)
            ins["cohort_id"] = cohort_id or None
            _rest_upsert(u, k, tok, "app_settings", [ins])
            return {"ok": True, "app_settings": ins}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_list_users_and_identities(db: dict) -> dict:
    try:
        def _run(u, k, _uid, tok):
            profiles = _rest_select(
                u, k, tok, "user_profiles",
                "select=user_id,email,display_name,cohort_id,section_group,last_seen_at,created_at&order=last_seen_at.desc&limit=200",
            )
            identities = _rest_select(
                u, k, tok, "student_identities",
                "select=id,university_id,full_name,section_group,cohort_id,bound_user_id,bound_at,is_anonymous&order=university_id.asc&limit=1200",
            )
            return {"ok": True, "profiles": profiles, "identities": identities}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_unbind_student_identity(db: dict, student_identity_id: str, reason: str = "") -> dict:
    return _call_phase1_rpc(
        db,
        "admin_unbind_student_identity",
        {"p_student_identity_id": str(student_identity_id or ""), "p_reason": str(reason or "")[:500]},
    )


def phase1_inspect_student(db: dict, target_identity_id: str, term_id: str) -> dict:
    return _call_phase1_rpc(
        db,
        "admin_inspect_student",
        {"p_target_identity_id": str(target_identity_id or ""), "p_term_id": str(term_id or "")},
    )


def phase1_list_audit_logs(db: dict, action_filter: str = "", table_filter: str = "") -> dict:
    try:
        def _run(u, k, _uid, tok):
            parts = [
                "select=id,actor_user_id,action,target_table,target_id,before_json,after_json,created_at",
                "order=created_at.desc",
                "limit=100",
            ]
            if action_filter:
                parts.append(f"action=eq.{urllib.parse.quote(action_filter.strip())}")
            if table_filter:
                parts.append(f"target_table=eq.{urllib.parse.quote(table_filter.strip())}")
            logs = _rest_select(u, k, tok, "audit_logs", "&".join(parts))
            return {"ok": True, "logs": logs}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_export_backup_json(db: dict) -> dict:
    try:
        def _run(u, k, _uid, tok):
            snap = _rpc(u, k, tok, "admin_export_backup_json", {})
            return {"ok": True, "snapshot": snap}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_list_grade_batches(db: dict, offering_id: str = "") -> dict:
    try:
        def _run(u, k, _uid, tok):
            parts = [
                "select=id,course_offering_id,status,uploaded_by,published_by,published_at,anomalies_json,created_at",
                "order=created_at.desc",
                "limit=40",
            ]
            if offering_id:
                parts.append(f"course_offering_id=eq.{urllib.parse.quote(offering_id.strip())}")
            batches = _rest_select(u, k, tok, "grade_upload_batches", "&".join(parts))
            return {"ok": True, "batches": batches}

        res, err = _with_token(db, "", _run)
        return res if err == "" else {"ok": False, "error": err}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}


def phase1_stage_grade_batch(db: dict, offering_id: str, rows: list) -> dict:
    return _call_phase1_rpc(
        db,
        "admin_stage_grade_batch",
        {"p_offering_id": str(offering_id or ""), "p_rows": rows if isinstance(rows, list) else []},
    )


def phase1_publish_grade_batch(db: dict, batch_id: str) -> dict:
    return _call_phase1_rpc(db, "admin_publish_grade_batch", {"p_batch_id": str(batch_id or "")})


def phase1_rollback_grade_batch(db: dict, batch_id: str) -> dict:
    return _call_phase1_rpc(db, "admin_rollback_grade_batch", {"p_batch_id": str(batch_id or "")})


# ---------------------------------------------------------------------------
# Private Friend Squads RPC Helpers (Dual Invite: Code/Link + Blind ID)
# ---------------------------------------------------------------------------
def phase1_squad_create(db: dict, name: str, term_id: str) -> dict:
    return _call_phase1_rpc(db, "create_friend_squad", {"p_name": str(name or ""), "p_term_id": str(term_id or "")})


def phase1_squad_preview(db: dict, invite_code: str) -> dict:
    return _call_phase1_rpc(db, "preview_friend_squad_by_code", {"p_invite_code": str(invite_code or "")})


def phase1_squad_join(db: dict, invite_code: str) -> dict:
    return _call_phase1_rpc(db, "join_friend_squad", {"p_invite_code": str(invite_code or "")})


def phase1_squad_invite_by_id(db: dict, squad_id: str, target_university_id: str) -> dict:
    return _call_phase1_rpc(
        db,
        "send_squad_invite_by_id",
        {"p_squad_id": str(squad_id or ""), "p_target_university_id": str(target_university_id or "")},
    )


def phase1_squad_my_invites(db: dict) -> dict:
    return _call_phase1_rpc(db, "get_my_squad_invites", {})


def phase1_squad_respond_invite(db: dict, invite_id: str, action: str) -> dict:
    return _call_phase1_rpc(
        db,
        "respond_squad_invite",
        {"p_invite_id": str(invite_id or ""), "p_action": str(action or "")},
    )


def phase1_squad_leave(db: dict, squad_id: str) -> dict:
    return _call_phase1_rpc(db, "leave_friend_squad", {"p_squad_id": str(squad_id or "")})


def phase1_squad_remove_member(db: dict, squad_id: str, target_identity_id: str) -> dict:
    return _call_phase1_rpc(
        db,
        "remove_squad_member",
        {"p_squad_id": str(squad_id or ""), "p_target_identity_id": str(target_identity_id or "")},
    )


def phase1_squad_regen_code(db: dict, squad_id: str) -> dict:
    return _call_phase1_rpc(db, "regenerate_squad_invite_code", {"p_squad_id": str(squad_id or "")})


def phase1_squad_toggle_invites(db: dict, squad_id: str, enabled: bool) -> dict:
    return _call_phase1_rpc(
        db,
        "toggle_squad_invites",
        {"p_squad_id": str(squad_id or ""), "p_enabled": bool(enabled)},
    )


def phase1_squad_delete(db: dict, squad_id: str) -> dict:
    return _call_phase1_rpc(db, "delete_friend_squad", {"p_squad_id": str(squad_id or "")})


def phase1_squad_list_mine(db: dict, term_id: str) -> dict:
    return _call_phase1_rpc(db, "get_my_friend_squads", {"p_term_id": str(term_id or "")})


def phase1_squad_leaderboard(db: dict, squad_id: str, term_id: str, offering_id: str = None) -> dict:
    return _call_phase1_rpc(
        db,
        "get_squad_leaderboard",
        {"p_squad_id": str(squad_id or ""), "p_term_id": str(term_id or ""), "p_offering_id": offering_id or None},
    )
