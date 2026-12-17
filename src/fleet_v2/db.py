"""SQLite schema, connection management, FTS5 indexing, and rule helpers for fleet_v2."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from . import DEFAULT_DB_PATH

TZ_SHANGHAI = ZoneInfo("Asia/Shanghai")


def now_iso() -> str:
    return datetime.now(TZ_SHANGHAI).isoformat(timespec="seconds")


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS orgs (
    id TEXT PRIMARY KEY,
    division TEXT NOT NULL DEFAULT '',
    dept TEXT NOT NULL,
    project_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'merged', 'dissolved')),
    merged_into_id TEXT REFERENCES orgs(id),
    aliases_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
    id TEXT PRIMARY KEY,
    sticker_code TEXT,
    sticker_color TEXT,
    sticker_num INTEGER,
    plate TEXT,
    is_motor INTEGER NOT NULL DEFAULT 0,
    vehicle_type TEXT NOT NULL DEFAULT '',
    tender_category TEXT NOT NULL DEFAULT '',
    contract_category TEXT NOT NULL DEFAULT '',
    assigned_supplier TEXT NOT NULL DEFAULT '',
    org_id TEXT REFERENCES orgs(id),
    raw_project TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'scrapped')),
    asset_code TEXT NOT NULL DEFAULT '',
    asset_type TEXT NOT NULL DEFAULT '',
    unit_original_value REAL,
    expected_life_months INTEGER,
    depreciated_months INTEGER,
    residual_value REAL,
    start_date TEXT,
    purchase_date TEXT,
    inspection_due_date TEXT,
    planned_scrap_date TEXT,
    actual_scrap_date TEXT,
    insurance_start_date TEXT,
    insurance_due_date TEXT,
    insurance_premium_fen INTEGER,
    claimed_this_year INTEGER CHECK (claimed_this_year IN (0, 1) OR claimed_this_year IS NULL),
    annual_claim_fen INTEGER,
    model TEXT NOT NULL DEFAULT '',
    front_spec TEXT NOT NULL DEFAULT '',
    rear_spec TEXT NOT NULL DEFAULT '',
    candidate_spec TEXT NOT NULL DEFAULT '',
    source_rows TEXT NOT NULL DEFAULT '',
    model_3d_key TEXT NOT NULL DEFAULT 'generic_vehicle',
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vehicles_sticker_code ON vehicles(sticker_code);
CREATE INDEX IF NOT EXISTS idx_vehicles_sticker_num ON vehicles(sticker_num);
CREATE INDEX IF NOT EXISTS idx_vehicles_plate ON vehicles(plate);
CREATE INDEX IF NOT EXISTS idx_vehicles_org_id ON vehicles(org_id);
CREATE INDEX IF NOT EXISTS idx_vehicles_contract_cat ON vehicles(contract_category);
CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status);

CREATE TABLE IF NOT EXISTS asset_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'rename_org', 'merge_org', 'dissolve_org', 'create_org',
        'transfer_vehicle', 'buy_vehicle', 'scrap_vehicle', 'update_vehicle', 'excel_import'
    )),
    vehicle_id TEXT,
    from_org_id TEXT,
    to_org_id TEXT,
    payload_json TEXT NOT NULL DEFAULT '{}',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_asset_events_vehicle ON asset_events(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_asset_events_type ON asset_events(event_type);

CREATE TABLE IF NOT EXISTS catalog_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_type TEXT NOT NULL CHECK (source_type IN ('motor', 'nonmotor')),
    supplier TEXT NOT NULL,
    contract_no TEXT NOT NULL,
    source_row INTEGER,
    page_no INTEGER,
    vehicle_category TEXT NOT NULL,
    part_name TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    unit_price_fen INTEGER,
    quality_flag TEXT NOT NULL DEFAULT 'ok' CHECK (quality_flag IN ('ok', 'ocr_price_anomaly', 'unit_missing')),
    in_scope INTEGER NOT NULL DEFAULT 1,
    ocr_conf REAL,
    raw_flags TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_cat_sup ON catalog_items(vehicle_category, supplier);
CREATE INDEX IF NOT EXISTS idx_catalog_source_type ON catalog_items(source_type);
CREATE INDEX IF NOT EXISTS idx_catalog_quality ON catalog_items(quality_flag);

CREATE VIRTUAL TABLE IF NOT EXISTS catalog_items_fts USING fts5(
    part_name,
    spec,
    brand,
    vehicle_category,
    supplier,
    content='catalog_items',
    content_rowid='id',
    tokenize='trigram'
);

CREATE TRIGGER IF NOT EXISTS catalog_items_ai AFTER INSERT ON catalog_items BEGIN
    INSERT INTO catalog_items_fts(rowid, part_name, spec, brand, vehicle_category, supplier)
    VALUES (new.id, new.part_name, new.spec, new.brand, new.vehicle_category, new.supplier);
END;

CREATE TRIGGER IF NOT EXISTS catalog_items_ad AFTER DELETE ON catalog_items BEGIN
    INSERT INTO catalog_items_fts(catalog_items_fts, rowid, part_name, spec, brand, vehicle_category, supplier)
    VALUES ('delete', old.id, old.part_name, old.spec, old.brand, old.vehicle_category, old.supplier);
END;

CREATE TRIGGER IF NOT EXISTS catalog_items_au AFTER UPDATE ON catalog_items BEGIN
    INSERT INTO catalog_items_fts(catalog_items_fts, rowid, part_name, spec, brand, vehicle_category, supplier)
    VALUES ('delete', old.id, old.part_name, old.spec, old.brand, old.vehicle_category, old.supplier);
    INSERT INTO catalog_items_fts(rowid, part_name, spec, brand, vehicle_category, supplier)
    VALUES (new.id, new.part_name, new.spec, new.brand, new.vehicle_category, new.supplier);
END;

CREATE TABLE IF NOT EXISTS external_suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    part_name TEXT NOT NULL,
    spec TEXT NOT NULL DEFAULT '',
    vehicle_type TEXT NOT NULL DEFAULT '',
    supplier_name TEXT NOT NULL,
    price_fen INTEGER,
    source_url TEXT NOT NULL,
    snippet TEXT NOT NULL DEFAULT '',
    fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ext_part ON external_suppliers(part_name, spec);

CREATE TABLE IF NOT EXISTS repair_orders (
    id TEXT PRIMARY KEY,
    vehicle_id TEXT REFERENCES vehicles(id),
    org_id_snapshot TEXT REFERENCES orgs(id),
    org_name_snapshot TEXT NOT NULL DEFAULT '',
    raw_text TEXT NOT NULL,
    reported_project TEXT NOT NULL DEFAULT '',
    reported_shop TEXT NOT NULL DEFAULT '',
    symptom TEXT NOT NULL DEFAULT '',
    declared_total_fen INTEGER,
    computed_total_fen INTEGER,
    catalog_total_fen INTEGER,
    overprice_fen INTEGER,
    traffic_light TEXT NOT NULL CHECK (traffic_light IN ('green', 'yellow', 'red')),
    lifecycle_warnings_json TEXT NOT NULL DEFAULT '[]',
    agent_trace_json TEXT NOT NULL DEFAULT '[]',
    approval_status TEXT NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('auto_approved', 'pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_repair_orders_vehicle ON repair_orders(vehicle_id, created_at);
CREATE INDEX IF NOT EXISTS idx_repair_orders_org_snap ON repair_orders(org_id_snapshot, created_at);

CREATE TABLE IF NOT EXISTS repair_order_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL REFERENCES repair_orders(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    raw_part_name TEXT NOT NULL,
    raw_spec TEXT NOT NULL DEFAULT '',
    quantity REAL NOT NULL DEFAULT 1,
    declared_unit_fen INTEGER,
    declared_subtotal_fen INTEGER,
    catalog_item_id INTEGER REFERENCES catalog_items(id),
    external_supplier_id INTEGER REFERENCES external_suppliers(id),
    match_source TEXT NOT NULL CHECK (match_source IN (
        'contract_catalog', 'cross_supplier', 'web_search', 'unmatched', 'anomaly_blocked'
    )),
    catalog_unit_fen INTEGER,
    catalog_subtotal_fen INTEGER,
    overprice_fen INTEGER,
    note TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_repair_lines_order ON repair_order_lines(order_id);

CREATE TABLE IF NOT EXISTS app_rules (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_key TEXT NOT NULL,
    old_value_json TEXT,
    new_value_json TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('create', 'update')),
    before_json TEXT,
    after_json TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catalog_audit_item ON catalog_audit_logs(item_id, id);

CREATE TABLE IF NOT EXISTS change_drafts (
    draft_id TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    params_json TEXT NOT NULL,
    preview_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'committed', 'cancelled')),
    created_at TEXT NOT NULL,
    committed_at TEXT
);
"""


