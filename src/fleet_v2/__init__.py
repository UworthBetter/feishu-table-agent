"""Unified SQLite database, ETL, Excel I/O, and GLM Tool-Calling Agent for fleet_v2."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DB_PATH = ROOT / "data" / "fleet.db"

__all__ = ["ROOT", "DEFAULT_DB_PATH"]
