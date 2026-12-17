"""Idempotent one-click ETL loader: builds data/fleet.db from the 5 lightweight source files.

Usage:
    python -m src.fleet_v2.etl_init
    python -m src.fleet_v2.etl_init --db data/fleet.db --reset
"""

from __future__ import annotations

import argparse
import calendar
import hashlib
import json
import re
from collections import Counter
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from openpyxl import load_workbook

try:
    from src.agents.car_repair.reconcile import parse_workbook_tables, reconcile_three_tables
except ImportError:
    parse_workbook_tables = None  # type: ignore[assignment]
    reconcile_three_tables = None  # type: ignore[assignment]

from . import DEFAULT_DB_PATH, ROOT
from .db import DEFAULT_RULES, init_db, now_iso, rebuild_fts, upsert_rule

SAMPLE_DIR = ROOT / "data" / "sample"
ORG_FILE = ROOT / "data" / "org_structure.xlsx"
PDF_CATALOG_FILE = ROOT / "data" / "pdf_catalogs.json"
LEGACY_GRAPH_FILE = ROOT / "src" / "agents" / "car_repair" / "knowledge_graph.json"

MOTOR_WORKBOOK = SAMPLE_DIR / "real_vehicle_table_lite.xlsx"
FINANCE_WORKBOOK = SAMPLE_DIR / "real_vehicle_asset_list.xlsx"
NONMOTOR_WORKBOOK = SAMPLE_DIR / "real_nonmotor_vehicles_lite.xlsx"

_STICKER_RE = re.compile(r"^(深蓝|浅蓝|黄|粉|绿|红|蓝|橙|紫|灰|白|黑|L|乐余)0*(\d+)$", re.IGNORECASE)
_BATTERY_SPEC_RE = re.compile(r"\d+\s*V\s*\d+\s*A", re.IGNORECASE)

MODEL_3D_MAP = {
    "两轮电瓶车": "ebike_two_wheel",
    "电动三轮双桶保洁车": "tricycle_dual_bin",
    "电动双桶拉桶车": "tricycle_dual_bin",
    "电动三轮四桶车": "tricycle_four_bin",
    "电动三轮清运车": "tricycle_cargo",
    "电动三轮自卸车": "tricycle_dump",
    "电动四轮八桶车": "four_wheel_eight_bin",
    "四轮六桶车": "four_wheel_eight_bin",
    "四轮自卸车": "four_wheel_dump",
    "四轮后挂清运车": "four_wheel_cargo",
    "四轮电动巡逻车": "patrol_car",
    "扫路车": "sweeper_truck",
    "扫地机": "sweeper_compact",
    "高压清洗车": "washer_truck",
    "管道疏通车": "washer_truck",
    "洒水车": "water_sprinkler",
    "摩托车": "motorcycle",
    "普通两轮摩托车": "motorcycle",
    "小型轿车": "sedan",
    "五菱宏光mini": "sedan_mini",
    "小型普通客车": "van",
    "小型专用客车": "van",
    "中型普通客车": "bus_medium",
    "轻型自卸货车": "dump_truck_light",
    "中型自卸货车": "dump_truck_medium",
    "重型自卸货车": "dump_truck_heavy",
    "轻型特殊结构货车": "special_truck_light",
    "中型特殊结构货车": "special_truck_medium",
    "重型特殊结构货车": "special_truck_heavy",
    "压缩式垃圾车": "garbage_compactor",
    "中型载货专项作业车": "work_truck_medium",
    "重型载货专项作业车": "work_truck_heavy",
    "轻型栏板货车": "flatbed_truck_light",
    "轻型多用途货车": "pickup_truck",
    "轻型普通货车": "flatbed_truck_light",
    "轻型非载货专项作业车": "work_truck_light",
    "装载机/2吨": "wheel_loader",
    "装载机/大3吨": "wheel_loader",
}


def _clean(val: Any) -> str:
    return str(val or "").strip()


def _compact_cat(val: Any) -> str:
    return "".join(str(val or "").split())