DEFAULT_RULES: list[tuple[str, Any, str]] = [
    ("depreciation_warn_ratio", 0.85, "折旧比例达到该阈值时触发临期黄灯预警（默认 85%）"),
    ("depreciation_retire_ratio", 1.0, "折旧比例达到该阈值时触发满折旧/淘汰换车预警（默认 100%）"),
    ("repair_to_value_warn_ratio", 0.15, "近12个月累计维修费占单车资产原值达到该比例时黄灯预警（默认 15%）"),
    ("repair_to_value_red_ratio", 0.30, "近12个月累计维修费占单车资产原值达到该比例时红灯劝换（默认 30%）"),
    ("repeat_part_days", 60, "同车同部件在该天数内重复报修触发复修预警（默认 60 天）"),
    ("green_auto_approve_max_fen", 20000, "绿灯且整单金额不超过该值（分，默认 20000 = 200元）可免审自动通过"),
    ("inspection_remind_days", 60, "年检日期提前提醒天数（默认提前 60 天）"),
    ("insurance_remind_days", 60, "保险到期提前提醒天数（默认提前 60 天）"),
    ("scrap_remind_days", 90, "计划报废日期提前提醒天数（默认提前 90 天）"),
    (
        "supplier_routing",
        {
            "二轮车": "雪雪",
            "三轮车": "雪雪",
            "摩托车": "雪雪",
            "扫地车": "杨燕",
            "巡逻车": "杨燕",
            "八桶车": "杨燕",
            "其他车辆": "杨燕",
        },
        "非机动车及摩托车大类的合同默认责任维修供应商分工",
    ),
]


