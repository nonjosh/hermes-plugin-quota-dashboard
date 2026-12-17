"""Dashboard backend for the Quota Usage plugin.

Reads the same live quota sources as the gateway ``/usage`` command:
OpenCode Go's account-usage API, the host-refreshed /opt/data/agy-quota.json
snapshot, and Grok's billing endpoint via Hermes' xAI OAuth resolver.
"""

from __future__ import annotations

import importlib.util
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter

router = APIRouter()

_SOURCE_MODULE = None
_SOURCE_PATH = Path(__file__).resolve().parents[2] / "usage-context-bar" / "__init__.py"


def _source_module():
    global _SOURCE_MODULE
    if _SOURCE_MODULE is None:
        spec = importlib.util.spec_from_file_location("hermes_quota_ui_sources", _SOURCE_PATH)
        if spec is None or spec.loader is None:
            raise RuntimeError("quota UI source helpers not found")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _SOURCE_MODULE = module
    return _SOURCE_MODULE


def _status_for(used: float) -> str:
    if used >= 100:
        return "critical"
    if used >= 80:
        return "high"
    if used >= 50:
        return "warn"
    return "good"


def _snapshot_opencode():
    try:
        from agent.account_usage import fetch_account_usage
        return fetch_account_usage("opencode-go")
    except Exception:
        return None


def _snapshot_agy():
    try:
        return _source_module()._fetch_agy_snapshot()
    except Exception:
        return None


def _snapshot_grok():
    try:
        return _source_module()._fetch_grok_snapshot()
    except Exception:
        return None


def _provider_payload(provider_id: str, title: str, snapshot) -> dict | None:
    if snapshot is None:
        return None
    sources = _source_module()
    raw_windows = [
        w for w in (getattr(snapshot, "windows", ()) or ())
        if getattr(w, "used_percent", None) is not None
    ]
    if not raw_windows:
        return None
    try:
        windows = sources._ordered_windows(raw_windows)
    except Exception:
        windows = raw_windows
    out = []
    for window in windows:
        try:
            used = max(0.0, min(100.0, float(window.used_percent)))
        except (TypeError, ValueError):
            continue
        time_pct = None
        try:
            time_pct = sources._time_progress_pct(window)
        except Exception:
            time_pct = None
        reset_at = getattr(window, "reset_at", None)
        if isinstance(reset_at, datetime):
            if reset_at.tzinfo is None:
                reset_at = reset_at.replace(tzinfo=timezone.utc)
            reset_iso = reset_at.astimezone(timezone.utc).isoformat()
        else:
            reset_iso = None
        out.append({
            "label": sources._window_label(window),
            "used_percent": round(used, 2),
            "remaining_percent": round(100.0 - used, 2),
            "time_percent": round(time_pct, 2) if time_pct is not None else None,
            "reset_at": reset_iso,
            "status": _status_for(used),
        })
    if not out:
        return None
    return {
        "id": provider_id,
        "title": title,
        "plan": getattr(snapshot, "plan", None),
        "windows": out,
    }


@router.get("/overview")
def quota_overview() -> dict:
    """Quota windows for the three providers shown by the gateway /usage card."""
    providers = []
    for provider_id, title, fetcher in (
        ("opencode-go", "OpenCode Go", _snapshot_opencode),
        ("antigravity", "Antigravity", _snapshot_agy),
        ("grok", "Grok", _snapshot_grok),
    ):
        try:
            snapshot = fetcher()
        except Exception:
            snapshot = None
        payload = _provider_payload(provider_id, title, snapshot)
        if payload:
            providers.append(payload)
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "providers": providers,
    }
