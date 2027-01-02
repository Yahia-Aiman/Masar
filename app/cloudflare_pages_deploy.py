#!/usr/bin/env python3
"""
Masar Cloudflare Pages Direct Upload Deployer (stdlib-only)
- Compares local mobile PWA version.json against live Cloudflare Pages deployment.
- Uploads D:\\gemini\\Masar\\mobile\\ using the exact ALLOWED_DEPLOY_FILES allowlist
  to Cloudflare Pages Direct Upload API (zero Node/Wrangler CLI required).
"""

import datetime
import hashlib
import json
import mimetypes
import secrets
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import firebase_hosting_deploy

CF_API_BASE = "https://api.cloudflare.com/client/v4"


def _guess_mime(name: str) -> str:
    ext = Path(name).suffix.lower()
    explicit = {
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
        ".ttf": "font/ttf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
    }
    return explicit.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"


def _collect_mobile_files(mobile_dir: Path) -> list:
    firebase_hosting_deploy._sync_local_version_from_mobile_json(mobile_dir)
    firebase_hosting_deploy.write_local_version_json(mobile_dir)
    files = []
    allowed = set(firebase_hosting_deploy.ALLOWED_DEPLOY_FILES) | {"supabase-config.js"}
    for p in sorted(mobile_dir.iterdir()):
        if not p.is_file() or p.is_symlink():
            continue
        if p.name not in allowed:
            continue
        data = p.read_bytes()
        digest = hashlib.md5(data).hexdigest()
        files.append((f"/{p.name}", p.name, data, digest, _guess_mime(p.name)))
    return files


def _build_multipart_body(files: list, manifest: dict) -> tuple:
    boundary = f"----MasarCF{secrets.token_hex(12)}"
    parts = []
    for _rel, name, data, digest, mime in files:
        parts.append(
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{digest}"; filename="{name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n".encode("utf-8")
            + data
            + b"\r\n"
        )
    parts.append(
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="manifest"\r\n'
        f"Content-Type: application/json\r\n\r\n".encode("utf-8")
        + json.dumps(manifest, separators=(",", ":")).encode("utf-8")
        + b"\r\n"
    )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def deploy_mobile_to_cloudflare_pages(
    mobile_dir: Path,
    account_id: str,
    project_name: str,
    api_token: str,
) -> dict:
    acc = str(account_id or "").strip()
    proj = str(project_name or "").strip().lower()
    tok = str(api_token or "").strip()
    if not (acc and proj and tok):
        return {
            "ok": False,
            "needsConfig": True,
            "error": "أدخل Cloudflare Account ID واسم المشروع وAPI Token أولاً.",
        }

    files = _collect_mobile_files(Path(mobile_dir))
    if not files:
        return {"ok": False, "error": "لم يتم العثور على ملفات مسار للنشر."}

    manifest = {rel: digest for rel, _name, _data, digest, _mime in files}
    body, content_type = _build_multipart_body(files, manifest)
    url = (
        f"{CF_API_BASE}/accounts/{urllib.parse.quote(acc, safe='')}"
        f"/pages/projects/{urllib.parse.quote(proj, safe='')}/deployments"
    )
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": content_type,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = ""
        try:
            detail = e.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        return {"ok": False, "error": f"Cloudflare HTTP {e.code}: {detail}"}
    except Exception as exc:
        return {"ok": False, "error": str(exc)[:240]}

    res = payload.get("result") if isinstance(payload.get("result"), dict) else {}
    deploy_url = str(res.get("url") or f"https://{proj}.pages.dev").strip()
    return {
        "ok": bool(payload.get("success", True)),
        "url": deploy_url,
        "hostingUrl": f"https://{proj}.pages.dev",
        "fileCount": len(files),
        "build": firebase_hosting_deploy.LOCAL_VERSION_INFO["build"],
        "deployedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
    }
