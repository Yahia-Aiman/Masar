"""Server-side Gemini AI Guardian for Masar Desktop Extension Sync.

Audits scraped Teams/SharePoint/WhatsApp payloads before ingestion:
- Follows user-editable custom prompts/rules.
- Isolates grade-sensitive sheets strictly locally (never sent to Gemini).
- Validates AI-recommended download URLs against an HTTPS academic allowlist
  and verifies verbatim presence in the incoming payload.
- Diagnoses download failures and recommends safe same-host auto-fix retries.
- Produces a clear Arabic final diagnostics report of unresolved issues.
- Skips gracefully on any API error so sync is never blocked.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Set, Tuple

EXTENSION_AI_MODEL = "gemini-2.5-flash"

DEFAULT_EXTENSION_AI_PROMPT = "\n".join([
    "\u0623\u0646\u062a \u062d\u0627\u0631\u0633 \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0630\u0643\u064a (Gemini AI Guardian) \u0644\u0646\u0638\u0627\u0645 \u0645\u0633\u0627\u0631 \u0627\u0644\u062f\u0631\u0627\u0633\u064a.",
    "1) \u0627\u0641\u062d\u0635 \u0643\u0644 \u0631\u0633\u0627\u0644\u0629 \u0623\u0648 \u0625\u0639\u0644\u0627\u0646 \u0623\u0648 \u0645\u0644\u0641 \u0645\u0633\u062d\u0648\u0628 \u0645\u0646 Teams \u0623\u0648 SharePoint \u0623\u0648 WhatsApp \u0642\u0628\u0644 \u062d\u0641\u0638\u0647.",
    "2) \u0627\u062d\u0630\u0641 \u062a\u0645\u0627\u0645\u0627\u064b \u0627\u0644\u062f\u0631\u062f\u0634\u0629 \u0627\u0644\u062c\u0627\u0646\u0628\u064a\u0629 \u0648\u0627\u0644\u0634\u0643\u0631 \u0648\u0627\u0644\u0645\u0644\u0641\u0627\u062a \u0627\u0644\u0645\u0643\u0631\u0631\u0629 \u0623\u0648 \u063a\u064a\u0631 \u0627\u0644\u062f\u0631\u0627\u0633\u064a\u0629.",
    "3) \u0635\u062d\u0651\u062d \u0627\u0633\u0645 \u0627\u0644\u0645\u0627\u062f\u0629 \u0648\u0627\u0644\u0645\u062c\u0644\u062f \u0648\u0627\u0644\u0639\u0646\u0648\u0627\u0646 \u0627\u0644\u0623\u0643\u0627\u062f\u064a\u0645\u064a \u0648\u0627\u0644\u062a\u0648\u0627\u0631\u064a\u062e \u0628\u0635\u064a\u063a\u0629 ISO.",
    "4) \u0625\u0630\u0627 \u0648\u062c\u062f\u062a \u0631\u0627\u0628\u0637 \u0645\u0644\u0641 \u0645\u062d\u0627\u0636\u0631\u0629 \u0623\u0648 PDF \u0645\u0647\u0645 \u0636\u0645\u0646 \u0627\u0644\u0631\u0648\u0627\u0628\u0637 \u0627\u0644\u0645\u0631\u0641\u0642\u0629 \u0641\u064a \u0646\u0641\u0633 \u0627\u0644\u062d\u0645\u0648\u0644\u0629\u060c \u0623\u0636\u0641\u0647 \u0641\u064a downloadActions \u0628\u0646\u0641\u0633 \u0627\u0644\u0631\u0627\u0628\u0637 \u062d\u0631\u0641\u064a\u0627\u064b.",
    "5) \u0644\u0627 \u062a\u062e\u062a\u0631\u0639 \u0631\u0648\u0627\u0628\u0637 \u062e\u0627\u0631\u062c\u064a\u0629 \u0623\u0628\u062f\u0627\u064b\u060c \u0648\u0644\u0627 \u062a\u0644\u0645\u0633 \u0643\u0634\u0648\u0641 \u062f\u0631\u062c\u0627\u062a \u0627\u0644\u0637\u0644\u0627\u0628 \u0627\u0644\u062d\u0633\u0627\u0633\u0629.",
    "6) \u0633\u062c\u0651\u0644 \u0623\u064a \u0645\u0634\u0627\u0643\u0644 \u0623\u0648 \u0628\u064a\u0627\u0646\u0627\u062a \u0646\u0627\u0642\u0635\u0629 \u0641\u064a issues \u0645\u0639 \u0633\u0628\u0628 \u0648\u0627\u0636\u062d \u0648\u062e\u0637\u0648\u0629 \u0639\u0645\u0644\u064a\u0629 \u0628\u0627\u0644\u0639\u0631\u0628\u064a\u0629.",
])

ALLOWED_DOWNLOAD_HOST_SUFFIXES = (
    "sharepoint.com",
    "sharepoint-df.com",
    "teams.microsoft.com",
    "teams.live.com",
    "onedrive.live.com",
    "1drv.ms",
    "1drv.com",
    "microsoftonline.com",
    "svc.ms",
    "office.com",
    "office365.com",
    "drive.google.com",
    "docs.google.com",
    "googleusercontent.com",
    "classroom.google.com",
)

PRIVATE_HOST_RE = re.compile(
    r"^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[::1\])$",
    re.IGNORECASE,
)

GRADE_SENSITIVE_RE = re.compile(
    r"(?:grade|grades|score|scores|mark|marks|result|results|\u062f\u0631\u062c\u0627\u062a|\u0643\u0634\u0641\s*\u062f\u0631\u062c|\u0646\u062a\u0627\u0626\u062c|\u0623\u0639\u0645\u0627\u0644\s*\u0627\u0644\u0633\u0646\u0629)",
    re.IGNORECASE,
)


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def sanitize_custom_prompt(raw: Any) -> str:
    s = str(raw or "").replace("\x00", "").strip()
    return s[:2500] if s else DEFAULT_EXTENSION_AI_PROMPT


def is_grade_sensitive(text: Any) -> bool:
    s = str(text or "")
    if not s:
        return False
    if re.search(r"\.(?:xlsx|xls|csv)\b", s, re.IGNORECASE):
        return True
    return bool(GRADE_SENSITIVE_RE.search(s))


def is_safe_academic_download_url(raw_url: Any) -> bool:
    s = str(raw_url or "").strip()
    if not s or len(s) > 2048:
        return False
    try:
        u = urllib.parse.urlparse(s)
        if u.scheme.lower() != "https":
            return False
        host = (u.hostname or "").lower()
        if not host or PRIVATE_HOST_RE.match(host):
            return False
        if host.endswith(".edu") or host.endswith(".edu.eg") or ".ac." in host:
            return True
        return any(host == suf or host.endswith("." + suf) for suf in ALLOWED_DOWNLOAD_HOST_SUFFIXES)
    except Exception:
        return False


def is_same_host_family(url_a: Any, url_b: Any) -> bool:
    try:
        a = urllib.parse.urlparse(str(url_a or ""))
        b = urllib.parse.urlparse(str(url_b or ""))
        if a.scheme.lower() != "https" or b.scheme.lower() != "https":
            return False
        ha = (a.hostname or "").lower()
        hb = (b.hostname or "").lower()
        if ha == hb and ha:
            return True
        pa, pb = ha.split("."), hb.split(".")
        return len(pa) >= 2 and len(pb) >= 2 and pa[-2:] == pb[-2:]
    except Exception:
        return False


def _resolve_api_key(settings: Dict[str, Any]) -> str:
    env_key = str(os.environ.get("GEMINI_API_KEY") or "").strip()
    if env_key and env_key != "MY_GEMINI_API_KEY":
        return env_key
    cfg_key = str((settings or {}).get("geminiApiKey") or "").strip()
    if cfg_key and cfg_key != "MY_GEMINI_API_KEY":
        return cfg_key
    return ""


def _call_gemini_json(api_key: str, system_instruction: str, user_text: str, timeout_sec: int = 20) -> Dict[str, Any]:
    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/{EXTENSION_AI_MODEL}:generateContent"
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": user_text}]}],
        "generationConfig": {
            "temperature": 0.15,
            "responseMimeType": "application/json",
        },
    }
    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    cands = data.get("candidates") or []
    if not cands:
        raise RuntimeError("Empty Gemini response")
    parts = ((cands[0].get("content") or {}).get("parts")) or []
    text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.S).strip()
    return json.loads(text or "{}")


def _collect_payload_urls(body: Dict[str, Any]) -> Set[str]:
    urls: Set[str] = set()

    def _add(v: Any) -> None:
        s = str(v or "").strip()
        if s and is_safe_academic_download_url(s):
            urls.add(s)

    for it in body.get("items") or []:
        if isinstance(it, dict):
            _add(it.get("url"))
            txt = str(it.get("text") or "")
            for m in re.findall(r"https://[^\s\"'<>]+", txt, re.IGNORECASE):
                _add(m.rstrip("),.;"))
    for sf in body.get("sharedFiles") or []:
        if isinstance(sf, dict):
            _add(sf.get("url"))
    for u in body.get("pageLinks") or []:
        _add(u)
    return urls


def verify_scraped_batch(
    body: Dict[str, Any],
    courses: List[Dict[str, Any]],
    settings: Dict[str, Any],
) -> Dict[str, Any]:
    raw_items = [x for x in (body.get("items") or []) if isinstance(x, dict)]
    raw_files = [x for x in (body.get("sharedFiles") or []) if isinstance(x, dict)]
    enabled = (
        bool(body.get("enabled"))
        if "enabled" in body
        else (settings or {}).get("extensionAiEnabled", True) is not False
    )
    if not enabled:
        return {
            "ok": True,
            "aiStatus": "disabled",
            "skipped": True,
            "reason": "AI Guardian disabled in settings.",
            "items": raw_items,
            "sharedFiles": raw_files,
            "downloadActions": [],
            "issues": [],
            "stats": {
                "inputItems": len(raw_items),
                "keptItems": len(raw_items),
                "removedNoise": 0,
                "fixedItems": 0,
                "privacyBypassed": 0,
                "recommendedDownloads": 0,
            },
        }

    private_items: List[Dict[str, Any]] = []
    reviewable: List[Tuple[int, Dict[str, Any]]] = []
    for idx, it in enumerate(raw_items):
        probe = f"{it.get('title') or ''} {it.get('fileName') or ''} {it.get('text') or ''}"
        if is_grade_sensitive(probe):
            private_items.append(it)
        else:
            reviewable.append((idx, it))

    private_files = [
        sf for sf in raw_files if is_grade_sensitive(f"{sf.get('name') or sf.get('fileName') or ''} {sf.get('folder') or ''}")
    ]

    if not reviewable:
        return {
            "ok": True,
            "aiStatus": "verified",
            "skipped": False,
            "items": private_items,
            "sharedFiles": raw_files,
            "downloadActions": [],
            "issues": [],
            "stats": {
                "inputItems": len(raw_items),
                "keptItems": len(private_items),
                "removedNoise": 0,
                "fixedItems": 0,
                "privacyBypassed": len(private_items) + len(private_files),
                "recommendedDownloads": 0,
            },
        }

    api_key = _resolve_api_key(settings)
    if not api_key:
        return {
            "ok": True,
            "aiStatus": "skipped",
            "skipped": True,
            "reason": "GEMINI_API_KEY is not configured; skipped safely.",
            "items": raw_items,
            "sharedFiles": raw_files,
            "downloadActions": [],
            "issues": [
                {
                    "category": "api",
                    "item": str(body.get("sourceName") or "Extension Sync")[:120],
                    "reason": "GEMINI_API_KEY is not configured on the desktop server.",
                    "userAction": "\u0623\u0636\u0641 \u0645\u0641\u062a\u0627\u062d Gemini \u0641\u064a \u0625\u0639\u062f\u0627\u062f\u0627\u062a \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u0623\u0648 \u0628\u064a\u0626\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644 \u0644\u062a\u0641\u0639\u064a\u0644 \u0627\u0644\u0641\u062d\u0635 \u0627\u0644\u0630\u0643\u064a.",
                }
            ],
            "stats": {
                "inputItems": len(raw_items),
                "keptItems": len(raw_items),
                "removedNoise": 0,
                "fixedItems": 0,
                "privacyBypassed": len(private_items) + len(private_files),
                "recommendedDownloads": 0,
            },
        }

    allowed_urls = _collect_payload_urls(body)
    custom_prompt = sanitize_custom_prompt(
        body.get("customPrompt") or (settings or {}).get("extensionAiPrompt")
    )
    course_list = " | ".join(
        f"{c.get('code') + ' - ' if c.get('code') else ''}{c.get('name') or ''}"
        for c in (courses or [])[:30]
    )
    compact_items = [
        {
            "idx": idx,
            "title": str(it.get("title") or "")[:180],
            "text": str(it.get("text") or "")[:600],
            "courseName": str(it.get("courseName") or body.get("activeCourse") or "")[:120],
            "folder": str(it.get("folder") or "")[:120],
            "dueAt": str(it.get("dueAt") or "")[:40],
            "fileName": str(it.get("fileName") or "")[:160],
            "url": str(it.get("url") or "")[:500],
        }
        for idx, it in reviewable[:35]
    ]
    user_payload = json.dumps(
        {
            "sourceType": body.get("sourceType") or "teams",
            "sourceName": body.get("sourceName") or "",
            "courses": course_list,
            "allowedUrls": sorted(list(allowed_urls))[:25],
            "items": compact_items,
            "outputContract": {
                "decisions": [{"idx": 0, "keep": True, "fixed": False, "title": "", "courseName": "", "folder": "", "dueAt": ""}],
                "downloadActions": [{"url": "", "fileName": "", "courseName": "", "folder": "", "reason": ""}],
                "issues": [{"category": "data", "item": "", "reason": "", "userAction": ""}],
            },
        },
        ensure_ascii=False,
    )

    try:
        parsed = _call_gemini_json(api_key, custom_prompt, user_payload)
        dec_map = {
            int(d["idx"]): d
            for d in (parsed.get("decisions") or [])
            if isinstance(d, dict) and isinstance(d.get("idx"), int)
        }
        kept: List[Dict[str, Any]] = []
        removed_noise = 0
        fixed_items = 0
        for idx, it in reviewable:
            dec = dec_map.get(idx)
            if not dec:
                kept.append(it)
                continue
            if not dec.get("keep", True):
                removed_noise += 1
                continue
            merged = dict(it)
            for field, limit in (("title", 220), ("text", 2000), ("courseName", 120), ("folder", 160), ("dueAt", 40)):
                val = str(dec.get(field) or "").strip()
                if val:
                    merged[field] = val[:limit]
            if dec.get("fixed"):
                fixed_items += 1
            kept.append(merged)

        safe_downloads: List[Dict[str, str]] = []
        seen_dl: Set[str] = set()
        for act in (parsed.get("downloadActions") or [])[:12]:
            if not isinstance(act, dict):
                continue
            u = str(act.get("url") or "").strip()
            if not u or u in seen_dl:
                continue
            if not is_safe_academic_download_url(u) or u not in allowed_urls:
                continue
            seen_dl.add(u)
            safe_downloads.append(
                {
                    "url": u,
                    "fileName": str(act.get("fileName") or "material.pdf").strip()[:160],
                    "courseName": str(act.get("courseName") or body.get("activeCourse") or "General").strip()[:120],
                    "folder": str(act.get("folder") or "Lectures").strip()[:120],
                    "reason": str(act.get("reason") or "Gemini recommended academic file").strip()[:200],
                }
            )

        clean_issues: List[Dict[str, str]] = []
        for iss in (parsed.get("issues") or [])[:20]:
            if not isinstance(iss, dict):
                continue
            cat = str(iss.get("category") or "unknown")
            if cat not in ("api", "data", "download", "auth", "unknown"):
                cat = "unknown"
            clean_issues.append(
                {
                    "category": cat,
                    "item": str(iss.get("item") or "Item").strip()[:160],
                    "reason": str(iss.get("reason") or "Needs review").strip()[:260],
                    "userAction": str(iss.get("userAction") or "Check manually in Masar").strip()[:260],
                }
            )

        final_items = kept + private_items
        return {
            "ok": True,
            "aiStatus": "verified",
            "skipped": False,
            "items": final_items,
            "sharedFiles": raw_files,
            "downloadActions": safe_downloads,
            "issues": clean_issues,
            "stats": {
                "inputItems": len(raw_items),
                "keptItems": len(final_items),
                "removedNoise": removed_noise,
                "fixedItems": fixed_items,
                "privacyBypassed": len(private_items) + len(private_files),
                "recommendedDownloads": len(safe_downloads),
            },
        }
    except Exception as exc:
        return {
            "ok": True,
            "aiStatus": "skipped",
            "skipped": True,
            "reason": f"Gemini API error (skipped safely): {str(exc)[:160]}",
            "items": raw_items,
            "sharedFiles": raw_files,
            "downloadActions": [],
            "issues": [
                {
                    "category": "api",
                    "item": str(body.get("sourceName") or "Gemini API")[:120],
                    "reason": f"Gemini API call failed: {str(exc)[:120]}",
                    "userAction": "\u062a\u062d\u0642\u0642 \u0645\u0646 \u0627\u062a\u0635\u0627\u0644 \u0627\u0644\u0625\u0646\u062a\u0631\u0646\u062a \u0648\u0645\u0641\u062a\u0627\u062d Gemini \u062b\u0645 \u0623\u0639\u062f \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629.",
                }
            ],
            "stats": {
                "inputItems": len(raw_items),
                "keptItems": len(raw_items),
                "removedNoise": 0,
                "fixedItems": 0,
                "privacyBypassed": len(private_items) + len(private_files),
                "recommendedDownloads": 0,
            },
        }


def diagnose_download_failure(body: Dict[str, Any], settings: Dict[str, Any]) -> Dict[str, Any]:
    url = str(body.get("url") or "").strip()
    status = int(body.get("httpStatus") or 0)
    ctype = str(body.get("contentType") or "").lower()
    err_text = str(body.get("error") or "").strip()

    def _fallback() -> Dict[str, Any]:
        if status in (401, 403) or "text/html" in ctype:
            if url and is_safe_academic_download_url(url) and "download=1" not in url:
                sep = "&" if "?" in url else "?"
                cand = f"{url}{sep}download=1"
                if is_same_host_family(url, cand):
                    return {
                        "ok": True,
                        "aiStatus": "fallback",
                        "cause": "\u0631\u062f\u0651 \u0627\u0644\u062e\u0627\u062f\u0645 \u0628\u0635\u0641\u062d\u0629 \u062a\u0633\u062c\u064a\u0644 \u062f\u062e\u0648\u0644 \u0623\u0648 \u062e\u0637\u0623 \u0635\u0644\u0627\u062d\u064a\u0629 (401/403).",
                        "canAutoFix": True,
                        "strategy": "in_tab_fetch",
                        "suggestedUrl": cand,
                        "userAction": "\u0627\u0641\u062a\u062d \u062a\u0628\u0648\u064a\u0628 Teams \u0623\u0648 SharePoint \u0628\u062d\u0633\u0627\u0628\u0643 \u0627\u0644\u062c\u0627\u0645\u0639\u064a \u062b\u0645 \u0623\u0639\u062f \u0627\u0644\u0633\u062d\u0628.",
                    }
            return {
                "ok": True,
                "aiStatus": "fallback",
                "cause": "\u0627\u0646\u062a\u0647\u062a \u062c\u0644\u0633\u0629 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062f\u062e\u0648\u0644 \u0623\u0648 \u0644\u0627 \u062a\u0648\u062c\u062f \u0635\u0644\u0627\u062d\u064a\u0629 \u062a\u062d\u0645\u064a\u0644 \u0645\u0628\u0627\u0634\u0631.",
                "canAutoFix": False,
                "strategy": "none",
                "userAction": "\u0627\u0641\u062a\u062d \u0627\u0644\u0645\u0644\u0641 \u0645\u0631\u0629 \u0648\u0627\u062d\u062f\u0629 \u062f\u0627\u062e\u0644 Teams \u062b\u0645 \u0623\u0639\u062f \u0627\u0644\u0645\u062d\u0627\u0648\u0644\u0629.",
            }
        return {
            "ok": True,
            "aiStatus": "fallback",
            "cause": err_text or f"Download failed with HTTP {status}",
            "canAutoFix": False,
            "strategy": "none",
            "userAction": "\u062d\u0645\u0651\u0644 \u0627\u0644\u0645\u0644\u0641 \u064a\u062f\u0648\u064a\u0627\u064b \u0645\u0646 Teams \u0648\u0627\u0631\u0641\u0639\u0647 \u0641\u064a \u0645\u062c\u0644\u062f \u0627\u0644\u0645\u0627\u062f\u0629.",
        }

    api_key = _resolve_api_key(settings)
    if not api_key:
        return _fallback()

    try:
        parsed = _call_gemini_json(
            api_key,
            "Diagnose Teams/SharePoint download failure in Arabic JSON with keys: cause, canAutoFix (bool), strategy (none|in_tab_fetch|direct_download_param|retry_direct), suggestedUrl (optional same-host https), userAction.",
            json.dumps({
                "url": url[:600],
                "fileName": str(body.get("fileName") or "")[:160],
                "httpStatus": status,
                "contentType": ctype[:100],
                "error": err_text[:300],
            }, ensure_ascii=False),
        )
        sugg = str(parsed.get("suggestedUrl") or "").strip()
        if sugg and (not is_safe_academic_download_url(sugg) or (url and not is_same_host_family(url, sugg))):
            sugg = ""
        strat = str(parsed.get("strategy") or "none")
        if strat not in ("none", "in_tab_fetch", "direct_download_param", "retry_direct"):
            strat = "none"
        can_fix = bool(parsed.get("canAutoFix")) and strat != "none"
        out: Dict[str, Any] = {
            "ok": True,
            "aiStatus": "diagnosed",
            "cause": str(parsed.get("cause") or "Download failed")[:260],
            "canAutoFix": can_fix,
            "strategy": strat,
            "userAction": str(parsed.get("userAction") or "\u0627\u0641\u062a\u062d \u0627\u0644\u0645\u0644\u0641 \u064a\u062f\u0648\u064a\u0627\u064b \u0645\u0646 Teams.")[:260],
        }
        if sugg:
            out["suggestedUrl"] = sugg
        return out
    except Exception:
        return _fallback()


def build_final_report(body: Dict[str, Any], settings: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    raw_issues = [x for x in (body.get("unresolvedIssues") or []) if isinstance(x, dict)][:40]
    issues = [
        {
            "category": str(i.get("category") or "unknown")[:20],
            "item": str(i.get("item") or "Item").strip()[:160],
            "reason": str(i.get("reason") or "").strip()[:260],
            "userAction": str(i.get("userAction") or "").strip()[:260],
        }
        for i in raw_issues
    ]
    totals = {
        "verifiedCount": max(0, int(body.get("verifiedCount") or 0)),
        "fixedCount": max(0, int(body.get("fixedCount") or 0)),
        "removedNoiseCount": max(0, int(body.get("removedNoiseCount") or 0)),
        "skippedApiCount": max(0, int(body.get("skippedApiCount") or 0)),
        "downloadAttempts": max(0, int(body.get("downloadAttempts") or 0)),
        "downloadSucceeded": max(0, int(body.get("downloadSucceeded") or 0)),
        "downloadAutoFixed": max(0, int(body.get("downloadAutoFixed") or 0)),
        "unresolvedCount": len(issues),
    }
    status = "clean"
    if totals["skippedApiCount"] > 0 and totals["verifiedCount"] == 0:
        status = "fallback"
    elif totals["unresolvedCount"] > 0 or totals["skippedApiCount"] > 0:
        status = "warnings"

    parts = []
    if totals["verifiedCount"]:
        parts.append(f"\u0645\u0631\u0627\u062c\u0639\u0629 {totals['verifiedCount']} \u062f\u0641\u0639\u0629 \u0639\u0628\u0631 Gemini")
    if totals["fixedCount"]:
        parts.append(f"\u062a\u0635\u062d\u064a\u062d {totals['fixedCount']} \u0639\u0646\u0635\u0631")
    if totals["removedNoiseCount"]:
        parts.append(f"\u0627\u0633\u062a\u0628\u0639\u0627\u062f {totals['removedNoiseCount']} \u0639\u0646\u0635\u0631 \u063a\u064a\u0631 \u062f\u0631\u0627\u0633\u064a")
    if totals["downloadAttempts"]:
        parts.append(f"\u062a\u062d\u0645\u064a\u0644 {totals['downloadSucceeded']}/{totals['downloadAttempts']} \u0645\u0644\u0641")
    if totals["unresolvedCount"]:
        parts.append(f"{totals['unresolvedCount']} \u0645\u0634\u0643\u0644\u0629 \u062a\u062d\u062a\u0627\u062c \u0645\u062a\u0627\u0628\u0639\u0629")

    summary = " \u2022 ".join(parts) if parts else "\u0627\u0643\u062a\u0645\u0644\u062a \u0627\u0644\u0645\u0632\u0627\u0645\u0646\u0629 \u0628\u0646\u062c\u0627\u062d \u062f\u0648\u0646 \u0623\u062e\u0637\u0627\u0621."
    next_steps = list(dict.fromkeys(i["userAction"] for i in issues if i["userAction"]))[:8]

    return {
        "ok": True,
        "report": {
            "generatedAt": _utc_now_iso(),
            "sessionLabel": str(body.get("sessionLabel") or "Masar Extension Sync")[:120],
            "status": status,
            "summary": summary,
            "totals": totals,
            "unresolvedIssues": issues,
            "nextSteps": next_steps,
        },
    }


def verify_extension_payload(
    payload: Dict[str, Any],
    api_key: str = "",
    custom_prompt: str = "",
    source: str = "teams",
    courses: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Backward-compatible wrapper around verify_scraped_batch."""
    req = dict(payload) if isinstance(payload, dict) else {}
    if source and "sourceType" not in req:
        req["sourceType"] = source
    if custom_prompt and not req.get("customPrompt"):
        req["customPrompt"] = custom_prompt
    settings: Dict[str, Any] = {}
    if api_key:
        settings["geminiApiKey"] = api_key
    if custom_prompt:
        settings["extensionAiPrompt"] = custom_prompt
    return verify_scraped_batch(req, list(courses or []), settings)


def sanitize_report(raw_report: Dict[str, Any]) -> Dict[str, Any]:
    """Backward-compatible wrapper returning the sanitized report dictionary."""
    return build_final_report(raw_report if isinstance(raw_report, dict) else {}).get("report") or {}
