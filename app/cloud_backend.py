#!/usr/bin/env python3
"""
Masar Cloud Backend Router
Selects `supabase_sync` or `firebase_sync` based on `db["settings"]["cloudProvider"]`
while defaulting safely to `"firebase"` whenever Supabase is not yet configured.
"""

import firebase_sync
import supabase_sync


def get_cloud_provider(db: dict) -> str:
    settings = (db or {}).get("settings") or {}
    raw = str(settings.get("cloudProvider") or "").strip().lower()
    if raw == "supabase":
        sb_cfg = settings.get("supabaseConfig") or {}
        if str(sb_cfg.get("url") or "").strip() and str(sb_cfg.get("publishableKey") or sb_cfg.get("anonKey") or "").strip():
            return "supabase"
    return "firebase"


def get_cloud_backend(db: dict):
    return supabase_sync if get_cloud_provider(db) == "supabase" else firebase_sync


def is_supabase_active(db: dict) -> bool:
    return get_cloud_provider(db) == "supabase"
