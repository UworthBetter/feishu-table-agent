"""Standalone FastAPI backend for fleet_v2 (`data/fleet.db`, real data only).

Launch:
    uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010
"""

from __future__ import annotations

import json
import os
import re
import sqlite3
import tempfile
from collections import Counter, defaultdict
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote

import openpyxl
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

try:
    from src.agents.car_repair.reconcile import reconcile_three_tables
except ImportError:
    reconcile_three_tables = None  # type: ignore[assignment]

from . import DEFAULT_DB_PATH
from .agent import FleetAgent
from .db import TZ_SHANGHAI, get_conn, get_rules, init_db, now_iso
from .db_mode import get_active_db_path, get_env_status, set_active_mode
from .vehicle_visual import vehicle_visual
from .demo_seed import reset_demo_db
from .etl_init import _BATTERY_SPEC_RE, FINANCE_WORKBOOK, MOTOR_WORKBOOK, NONMOTOR_WORKBOOK, add_months_iso
from .excel_io import (
    _repair_stats_by_vehicle,
    export_fleet_workbook,
    export_standard_16col_workbook,
    import_fleet_workbook,
    import_standard_16col_workbook,
    preview_excel_import,
    preview_standard_16col_import,
)
from .tools import (
    _fen_to_yuan,
    _format_vehicle_card,
    commit_change,
    compute_vehicle_reminders,
    preview_asset_or_rule_change,
)


def _db_path() -> Path:
    return get_active_db_path()