def get_conn(db_path: str | Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA journal_mode = WAL;")
    return conn


_VEHICLE_MIGRATION_COLS: list[tuple[str, str]] = [
    ("purchase_date", "TEXT"),
    ("inspection_due_date", "TEXT"),
    ("planned_scrap_date", "TEXT"),
    ("actual_scrap_date", "TEXT"),
    ("insurance_start_date", "TEXT"),
    ("insurance_premium_fen", "INTEGER"),
    ("claimed_this_year", "INTEGER"),
    ("annual_claim_fen", "INTEGER"),
    ("model", "TEXT NOT NULL DEFAULT ''"),
]


def _migrate_schema(conn: sqlite3.Connection) -> None:
    existing = {r["name"] for r in conn.execute("PRAGMA table_info(vehicles)").fetchall()}
    for col, col_def in _VEHICLE_MIGRATION_COLS:
        if col not in existing:
            conn.execute(f"ALTER TABLE vehicles ADD COLUMN {col} {col_def}")


def init_db(db_path: str | Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    conn = get_conn(db_path)
    conn.executescript(SCHEMA_SQL)
    _migrate_schema(conn)
    conn.commit()
    return conn


def rebuild_fts(conn: sqlite3.Connection) -> None:
    conn.execute("INSERT INTO catalog_items_fts(catalog_items_fts) VALUES('rebuild');")


def get_rules(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value_json FROM app_rules").fetchall()
    result: dict[str, Any] = {}
    for row in rows:
        result[row["key"]] = json.loads(row["value_json"])
    return result


def get_rule(conn: sqlite3.Connection, key: str, default: Any = None) -> Any:
    row = conn.execute("SELECT value_json FROM app_rules WHERE key = ?", (key,)).fetchone()
    if not row:
        return default
    return json.loads(row["value_json"])


def upsert_rule(
    conn: sqlite3.Connection,
    key: str,
    value: Any,
    description: str = "",
    note: str = "",
    log_audit: bool = True,
) -> dict[str, Any]:
    ts = now_iso()
    old_row = conn.execute("SELECT value_json, description FROM app_rules WHERE key = ?", (key,)).fetchone()
    old_val_json = old_row["value_json"] if old_row else None
    new_val_json = json.dumps(value, ensure_ascii=False)
    desc = description or (old_row["description"] if old_row else "")
    conn.execute(
        """
        INSERT INTO app_rules(key, value_json, description, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value_json = excluded.value_json,
            description = CASE WHEN excluded.description != '' THEN excluded.description ELSE app_rules.description END,
            updated_at = excluded.updated_at
        """,
        (key, new_val_json, desc, ts),
    )
    if log_audit and old_val_json != new_val_json:
        conn.execute(
            """
            INSERT INTO rule_audit_logs(rule_key, old_value_json, new_value_json, note, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (key, old_val_json, new_val_json, note, ts),
        )
    return {"key": key, "old_value": json.loads(old_val_json) if old_val_json is not None else None, "new_value": value}
