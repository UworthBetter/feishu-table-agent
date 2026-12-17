"""Dual-database runtime mode manager (`prod`: data/fleet.db vs `demo`: data/fleet_demo.db).

All reads/writes from `src/fleet_v2/api.py` and `src/fleet_v2/feishu_bot.py` resolve their
target SQLite database dynamically via `get_active_db_path()`, enabling seamless instant
switching between production and sandbox demo databases without restarting either service.
An explicit `FLEET_V2_DB` environment variable still takes highest precedence for tests.
"""

from __future__ import annotations

import json
import os
import sqlite3
import tempfile
from pathlib import Path
from typing import Any, Literal

from . import DEFAULT_DB_PATH, ROOT
from .db import now_iso

DbMode = Literal["prod", "demo"]

PROD_DB_PATH = DEFAULT_DB_PATH
DEMO_DB_PATH = ROOT / "data" / "fleet_demo.db"
MODE_STATE_PATH = ROOT / "data" / ".active_db_mode.json"


def _read_mode_payload() -> dict[str, Any]:
    try:
        if MODE_STATE_PATH.is_file():
            raw = json.loads(MODE_STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return raw
    except (OSError, json.JSONDecodeError):
        pass
    return {}


def get_active_mode() -> DbMode:
    raw = _read_mode_payload().get("mode")
    return "demo" if raw == "demo" else "prod"


def _write_mode_payload(mode: DbMode) -> str:
    ts = now_iso()
    MODE_STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps({"mode": mode, "updated_at": ts}, ensure_ascii=False, indent=2) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=".active_db_mode_", suffix=".tmp", dir=str(MODE_STATE_PATH.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(payload)
        os.replace(tmp_name, MODE_STATE_PATH)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
    return ts


def ensure_demo_db_exists() -> Path:
    if not DEMO_DB_PATH.is_file():
        from .demo_seed import reset_demo_db

        reset_demo_db(prod_db=PROD_DB_PATH, demo_db=DEMO_DB_PATH)
    return DEMO_DB_PATH


def get_active_db_path() -> Path:
    env_db = os.getenv("FLEET_V2_DB", "").strip()
    if env_db:
        return Path(env_db)
    if get_active_mode() == "demo":
        return ensure_demo_db_exists()
    return PROD_DB_PATH


def get_db_summary(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {
            "exists": False,
            "orgs": 0,
            "vehicles": 0,
            "repair_orders": 0,
            "pending_orders": 0,
            "asset_events": 0,
            "external_suppliers": 0,
            "rule_audit_logs": 0,
        }
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5.0)
    try:
        def _count(sql: str) -> int:
            try:
                return int(conn.execute(sql).fetchone()[0])
            except sqlite3.Error:
                return 0

        return {
            "exists": True,
            "orgs": _count("SELECT COUNT(*) FROM orgs WHERE status='active'"),
            "vehicles": _count("SELECT COUNT(*) FROM vehicles"),
            "repair_orders": _count("SELECT COUNT(*) FROM repair_orders"),
            "pending_orders": _count("SELECT COUNT(*) FROM repair_orders WHERE approval_status='pending'"),
            "asset_events": _count("SELECT COUNT(*) FROM asset_events"),
            "external_suppliers": _count("SELECT COUNT(*) FROM external_suppliers"),
            "rule_audit_logs": _count("SELECT COUNT(*) FROM rule_audit_logs"),
        }
    finally:
        conn.close()


def get_env_status() -> dict[str, Any]:
    env_override = bool(os.getenv("FLEET_V2_DB", "").strip())
    mode = get_active_mode()
    payload = _read_mode_payload()
    active_path = get_active_db_path() if not env_override else Path(os.getenv("FLEET_V2_DB", ""))
    return {
        "mode": mode,
        "active_db": active_path.name,
        "env_override": env_override,
        "updated_at": payload.get("updated_at") or "",
        "prod": get_db_summary(PROD_DB_PATH),
        "demo": get_db_summary(DEMO_DB_PATH),
    }


def set_active_mode(mode: DbMode) -> dict[str, Any]:
    if mode not in ("prod", "demo"):
        raise ValueError(f"不支持的数据库模式: {mode}")
    if mode == "demo":
        ensure_demo_db_exists()
    _write_mode_payload(mode)
    return get_env_status()