def add_months_iso(start_iso: str | None, months: int | None) -> str | None:
    """Add calendar months to a YYYY-MM-DD date, clamping to the target month's last day."""
    if not start_iso or not months or months <= 0:
        return None
    text = str(start_iso).strip()[:10]
    try:
        d = date.fromisoformat(text)
    except ValueError:
        return None
    total_m = (d.year * 12 + (d.month - 1)) + int(months)
    year = total_m // 12
    month = (total_m % 12) + 1
    day = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day).isoformat()


def _org_id(dept: str, project_name: str) -> str:
    digest = hashlib.sha1(f"{dept}::{project_name}".encode("utf-8")).hexdigest()[:10]
    return f"org_{digest}"


def _parse_sticker(code: str, plate: str | None, is_motor: bool) -> tuple[str | None, str | None, int | None]:
    c = _clean(code)
    if not c or c.startswith(("UNSTICKERED-", "LOADER-")):
        return None, None, None
    if is_motor and plate and c.upper() == _clean(plate).upper():
        return None, None, None
    m = _STICKER_RE.fullmatch(c)
    if m:
        color = m.group(1).upper() if m.group(1).lower() == "l" else m.group(1)
        if color == "乐余":
            color = "L"
        return c, color, int(m.group(2))
    return c, None, None


def _yuan_to_fen(val: Any) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    try:
        dec = Decimal(str(val).strip())
    except Exception:
        return None
    if not dec.is_finite() or dec <= 0:
        return None
    return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _load_legacy_graph() -> dict[str, Any]:
    if LEGACY_GRAPH_FILE.is_file():
        return json.loads(LEGACY_GRAPH_FILE.read_text(encoding="utf-8"))
    return {}


def _detect_nonmotor_quality_flag(row: dict[str, Any]) -> str:
    """Classify OCR catalog rows into ok | ocr_price_anomaly | unit_missing.

    Ordinary missing units stay usable as valid contract prices (`unit_missing`);
    only genuine OCR price/spec misalignments are blocked as `ocr_price_anomaly`.
    """
    name = _clean(row.get("物资名称"))
    spec = _clean(row.get("规格型号"))
    cat = _clean(row.get("车辆大类"))
    price = row.get("价格")
    raw_flags = _clean(row.get("flags"))

    if not isinstance(price, (int, float)) or price <= 0:
        return "ocr_price_anomaly"
    # Known OCR misalignment: valve stem (气门嘴) got battery spec (48V32A/48V35A) & price 480-570
    if name == "气门嘴" and (_BATTERY_SPEC_RE.search(spec) or price >= 100):
        return "ocr_price_anomaly"
    # Known OCR digit concatenation: two-wheeler front wheel hub read as 8018 yuan
    if cat in {"二轮车", "三轮车"} and "轮毂" in name and price >= 2000:
        return "ocr_price_anomaly"
    # General sanity check for tiny consumables with absurd OCR prices
    if any(k in name for k in ("螺丝", "垫片", "保险丝", "灯泡", "气门嘴")) and price >= 300:
        return "ocr_price_anomaly"
    if not _clean(row.get("单位")) or "unit_missing" in raw_flags:
        return "unit_missing"
    return "ok"


def _detect_motor_quality_flag(row_no: int, name: str, spec: str, unit: str, price: Any) -> str:
    if not isinstance(price, (int, float)) or price <= 0:
        return "ocr_price_anomaly"
    # Known data anomaly R144: 机油滤芯 18L 桶 580元 (actually engine oil bucket)
    if row_no == 144 or ("机油滤芯" in name and ("18L" in spec.upper() or unit == "桶" or price >= 300)):
        return "ocr_price_anomaly"
    if not unit:
        return "unit_missing"
    return "ok"