app = FastAPI(
    title="Fleet V2 Unified API",
    version="2.0.0",
    description="Unified SQLite + GLM-5.3-flash Tool-Calling Fleet API (real data only).",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _on_startup() -> None:
    conn = init_db(_db_path())
    conn.close()


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------

class IntakeRequest(BaseModel):
    raw_text: str = Field(..., min_length=1, description="微信/飞书群报修原文")
    save: bool = Field(True, description="是否落库写入 repair_orders")
    allow_web_search: bool = Field(False, description="合同外配件是否允许触发智谱联网比价")


class ApproveOrderRequest(BaseModel):
    decision: str = Field(..., pattern="^(approved|rejected)$", description="approved 或 rejected")
    reviewer: str = Field("", description="审批人")
    note: str = Field("", description="审批意见")


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(user|assistant)$")
    content: str


class AgentChatRequest(BaseModel):
    message: str = Field(..., min_length=1, description="用户自然语言指令或查询")
    history: list[ChatMessage] = Field(default_factory=list, description="多轮对话历史")
    allow_web_search: bool = Field(False, description="是否允许联网比价")


class PreviewChangeRequest(BaseModel):
    action: str = Field(..., min_length=1, description="组织/车辆或规则变动类型")
    params: dict[str, Any] = Field(default_factory=dict, description="对应 action 参数对象")


class RuleItemUpdate(BaseModel):
    key: str
    value: Any


class RulesUpdateRequest(BaseModel):
    key: str | None = None
    value: Any = None
    updates: list[RuleItemUpdate] | None = None
    note: str = "API 调整规则阈值"


class SwitchEnvRequest(BaseModel):
    mode: Literal["prod", "demo"] = Field(..., description="目标数据库模式：prod（正式库）或 demo（演示库）")


class CatalogItemCreate(BaseModel):
    source_type: Literal["motor", "nonmotor"] = Field(..., description="motor=机动车招标目录, nonmotor=非机动车合同目录")
    supplier: str = Field("", description="非机动车必填（现有签约方之一）；机动车固定为招标目录")
    vehicle_category: str = Field(..., min_length=1, max_length=40)
    part_name: str = Field(..., min_length=1, max_length=80)
    spec: str = Field("", max_length=120)
    brand: str = Field("", max_length=60)
    unit: str = Field("", max_length=12)
    unit_price_yuan: float | None = Field(None, ge=0, le=10_000_000)
    in_scope: bool | None = Field(None, description="是否属于主责供应商分工范围；缺省按分工规则推断")
    price_verified: bool = Field(False, description="人工确认价格无误，跳过识别异常的启发式判定")
    note: str = Field("", max_length=200)


class CatalogItemUpdate(BaseModel):
    supplier: str | None = Field(None, max_length=40)
    vehicle_category: str | None = Field(None, min_length=1, max_length=40)
    part_name: str | None = Field(None, min_length=1, max_length=80)
    spec: str | None = Field(None, max_length=120)
    brand: str | None = Field(None, max_length=60)
    unit: str | None = Field(None, max_length=12)
    unit_price_yuan: float | None = Field(None, ge=0, le=10_000_000)
    in_scope: bool | None = None
    price_verified: bool = False
    note: str = Field("", max_length=200)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

@lru_cache(maxsize=2)
def _cached_reconciliation(mtimes: tuple[int, int, int]) -> dict[str, Any]:
    res = reconcile_three_tables(MOTOR_WORKBOOK, FINANCE_WORKBOOK, NONMOTOR_WORKBOOK)
    summary = res["summary"]
    unplated = sum(1 for r in res["registry_rows"] if r.get("is_motor") and r.get("plate") in (None, "", "/"))
    return {
        "summary": {**summary, "motor_unplated": unplated},
        "asset_qty_discrepancies": [
            {k: row[k] for k in ("asset_code", "t1_name", "t1_qty", "t2_qty", "diff")}
            for row in res["asset_qty_discrepancies"]
        ],
        "motor_only_in_insurance": [r["plate"] for r in res["motor_only_in_t0"]],
        "motor_only_in_finance": [r["plate"] for r in res["motor_only_in_t1"]],
    }


def _get_reconciliation() -> dict[str, Any]:
    if reconcile_three_tables is None or not (
        MOTOR_WORKBOOK.is_file() and FINANCE_WORKBOOK.is_file() and NONMOTOR_WORKBOOK.is_file()
    ):
        return {"summary": {}, "asset_qty_discrepancies": [], "motor_only_in_insurance": [], "motor_only_in_finance": []}
    mtimes = (
        MOTOR_WORKBOOK.stat().st_mtime_ns,
        FINANCE_WORKBOOK.stat().st_mtime_ns,
        NONMOTOR_WORKBOOK.stat().st_mtime_ns,
    )
    return _cached_reconciliation(mtimes)


def _depreciation_bucket(v: sqlite3.Row, rules: dict[str, Any]) -> tuple[str, float | None]:
    exp_m = v["expected_life_months"]
    dep_m = v["depreciated_months"]
    if exp_m and exp_m > 0 and dep_m is not None:
        ratio = round(dep_m / exp_m, 4)
        if ratio >= float(rules.get("depreciation_retire_ratio", 1.0)):
            return "已满折旧", ratio
        if ratio >= float(rules.get("depreciation_warn_ratio", 0.85)):
            return "折旧临期", ratio
        return "折旧中", ratio
    if v["asset_type"] == "账外":
        return "账外无折旧", None
    return "未知", None


def _parse_order_row(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    lines = conn.execute(
        """
        SELECT l.*, c.supplier AS cat_supplier, c.contract_no AS cat_contract_no,
               c.page_no AS cat_page_no, c.vehicle_category AS cat_vehicle_category,
               c.part_name AS cat_part_name, c.spec AS cat_spec, c.brand AS cat_brand,
               c.unit AS cat_unit, c.quality_flag AS cat_quality_flag
        FROM repair_order_lines l
        LEFT JOIN catalog_items c ON l.catalog_item_id = c.id
        WHERE l.order_id = ?
        ORDER BY l.line_no ASC
        """,
        (row["id"],),
    ).fetchall()
    parsed_lines = []
    for l in lines:
        parsed_lines.append({
            "id": l["id"],
            "line_no": l["line_no"],
            "raw_part_name": l["raw_part_name"],
            "raw_spec": l["raw_spec"],
            "quantity": l["quantity"],
            "declared_unit_fen": l["declared_unit_fen"],
            "declared_unit_yuan": _fen_to_yuan(l["declared_unit_fen"]),
            "declared_subtotal_fen": l["declared_subtotal_fen"],
            "declared_subtotal_yuan": _fen_to_yuan(l["declared_subtotal_fen"]),
            "catalog_item_id": l["catalog_item_id"],
            "external_supplier_id": l["external_supplier_id"],
            "match_source": l["match_source"],
            "catalog_unit_fen": l["catalog_unit_fen"],
            "catalog_unit_yuan": _fen_to_yuan(l["catalog_unit_fen"]),
            "catalog_subtotal_fen": l["catalog_subtotal_fen"],
            "catalog_subtotal_yuan": _fen_to_yuan(l["catalog_subtotal_fen"]),
            "overprice_fen": l["overprice_fen"],
            "overprice_yuan": _fen_to_yuan(l["overprice_fen"]),
            "note": l["note"],
            "catalog_meta": {
                "supplier": l["cat_supplier"],
                "contract_no": l["cat_contract_no"],
                "page_no": l["cat_page_no"],
                "vehicle_category": l["cat_vehicle_category"],
                "part_name": l["cat_part_name"],
                "spec": l["cat_spec"],
                "brand": l["cat_brand"],
                "unit": l["cat_unit"],
                "quality_flag": l["cat_quality_flag"],
            } if l["catalog_item_id"] else None,
        })
    return {
        "id": row["id"],
        "vehicle_id": row["vehicle_id"],
        "org_id_snapshot": row["org_id_snapshot"],
        "org_name_snapshot": row["org_name_snapshot"],
        "raw_text": row["raw_text"],
        "reported_project": row["reported_project"],
        "reported_shop": row["reported_shop"],
        "symptom": row["symptom"],
        "declared_total_fen": row["declared_total_fen"],
        "declared_total_yuan": _fen_to_yuan(row["declared_total_fen"]),
        "computed_total_fen": row["computed_total_fen"],
        "computed_total_yuan": _fen_to_yuan(row["computed_total_fen"]),
        "catalog_total_fen": row["catalog_total_fen"],
        "catalog_total_yuan": _fen_to_yuan(row["catalog_total_fen"]),
        "overprice_fen": row["overprice_fen"],
        "overprice_yuan": _fen_to_yuan(row["overprice_fen"]),
        "traffic_light": row["traffic_light"],
        "approval_status": row["approval_status"],
        "lifecycle_warnings": json.loads(row["lifecycle_warnings_json"] or "[]"),
        "agent_trace": json.loads(row["agent_trace_json"] or "[]"),
        "created_at": row["created_at"],
        "lines": parsed_lines,
    }


_PART_ZONE_RULES: list[tuple[str, tuple[str, ...]]] = [
    ("轮胎/轮毂", ("胎", "内胎", "外胎", "气门嘴", "轮毂", "钢圈", "补胎", "垫带")),
    ("制动系统", ("刹车", "刹把", "刹线", "制动", "碟刹", "刹车油", "鼓刹")),
    ("灯光/电路", ("灯", "转向", "尾灯", "大灯", "灯泡", "喇叭", "线束", "电路", "开关", "保险丝", "仪表")),
    ("动力/电池/充电", ("电瓶", "电池", "充电器", "控制器", "电机", "发电机", "动力单元")),
    ("传动/轴承/转向", ("链条", "链轮", "齿轮", "轴承", "钢丸", "龙头", "转向", "离合", "压盘", "传动")),
    ("车身/雨刮/后视镜", ("雨刮", "反光镜", "后视镜", "倒车镜", "挡泥", "车厢", "后门", "拉手", "门锁", "座椅", "驾驶室")),
    ("保养/油液/滤芯", ("机油", "防冻液", "冷却液", "黄油", "液压油", "滤芯", "保养", "玻璃水")),
]


def _classify_part_zone(part_name: str) -> str:
    text = part_name or ""
    for zone, keywords in _PART_ZONE_RULES:
        if any(k in text for k in keywords):
            return zone
    return "其他部位"


def _effective_order_fen(order_row: sqlite3.Row) -> int:
    for col in ("computed_total_fen", "declared_total_fen", "catalog_total_fen"):
        if order_row[col] is not None:
            return int(order_row[col])
    return 0


# ---------------------------------------------------------------------------
# 1. Dashboard (Deep-Blue Cockpit + 16-Column Standard Table)
# ---------------------------------------------------------------------------

@app.get("/api/v2/dashboard")
def get_dashboard(
    dept: str | None = Query(None, description="按部门筛选"),
    project: str | None = Query(None, description="按项目名称或组织ID筛选"),
    start_date: str | None = Query(None, description="维修统计起始日期 YYYY-MM-DD"),
    end_date: str | None = Query(None, description="维修统计结束日期 YYYY-MM-DD"),
    q: str | None = Query(None, description="关键字检索（编号/车牌/车型/项目/资产码）"),
    as_of: str | None = Query(None, description="观察基准日 YYYY-MM-DD，默认当天"),
) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        try:
            as_of_dt = date.fromisoformat(as_of[:10]) if as_of else datetime.now(TZ_SHANGHAI).date()
        except ValueError as exc:
            raise HTTPException(422, f"as_of 日期格式无效: {as_of}") from exc

        rules = get_rules(conn)

        # Available filter options across all orgs
        all_orgs = conn.execute(
            "SELECT id, division, dept, project_name, status FROM orgs ORDER BY dept, project_name"
        ).fetchall()
        depts_list = sorted({o["dept"] for o in all_orgs if o["dept"]})
        projects_list = [dict(o) for o in all_orgs]

        # Filtered vehicles
        where = ["1=1"]
        params: list[Any] = []
        if dept:
            where.append("o.dept = ?")
            params.append(dept)
        if project:
            where.append("(o.id = ? OR o.project_name = ? OR v.raw_project = ?)")
            params.extend([project, project, project])
        if q and q.strip():
            pat = f"%{q.strip()}%"
            where.append(
                "(v.id LIKE ? OR COALESCE(v.plate,'') LIKE ? OR COALESCE(v.sticker_code,'') LIKE ? "
                "OR v.vehicle_type LIKE ? OR v.model LIKE ? OR v.asset_code LIKE ? "
                "OR COALESCE(o.project_name,'') LIKE ? OR COALESCE(o.dept,'') LIKE ?)"
            )
            params.extend([pat] * 8)

        v_rows = conn.execute(
            f"""
            SELECT v.*, o.division AS org_division, o.dept AS org_dept,
                   o.project_name AS org_project, o.status AS org_status
            FROM vehicles v
            LEFT JOIN orgs o ON v.org_id = o.id
            WHERE {' AND '.join(where)}
            ORDER BY v.is_motor DESC, v.id ASC
            """,
            params,
        ).fetchall()

        v_ids = [v["id"] for v in v_rows]
        v_id_set = set(v_ids)

        # Fetch all non-rejected repair orders for filtered vehicles (lifetime + range)
        all_rep_stats = _repair_stats_by_vehicle(conn, as_of_dt)

        order_where = ["approval_status != 'rejected'"]
        order_params: list[Any] = []
        if start_date:
            order_where.append("created_at >= ?")
            order_params.append(f"{start_date[:10]}T00:00:00")
        if end_date:
            order_where.append("created_at <= ?")
            order_params.append(f"{end_date[:10]}T23:59:59+99:99")
        else:
            order_where.append("created_at <= ?")
            order_params.append(f"{as_of_dt.isoformat()}T23:59:59+99:99")

        raw_orders = conn.execute(
            f"SELECT * FROM repair_orders WHERE {' AND '.join(order_where)} ORDER BY created_at ASC",
            order_params,
        ).fetchall()
        scoped_orders = [o for o in raw_orders if o["vehicle_id"] in v_id_set]

        # Aggregations
        range_repair_fen = 0
        range_order_count = len(scoped_orders)
        pending_approvals = sum(1 for o in scoped_orders if o["approval_status"] == "pending")
        monthly_map: dict[str, dict[str, Any]] = {}
        order_spend_by_org: dict[str, dict[str, int]] = defaultdict(lambda: {"repair_fen": 0, "order_count": 0})
        for o in scoped_orders:
            amt = _effective_order_fen(o)
            range_repair_fen += amt
            ym = str(o["created_at"])[:7]
            m = monthly_map.setdefault(ym, {"month": ym, "order_count": 0, "total_fen": 0, "catalog_fen": 0, "overprice_fen": 0})
            m["order_count"] += 1
            m["total_fen"] += amt
            m["catalog_fen"] += int(o["catalog_total_fen"] or 0)
            m["overprice_fen"] += int(o["overprice_fen"] or 0)
            oid_key = o["org_id_snapshot"] or "org_unlinked"
            order_spend_by_org[oid_key]["repair_fen"] += amt
            order_spend_by_org[oid_key]["order_count"] += 1

        monthly_trend = [
            {**m, "total_yuan": _fen_to_yuan(m["total_fen"]), "catalog_yuan": _fen_to_yuan(m["catalog_fen"])}
            for _, m in sorted(monthly_map.items())
        ]

        # Per-vehicle rollups, distributions, reminders, and standard 16-column rows
        depr_dist = Counter()
        lifecycle_dist = Counter()
        dept_map: dict[str, dict[str, Any]] = {}
        proj_map: dict[str, dict[str, Any]] = {}
        reminders_by_kind: dict[str, list[dict[str, Any]]] = {"inspection": [], "insurance": [], "planned_scrap": []}
        detail_16col: list[dict[str, Any]] = []

        total_orig_val = 0.0
        total_resid_val = 0.0
        lifetime_fen_sum = 0
        annual_fen_sum = 0
        max_single_order_fen = 0
        active_months_set: set[str] = set()
        active_years_set: set[str] = set()

        for v in v_rows:
            dept_name = v["org_dept"] or "未挂接部门"
            proj_name = v["org_project"] or v["raw_project"] or "未挂接项目"
            oid = v["org_id"] or "org_unlinked"

            if v["unit_original_value"]:
                total_orig_val += float(v["unit_original_value"])
            if v["residual_value"]:
                total_resid_val += float(v["residual_value"])

            d_bucket, _ = _depreciation_bucket(v, rules)
            depr_dist[d_bucket] += 1
            lifecycle_dist[v["status"]] += 1

            planned, rems = compute_vehicle_reminders(v, rules, today_date=as_of_dt)
            for rm in rems:
                entry = {
                    "vehicle_id": v["id"],
                    "vehicle_type": v["vehicle_type"],
                    "dept": dept_name,
                    "project_name": proj_name,
                    **rm,
                }
                reminders_by_kind[rm["kind"]].append(entry)
                lifecycle_dist[f"{rm['kind']}_due"] += 1

            d_agg = dept_map.setdefault(dept_name, {
                "dept": dept_name, "vehicle_count": 0, "active_count": 0,
                "total_original_value_yuan": 0.0, "repair_fen": 0, "order_count": 0,
            })
            d_agg["vehicle_count"] += 1
            if v["status"] == "active":
                d_agg["active_count"] += 1
            if v["unit_original_value"]:
                d_agg["total_original_value_yuan"] = round(d_agg["total_original_value_yuan"] + float(v["unit_original_value"]), 2)

            p_agg = proj_map.setdefault(oid, {
                "org_id": oid, "dept": dept_name, "project_name": proj_name,
                "status": v["org_status"] or "active", "vehicle_count": 0, "active_count": 0,
                "repair_fen": 0, "order_count": 0,
            })
            p_agg["vehicle_count"] += 1
            if v["status"] == "active":
                p_agg["active_count"] += 1

            st = all_rep_stats.get(v["id"])
            v_life_fen = st["lifetime_fen"] if st else None
            v_ann_fen = st["annual_fen"] if st else None
            v_max_fen = st["max_order_fen"] if st else None
            v_year_avg_fen: int | None = None
            v_month_avg_fen: int | None = None

            if st and st["order_count"] > 0:
                lifetime_fen_sum += st["lifetime_fen"]
                annual_fen_sum += st["annual_fen"]
                if st["max_order_fen"] > max_single_order_fen:
                    max_single_order_fen = st["max_order_fen"]
                active_months_set.update(st["months"])
                active_years_set.update(st["years"])

                ref_start = v["purchase_date"] or v["start_date"]
                months_active: float | None = None
                if ref_start:
                    try:
                        sd = date.fromisoformat(str(ref_start)[:10])
                        ed = date.fromisoformat(str(v["actual_scrap_date"])[:10]) if v["actual_scrap_date"] else as_of_dt
                        months_active = max(1.0, max(1, (ed - sd).days) / 30.4375)
                    except ValueError:
                        months_active = None
                if months_active is None:
                    months_active = float(max(1, len(st["months"])))
                v_month_avg_fen = int(round(st["lifetime_fen"] / months_active))
                v_year_avg_fen = int(round(st["lifetime_fen"] / max(1.0, months_active / 12.0)))

            detail_16col.append({
                # Exact 16-column keys (A-P) from docs/10-FLEET-DETAIL-AND-GROUP-INPUT.md
                "code": v["id"],
                "name": v["vehicle_type"],
                "model": v["model"] or None,
                "purchased": v["purchase_date"],
                "inspection": v["inspection_due_date"],
                "planned_retirement": planned,
                "retired": v["actual_scrap_date"],
                "insurance_start": v["insurance_start_date"],
                "premium_fen": v["insurance_premium_fen"],
                "claimed": None if v["claimed_this_year"] is None else bool(v["claimed_this_year"]),
                "claim_paid_fen": v["annual_claim_fen"],
                "lifetime_fen": v_life_fen,
                "annual_fen": v_ann_fen,
                "year_avg_fen": v_year_avg_fen,
                "month_avg_fen": v_month_avg_fen,
                "max_order_fen": v_max_fen,
                # Helpful display metadata
                "dept": dept_name,
                "project_name": proj_name,
                "org_id": oid,
                "status": v["status"],
                "depreciation_status": d_bucket,
                "insurance_due_date": v["insurance_due_date"],
                "model_3d_key": v["model_3d_key"],
                "reminders_count": len(rems),
            })

        # Attach historical-snapshot repair totals to project & dept distributions
        org_to_dept = {o["id"]: o["dept"] for o in all_orgs}
        for oid, spend in order_spend_by_org.items():
            if oid in proj_map:
                proj_map[oid]["repair_fen"] += spend["repair_fen"]
                proj_map[oid]["order_count"] += spend["order_count"]
            dname = org_to_dept.get(oid, "未挂接部门")
            if dname in dept_map:
                dept_map[dname]["repair_fen"] += spend["repair_fen"]
                dept_map[dname]["order_count"] += spend["order_count"]

        dept_distribution = sorted(dept_map.values(), key=lambda x: (-x["vehicle_count"], x["dept"]))
        project_distribution = sorted(proj_map.values(), key=lambda x: (-x["vehicle_count"], x["project_name"]))
        all_rems = sorted(
            reminders_by_kind["inspection"] + reminders_by_kind["insurance"] + reminders_by_kind["planned_scrap"],
            key=lambda x: x["days_left"],
        )

        year_avg_fen = int(round(lifetime_fen_sum / len(active_years_set))) if active_years_set else None
        month_avg_fen = int(round(lifetime_fen_sum / len(active_months_set))) if active_months_set else None

        return {
            "as_of": as_of_dt.isoformat(),
            "filters": {"dept": dept, "project": project, "start_date": start_date, "end_date": end_date, "q": q},
            "filter_options": {"departments": depts_list, "projects": projects_list},
            "kpis": {
                "total_vehicles": len(v_rows),
                "active_vehicles": lifecycle_dist["active"],
                "scrapped_vehicles": lifecycle_dist["scrapped"],
                "motor_vehicles": sum(1 for v in v_rows if v["is_motor"]),
                "nonmotor_vehicles": sum(1 for v in v_rows if not v["is_motor"]),
                "total_original_value_yuan": round(total_orig_val, 2),
                "total_residual_value_yuan": round(total_resid_val, 2),
                "lifetime_repair_fen": lifetime_fen_sum,
                "lifetime_repair_yuan": _fen_to_yuan(lifetime_fen_sum),
                "annual_repair_fen": annual_fen_sum,
                "annual_repair_yuan": _fen_to_yuan(annual_fen_sum),
                "range_repair_fen": range_repair_fen,
                "range_repair_yuan": _fen_to_yuan(range_repair_fen),
                "year_avg_repair_fen": year_avg_fen,
                "year_avg_repair_yuan": _fen_to_yuan(year_avg_fen),
                "month_avg_repair_fen": month_avg_fen,
                "month_avg_repair_yuan": _fen_to_yuan(month_avg_fen),
                "max_single_order_fen": max_single_order_fen if lifetime_fen_sum > 0 else None,
                "max_single_order_yuan": _fen_to_yuan(max_single_order_fen) if lifetime_fen_sum > 0 else None,
                "order_count": range_order_count,
                "pending_approvals": pending_approvals,
                "reminders_total": len(all_rems),
            },
            "dept_distribution": dept_distribution,
            "project_distribution": project_distribution,
            "monthly_trend": monthly_trend,
            "depreciation_distribution": dict(depr_dist),
            "lifecycle_distribution": {
                "active": lifecycle_dist["active"],
                "scrapped": lifecycle_dist["scrapped"],
                "inspection_due": lifecycle_dist["inspection_due"],
                "insurance_due": lifecycle_dist["insurance_due"],
                "planned_scrap_due": lifecycle_dist["planned_scrap_due"],
            },
            "reminders": {
                "inspection": reminders_by_kind["inspection"],
                "insurance": reminders_by_kind["insurance"],
                "planned_scrap": reminders_by_kind["planned_scrap"],
                "total": len(all_rems),
                "all": all_rems,
            },
            "detail_16col": detail_16col,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# 2. Repair Audit Factory (Orders List, Intake, Approve)
# ---------------------------------------------------------------------------

@app.get("/api/v2/orders")
def list_orders(
    vehicle_id: str | None = Query(None),
    org_id: str | None = Query(None, description="按报修当下组织快照过滤"),
    traffic_light: str | None = Query(None, pattern="^(green|yellow|red)$"),
    approval_status: str | None = Query(None, pattern="^(auto_approved|pending|approved|rejected)$"),
    start_date: str | None = Query(None),
    end_date: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        where = ["1=1"]
        params: list[Any] = []
        if vehicle_id:
            where.append("vehicle_id = ?")
            params.append(vehicle_id)
        if org_id:
            where.append("org_id_snapshot = ?")
            params.append(org_id)
        if traffic_light:
            where.append("traffic_light = ?")
            params.append(traffic_light)
        if approval_status:
            where.append("approval_status = ?")
            params.append(approval_status)
        if start_date:
            where.append("created_at >= ?")
            params.append(f"{start_date[:10]}T00:00:00")
        if end_date:
            where.append("created_at <= ?")
            params.append(f"{end_date[:10]}T23:59:59+99:99")

        where_sql = " AND ".join(where)
        total = conn.execute(f"SELECT COUNT(*) FROM repair_orders WHERE {where_sql}", params).fetchone()[0]
        light_counts = dict(conn.execute(f"SELECT traffic_light, COUNT(*) FROM repair_orders WHERE {where_sql} GROUP BY traffic_light", params).fetchall())
        appr_counts = dict(conn.execute(f"SELECT approval_status, COUNT(*) FROM repair_orders WHERE {where_sql} GROUP BY approval_status", params).fetchall())
        rows = conn.execute(
            f"SELECT * FROM repair_orders WHERE {where_sql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
            (*params, limit, offset),
        ).fetchall()
        return {
            "total": total,
            "counts_by_light": light_counts,
            "counts_by_approval": appr_counts,
            "orders": [_parse_order_row(conn, r) for r in rows],
        }
    finally:
        conn.close()


@app.post("/api/v2/orders/intake")
def intake_order(body: IntakeRequest) -> dict[str, Any]:
    try:
        agent = FleetAgent(_db_path(), allow_web_search=body.allow_web_search)
        return agent.audit_repair(body.raw_text, save=body.save)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"报修核价执行失败: {exc}") from exc


@app.post("/api/v2/orders/{order_id}/approve")
def approve_order(order_id: str, body: ApproveOrderRequest) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        row = conn.execute("SELECT * FROM repair_orders WHERE id = ?", (order_id,)).fetchone()
        if not row:
            raise HTTPException(404, f"未找到报修单 {order_id}")
        prev = row["approval_status"]
        ts = now_iso()
        trace = json.loads(row["agent_trace_json"] or "[]")
        trace.append({
            "round": len(trace) + 1,
            "tool": "__human_approval__",
            "args": {"decision": body.decision, "reviewer": body.reviewer, "note": body.note},
            "duration_ms": 0.0,
            "result_count": 1,
            "status": body.decision,
            "timestamp": ts,
        })
        with conn:
            conn.execute(
                "UPDATE repair_orders SET approval_status = ?, agent_trace_json = ? WHERE id = ?",
                (body.decision, json.dumps(trace, ensure_ascii=False), order_id),
            )
        updated = conn.execute("SELECT * FROM repair_orders WHERE id = ?", (order_id,)).fetchone()
        return {
            "ok": True,
            "order_id": order_id,
            "previous_status": prev,
            "approval_status": body.decision,
            "reviewed_at": ts,
            "order": _parse_order_row(conn, updated),
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# 3. Fleet Panorama (Division -> Dept -> Project -> Vehicle Tree + Reconciliation)
# ---------------------------------------------------------------------------

@app.get("/api/v2/panorama")
def get_panorama(
    dept: str | None = Query(None),
    project: str | None = Query(None),
    status: str | None = Query(None, pattern="^(active|scrapped)$"),
) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        rules = get_rules(conn)
        today = datetime.now(TZ_SHANGHAI).date()
        routing = rules.get("supplier_routing", {})

        # Latest traffic light per vehicle from real repair orders
        latest_light: dict[str, str] = {}
        order_cnt_by_v: dict[str, int] = {}
        for r in conn.execute(
            """
            SELECT vehicle_id, traffic_light, COUNT(*) OVER (PARTITION BY vehicle_id) AS cnt,
                   ROW_NUMBER() OVER (PARTITION BY vehicle_id ORDER BY created_at DESC) AS rn
            FROM repair_orders
            WHERE vehicle_id IS NOT NULL
            """
        ).fetchall():
            if r["rn"] == 1:
                latest_light[r["vehicle_id"]] = r["traffic_light"]
                order_cnt_by_v[r["vehicle_id"]] = r["cnt"]

        orgs = conn.execute("SELECT * FROM orgs ORDER BY division, dept, project_name").fetchall()
        org_by_id = {o["id"]: o for o in orgs}

        where = ["1=1"]
        params: list[Any] = []
        if dept:
            where.append("o.dept = ?")
            params.append(dept)
        if project:
            where.append("(o.id = ? OR o.project_name = ? OR v.raw_project = ?)")
            params.extend([project, project, project])
        if status:
            where.append("v.status = ?")
            params.append(status)

        vehicles = conn.execute(
            f"""
            SELECT v.*, o.division AS org_division, o.dept AS org_dept, o.project_name AS org_project
            FROM vehicles v
            LEFT JOIN orgs o ON v.org_id = o.id
            WHERE {' AND '.join(where)}
            ORDER BY v.id ASC
            """,
            params,
        ).fetchall()

        vehs_by_org: dict[str, list[dict[str, Any]]] = defaultdict(list)
        total_health = Counter()

        for v in vehicles:
            d_bucket, d_ratio = _depreciation_bucket(v, rules)
            planned, rems = compute_vehicle_reminders(v, rules, today_date=today)
            reasons: list[str] = []
            light = "green"

            if v["status"] == "scrapped":
                light = "red"
                reasons.append("已报废/停用")
            if any(rm["level"] == "red" for rm in rems):
                light = "red"
                reasons.extend(rm["message"] for rm in rems if rm["level"] == "red")
            if latest_light.get(v["id"]) == "red":
                light = "red"
                reasons.append("最近一次报修存在红灯预警")

            if light != "red":
                if d_bucket in ("已满折旧", "折旧临期"):
                    light = "yellow"
                    reasons.append(d_bucket)
                if any(rm["level"] == "yellow" for rm in rems):
                    light = "yellow"
                    reasons.extend(rm["message"] for rm in rems if rm["level"] == "yellow")
                if latest_light.get(v["id"]) == "yellow":
                    light = "yellow"
                    reasons.append("最近一次报修待人工复核")

            total_health[light] += 1
            oid = v["org_id"] or "org_unlinked"
            assigned_sup = routing.get(v["contract_category"], v["assigned_supplier"]) if (not v["is_motor"] or v["contract_category"] == "摩托车") else v["assigned_supplier"]
            vehs_by_org[oid].append({
                "vehicle_id": v["id"],
                "sticker_code": v["sticker_code"],
                "plate": v["plate"],
                "is_motor": bool(v["is_motor"]),
                "vehicle_type": v["vehicle_type"],
                "contract_category": v["contract_category"],
                "assigned_supplier": assigned_sup,
                "status": v["status"],
                "depreciation_status": d_bucket,
                "depreciation_ratio": d_ratio,
                "planned_scrap_date": planned,
                "model_3d_key": v["model_3d_key"],
                "health_light": light,
                "health_reasons": list(dict.fromkeys(reasons)),
                "order_count": order_cnt_by_v.get(v["id"], 0),
                "reminders_count": len(rems),
            })

        # Build Division -> Dept -> Project -> Vehicle tree
        div_map: dict[str, dict[str, Any]] = {}
        for o in orgs:
            if dept and o["dept"] != dept:
                continue
            if project and o["id"] != project and o["project_name"] != project:
                continue
            oid = o["id"]
            vlist = vehs_by_org.get(oid, [])
            if status and not vlist:
                continue
            div_name = o["division"] or "其他事业部"
            d_node = div_map.setdefault(div_name, {
                "division": div_name,
                "vehicle_count": 0,
                "health_counts": {"green": 0, "yellow": 0, "red": 0},
                "departments": {},
            })
            dept_node = d_node["departments"].setdefault(o["dept"], {
                "dept": o["dept"],
                "vehicle_count": 0,
                "health_counts": {"green": 0, "yellow": 0, "red": 0},
                "projects": [],
            })
            p_counts = Counter(x["health_light"] for x in vlist)
            proj_node = {
                "org_id": oid,
                "project_name": o["project_name"],
                "status": o["status"],
                "merged_into_id": o["merged_into_id"],
                "aliases": json.loads(o["aliases_json"] or "[]"),
                "vehicle_count": len(vlist),
                "health_counts": {"green": p_counts["green"], "yellow": p_counts["yellow"], "red": p_counts["red"]},
                "vehicles": vlist,
            }
            dept_node["projects"].append(proj_node)
            dept_node["vehicle_count"] += len(vlist)
            d_node["vehicle_count"] += len(vlist)
            for k in ("green", "yellow", "red"):
                dept_node["health_counts"][k] += p_counts[k]
                d_node["health_counts"][k] += p_counts[k]

        tree = []
        for d_node in div_map.values():
            tree.append({
                "division": d_node["division"],
                "vehicle_count": d_node["vehicle_count"],
                "health_counts": d_node["health_counts"],
                "departments": list(d_node["departments"].values()),
            })

        return {
            "as_of": today.isoformat(),
            "summary": {
                "total_orgs": len(orgs),
                "total_vehicles": len(vehicles),
                "health_counts": {"green": total_health["green"], "yellow": total_health["yellow"], "red": total_health["red"]},
            },
            "tree": tree,
            "reconciliation": _get_reconciliation(),
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# 4. Single-Vehicle 3D Full Lifecycle Page
# ---------------------------------------------------------------------------

@app.get("/api/v2/vehicles/{vehicle_id}/lifecycle")
def get_vehicle_lifecycle(vehicle_id: str) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
        if not v:
            raise HTTPException(404, f"未找到车辆 {vehicle_id}")
        rules = get_rules(conn)
        card = _format_vehicle_card(conn, v, rules)

        org_names = {r["id"]: f"{r['dept']}/{r['project_name']}" for r in conn.execute("SELECT id, dept, project_name FROM orgs").fetchall()}

        # Asset & transfer event timeline
        events_rows = conn.execute(
            "SELECT * FROM asset_events WHERE vehicle_id = ? ORDER BY created_at DESC, id DESC",
            (vehicle_id,),
        ).fetchall()
        asset_events = [
            {
                "id": e["id"],
                "event_type": e["event_type"],
                "from_org_id": e["from_org_id"],
                "from_org_name": org_names.get(e["from_org_id"], "") if e["from_org_id"] else "",
                "to_org_id": e["to_org_id"],
                "to_org_name": org_names.get(e["to_org_id"], "") if e["to_org_id"] else "",
                "payload": json.loads(e["payload_json"] or "{}"),
                "note": e["note"],
                "created_at": e["created_at"],
            }
            for e in events_rows
        ]

        # Full chronological real repair orders
        order_rows = conn.execute(
            "SELECT * FROM repair_orders WHERE vehicle_id = ? ORDER BY created_at DESC, id DESC",
            (vehicle_id,),
        ).fetchall()
        repair_timeline = [_parse_order_row(conn, r) for r in order_rows]

        # Aggregate real part wear by 3D/mechanical zone
        zone_map: dict[str, dict[str, Any]] = {}
        part_counter: Counter[str] = Counter()
        for ro in repair_timeline:
            if ro["approval_status"] == "rejected":
                continue
            for l in ro["lines"]:
                pname = l["raw_part_name"]
                if not pname:
                    continue
                zone = _classify_part_zone(pname)
                part_counter[pname] += 1
                z = zone_map.setdefault(zone, {
                    "zone": zone, "repair_count": 0, "total_qty": 0.0,
                    "total_spend_fen": 0, "last_repaired_at": ro["created_at"][:10], "parts": Counter(),
                })
                z["repair_count"] += 1
                z["total_qty"] = round(z["total_qty"] + float(l["quantity"] or 1), 2)
                z["total_spend_fen"] += int(l["declared_subtotal_fen"] or l["catalog_subtotal_fen"] or 0)
                if ro["created_at"][:10] > z["last_repaired_at"]:
                    z["last_repaired_at"] = ro["created_at"][:10]
                z["parts"][pname] += 1

        part_wear_by_zone = [
            {
                "zone": z["zone"],
                "repair_count": z["repair_count"],
                "total_qty": z["total_qty"],
                "total_spend_fen": z["total_spend_fen"],
                "total_spend_yuan": _fen_to_yuan(z["total_spend_fen"]),
                "last_repaired_at": z["last_repaired_at"],
                "top_parts": [{"part_name": k, "count": cnt} for k, cnt in z["parts"].most_common(5)],
            }
            for z in sorted(zone_map.values(), key=lambda x: (-x["repair_count"], -x["total_spend_fen"]))
        ]

        # Data-driven maintenance suggestions (zero fabricated claims)
        suggestions: list[dict[str, str]] = []
        if card["depreciation_status"] == "已满折旧":
            suggestions.append({
                "priority": "high",
                "type": "retirement_evaluation",
                "message": "该车已达满折旧周期，大额总成维修前建议对比单车残值与换新成本。",
            })
        elif card["depreciation_status"] == "折旧临期":
            suggestions.append({
                "priority": "medium",
                "type": "retirement_planning",
                "message": f"该车折旧进度已达 {(card['depreciation_ratio'] or 0) * 100:.1f}%，建议提前纳入年度更新计划。",
            })
        for rm in card["reminders"]:
            suggestions.append({
                "priority": "high" if rm["level"] == "red" else "medium",
                "type": f"reminder_{rm['kind']}",
                "message": rm["message"],
            })
        for pname, cnt in part_counter.most_common(3):
            if cnt >= 2:
                suggestions.append({
                    "priority": "medium",
                    "type": "frequent_wear_part",
                    "message": f"「{pname}」出现在 {cnt} 条报修明细中，请核对实际换件和质保凭证。",
                })
        if not suggestions:
            suggestions.append({
                "priority": "low",
                "type": "routine_check",
                "message": "当前无到期预警或高频复修记录，按常规保养周期巡检即可。",
            })

        exp_m = v["expected_life_months"]
        dep_m = v["depreciated_months"]
        remaining_m = max(0, exp_m - dep_m) if (exp_m is not None and dep_m is not None) else None

        return {
            "vehicle": card,
            "visual": vehicle_visual(conn, v, card["assigned_supplier"]),
            "observed_on": now_iso()[:10],
            "depreciation_progress": {
                "unit_original_value": v["unit_original_value"],
                "residual_value": v["residual_value"],
                "expected_life_months": exp_m,
                "depreciated_months": dep_m,
                "remaining_months": remaining_m,
                "ratio": card["depreciation_ratio"],
                "status": card["depreciation_status"],
                "start_date": v["start_date"],
                "purchase_date": v["purchase_date"],
                "planned_scrap_date": card["effective_planned_scrap_date"],
                "actual_scrap_date": v["actual_scrap_date"],
            },
            "asset_events": asset_events,
            "repair_timeline": repair_timeline,
            "part_wear_by_zone": part_wear_by_zone,
            "maintenance_suggestions": suggestions,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# 5. Conversational Asset/Rule Manager (Agent Chat + Draft Commit)
# ---------------------------------------------------------------------------

@app.post("/api/v2/agent/chat")
def agent_chat(body: AgentChatRequest) -> dict[str, Any]:
    db = _db_path()
    conn = init_db(db)
    before_ids = {r["draft_id"] for r in conn.execute("SELECT draft_id FROM change_drafts").fetchall()}
    conn.close()

    try:
        agent = FleetAgent(db, allow_web_search=body.allow_web_search)
        history = [{"role": m.role, "content": m.content} for m in body.history]
        result = agent.chat(body.message, history=history)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(500, f"智能体调用失败: {exc}") from exc

    # Surface any new preview drafts created during this turn for 1-click frontend confirmation cards
    conn = get_conn(db)
    try:
        new_drafts = []
        for r in conn.execute("SELECT * FROM change_drafts ORDER BY created_at DESC LIMIT 20").fetchall():
            if r["draft_id"] not in before_ids:
                new_drafts.append({
                    "draft_id": r["draft_id"],
                    "action": r["action"],
                    "status": r["status"],
                    "preview": json.loads(r["preview_json"]),
                    "created_at": r["created_at"],
                })
    finally:
        conn.close()

    return {
        "reply": result["reply"],
        "pending_drafts": new_drafts,
        "agent_trace": result["agent_trace"],
        "elapsed_ms": result["elapsed_ms"],
    }


@app.post("/api/v2/changes/preview")
def api_preview_change(body: PreviewChangeRequest) -> dict[str, Any]:
    db = _db_path()
    res = preview_asset_or_rule_change(body.action, body.params, db_path=db)
    if not res.get("ok"):
        raise HTTPException(422, res.get("error", "变更预览失败"))
    conn = get_conn(db)
    try:
        r = conn.execute("SELECT * FROM change_drafts WHERE draft_id = ?", (res["draft_id"],)).fetchone()
        if not r:
            raise HTTPException(500, "预览草稿生成失败")
        draft = {
            "draft_id": r["draft_id"],
            "action": r["action"],
            "status": r["status"],
            "preview": json.loads(r["preview_json"]),
            "created_at": r["created_at"],
        }
    finally:
        conn.close()
    return {"ok": True, "draft": draft}


@app.post("/api/v2/changes/{draft_id}/commit")
def api_commit_change(draft_id: str) -> dict[str, Any]:
    res = commit_change(draft_id, db_path=_db_path())
    if not res.get("ok"):
        err = res.get("error", "提交失败")
        status_code = 404 if "未找到" in err else 400
        raise HTTPException(status_code, err)
    return res


# ---------------------------------------------------------------------------
# 6. Catalog, External Suppliers, Rules, and Excel Import/Export
# ---------------------------------------------------------------------------

@app.get("/api/v2/catalog")
def list_catalog(
    q: str | None = Query(None, description="FTS5 + 模糊搜索配件名/规格/品牌"),
    source_type: str | None = Query(None, pattern="^(motor|nonmotor)$"),
    supplier: str | None = Query(None),
    vehicle_category: str | None = Query(None),
    quality_flag: str | None = Query(None, pattern="^(ok|ocr_price_anomaly|unit_missing)$"),
    in_scope: bool | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        where = ["1=1"]
        params: list[Any] = []
        if source_type:
            where.append("c.source_type = ?")
            params.append(source_type)
        if supplier:
            where.append("c.supplier = ?")
            params.append(supplier)
        if vehicle_category:
            where.append("c.vehicle_category = ?")
            params.append(vehicle_category)
        if quality_flag:
            where.append("c.quality_flag = ?")
            params.append(quality_flag)
        if in_scope is not None:
            where.append("c.in_scope = ?")
            params.append(1 if in_scope else 0)

        join_sql = ""
        if q and q.strip():
            tokens = [t.strip() for t in re.split(r"[\s,，/、]+", q.strip()) if t.strip()]
            fts_tokens = [t for t in tokens if len(t) >= 3]
            if fts_tokens and len(fts_tokens) == len(tokens):
                fts_q = " AND ".join('"' + t.replace('"', '""') + '"' for t in fts_tokens)
                join_sql = "JOIN catalog_items_fts f ON c.id = f.rowid"
                where.append("catalog_items_fts MATCH ?")
                params.append(fts_q)
            else:
                for t in tokens:
                    where.append("(c.part_name LIKE ? OR c.spec LIKE ? OR c.brand LIKE ? OR c.contract_no LIKE ?)")
                    pat = f"%{t}%"
                    params.extend([pat, pat, pat, pat])

        where_sql = " AND ".join(where)
        total = conn.execute(f"SELECT COUNT(*) FROM catalog_items c {join_sql} WHERE {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"""
            SELECT c.* FROM catalog_items c {join_sql}
            WHERE {where_sql}
            ORDER BY c.source_type, c.supplier, c.vehicle_category, c.id
            LIMIT ? OFFSET ?
            """,
            (*params, limit, offset),
        ).fetchall()

        suppliers = [r[0] for r in conn.execute("SELECT DISTINCT supplier FROM catalog_items ORDER BY supplier").fetchall()]
        categories = [r[0] for r in conn.execute("SELECT DISTINCT vehicle_category FROM catalog_items ORDER BY vehicle_category").fetchall()]
        quality_counts = dict(conn.execute("SELECT quality_flag, COUNT(*) FROM catalog_items GROUP BY quality_flag").fetchall())

        items = [_serialize_catalog_row(r) for r in rows]
        return {
            "total": total,
            "suppliers": suppliers,
            "categories": categories,
            "quality_counts": quality_counts,
            "items": items,
        }
    finally:
        conn.close()


# --- Catalog: graph feed, single-item trace, manual create / update --------------------------

MOTOR_CATALOG_SUPPLIER = "机动车招标目录"
_SMALL_CONSUMABLE_KW = ("螺丝", "垫片", "保险丝", "灯泡", "气门嘴")
_CATALOG_EDITABLE_FIELDS = ("supplier", "vehicle_category", "part_name", "spec", "brand", "unit", "unit_price_fen", "in_scope")


def _serialize_catalog_row(r: sqlite3.Row, ref_count: int | None = None) -> dict[str, Any]:
    raw_flags = r["raw_flags"] if "raw_flags" in r.keys() else ""
    out = {
        "id": r["id"],
        "source_type": r["source_type"],
        "supplier": r["supplier"],
        "contract_no": r["contract_no"],
        "source_row": r["source_row"],
        "page_no": r["page_no"],
        "vehicle_category": r["vehicle_category"],
        "part_name": r["part_name"],
        "spec": r["spec"],
        "brand": r["brand"],
        "unit": r["unit"],
        "unit_price_fen": r["unit_price_fen"],
        "unit_price_yuan": _fen_to_yuan(r["unit_price_fen"]),
        "quality_flag": r["quality_flag"],
        "in_scope": bool(r["in_scope"]),
        "ocr_conf": r["ocr_conf"],
        "updated_at": r["updated_at"],
        "manual_edited": "manual" in (raw_flags or ""),
    }
    if ref_count is not None:
        out["ref_count"] = ref_count
    return out


def _yuan_input_to_fen(val: float | None) -> int | None:
    if val is None:
        return None
    return int((Decimal(str(val)) * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _derive_catalog_quality_flag(
    source_type: str,
    category: str,
    part_name: str,
    spec: str,
    unit: str,
    price_fen: int | None,
    *,
    price_verified: bool = False,
) -> str:
    """与 ETL 判定口径一致：缺价/明显识别错位 → ocr_price_anomaly；缺单位 → unit_missing；否则 ok。

    `price_verified=True` 表示管理员已人工核对价格，跳过“价格偏高”类启发式判定（缺价仍视为异常）。
    """
    if price_fen is None or price_fen <= 0:
        return "ocr_price_anomaly"
    if not price_verified:
        yuan = price_fen / 100
        if source_type == "nonmotor":
            if part_name == "气门嘴" and (_BATTERY_SPEC_RE.search(spec or "") or yuan >= 100):
                return "ocr_price_anomaly"
            if category in {"二轮车", "三轮车"} and "轮毂" in part_name and yuan >= 2000:
                return "ocr_price_anomaly"
            if any(k in part_name for k in _SMALL_CONSUMABLE_KW) and yuan >= 300:
                return "ocr_price_anomaly"
        elif "机油滤芯" in part_name and ("18L" in (spec or "").upper() or unit == "桶" or yuan >= 300):
            return "ocr_price_anomaly"
    if not (unit or "").strip():
        return "unit_missing"
    return "ok"


def _catalog_suppliers(conn: sqlite3.Connection, source_type: str) -> list[str]:
    return [
        r[0]
        for r in conn.execute(
            "SELECT DISTINCT supplier FROM catalog_items WHERE source_type = ? ORDER BY supplier", (source_type,)
        ).fetchall()
    ]


def _dominant_contract_no(conn: sqlite3.Connection, source_type: str, supplier: str) -> str:
    row = conn.execute(
        """
        SELECT contract_no, COUNT(*) AS n FROM catalog_items
        WHERE source_type = ? AND supplier = ?
        GROUP BY contract_no ORDER BY n DESC LIMIT 1
        """,
        (source_type, supplier),
    ).fetchone()
    if row and row["contract_no"]:
        return row["contract_no"]
    return "MOTOR-TENDER-8.10" if source_type == "motor" else "MANUAL"


def _infer_in_scope(conn: sqlite3.Connection, source_type: str, category: str, supplier: str) -> int:
    """主责分工：机动车目录恒为 1；非机动车优先按 supplier_routing 规则，其次沿用同类目同供应商的既有口径。"""
    if source_type == "motor":
        return 1
    routing = get_rules(conn).get("supplier_routing", {}) or {}
    if category in routing:
        return 1 if routing[category] == supplier else 0
    row = conn.execute(
        "SELECT AVG(in_scope) AS r FROM catalog_items WHERE source_type = ? AND vehicle_category = ? AND supplier = ?",
        (source_type, category, supplier),
    ).fetchone()
    if row and row["r"] is not None:
        return 1 if row["r"] >= 0.5 else 0
    return 1


def _catalog_audit_row(r: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": r["id"],
        "item_id": r["item_id"],
        "action": r["action"],
        "before": json.loads(r["before_json"]) if r["before_json"] else None,
        "after": json.loads(r["after_json"]),
        "note": r["note"],
        "created_at": r["created_at"],
    }


@app.get("/api/v2/catalog/graph")
def catalog_graph() -> dict[str, Any]:
    """全量 1,950 条价目（真实行）+ 核价引用次数 + 非机动车主责分工，供「零件与报价全景图」构建双翼树。"""
    conn = init_db(_db_path())
    try:
        ref_counts = dict(
            conn.execute(
                "SELECT catalog_item_id, COUNT(*) FROM repair_order_lines WHERE catalog_item_id IS NOT NULL GROUP BY catalog_item_id"
            ).fetchall()
        )
        rows = conn.execute(
            "SELECT * FROM catalog_items ORDER BY source_type, vehicle_category, supplier, part_name, id"
        ).fetchall()
        quality_counts = dict(conn.execute("SELECT quality_flag, COUNT(*) FROM catalog_items GROUP BY quality_flag").fetchall())
        rules = get_rules(conn)
        return {
            "total": len(rows),
            "quality_counts": quality_counts,
            "supplier_routing": rules.get("supplier_routing", {}) or {},
            "motor_supplier": MOTOR_CATALOG_SUPPLIER,
            "items": [_serialize_catalog_row(r, int(ref_counts.get(r["id"], 0))) for r in rows],
        }
    finally:
        conn.close()


@app.get("/api/v2/catalog/{item_id}")
def get_catalog_item(item_id: int) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        r = conn.execute("SELECT * FROM catalog_items WHERE id = ?", (item_id,)).fetchone()
        if not r:
            raise HTTPException(404, f"未找到合同零件 #{item_id}")
        refs = conn.execute(
            """
            SELECT l.order_id, l.raw_part_name, l.raw_spec, l.quantity, l.declared_unit_fen, l.catalog_unit_fen,
                   l.overprice_fen, o.vehicle_id, o.created_at, o.traffic_light
            FROM repair_order_lines l
            JOIN repair_orders o ON o.id = l.order_id
            WHERE l.catalog_item_id = ?
            ORDER BY o.created_at DESC
            LIMIT 20
            """,
            (item_id,),
        ).fetchall()
        ref_total = conn.execute(
            "SELECT COUNT(*) FROM repair_order_lines WHERE catalog_item_id = ?", (item_id,)
        ).fetchone()[0]
        logs = conn.execute(
            "SELECT * FROM catalog_audit_logs WHERE item_id = ? ORDER BY id DESC LIMIT 20", (item_id,)
        ).fetchall()
        return {
            "item": _serialize_catalog_row(r, int(ref_total)),
            "references": [
                {
                    "order_id": x["order_id"],
                    "vehicle_id": x["vehicle_id"],
                    "created_at": x["created_at"],
                    "traffic_light": x["traffic_light"],
                    "raw_part_name": x["raw_part_name"],
                    "raw_spec": x["raw_spec"],
                    "quantity": x["quantity"],
                    "declared_unit_fen": x["declared_unit_fen"],
                    "catalog_unit_fen": x["catalog_unit_fen"],
                    "overprice_fen": x["overprice_fen"],
                }
                for x in refs
            ],
            "audit_logs": [_catalog_audit_row(x) for x in logs],
        }
    finally:
        conn.close()


def _catalog_snapshot(r: sqlite3.Row) -> dict[str, Any]:
    return {
        k: (bool(r[k]) if k == "in_scope" else r[k])
        for k in ("supplier", "contract_no", "page_no", "vehicle_category", "part_name", "spec", "brand", "unit", "unit_price_fen", "quality_flag", "in_scope")
    }


def _append_manual_flag(raw_flags: str | None) -> str:
    parts = [p for p in re.split(r"[\s,;|]+", raw_flags or "") if p]
    if "manual" not in parts:
        parts.append("manual")
    return ",".join(parts)


@app.post("/api/v2/catalog")
def create_catalog_item(body: CatalogItemCreate) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        part_name = body.part_name.strip()
        category = body.vehicle_category.strip()
        if not part_name or not category:
            raise HTTPException(422, "零件名称与车型大类不能为空")
        if body.source_type == "motor":
            supplier = MOTOR_CATALOG_SUPPLIER
        else:
            supplier = body.supplier.strip()
            allowed = _catalog_suppliers(conn, "nonmotor")
            if supplier not in allowed:
                raise HTTPException(422, f"非机动车签约方须为现有合同供应商之一：{'、'.join(allowed) or '（无）'}")
        spec, brand, unit = body.spec.strip(), body.brand.strip(), body.unit.strip()
        price_fen = _yuan_input_to_fen(body.unit_price_yuan)
        dup = conn.execute(
            """
            SELECT id FROM catalog_items
            WHERE source_type = ? AND supplier = ? AND vehicle_category = ? AND part_name = ? AND spec = ?
            LIMIT 1
            """,
            (body.source_type, supplier, category, part_name, spec),
        ).fetchone()
        if dup:
            raise HTTPException(409, f"该目录下已存在同名同规格零件（#{dup['id']}），请直接修改原条目")

        qflag = _derive_catalog_quality_flag(
            body.source_type, category, part_name, spec, unit, price_fen, price_verified=body.price_verified
        )
        in_scope = (1 if body.in_scope else 0) if body.in_scope is not None else _infer_in_scope(conn, body.source_type, category, supplier)
        contract_no = _dominant_contract_no(conn, body.source_type, supplier)
        ts = now_iso()
        with conn:
            cur = conn.execute(
                """
                INSERT INTO catalog_items(
                    source_type, supplier, contract_no, source_row, page_no,
                    vehicle_category, part_name, spec, brand, unit,
                    unit_price_fen, quality_flag, in_scope, ocr_conf, raw_flags, updated_at
                ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
                """,
                (body.source_type, supplier, contract_no, category, part_name, spec, brand, unit,
                 price_fen, qflag, in_scope, "manual,manual_create", ts),
            )
            new_id = int(cur.lastrowid)
            row = conn.execute("SELECT * FROM catalog_items WHERE id = ?", (new_id,)).fetchone()
            conn.execute(
                "INSERT INTO catalog_audit_logs(item_id, action, before_json, after_json, note, created_at) VALUES (?, 'create', NULL, ?, ?, ?)",
                (new_id, json.dumps(_catalog_snapshot(row), ensure_ascii=False), body.note or "人工新增零件", ts),
            )
        # FTS 索引由 catalog_items_ai 触发器同步写入；trigram 分词需 ≥3 字，满足时用 MATCH 回读确认可检索
        fts_ok: bool | None = None
        if len(part_name) >= 3:
            fts_q = '"' + part_name.replace('"', '""') + '"'
            fts_ok = conn.execute(
                "SELECT COUNT(*) FROM catalog_items_fts WHERE catalog_items_fts MATCH ? AND rowid = ?", (fts_q, new_id)
            ).fetchone()[0] > 0
        return {"ok": True, "item": _serialize_catalog_row(row, 0), "fts_indexed": fts_ok}
    finally:
        conn.close()


@app.put("/api/v2/catalog/{item_id}")
def update_catalog_item(item_id: int, body: CatalogItemUpdate) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        r = conn.execute("SELECT * FROM catalog_items WHERE id = ?", (item_id,)).fetchone()
        if not r:
            raise HTTPException(404, f"未找到合同零件 #{item_id}")
        fields_set = getattr(body, "model_fields_set", None) or getattr(body, "__fields_set__", set())

        new: dict[str, Any] = {k: r[k] for k in _CATALOG_EDITABLE_FIELDS}
        new["contract_no"] = r["contract_no"]
        new["page_no"] = r["page_no"]
        new["source_row"] = r["source_row"]

        for k in ("vehicle_category", "part_name", "spec", "brand", "unit"):
            v = getattr(body, k)
            if v is not None:
                new[k] = v.strip()
        if not new["part_name"] or not new["vehicle_category"]:
            raise HTTPException(422, "零件名称与车型大类不能为空")
        if "unit_price_yuan" in fields_set:
            new["unit_price_fen"] = _yuan_input_to_fen(body.unit_price_yuan)

        supplier_changed = False
        if body.supplier is not None and body.supplier.strip() and body.supplier.strip() != r["supplier"]:
            if r["source_type"] == "motor":
                raise HTTPException(422, "机动车招标目录条目的签约方固定，不可改为其他供应商")
            sup = body.supplier.strip()
            allowed = _catalog_suppliers(conn, "nonmotor")
            if sup not in allowed:
                raise HTTPException(422, f"非机动车签约方须为现有合同供应商之一：{'、'.join(allowed)}")
            new["supplier"] = sup
            # 合同号随签约方切换；原页码/行号属于旧合同，置空以免误导与 ETL 主键冲突（原出处保留在变更记录中）
            new["contract_no"] = _dominant_contract_no(conn, "nonmotor", sup)
            new["page_no"] = None
            new["source_row"] = None
            supplier_changed = True

        if body.in_scope is not None:
            new["in_scope"] = 1 if body.in_scope else 0
        elif supplier_changed or new["vehicle_category"] != r["vehicle_category"]:
            new["in_scope"] = _infer_in_scope(conn, r["source_type"], new["vehicle_category"], new["supplier"])

        qflag = _derive_catalog_quality_flag(
            r["source_type"], new["vehicle_category"], new["part_name"], new["spec"], new["unit"],
            new["unit_price_fen"], price_verified=body.price_verified,
        )

        changed = [k for k in _CATALOG_EDITABLE_FIELDS if new[k] != r[k]]
        if qflag != r["quality_flag"]:
            changed.append("quality_flag")
        if not changed:
            return {"ok": True, "changed": [], "item": _serialize_catalog_row(r), "before": _catalog_snapshot(r)}

        ts = now_iso()
        before = _catalog_snapshot(r)
        with conn:
            # UPDATE 触发 catalog_items_au，FTS5 外部内容索引同步删旧写新
            conn.execute(
                """
                UPDATE catalog_items SET
                    supplier = ?, contract_no = ?, page_no = ?, source_row = ?, vehicle_category = ?,
                    part_name = ?, spec = ?, brand = ?, unit = ?, unit_price_fen = ?,
                    quality_flag = ?, in_scope = ?, raw_flags = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    new["supplier"], new["contract_no"], new["page_no"], new["source_row"], new["vehicle_category"],
                    new["part_name"], new["spec"], new["brand"], new["unit"], new["unit_price_fen"],
                    qflag, new["in_scope"], _append_manual_flag(r["raw_flags"]), ts, item_id,
                ),
            )
            row = conn.execute("SELECT * FROM catalog_items WHERE id = ?", (item_id,)).fetchone()
            conn.execute(
                "INSERT INTO catalog_audit_logs(item_id, action, before_json, after_json, note, created_at) VALUES (?, 'update', ?, ?, ?, ?)",
                (
                    item_id,
                    json.dumps(before, ensure_ascii=False),
                    json.dumps(_catalog_snapshot(row), ensure_ascii=False),
                    body.note or "人工修订价目",
                    ts,
                ),
            )
        ref_total = conn.execute("SELECT COUNT(*) FROM repair_order_lines WHERE catalog_item_id = ?", (item_id,)).fetchone()[0]
        return {"ok": True, "changed": changed, "before": before, "item": _serialize_catalog_row(row, int(ref_total))}
    finally:
        conn.close()


@app.get("/api/v2/suppliers/external")
def list_external_suppliers(
    q: str | None = Query(None),
    vehicle_type: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
) -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        where = ["1=1"]
        params: list[Any] = []
        if q and q.strip():
            pat = f"%{q.strip()}%"
            where.append("(part_name LIKE ? OR spec LIKE ? OR supplier_name LIKE ?)")
            params.extend([pat, pat, pat])
        if vehicle_type:
            where.append("vehicle_type LIKE ?")
            params.append(f"%{vehicle_type}%")
        where_sql = " AND ".join(where)
        total = conn.execute(f"SELECT COUNT(*) FROM external_suppliers WHERE {where_sql}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM external_suppliers WHERE {where_sql} ORDER BY fetched_at DESC, id DESC LIMIT ?",
            (*params, limit),
        ).fetchall()
        return {
            "total": total,
            "items": [
                {
                    "id": r["id"],
                    "part_name": r["part_name"],
                    "spec": r["spec"],
                    "vehicle_type": r["vehicle_type"],
                    "supplier_name": r["supplier_name"],
                    "price_fen": r["price_fen"],
                    "price_yuan": _fen_to_yuan(r["price_fen"]),
                    "source_url": r["source_url"],
                    "snippet": r["snippet"],
                    "fetched_at": r["fetched_at"],
                }
                for r in rows
            ],
        }
    finally:
        conn.close()


@app.get("/api/v2/rules")
def api_get_rules() -> dict[str, Any]:
    conn = init_db(_db_path())
    try:
        rows = conn.execute("SELECT key, value_json, description, updated_at FROM app_rules ORDER BY key").fetchall()
        logs = conn.execute("SELECT * FROM rule_audit_logs ORDER BY id DESC LIMIT 50").fetchall()
        rules_list = [
            {
                "key": r["key"],
                "value": json.loads(r["value_json"]),
                "description": r["description"],
                "updated_at": r["updated_at"],
            }
            for r in rows
        ]
        return {
            "rules": rules_list,
            "rules_map": {r["key"]: r["value"] for r in rules_list},
            "audit_logs": [
                {
                    "id": l["id"],
                    "rule_key": l["rule_key"],
                    "old_value": json.loads(l["old_value_json"]) if l["old_value_json"] is not None else None,
                    "new_value": json.loads(l["new_value_json"]),
                    "note": l["note"],
                    "created_at": l["created_at"],
                }
                for l in logs
            ],
        }
    finally:
        conn.close()


@app.put("/api/v2/rules")
def api_put_rules(body: RulesUpdateRequest) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    if body.updates:
        items.extend({"key": u.key, "value": u.value} for u in body.updates)
    elif body.key is not None:
        items.append({"key": body.key, "value": body.value})
    else:
        raise HTTPException(422, "请提供 key+value 或 updates 列表")

    db = _db_path()
    applied = []
    for item in items:
        prev = preview_asset_or_rule_change(
            "update_rule",
            {"key": item["key"], "value": item["value"], "note": body.note},
            db_path=db,
        )
        if not prev.get("ok"):
            raise HTTPException(422, prev.get("error", "规则校验失败"))
        committed = commit_change(prev["draft_id"], db_path=db)
        if not committed.get("ok"):
            raise HTTPException(400, committed.get("error", "规则保存失败"))
        applied.append({"key": item["key"], "before": prev["before"]["value"], "after": prev["after"]["value"]})

    return {"ok": True, "applied": applied, **api_get_rules()}


@app.get("/api/v2/excel/export")
def api_excel_export(
    format: str = Query("standard_16col", pattern="^(standard_16col|full)$", description="standard_16col 或 full"),
    dept: str | None = Query(None),
    project: str | None = Query(None),
    as_of: str | None = Query(None),
) -> Response:
    db = _db_path()
    with tempfile.TemporaryDirectory(prefix="fleet_v2_exp_") as tmpdir:
        today_str = datetime.now(TZ_SHANGHAI).strftime("%Y%m%d")
        if format == "standard_16col":
            filename = f"车辆详细信息16列标准表_{today_str}.xlsx"
            out_path = Path(tmpdir) / filename
            meta = export_standard_16col_workbook(out_path, db_path=db, dept=dept, project=project, as_of=as_of)
        else:
            filename = f"车队全量数据台账_{today_str}.xlsx"
            out_path = Path(tmpdir) / filename
            meta = export_fleet_workbook(out_path, db_path=db)
        content = out_path.read_bytes()

    encoded = quote(filename)
    return Response(
        content=content,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f"attachment; filename=\"fleet_export.xlsx\"; filename*=UTF-8''{encoded}",
            "X-Export-Format": format,
            "X-Export-Vehicles": str(meta.get("vehicles_exported", 0)),
        },
    )


@app.post("/api/v2/excel/import")
async def api_excel_import(
    file: UploadFile = File(..., description="上传 .xlsx 文件"),
    format: str = Query("auto", pattern="^(auto|standard_16col|full)$"),
    dry_run: bool = Query(True, description="默认 true 仅预览差异；传 false 正式事务入库"),
    note: str = Query("API Excel 导入", description="审计日志备注"),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(422, "上传文件为空")

    db = _db_path()
    with tempfile.TemporaryDirectory(prefix="fleet_v2_imp_") as tmpdir:
        in_path = Path(tmpdir) / (file.filename or "upload.xlsx")
        in_path.write_bytes(raw_bytes)

        detected = format
        if detected == "auto":
            try:
                wb = openpyxl.load_workbook(in_path, read_only=True, data_only=True)
                sheets = set(wb.sheetnames)
                wb.close()
            except Exception as exc:
                raise HTTPException(422, f"无法解析 Excel 文件: {exc}") from exc
            if "车辆编号资产主表" in sheets or "合同价目清单" in sheets or "组织架构" in sheets:
                detected = "full"
            else:
                detected = "standard_16col"

        try:
            if detected == "standard_16col":
                if dry_run:
                    res = preview_standard_16col_import(in_path, db_path=db)
                    return {"format": detected, "dry_run": True, "summary": res["summary"], "warnings": res["warnings"]}
                res = import_standard_16col_workbook(in_path, db_path=db, note=note)
                return {"format": detected, "dry_run": False, **res}
            else:
                if dry_run:
                    res = preview_excel_import(in_path, db_path=db)
                    return {"format": detected, "dry_run": True, "summary": res["summary"], "warnings": res["warnings"]}
                res = import_fleet_workbook(in_path, db_path=db, note=note)
                return {"format": detected, "dry_run": False, **res}
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc


# ---------------------------------------------------------------------------
# 7. Dual-DB Environment Switch & Demo Sandbox Reset
# ---------------------------------------------------------------------------


@app.get("/api/v2/env")
def api_get_env() -> dict[str, Any]:
    return get_env_status()


@app.post("/api/v2/env/switch")
def api_switch_env(body: SwitchEnvRequest) -> dict[str, Any]:
    try:
        return {"ok": True, **set_active_mode(body.mode)}
    except Exception as exc:
        raise HTTPException(500, f"切换数据库模式失败: {exc}") from exc


@app.post("/api/v2/env/demo/reset")
def api_reset_demo_env() -> dict[str, Any]:
    try:
        summary = reset_demo_db()
        return {"ok": True, "seed_summary": summary, **get_env_status()}
    except Exception as exc:
        raise HTTPException(500, f"重置演示库失败: {exc}") from exc