def _load_orgs(conn, graph: dict[str, Any], ts: str) -> tuple[dict[str, str], dict[str, str], str]:
    """Load org_structure.xlsx into `orgs`, plus fallback unlinked/external buckets.

    Returns:
        by_name: canonical project_name -> org_id
        alias_to_id: alias text -> org_id
        unlinked_org_id: org_id for vehicles without an org assignment
    """
    project_aliases: dict[str, str] = graph.get("project_aliases", {})
    reverse_aliases: dict[str, list[str]] = {}
    for alias, canonical in project_aliases.items():
        reverse_aliases.setdefault(canonical, []).append(alias)

    # Additional real-world colloquial aliases observed in WeChat repair messages
    extra_aliases = {
        "聚成苑/新丰小区": ["聚成苑新丰小区", "聚成苑新丰小区项目", "聚城新苑", "聚成苑", "新丰小区"],
        "南丰镇区环卫": ["南丰镇区", "镇区环卫"],
        "钢村嘉园": ["钢村嘉园项目"],
        "巡防项目": ["巡防摩托车项目", "巡防岗位"],
        "永联环卫": ["永联环卫项目"],
        "兆丰片区": ["兆丰环卫", "乐余片区", "乐余"],
    }
    for canon, al_list in extra_aliases.items():
        cur = reverse_aliases.setdefault(canon, [])
        for a in al_list:
            if a not in cur:
                cur.append(a)

    by_name: dict[str, str] = {}
    dept_only_map: dict[str, str] = {}

    wb = load_workbook(ORG_FILE, read_only=True, data_only=True)
    try:
        for ws in wb.worksheets:
            rows = ws.values
            headers = next(rows, None)
            if not headers or not {"事业部名称", "部门/板块名称", "项目名称"}.issubset(headers):
                continue
            for vals in rows:
                rec = dict(zip(headers, vals))
                division = _clean(rec.get("事业部名称"))
                dept = _clean(rec.get("部门/板块名称"))
                proj = _clean(rec.get("项目名称"))
                if not dept:
                    continue
                proj_name = proj or dept
                oid = _org_id(dept, proj_name)
                aliases = sorted(set(reverse_aliases.get(proj_name, [])))
                conn.execute(
                    """
                    INSERT INTO orgs(id, division, dept, project_name, status, merged_into_id, aliases_json, updated_at)
                    VALUES (?, ?, ?, ?, 'active', NULL, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        division = excluded.division,
                        dept = excluded.dept,
                        project_name = excluded.project_name,
                        aliases_json = excluded.aliases_json,
                        updated_at = excluded.updated_at
                    """,
                    (oid, division, dept, proj_name, json.dumps(aliases, ensure_ascii=False), ts),
                )
                by_name[proj_name] = oid
                if not proj:
                    dept_only_map[dept] = oid
    finally:
        wb.close()

    # Ensure unlinked placeholder org exists so every vehicle can reference a valid org if desired (or NULL)
    unlinked_id = "org_unlinked"
    conn.execute(
        """
        INSERT INTO orgs(id, division, dept, project_name, status, merged_into_id, aliases_json, updated_at)
        VALUES (?, '未挂接', '未挂接部门', '未挂接项目', 'active', NULL, '[]', ?)
        ON CONFLICT(id) DO NOTHING
        """,
        (unlinked_id, ts),
    )

    alias_to_id: dict[str, str] = {}
    for canon, oid in by_name.items():
        alias_to_id[canon] = oid
        for a in reverse_aliases.get(canon, []):
            alias_to_id[a] = oid
    for dept, oid in dept_only_map.items():
        alias_to_id.setdefault(dept, oid)

    return by_name, alias_to_id, unlinked_id


def _load_vehicles(
    conn,
    graph: dict[str, Any],
    alias_to_id: dict[str, str],
    unlinked_id: str,
    ts: str,
) -> dict[str, int]:
    if reconcile_three_tables is None:
        raise RuntimeError("ETL 需要 src.agents.car_repair.reconcile 模块，请从完整源码仓运行 etl_init。")
    res = reconcile_three_tables(MOTOR_WORKBOOK, FINANCE_WORKBOOK, NONMOTOR_WORKBOOK)
    ce = graph.get("contract_evidence", {})
    vehicle_routes = ce.get("vehicle_routes", {})
    supplier_by_cat = ce.get("supplier_by_category", {})

    stats = Counter()
    for row in res["registry_rows"]:
        vid = _clean(row["code"])
        is_motor = 1 if row.get("is_motor") else 0
        plate = _clean(row.get("plate")).upper() or None
        if plate == "/":
            plate = None
        sticker_code, sticker_color, sticker_num = _parse_sticker(vid, plate, bool(is_motor))

        vtype = _clean(row.get("vehicle_type"))
        tender_cat = _compact_cat(row.get("category"))
        kind_key = "机动车" if is_motor else "非机动车"
        nonmotor_contract_cat = vehicle_routes.get(kind_key, {}).get(vtype, "")

        if nonmotor_contract_cat:
            contract_cat = nonmotor_contract_cat
            assigned_supplier = supplier_by_cat.get(contract_cat, "")
        elif is_motor:
            contract_cat = tender_cat
            assigned_supplier = "机动车招标目录" if tender_cat else ""
        else:
            contract_cat = ""
            assigned_supplier = ""

        raw_project = _clean(row.get("project"))
        org_id = alias_to_id.get(raw_project) if raw_project else None
        if org_id is None and raw_project:
            # Create an explicit org row for real ledger projects not yet in org_structure.xlsx
            # (e.g. 专业合作社, 劳务派遣, 晶亮环境, 永卓办公楼) so we never lose project ownership!
            org_id = _org_id("待归类板块", raw_project)
            conn.execute(
                """
                INSERT INTO orgs(id, division, dept, project_name, status, merged_into_id, aliases_json, updated_at)
                VALUES (?, '待归类', '待归类板块', ?, 'active', NULL, '[]', ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (org_id, raw_project, ts),
            )
            alias_to_id[raw_project] = org_id
        elif org_id is None:
            org_id = unlinked_id

        raw_status = _clean(row.get("status"))
        status = "scrapped" if raw_status in {"停用", "报废", "scrapped"} else "active"
        model_3d_key = MODEL_3D_MAP.get(vtype, "generic_motor" if is_motor else "generic_nonmotor")
        start_date = _clean(row.get("start_date")) or None
        exp_life = row.get("expected_life")
        planned_scrap_date = add_months_iso(start_date, exp_life)

        conn.execute(
            """
            INSERT INTO vehicles(
                id, sticker_code, sticker_color, sticker_num, plate, is_motor,
                vehicle_type, tender_category, contract_category, assigned_supplier,
                org_id, raw_project, status, asset_code, asset_type,
                unit_original_value, expected_life_months, depreciated_months, residual_value,
                start_date, purchase_date, inspection_due_date, planned_scrap_date, actual_scrap_date,
                insurance_start_date, insurance_due_date, insurance_premium_fen,
                claimed_this_year, annual_claim_fen, model,
                front_spec, rear_spec, candidate_spec,
                source_rows, model_3d_key, updated_at
            ) VALUES (
                ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?, ?,
                ?, ?, ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?,
                ?, ?, ?
            )
            ON CONFLICT(id) DO UPDATE SET
                sticker_code = excluded.sticker_code,
                sticker_color = excluded.sticker_color,
                sticker_num = excluded.sticker_num,
                plate = excluded.plate,
                is_motor = excluded.is_motor,
                vehicle_type = excluded.vehicle_type,
                tender_category = excluded.tender_category,
                contract_category = excluded.contract_category,
                assigned_supplier = excluded.assigned_supplier,
                org_id = excluded.org_id,
                raw_project = excluded.raw_project,
                status = excluded.status,
                asset_code = excluded.asset_code,
                asset_type = excluded.asset_type,
                unit_original_value = excluded.unit_original_value,
                expected_life_months = excluded.expected_life_months,
                depreciated_months = excluded.depreciated_months,
                residual_value = excluded.residual_value,
                start_date = excluded.start_date,
                planned_scrap_date = COALESCE(vehicles.planned_scrap_date, excluded.planned_scrap_date),
                front_spec = excluded.front_spec,
                rear_spec = excluded.rear_spec,
                candidate_spec = excluded.candidate_spec,
                source_rows = excluded.source_rows,
                model_3d_key = excluded.model_3d_key,
                updated_at = excluded.updated_at
            """,
            (
                vid,
                sticker_code,
                sticker_color,
                sticker_num,
                plate,
                is_motor,
                vtype,
                tender_cat,
                contract_cat,
                assigned_supplier,
                org_id,
                raw_project,
                status,
                _clean(row.get("asset_code")),
                _clean(row.get("asset_type")),
                row.get("unit_orig"),
                exp_life,
                row.get("depreciated_life"),
                row.get("unit_resid"),
                start_date,
                None,  # purchase_date (blank until imported/edited)
                None,  # inspection_due_date
                planned_scrap_date,
                None,  # actual_scrap_date
                None,  # insurance_start_date
                None,  # insurance_due_date
                None,  # insurance_premium_fen
                None,  # claimed_this_year (NULL = unknown, never default to 0)
                None,  # annual_claim_fen
                "",    # model
                _clean(row.get("front_spec")),
                _clean(row.get("rear_spec")),
                _clean(row.get("candidates")),
                _clean(row.get("source_rows")),
                model_3d_key,
                ts,
            ),
        )
        stats["total"] += 1
        stats[status] += 1
        stats["motor" if is_motor else "nonmotor"] += 1
    return dict(stats)


def _load_catalog_items(conn, graph: dict[str, Any], ts: str) -> dict[str, int]:
    """Idempotently refresh catalog_items from motor Excel (912 rows) + nonmotor PDF JSON (1,038 rows)."""
    # Clear and re-insert catalog_items only when no repair_order_lines reference them,
    # otherwise upsert by deterministic (source_type, contract_no, source_row).
    existing_lines = conn.execute("SELECT COUNT(*) FROM repair_order_lines WHERE catalog_item_id IS NOT NULL").fetchone()[0]
    if existing_lines == 0:
        conn.execute("DELETE FROM catalog_items")
        conn.execute("DELETE FROM sqlite_sequence WHERE name='catalog_items'")

    ce = graph.get("contract_evidence", {})
    supplier_by_cat = ce.get("supplier_by_category", {})
    service_routes = ce.get("service_routes", {})

    existing_key_to_id: dict[tuple[str, str, int], int] = {}
    if existing_lines > 0:
        for r in conn.execute("SELECT id, source_type, contract_no, source_row FROM catalog_items").fetchall():
            existing_key_to_id[(r["source_type"], r["contract_no"], r["source_row"])] = r["id"]

    stats = Counter()

    def _insert_or_update(rec: tuple[Any, ...]) -> None:
        key = (rec[0], rec[2], rec[3])
        if key in existing_key_to_id:
            cid = existing_key_to_id[key]
            conn.execute(
                """
                UPDATE catalog_items SET
                    supplier=?, page_no=?, vehicle_category=?, part_name=?, spec=?,
                    brand=?, unit=?, unit_price_fen=?, quality_flag=?, in_scope=?,
                    ocr_conf=?, raw_flags=?, updated_at=?
                WHERE id=?
                """,
                (rec[1], rec[4], rec[5], rec[6], rec[7], rec[8], rec[9], rec[10], rec[11], rec[12], rec[13], rec[14], rec[15], cid),
            )
        else:
            conn.execute(
                """
                INSERT INTO catalog_items(
                    source_type, supplier, contract_no, source_row, page_no,
                    vehicle_category, part_name, spec, brand, unit,
                    unit_price_fen, quality_flag, in_scope, ocr_conf, raw_flags, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rec,
            )

    # 1. Motor tender catalog (real_vehicle_table_lite.xlsx sheet "合并")
    if parse_workbook_tables is None:
        raise RuntimeError("ETL 需要 src.agents.car_repair.reconcile 模块，请从完整源码仓运行 etl_init。")
    table = next(t for t in parse_workbook_tables(MOTOR_WORKBOOK) if t.raw_sheet_name == "合并")
    for row_no, values in table.rows:
        cat_raw, name_raw, spec_raw, unit_raw, price_raw = values[:5]
        cat = _compact_cat(cat_raw)
        name = _clean(name_raw)
        if not cat or not name:
            continue
        spec = _clean(spec_raw)
        unit = _clean(unit_raw)
        qflag = _detect_motor_quality_flag(row_no, name, spec, unit, price_raw)
        fen = _yuan_to_fen(price_raw) if qflag != "ocr_price_anomaly" else _yuan_to_fen(price_raw)
        _insert_or_update((
            "motor",
            "机动车招标目录",
            "MOTOR-TENDER-8.10",
            row_no,
            None,
            cat,
            name,
            spec,
            "",
            unit,
            fen,
            qflag,
            1,
            1.0,
            "",
            ts,
        ))
        stats["motor"] += 1
        stats[f"flag_{qflag}"] += 1

    # 2. Non-motor & motorcycle PDF contract catalogs (data/pdf_catalogs.json)
    pdf_data = json.loads(PDF_CATALOG_FILE.read_text(encoding="utf-8-sig"))
    sources = pdf_data["schema"]["sources"]
    for idx, raw in enumerate(pdf_data["rows"], 2):
        src = sources[raw["source_pdf"]]
        raw_cat = _clean(raw.get("车辆大类"))
        name = _clean(raw.get("物资名称"))
        spec = _clean(raw.get("规格型号"))
        brand = _clean(raw.get("品牌"))
        unit = _clean(raw.get("单位"))
        supplier = _clean(src["vendor_short"])
        contract_no = _clean(src["archive_no"])
        page_no = raw.get("page")
        ocr_conf = raw.get("ocr_conf")
        raw_flags = _clean(raw.get("flags"))

        # Route 保养 items to their specific vehicle category while keeping 保养 label in part_name
        if raw_cat == "保养":
            mapped_cat = service_routes.get(name, raw_cat)
            display_name = f"{name}保养" if "保养" not in name else name
        else:
            mapped_cat = raw_cat
            display_name = name

        in_scope = 1 if supplier_by_cat.get(mapped_cat) == supplier else 0
        qflag = _detect_nonmotor_quality_flag(raw)
        fen = _yuan_to_fen(raw.get("价格"))
        _insert_or_update((
            "nonmotor",
            supplier,
            contract_no,
            idx,
            int(page_no) if page_no is not None else None,
            mapped_cat,
            display_name,
            spec,
            brand,
            unit,
            fen,
            qflag,
            in_scope,
            float(ocr_conf) if ocr_conf is not None else None,
            raw_flags,
            ts,
        ))
        stats["nonmotor"] += 1
        stats[f"flag_{qflag}"] += 1

    rebuild_fts(conn)
    stats["total"] = stats["motor"] + stats["nonmotor"]
    return dict(stats)


def run_etl(db_path: str | Path = DEFAULT_DB_PATH, *, reset: bool = False) -> dict[str, Any]:
    path = Path(db_path)
    if reset and path.exists():
        path.unlink()
        for suffix in ("-wal", "-shm"):
            side = Path(str(path) + suffix)
            if side.exists():
                side.unlink()

    conn = init_db(path)
    ts = now_iso()
    try:
        graph = _load_legacy_graph()
        with conn:
            # Seed default rules without overwriting user-tuned rules unless missing
            seeded_rules = 0
            for key, val, desc in DEFAULT_RULES:
                exists = conn.execute("SELECT 1 FROM app_rules WHERE key = ?", (key,)).fetchone()
                if not exists:
                    upsert_rule(conn, key, val, description=desc, note="ETL 初始化默认规则", log_audit=False)
                    seeded_rules += 1

            by_name, alias_to_id, unlinked_id = _load_orgs(conn, graph, ts)
            veh_stats = _load_vehicles(conn, graph, alias_to_id, unlinked_id, ts)
            cat_stats = _load_catalog_items(conn, graph, ts)

        org_count = conn.execute("SELECT COUNT(*) FROM orgs").fetchone()[0]
        fts_count = conn.execute("SELECT COUNT(*) FROM catalog_items_fts").fetchone()[0]
        summary = {
            "db_path": str(path.resolve()),
            "orgs": org_count,
            "vehicles": veh_stats,
            "catalog_items": cat_stats,
            "catalog_fts_rows": fts_count,
            "seeded_rules": seeded_rules,
        }
        return summary
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Build and populate data/fleet.db from lightweight sources.")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite DB path (default: data/fleet.db)")
    parser.add_argument("--reset", action="store_true", help="Drop and recreate the database cleanly")
    args = parser.parse_args()
    summary = run_etl(args.db, reset=args.reset)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
