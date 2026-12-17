"""Six atomic tools + deterministic pricing/lifecycle verification engine for fleet_v2."""

from __future__ import annotations

import json
import os
import re
import sqlite3
import urllib.error
import urllib.request
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

from . import DEFAULT_DB_PATH
from .db import TZ_SHANGHAI, get_conn, get_rules, init_db, now_iso, upsert_rule
from .etl_init import MODEL_3D_MAP, _org_id, _parse_sticker, add_months_iso

_PROVINCE = "京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼"
_PLATE_RE = re.compile(rf"([{_PROVINCE}][\s·\-]?[A-Z][\s·\-]?[A-Z0-9]{{4,6}})", re.IGNORECASE)
_COLOR_STICKER_RE = re.compile(r"(深蓝|浅蓝|黄|粉|绿|红|蓝|橙|紫|灰|白|黑|乐余|L)\s*0*(\d{1,5})", re.IGNORECASE)
_BARE_NUM_RE = re.compile(r"(?<![A-Z0-9./-])0*(\d{1,5})(?:\s*号)?", re.IGNORECASE)
_SPEC_TOKEN_RE = re.compile(
    r"\d+(?:\.\d+)?(?:\s*[/Rr-]\s*\d+(?:\.\d+)?)+(?:LT)?"
    r"|\d+\s*V\s*\d+\s*A"
    r"|\b\d{2,4}(?:型|V|W|A|AH)\b"
    r"|(?<![A-Za-z0-9])\d{3,4}(?=\s*型)",
    re.IGNORECASE,
)
_PRICE_IN_SNIPPET_RE = re.compile(r"(?:[¥￥]\s*|价格[：:\s]*)(\d{1,5}(?:\.\d{1,2})?)|(\d{1,5}(?:\.\d{1,2})?)\s*元")

_VEHICLE_TYPE_HINTS: list[tuple[tuple[str, ...], str]] = [
    (("四轮八桶", "八桶车", "八桶"), "八桶车"),
    (("二轮车", "两轮车", "二轮", "两轮", "电瓶车"), "二轮车"),
    (("三轮车", "三轮", "保洁车", "拉桶车"), "三轮车"),
    (("巡逻车", "巡逻"), "巡逻车"),
    (("扫地车", "扫路车", "扫地机", "扫地"), "扫地车"),
    (("摩托车", "摩托"), "摩托车"),
    (("清洗车", "高压清洗"), "其他车辆"),
    (("洒水车",), "其他车辆"),
]


def _clean(val: Any) -> str:
    return str(val or "").strip()


def _compact(val: Any) -> str:
    return "".join(str(val or "").split()).replace("（", "(").replace("）", ")").upper()


def _yuan_to_fen(val: Any) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    s = str(val).strip().replace("¥", "").replace("￥", "").replace("元", "").replace(",", "")
    if not s:
        return None
    try:
        dec = Decimal(s)
    except Exception:
        return None
    if not dec.is_finite() or dec < 0:
        return None
    return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def _fen_to_yuan(fen: int | None) -> float | None:
    return round(fen / 100.0, 2) if fen is not None else None


def _extract_type_hint(text: str) -> str | None:
    for keywords, cat in _VEHICLE_TYPE_HINTS:
        if any(k in text for k in keywords):
            return cat
    return None


def _resolve_org(conn: sqlite3.Connection, ref: str | None) -> sqlite3.Row | None:
    """Resolve an org by ID, exact project_name, alias, or substring match."""
    q = _clean(ref)
    if not q:
        return None
    # 1. Exact ID
    row = conn.execute("SELECT * FROM orgs WHERE id = ?", (q,)).fetchone()
    if row:
        return row
    all_orgs = conn.execute("SELECT * FROM orgs").fetchall()
    q_norm = re.sub(r"[\s/、,，]+", "", q)
    q_stripped = re.sub(r"(?:项目|板块)$", "", q_norm)

    # 2. Exact project_name or alias
    for o in all_orgs:
        pname = o["project_name"]
        aliases = json.loads(o["aliases_json"] or "[]")
        candidates = [pname, *aliases]
        for c in candidates:
            cn = re.sub(r"[\s/、,，]+", "", c)
            if q == c or q_norm == cn or (q_stripped and q_stripped == re.sub(r"(?:项目|板块)$", "", cn)):
                return o

    # 3. Substring match (prefer active orgs and longer name match)
    hits: list[tuple[int, int, sqlite3.Row]] = []
    for o in all_orgs:
        if o["id"] == "org_unlinked":
            continue
        pname = o["project_name"]
        aliases = json.loads(o["aliases_json"] or "[]")
        for c in [pname, *aliases, o["dept"]]:
            cn = re.sub(r"[\s/、,，]+", "", c)
            if not cn:
                continue
            if (len(q_stripped) >= 2 and q_stripped in cn) or (len(cn) >= 2 and cn in q_norm):
                active_bonus = 1 if o["status"] == "active" else 0
                hits.append((active_bonus, len(cn), o))
                break
    if hits:
        hits.sort(key=lambda x: (x[0], x[1]), reverse=True)
        return hits[0][2]
    return None


def _active_org_chain(conn: sqlite3.Connection, org_row: sqlite3.Row | None) -> sqlite3.Row | None:
    """Follow merged_into_id if an org was merged, returning the current active org."""
    cur = org_row
    seen: set[str] = set()
    while cur and cur["status"] == "merged" and cur["merged_into_id"] and cur["id"] not in seen:
        seen.add(cur["id"])
        nxt = conn.execute("SELECT * FROM orgs WHERE id = ?", (cur["merged_into_id"],)).fetchone()
        if not nxt:
            break
        cur = nxt
    return cur


def _parse_iso_date(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, datetime):
        return val.date().isoformat()
    if isinstance(val, date):
        return val.isoformat()
    s = str(val).strip()
    if not s or s in {"/", "-", "待补充", "未知", "无"}:
        return None
    s = s.replace("/", "-").split("T")[0].split(" ")[0]
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", s)
    if m:
        s = f"{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    date.fromisoformat(s)
    return s


def _parse_optional_bool_int(val: Any) -> int | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return 1 if val else 0
    if isinstance(val, (int, float)) and val in (0, 1):
        return int(val)
    s = str(val).strip().lower()
    if not s or s in {"/", "-", "待补充", "未知", "无"}:
        return None
    if s in {"1", "true", "yes", "y", "是", "有"}:
        return 1
    if s in {"0", "false", "no", "n", "否", "无理赔"}:
        return 0
    raise ValueError(f"无法识别的布尔值: {val!r}（仅支持 是/否/true/false/空）")


def compute_vehicle_reminders(
    vehicle: sqlite3.Row | dict[str, Any],
    rules: dict[str, Any],
    today_date: date | None = None,
) -> tuple[str | None, list[dict[str, Any]]]:
    """Compute effective planned_scrap_date and due reminders using app_rules thresholds.

    Routine reminders stop once a vehicle is actually scrapped (`status == 'scrapped'` or `actual_scrap_date` set).
    """
    today = today_date or datetime.now(TZ_SHANGHAI).date()
    planned = vehicle["planned_scrap_date"] or add_months_iso(vehicle["start_date"], vehicle["expected_life_months"])
    if vehicle["status"] == "scrapped" or vehicle["actual_scrap_date"]:
        return planned, []

    reminders: list[dict[str, Any]] = []
    insp_days = int(rules.get("inspection_remind_days", 60))
    ins_days = int(rules.get("insurance_remind_days", 60))
    scrap_days = int(rules.get("scrap_remind_days", 90))

    def _check(kind: str, code: str, label: str, due_str: str | None, threshold: int, overdue_red: bool) -> None:
        if not due_str:
            return
        try:
            due = date.fromisoformat(str(due_str)[:10])
        except ValueError:
            return
        days_left = (due - today).days
        if days_left <= threshold:
            level = "red" if (overdue_red and days_left < 0) else "yellow"
            if days_left < 0:
                msg = f"{label}已逾期 {-days_left} 天（到期日 {due.isoformat()}）"
            elif days_left == 0:
                msg = f"{label}今日到期（{due.isoformat()}）"
            else:
                msg = f"{label}将在 {days_left} 天后到期（{due.isoformat()}，提前 {threshold} 天提醒）"
            reminders.append({
                "kind": kind,
                "code": code,
                "due_date": due.isoformat(),
                "days_left": days_left,
                "threshold_days": threshold,
                "level": level,
                "message": msg,
            })

    _check("inspection", "INSPECTION_DUE", "年检", vehicle["inspection_due_date"], insp_days, overdue_red=True)
    _check("insurance", "INSURANCE_DUE", "保险", vehicle["insurance_due_date"], ins_days, overdue_red=True)
    _check("planned_scrap", "PLANNED_SCRAP_DUE", "计划报废", planned, scrap_days, overdue_red=False)
    return planned, reminders


def _vehicle_lifecycle_summary(
    conn: sqlite3.Connection,
    vehicle: sqlite3.Row,
    rules: dict[str, Any],
    *,
    as_of: str | None = None,
) -> dict[str, Any]:
    """Compute depreciation status, 60-day repair history, 12-month spend, and lifecycle warnings."""
    now_dt = datetime.fromisoformat(as_of) if as_of else datetime.now(TZ_SHANGHAI)
    repeat_days = int(rules.get("repeat_part_days", 60))
    cutoff_repeat = (now_dt - timedelta(days=repeat_days)).isoformat(timespec="seconds")
    cutoff_12m = (now_dt - timedelta(days=365)).isoformat(timespec="seconds")

    recent_orders = conn.execute(
        """
        SELECT r.id, r.created_at, r.org_name_snapshot, r.symptom,
               r.declared_total_fen, r.computed_total_fen, r.catalog_total_fen,
               r.traffic_light, r.approval_status
        FROM repair_orders r
        WHERE r.vehicle_id = ? AND r.created_at >= ?
        ORDER BY r.created_at DESC
        LIMIT 20
        """,
        (vehicle["id"], cutoff_repeat),
    ).fetchall()

    recent_repairs = []
    recent_parts: list[dict[str, Any]] = []
    for ro in recent_orders:
        lines = conn.execute(
            """
            SELECT raw_part_name, catalog_item_id, quantity, declared_subtotal_fen, catalog_subtotal_fen, match_source
            FROM repair_order_lines WHERE order_id = ?
            """,
            (ro["id"],),
        ).fetchall()
        line_list = [dict(l) for l in lines]
        for l in line_list:
            recent_parts.append({
                "order_id": ro["id"],
                "date": ro["created_at"][:10],
                "raw_part_name": l["raw_part_name"],
                "catalog_item_id": l["catalog_item_id"],
            })
        recent_repairs.append({
            "order_id": ro["id"],
            "date": ro["created_at"][:10],
            "org_snapshot": ro["org_name_snapshot"],
            "symptom": ro["symptom"],
            "total_yuan": _fen_to_yuan(ro["computed_total_fen"] or ro["declared_total_fen"] or ro["catalog_total_fen"]),
            "traffic_light": ro["traffic_light"],
            "parts": [l["raw_part_name"] for l in line_list],
        })

    row_12m = conn.execute(
        """
        SELECT COALESCE(SUM(COALESCE(computed_total_fen, declared_total_fen, catalog_total_fen, 0)), 0) AS total_fen
        FROM repair_orders
        WHERE vehicle_id = ? AND created_at >= ? AND approval_status != 'rejected'
        """,
        (vehicle["id"], cutoff_12m),
    ).fetchone()
    spend_12m_fen = int(row_12m["total_fen"] or 0)

    exp_m = vehicle["expected_life_months"]
    dep_m = vehicle["depreciated_months"]
    depr_ratio: float | None = None
    depr_status = "未知"
    if exp_m and exp_m > 0 and dep_m is not None:
        depr_ratio = round(dep_m / exp_m, 4)
        retire_th = float(rules.get("depreciation_retire_ratio", 1.0))
        warn_th = float(rules.get("depreciation_warn_ratio", 0.85))
        if depr_ratio >= retire_th:
            depr_status = "已满折旧"
        elif depr_ratio >= warn_th:
            depr_status = "折旧临期"
        else:
            depr_status = "折旧中"
    elif vehicle["asset_type"] == "账外":
        depr_status = "账外无折旧"

    orig_val = vehicle["unit_original_value"]
    repair_to_val_ratio: float | None = None
    if orig_val and orig_val > 0:
        repair_to_val_ratio = round((spend_12m_fen / 100.0) / orig_val, 4)

    warnings: list[dict[str, str]] = []
    if vehicle["status"] == "scrapped":
        warnings.append({"level": "red", "code": "SCRAPPED_VEHICLE", "message": f"车辆 {vehicle['id']} 当前为报废/停用状态"})
    if depr_status == "已满折旧":
        warnings.append({
            "level": "yellow",
            "code": "FULLY_DEPRECIATED",
            "message": f"该车已满折旧（{dep_m}/{exp_m}个月，原值¥{orig_val:,.2f}），建议结合维修成本评估换车"
            if orig_val else f"该车已满折旧（{dep_m}/{exp_m}个月），建议评估换车",
        })
    elif depr_status == "折旧临期":
        warnings.append({
            "level": "yellow",
            "code": "DEPRECIATION_NEAR_END",
            "message": f"该车折旧临期（{dep_m}/{exp_m}个月，达 {depr_ratio * 100:.1f}%）",
        })

    rtv_red = float(rules.get("repair_to_value_red_ratio", 0.30))
    rtv_warn = float(rules.get("repair_to_value_warn_ratio", 0.15))
    if repair_to_val_ratio is not None:
        if repair_to_val_ratio >= rtv_red:
            warnings.append({
                "level": "red",
                "code": "REPAIR_VALUE_RED",
                "message": f"近12月累计维修¥{spend_12m_fen/100:,.2f}，占单车原值 {repair_to_val_ratio*100:.1f}%（超红线 {rtv_red*100:.0f}%）",
            })
        elif repair_to_val_ratio >= rtv_warn:
            warnings.append({
                "level": "yellow",
                "code": "REPAIR_VALUE_WARN",
                "message": f"近12月累计维修¥{spend_12m_fen/100:,.2f}，占单车原值 {repair_to_val_ratio*100:.1f}%（超预警线 {rtv_warn*100:.0f}%）",
            })

    effective_planned_scrap, reminders = compute_vehicle_reminders(vehicle, rules, today_date=now_dt.date())
    for rem in reminders:
        if rem["code"] == "PLANNED_SCRAP_DUE" and depr_status == "已满折旧":
            continue
        warnings.append({"level": rem["level"], "code": rem["code"], "message": rem["message"]})

    return {
        "depreciation_ratio": depr_ratio,
        "depreciation_status": depr_status,
        "effective_planned_scrap_date": effective_planned_scrap,
        "reminders": reminders,
        "recent_60d_repairs": recent_repairs,
        "recent_60d_parts": recent_parts,
        "recent_12m_repair_fen": spend_12m_fen,
        "repair_to_value_ratio": repair_to_val_ratio,
        "lifecycle_warnings": warnings,
    }


def _format_vehicle_card(conn: sqlite3.Connection, v: sqlite3.Row, rules: dict[str, Any]) -> dict[str, Any]:
    org = conn.execute("SELECT * FROM orgs WHERE id = ?", (v["org_id"],)).fetchone() if v["org_id"] else None
    life = _vehicle_lifecycle_summary(conn, v, rules)
    routing = rules.get("supplier_routing", {})
    # Respect live rule updates to supplier_routing
    assigned_sup = routing.get(v["contract_category"], v["assigned_supplier"]) if not v["is_motor"] or v["contract_category"] == "摩托车" else v["assigned_supplier"]
    return {
        "vehicle_id": v["id"],
        "sticker_code": v["sticker_code"],
        "sticker_color": v["sticker_color"],
        "sticker_num": v["sticker_num"],
        "plate": v["plate"],
        "is_motor": bool(v["is_motor"]),
        "vehicle_type": v["vehicle_type"],
        "model": v["model"],
        "contract_category": v["contract_category"],
        "assigned_supplier": assigned_sup,
        "status": v["status"],
        "org_id": v["org_id"],
        "division": org["division"] if org else "",
        "dept": org["dept"] if org else "",
        "project_name": org["project_name"] if org else v["raw_project"],
        "org_status": org["status"] if org else "",
        "asset_code": v["asset_code"],
        "asset_type": v["asset_type"],
        "unit_original_value": v["unit_original_value"],
        "expected_life_months": v["expected_life_months"],
        "depreciated_months": v["depreciated_months"],
        "residual_value": v["residual_value"],
        "start_date": v["start_date"],
        "purchase_date": v["purchase_date"],
        "inspection_due_date": v["inspection_due_date"],
        "planned_scrap_date": v["planned_scrap_date"],
        "actual_scrap_date": v["actual_scrap_date"],
        "insurance_start_date": v["insurance_start_date"],
        "insurance_due_date": v["insurance_due_date"],
        "insurance_premium_fen": v["insurance_premium_fen"],
        "claimed_this_year": None if v["claimed_this_year"] is None else bool(v["claimed_this_year"]),
        "annual_claim_fen": v["annual_claim_fen"],
        "model_3d_key": v["model_3d_key"],
        **life,
    }


# ---------------------------------------------------------------------------
# Tool 1: find_vehicle
# ---------------------------------------------------------------------------

def find_vehicle(
    query: str,
    project_hint: str = "",
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Locate a vehicle by exact plate, full sticker code, or project + bare number/type.

    Returns asset depreciation details and recent 60-day repair history.
    """
    q_raw = _clean(query)
    if not q_raw:
        return {"status": "not_found", "vehicle": None, "candidates": [], "message": "未提供车牌或贴码查询词"}

    conn = get_conn(db_path)
    try:
        rules = get_rules(conn)
        hint_org = _active_org_chain(conn, _resolve_org(conn, project_hint)) if project_hint else None
        type_hint = _extract_type_hint(q_raw)

        # Clean common label prefixes
        q_clean = re.sub(r"^(?:资产编号|车号|编号|贴码|车牌号?)[：:\s]*", "", q_raw).strip()

        # 1. Exact ID or Plate match
        plate_m = _PLATE_RE.search(q_clean)
        if plate_m:
            plate_norm = re.sub(r"[\s·\-]+", "", plate_m.group(1)).upper()
            row = conn.execute(
                "SELECT * FROM vehicles WHERE UPPER(plate) = ? OR UPPER(id) = ? LIMIT 1",
                (plate_norm, plate_norm),
            ).fetchone()
            if row:
                card = _format_vehicle_card(conn, row, rules)
                msg = f"按车牌精确锁定 {row['id']}"
                mismatch = _check_project_mismatch(hint_org, project_hint, card)
                return {"status": "matched", "vehicle": card, "candidates": [card], "message": msg, "project_mismatch_warning": mismatch}

        # Exact ID direct lookup (handles LOADER-61, UNSTICKERED-R58, etc.)
        row = conn.execute("SELECT * FROM vehicles WHERE UPPER(id) = ? LIMIT 1", (q_clean.upper(),)).fetchone()
        if row:
            card = _format_vehicle_card(conn, row, rules)
            mismatch = _check_project_mismatch(hint_org, project_hint, card)
            return {"status": "matched", "vehicle": card, "candidates": [card], "message": f"精确锁定 {row['id']}", "project_mismatch_warning": mismatch}

        # 2. Full color/L sticker code match (handles zero padding like 深蓝2 -> 深蓝02, L32号 -> L32)
        cm = _COLOR_STICKER_RE.search(q_clean)
        if cm:
            color = cm.group(1).upper() if cm.group(1).lower() == "l" else cm.group(1)
            if color == "乐余":
                color = "L"
            num = int(cm.group(2))
            rows = conn.execute(
                "SELECT * FROM vehicles WHERE sticker_color = ? AND sticker_num = ? ORDER BY (status='active') DESC, id",
                (color, num),
            ).fetchall()
            if len(rows) == 1:
                card = _format_vehicle_card(conn, rows[0], rules)
                mismatch = _check_project_mismatch(hint_org, project_hint, card)
                return {"status": "matched", "vehicle": card, "candidates": [card], "message": f"按完整贴码锁定 {rows[0]['id']}", "project_mismatch_warning": mismatch}
            if len(rows) > 1:
                cards = [_format_vehicle_card(conn, r, rules) for r in rows]
                return {"status": "ambiguous", "vehicle": None, "candidates": cards, "message": f"贴码 {color}{num} 命中多辆车，请人工确认"}

        # 3. Bare number lookup with project_hint + vehicle_type disambiguation
        bm = _BARE_NUM_RE.search(q_clean)
        if bm:
            num = int(bm.group(1))
            rows = conn.execute(
                "SELECT * FROM vehicles WHERE sticker_num = ? ORDER BY (status='active') DESC, id",
                (num,),
            ).fetchall()
            if not rows:
                return {"status": "not_found", "vehicle": None, "candidates": [], "message": f"台账中未找到编号 {num} 的车辆"}

            active_rows = [r for r in rows if r["status"] == "active"] or list(rows)

            def _matches_proj(r: sqlite3.Row) -> bool:
                if not project_hint:
                    return False
                if hint_org and r["org_id"] == hint_org["id"]:
                    return True
                ph = re.sub(r"[\s/、,，项目]+", "", project_hint)
                rp = re.sub(r"[\s/、,，项目]+", "", r["raw_project"] or "")
                return bool(ph and rp and (ph in rp or rp in ph))

            def _matches_type(r: sqlite3.Row) -> bool:
                if not type_hint:
                    return False
                return r["contract_category"] == type_hint or type_hint in (r["vehicle_type"] or "")

            proj_hits = [r for r in active_rows if _matches_proj(r)] if project_hint else []
            type_hits = [r for r in active_rows if _matches_type(r)] if type_hint else []
            both_hits = [r for r in proj_hits if _matches_type(r)] if (project_hint and type_hint) else []

            chosen: sqlite3.Row | None = None
            reason = ""
            if len(both_hits) == 1:
                chosen = both_hits[0]
                reason = f"按编号 {num} + 项目 + 车型唯一锁定 {chosen['id']}"
            elif len(proj_hits) == 1 and (not type_hint or _matches_type(proj_hits[0])):
                chosen = proj_hits[0]
                reason = f"按编号 {num} + 项目唯一锁定 {chosen['id']}"
            elif len(type_hits) == 1:
                chosen = type_hits[0]
                reason = f"按编号 {num} + 车型「{type_hint}」唯一锁定 {chosen['id']}"
            elif len(active_rows) == 1:
                chosen = active_rows[0]
                reason = f"编号 {num} 全车队唯一，锁定 {chosen['id']}"

            if chosen is not None:
                card = _format_vehicle_card(conn, chosen, rules)
                mismatch = _check_project_mismatch(hint_org, project_hint, card)
                return {
                    "status": "matched",
                    "vehicle": card,
                    "candidates": [card],
                    "message": reason,
                    "project_mismatch_warning": mismatch,
                }

            # Narrowed ambiguity: sort candidates cleanly (type_hits first, non-L local before L unless 兆丰/乐余)
            pool = both_hits or proj_hits or type_hits or active_rows
            is_zhaofeng = any(k in (project_hint or "") for k in ("兆丰", "乐余"))
            pool_sorted = sorted(
                pool,
                key=lambda r: (
                    0 if (r["sticker_color"] != "L" or is_zhaofeng) else 1,
                    r["id"],
                ),
            )
            cards = [_format_vehicle_card(conn, r, rules) for r in pool_sorted[:6]]
            cand_desc = "、".join(f"{c['vehicle_id']}({c['project_name']}/{c['vehicle_type']})" for c in cards)
            return {
                "status": "ambiguous",
                "vehicle": None,
                "candidates": cards,
                "message": f"裸编号 {num} 存在跨色重号，未能唯一确定，请确认完整贴码：{cand_desc}",
            }

        # 4. Fallback partial plate tail (e.g. "ZD139", "59F11")
        tail = re.sub(r"[\s·\-]+", "", q_clean).upper()
        if len(tail) >= 4 and re.fullmatch(r"[A-Z0-9]+", tail):
            rows = conn.execute(
                "SELECT * FROM vehicles WHERE plate IS NOT NULL AND UPPER(plate) LIKE ? LIMIT 5",
                (f"%{tail}",),
            ).fetchall()
            if len(rows) == 1:
                card = _format_vehicle_card(conn, rows[0], rules)
                mismatch = _check_project_mismatch(hint_org, project_hint, card)
                return {"status": "matched", "vehicle": card, "candidates": [card], "message": f"按车牌尾号锁定 {rows[0]['id']}", "project_mismatch_warning": mismatch}
            if len(rows) > 1:
                cards = [_format_vehicle_card(conn, r, rules) for r in rows]
                return {"status": "ambiguous", "vehicle": None, "candidates": cards, "message": "车牌尾号命中多辆车，请提供完整车牌"}

        return {"status": "not_found", "vehicle": None, "candidates": [], "message": f"未在台账中查到「{q_raw}」对应车辆"}
    finally:
        conn.close()


def _check_project_mismatch(hint_org: sqlite3.Row | None, raw_hint: str, card: dict[str, Any]) -> str | None:
    if not raw_hint:
        return None
    if card["org_id"] == "org_unlinked":
        return f"报修提及项目「{raw_hint}」，台账该车目前为未挂接项目（仅供参考，不自动修改台账）"
    if hint_org and hint_org["id"] == card["org_id"]:
        return None
    ph = re.sub(r"[\s/、,，项目]+", "", raw_hint)
    cp = re.sub(r"[\s/、,，项目]+", "", card["project_name"] or "")
    if ph and cp and (ph in cp or cp in ph):
        return None
    return f"报修项目「{raw_hint}」与台账归属「{card['project_name']}」不一致，请核实是否跨项目借调"


# ---------------------------------------------------------------------------
# Tool 2: get_vehicle_catalog
# ---------------------------------------------------------------------------

def get_vehicle_catalog(
    vehicle_id: str,
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Return the full scoped contract/tender catalog for the given vehicle so the model can read it semantically."""
    conn = get_conn(db_path)
    try:
        v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (_clean(vehicle_id),)).fetchone()
        if not v:
            return {"status": "not_found", "vehicle_id": vehicle_id, "items": [], "message": f"未找到车辆 {vehicle_id}"}

        rules = get_rules(conn)
        routing = rules.get("supplier_routing", {})
        cat = v["contract_category"] or v["tender_category"]
        is_nonmotor_contract = (not v["is_motor"]) or (cat in routing)
        assigned_sup = routing.get(cat, v["assigned_supplier"]) if is_nonmotor_contract else "机动车招标目录"

        if not cat:
            return {
                "status": "no_category",
                "vehicle_id": v["id"],
                "vehicle_type": v["vehicle_type"],
                "contract_category": "",
                "assigned_supplier": "",
                "items": [],
                "message": "该车暂无对应的合同/招标车型大类，可尝试 search_other_suppliers 跨目录检索",
            }

        if is_nonmotor_contract:
            rows = conn.execute(
                """
                SELECT id, supplier, contract_no, page_no, vehicle_category,
                       part_name, spec, brand, unit, unit_price_fen, quality_flag
                FROM catalog_items
                WHERE source_type = 'nonmotor'
                  AND vehicle_category = ?
                  AND supplier = ?
                  AND quality_flag != 'ocr_price_anomaly'
                ORDER BY part_name, spec, id
                """,
                (cat, assigned_sup),
            ).fetchall()
            blocked = conn.execute(
                """
                SELECT COUNT(*) FROM catalog_items
                WHERE source_type = 'nonmotor' AND vehicle_category = ? AND supplier = ?
                  AND quality_flag = 'ocr_price_anomaly'
                """,
                (cat, assigned_sup),
            ).fetchone()[0]
        else:
            rows = conn.execute(
                """
                SELECT id, supplier, contract_no, page_no, vehicle_category,
                       part_name, spec, brand, unit, unit_price_fen, quality_flag
                FROM catalog_items
                WHERE source_type = 'motor'
                  AND vehicle_category IN (?, '通用')
                  AND quality_flag != 'ocr_price_anomaly'
                ORDER BY (vehicle_category = '通用') ASC, part_name, spec, id
                """,
                (cat,),
            ).fetchall()
            blocked = conn.execute(
                """
                SELECT COUNT(*) FROM catalog_items
                WHERE source_type = 'motor' AND vehicle_category = ? AND quality_flag = 'ocr_price_anomaly'
                """,
                (cat,),
            ).fetchone()[0]

        items = [
            {
                "id": r["id"],
                "part_name": r["part_name"],
                "spec": r["spec"],
                "brand": r["brand"],
                "unit": r["unit"],
                "unit_price_yuan": _fen_to_yuan(r["unit_price_fen"]),
                "contract_no": r["contract_no"],
                "page_no": r["page_no"],
                "quality_flag": r["quality_flag"],
            }
            for r in rows
        ]
        return {
            "status": "ok",
            "vehicle_id": v["id"],
            "vehicle_type": v["vehicle_type"],
            "source_type": "nonmotor" if is_nonmotor_contract else "motor",
            "contract_category": cat,
            "assigned_supplier": assigned_sup,
            "total_items": len(items),
            "blocked_ocr_anomalies": blocked,
            "items": items,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Tool 3: search_other_suppliers
# ---------------------------------------------------------------------------

def search_other_suppliers(
    part_name: str,
    exclude_supplier: str = "",
    source_type: str = "",
    limit: int = 25,
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Cross-search contract items across all suppliers and vehicle categories using FTS5 + LIKE."""
    q_raw = _clean(part_name)
    if not q_raw:
        return {"query": q_raw, "total": 0, "items": []}

    conn = get_conn(db_path)
    try:
        tokens = [t.strip() for t in re.split(r"[\s,，/、]+", q_raw) if t.strip()]
        seen_ids: set[int] = set()
        results: list[sqlite3.Row] = []

        # Filter clause helper
        extra_where = ["c.quality_flag != 'ocr_price_anomaly'"]
        extra_params: list[Any] = []
        if source_type in ("motor", "nonmotor"):
            extra_where.append("c.source_type = ?")
            extra_params.append(source_type)
        where_suffix = " AND ".join(extra_where)

        # 1. FTS5 trigram match for tokens of length >= 3
        fts_tokens = [t for t in tokens if len(t) >= 3]
        if fts_tokens:
            fts_query = " AND ".join('"' + t.replace('"', '""') + '"' for t in fts_tokens)
            try:
                rows = conn.execute(
                    f"""
                    SELECT c.id, c.source_type, c.supplier, c.contract_no, c.page_no,
                           c.vehicle_category, c.part_name, c.spec, c.brand, c.unit,
                           c.unit_price_fen, c.quality_flag, c.in_scope
                    FROM catalog_items_fts f
                    JOIN catalog_items c ON c.id = f.rowid
                    WHERE catalog_items_fts MATCH ? AND {where_suffix}
                    ORDER BY (c.supplier != ?) DESC, c.unit_price_fen ASC
                    LIMIT ?
                    """,
                    (fts_query, *extra_params, exclude_supplier, limit),
                ).fetchall()
                for r in rows:
                    if r["id"] not in seen_ids:
                        seen_ids.add(r["id"])
                        results.append(r)
            except sqlite3.OperationalError:
                pass

        # 2. SQL LIKE fallback for short 1-2 char CJK terms or multi-token intersection
        if len(results) < limit:
            like_clauses = []
            like_params: list[Any] = []
            for t in tokens:
                like_clauses.append("(c.part_name LIKE ? OR c.spec LIKE ? OR c.brand LIKE ?)")
                pat = f"%{t}%"
                like_params.extend([pat, pat, pat])
            if like_clauses:
                rows = conn.execute(
                    f"""
                    SELECT c.id, c.source_type, c.supplier, c.contract_no, c.page_no,
                           c.vehicle_category, c.part_name, c.spec, c.brand, c.unit,
                           c.unit_price_fen, c.quality_flag, c.in_scope
                    FROM catalog_items c
                    WHERE {' AND '.join(like_clauses)} AND {where_suffix}
                    ORDER BY (c.supplier != ?) DESC, c.unit_price_fen ASC
                    LIMIT ?
                    """,
                    (*like_params, *extra_params, exclude_supplier, limit),
                ).fetchall()
                for r in rows:
                    if r["id"] not in seen_ids:
                        seen_ids.add(r["id"])
                        results.append(r)

        # 3. General CJK prefix+suffix bigram fallback (e.g. "大灯泡" -> "大灯"+"灯泡", "转向灯泡" -> "转向"+"灯泡")
        if len(results) < 5 and len(tokens) == 1:
            t0 = tokens[0]
            if len(t0) >= 3 and all("\u4e00" <= ch <= "\u9fff" for ch in t0):
                p2, s2 = t0[:2], t0[-2:]
                rows = conn.execute(
                    f"""
                    SELECT c.id, c.source_type, c.supplier, c.contract_no, c.page_no,
                           c.vehicle_category, c.part_name, c.spec, c.brand, c.unit,
                           c.unit_price_fen, c.quality_flag, c.in_scope
                    FROM catalog_items c
                    WHERE c.part_name LIKE ? AND c.part_name LIKE ? AND {where_suffix}
                    ORDER BY (c.supplier != ?) DESC, c.unit_price_fen ASC
                    LIMIT ?
                    """,
                    (f"%{p2}%", f"%{s2}%", *extra_params, exclude_supplier, limit),
                ).fetchall()
                for r in rows:
                    if r["id"] not in seen_ids:
                        seen_ids.add(r["id"])
                        results.append(r)

        # 4. Single-keyword union fallback if multi-token AND yielded nothing
        if not results and len(tokens) > 1:
            or_clauses = []
            or_params: list[Any] = []
            for t in tokens:
                if len(t) >= 2:
                    or_clauses.append("(c.part_name LIKE ? OR c.spec LIKE ?)")
                    pat = f"%{t}%"
                    or_params.extend([pat, pat])
            if or_clauses:
                rows = conn.execute(
                    f"""
                    SELECT c.id, c.source_type, c.supplier, c.contract_no, c.page_no,
                           c.vehicle_category, c.part_name, c.spec, c.brand, c.unit,
                           c.unit_price_fen, c.quality_flag, c.in_scope
                    FROM catalog_items c
                    WHERE ({' OR '.join(or_clauses)}) AND {where_suffix}
                    ORDER BY (c.supplier != ?) DESC, c.unit_price_fen ASC
                    LIMIT ?
                    """,
                    (*or_params, *extra_params, exclude_supplier, limit),
                ).fetchall()
                for r in rows:
                    if r["id"] not in seen_ids:
                        seen_ids.add(r["id"])
                        results.append(r)

        items = [
            {
                "id": r["id"],
                "source_type": r["source_type"],
                "supplier": r["supplier"],
                "vehicle_category": r["vehicle_category"],
                "part_name": r["part_name"],
                "spec": r["spec"],
                "brand": r["brand"],
                "unit": r["unit"],
                "unit_price_yuan": _fen_to_yuan(r["unit_price_fen"]),
                "contract_no": r["contract_no"],
                "page_no": r["page_no"],
                "quality_flag": r["quality_flag"],
            }
            for r in results[:limit]
        ]
        return {"query": q_raw, "total": len(items), "items": items}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Tool 4: web_price_search
# ---------------------------------------------------------------------------

def web_price_search(
    vehicle_type: str,
    part_name: str,
    spec: str = "",
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Query Zhipu web search for real market price/shop/URL and cache into `external_suppliers`.

    HARD RED LINE: Never invent prices or URLs. If search fails or yields no grounded price,
    return empty results honestly.
    """
    vtype = _clean(vehicle_type)
    pname = _clean(part_name)
    sp = _clean(spec)
    if not pname:
        return {"query": "", "results": [], "grounded": False, "note": "缺少配件名称"}

    conn = get_conn(db_path)
    try:
        # 1. Check local cache first (within 7 days)
        cutoff = (datetime.now(TZ_SHANGHAI) - timedelta(days=7)).isoformat(timespec="seconds")
        cached = conn.execute(
            """
            SELECT id, part_name, spec, vehicle_type, supplier_name, price_fen, source_url, snippet, fetched_at
            FROM external_suppliers
            WHERE part_name = ? AND spec = ? AND fetched_at >= ?
            ORDER BY fetched_at DESC LIMIT 5
            """,
            (pname, sp, cutoff),
        ).fetchall()
        if cached:
            return {
                "query": f"{vtype} {pname} {sp}".strip(),
                "source": "cache",
                "grounded": True,
                "results": [
                    {
                        "external_supplier_id": r["id"],
                        "supplier_name": r["supplier_name"],
                        "price_yuan": _fen_to_yuan(r["price_fen"]),
                        "source_url": r["source_url"],
                        "snippet": r["snippet"],
                        "fetched_at": r["fetched_at"],
                    }
                    for r in cached
                ],
            }

        api_key = os.getenv("GLM_INTAKE_API_KEY") or os.getenv("CHAT_API_KEY") or ""
        if not api_key:
            return {"query": f"{vtype} {pname} {sp}".strip(), "results": [], "grounded": False, "note": "未配置智谱 API Key，无法联网比价"}

        search_q = " ".join(x for x in (vtype, sp, pname, "价格") if x)
        payload = {
            "search_query": search_q,
            "search_engine": "search_std",
            "count": 5,
        }
        req = urllib.request.Request(
            "https://open.bigmodel.cn/api/paas/v4/web_search",
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        raw_items: list[dict[str, Any]] = []
        error_note = ""
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                raw_items = data.get("search_result") or data.get("web_search") or []
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "ignore")
            error_note = f"智谱联网搜索返回 HTTP {exc.code}: {body[:160]}"
        except Exception as exc:
            error_note = f"智谱联网搜索调用失败: {exc}"

        if not raw_items:
            return {
                "query": search_q,
                "results": [],
                "grounded": False,
                "note": error_note or "未搜到含真实报价与链接的外部商品信息（严禁编造报价，已返回空）",
            }

        ts = now_iso()
        saved_results: list[dict[str, Any]] = []
        with conn:
            for item in raw_items:
                url = _clean(item.get("link") or item.get("url"))
                title = _clean(item.get("title"))
                media = _clean(item.get("media") or item.get("refer") or title[:24] or "外部网页")
                content = _clean(item.get("content"))
                if not url:
                    continue
                pm = _PRICE_IN_SNIPPET_RE.search(f"{title} {content}")
                price_str = (pm.group(1) or pm.group(2)) if pm else None
                price_fen = _yuan_to_fen(price_str) if price_str else None
                if price_fen is None or price_fen <= 0:
                    continue
                cur = conn.execute(
                    """
                    INSERT INTO external_suppliers(
                        part_name, spec, vehicle_type, supplier_name, price_fen, source_url, snippet, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (pname, sp, vtype, media, price_fen, url, (title + " | " + content)[:280], ts),
                )
                saved_results.append({
                    "external_supplier_id": cur.lastrowid,
                    "supplier_name": media,
                    "price_yuan": _fen_to_yuan(price_fen),
                    "source_url": url,
                    "snippet": (title + " | " + content)[:200],
                    "fetched_at": ts,
                })

        if not saved_results:
            return {
                "query": search_q,
                "results": [],
                "grounded": False,
                "note": "联网结果中未提取到带明确金额和链接的真实报价，已返回空",
            }
        return {"query": search_q, "source": "zhipu_web_search", "grounded": True, "results": saved_results}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Tool 5 & Tool 6: preview_asset_or_rule_change + commit_change
# ---------------------------------------------------------------------------

VALID_CHANGE_ACTIONS = {
    "create_org",
    "rename_org",
    "merge_org",
    "dissolve_org",
    "transfer_vehicle",
    "buy_vehicle",
    "scrap_vehicle",
    "update_vehicle",
    "update_rule",
}


def preview_asset_or_rule_change(
    action: str,
    params: dict[str, Any],
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Preview any of the 7 asset/org changes or rule threshold updates without mutating business tables."""
    act = _clean(action)
    if act not in VALID_CHANGE_ACTIONS:
        return {"ok": False, "error": f"不支持的变动类型 `{act}`，仅支持: {sorted(VALID_CHANGE_ACTIONS)}"}
    if not isinstance(params, dict):
        return {"ok": False, "error": "params 必须是 JSON 对象"}

    conn = init_db(db_path)
    try:
        preview: dict[str, Any] = {"action": act}
        resolved_params = dict(params)

        if act == "create_org":
            dept = _clean(params.get("dept"))
            proj = _clean(params.get("project_name"))
            division = _clean(params.get("division")) or "社区服务事业部"
            if not dept or not proj:
                return {"ok": False, "error": "create_org 需要提供 dept 和 project_name"}
            oid = _clean(params.get("id")) or _org_id(dept, proj)
            if conn.execute("SELECT 1 FROM orgs WHERE id = ?", (oid,)).fetchone():
                return {"ok": False, "error": f"组织 {dept}/{proj} ({oid}) 已存在"}
            aliases = params.get("aliases") or []
            if isinstance(aliases, str):
                aliases = [x.strip() for x in re.split(r"[,，、]+", aliases) if x.strip()]
            resolved_params = {"id": oid, "division": division, "dept": dept, "project_name": proj, "aliases": aliases, "note": _clean(params.get("note"))}
            preview.update({
                "before": None,
                "after": {"id": oid, "division": division, "dept": dept, "project_name": proj, "status": "active", "aliases": aliases},
                "impact_summary": f"新增项目组织「{dept} / {proj}」（ID: {oid}）",
            })

        elif act == "rename_org":
            org = _resolve_org(conn, params.get("org_id") or params.get("project_name") or params.get("org_name") or params.get("old_project_name"))
            new_name = _clean(params.get("new_project_name") or params.get("new_name"))
            new_dept = _clean(params.get("new_dept")) or (org["dept"] if org else "")
            if not org or not new_name:
                return {"ok": False, "error": "rename_org 需要有效的 org_id/project_name 以及 new_project_name"}
            if org["status"] != "active":
                return {"ok": False, "error": f"组织 {org['project_name']} 状态为 {org['status']}，无法改名"}
            keep_alias = params.get("keep_old_as_alias", True) is not False
            old_aliases = json.loads(org["aliases_json"] or "[]")
            new_aliases = list(dict.fromkeys(old_aliases + ([org["project_name"]] if keep_alias and org["project_name"] != new_name else [])))
            v_cnt = conn.execute("SELECT COUNT(*) FROM vehicles WHERE org_id = ?", (org["id"],)).fetchone()[0]
            o_cnt = conn.execute("SELECT COUNT(*) FROM repair_orders WHERE org_id_snapshot = ?", (org["id"],)).fetchone()[0]
            resolved_params = {
                "org_id": org["id"],
                "old_project_name": org["project_name"],
                "old_dept": org["dept"],
                "new_project_name": new_name,
                "new_dept": new_dept,
                "new_aliases": new_aliases,
                "note": _clean(params.get("note")),
            }
            preview.update({
                "before": {"id": org["id"], "dept": org["dept"], "project_name": org["project_name"], "aliases": old_aliases},
                "after": {"id": org["id"], "dept": new_dept, "project_name": new_name, "aliases": new_aliases},
                "impact_summary": f"将「{org['project_name']}」改名为「{new_name}」（部门：{new_dept}），关联车辆 {v_cnt} 辆，保留原名为别名；历史报修快照 {o_cnt} 条不受篡改。",
            })

        elif act == "merge_org":
            src = _resolve_org(conn, params.get("source_org_id") or params.get("source_project") or params.get("source_org_name") or params.get("from_project"))
            dst = _resolve_org(conn, params.get("target_org_id") or params.get("target_project") or params.get("target_org_name") or params.get("to_project"))
            if not src or not dst:
                return {"ok": False, "error": "merge_org 需要有效的 source_org_id/source_project 和 target_org_id/target_project"}
            if src["id"] == dst["id"]:
                return {"ok": False, "error": "源项目与目标项目不能相同"}
            if src["status"] != "active" or dst["status"] != "active":
                return {"ok": False, "error": "仅支持 active 状态的组织进行合并"}
            vehs = conn.execute("SELECT id, vehicle_type, status FROM vehicles WHERE org_id = ?", (src["id"],)).fetchall()
            active_vehs = [v["id"] for v in vehs if v["status"] == "active"]
            hist_orders = conn.execute("SELECT COUNT(*) FROM repair_orders WHERE org_id_snapshot = ?", (src["id"],)).fetchone()[0]
            resolved_params = {
                "source_org_id": src["id"],
                "source_project_name": src["project_name"],
                "target_org_id": dst["id"],
                "target_project_name": dst["project_name"],
                "vehicle_ids_to_move": active_vehs,
                "note": _clean(params.get("note")),
            }
            preview.update({
                "before": {"source": dict(src), "target": dict(dst), "source_active_vehicles": len(active_vehs), "source_historical_orders": hist_orders},
                "after": {
                    "source_status": "merged",
                    "merged_into_id": dst["id"],
                    "moved_vehicles_count": len(active_vehs),
                    "vehicle_ids_to_move": active_vehs,
                    "historical_orders_preserved": hist_orders,
                },
                "impact_summary": f"将「{src['project_name']}」软合并入「{dst['project_name']}」：{len(active_vehs)} 辆在用车辆批量调入目标项目，原项目 {hist_orders} 条历史维修账目快照永久保留不串账。",
            })

        elif act == "dissolve_org":
            src = _resolve_org(conn, params.get("org_id") or params.get("project_name") or params.get("org_name"))
            if not src:
                return {"ok": False, "error": "dissolve_org 未找到要解散的组织"}
            if src["status"] != "active":
                return {"ok": False, "error": f"组织 {src['project_name']} 状态为 {src['status']}，无需重复解散"}
            active_vehs = conn.execute("SELECT id FROM vehicles WHERE org_id = ? AND status = 'active'", (src["id"],)).fetchall()
            active_ids = [v["id"] for v in active_vehs]
            # Support either a single target org OR a per-vehicle transfer map
            transfer_map: dict[str, str] = {}
            default_dst = _resolve_org(
                conn,
                params.get("transfer_to_org_id")
                or params.get("transfer_to_project")
                or params.get("target_org_id")
                or params.get("target_project")
                or params.get("target_org_name")
                or params.get("to_project"),
            )
            custom_map = params.get("vehicle_transfers") or {}
            if isinstance(custom_map, dict):
                for vid, target_ref in custom_map.items():
                    t_org = _resolve_org(conn, target_ref)
                    if not t_org or t_org["id"] == src["id"] or t_org["status"] != "active":
                        return {"ok": False, "error": f"车辆 {vid} 指定的调拨目标「{target_ref}」无效"}
                    transfer_map[vid] = t_org["id"]
            for vid in active_ids:
                if vid not in transfer_map:
                    if not default_dst or default_dst["id"] == src["id"] or default_dst["status"] != "active":
                        return {"ok": False, "error": f"项目「{src['project_name']}」尚有 {len(active_ids)} 辆在用车辆，解散前必须指定有效的调拨目标项目（transfer_to_project）"}
                    transfer_map[vid] = default_dst["id"]
            hist_orders = conn.execute("SELECT COUNT(*) FROM repair_orders WHERE org_id_snapshot = ?", (src["id"],)).fetchone()[0]
            target_org_ids = list(dict.fromkeys(transfer_map.values()))
            target_orgs_list: list[dict[str, Any]] = []
            if target_org_ids:
                placeholders = ",".join("?" for _ in target_org_ids)
                for tr in conn.execute(
                    f"SELECT id, dept, project_name FROM orgs WHERE id IN ({placeholders})",
                    target_org_ids,
                ).fetchall():
                    target_orgs_list.append({
                        "org_id": tr["id"],
                        "dept": tr["dept"],
                        "project_name": tr["project_name"],
                    })
            resolved_params = {
                "org_id": src["id"],
                "project_name": src["project_name"],
                "transfer_map": transfer_map,
                "note": _clean(params.get("note")),
            }
            preview.update({
                "before": {"org": dict(src), "active_vehicles_count": len(active_ids), "historical_orders": hist_orders},
                "after": {
                    "org_status": "dissolved",
                    "batch_transferred_vehicles": len(transfer_map),
                    "transfer_map": transfer_map,
                    "target_orgs": target_orgs_list,
                    "historical_orders_preserved": hist_orders,
                },
                "impact_summary": f"软解散「{src['project_name']}」（保留组织及 {hist_orders} 条历史维修账目），名下 {len(transfer_map)} 辆在用车辆批量调拨至新项目。",
            })

        elif act == "transfer_vehicle":
            v_ref = _clean(params.get("vehicle_id") or params.get("query"))
            v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (v_ref,)).fetchone()
            if not v and v_ref:
                found = find_vehicle(v_ref, db_path=db_path)
                if found["status"] == "matched":
                    v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (found["vehicle"]["vehicle_id"],)).fetchone()
            if not v:
                return {"ok": False, "error": f"未找到车辆「{v_ref}」"}
            if v["status"] != "active":
                return {"ok": False, "error": f"车辆 {v['id']} 已报废/停用，不能调拨"}
            dst = _resolve_org(
                conn,
                params.get("to_org_id")
                or params.get("to_project")
                or params.get("to_org_name")
                or params.get("target_org_id")
                or params.get("target_project")
                or params.get("target_org_name"),
            )
            if not dst or dst["status"] != "active":
                return {"ok": False, "error": "transfer_vehicle 需要有效的活跃目标项目 to_org_id / to_project"}
            if v["org_id"] == dst["id"]:
                return {"ok": False, "error": f"车辆 {v['id']} 已经在「{dst['project_name']}」名下"}
            from_org = conn.execute("SELECT * FROM orgs WHERE id = ?", (v["org_id"],)).fetchone() if v["org_id"] else None
            hist_orders = conn.execute("SELECT COUNT(*) FROM repair_orders WHERE vehicle_id = ?", (v["id"],)).fetchone()[0]
            resolved_params = {
                "vehicle_id": v["id"],
                "from_org_id": v["org_id"],
                "to_org_id": dst["id"],
                "to_project_name": dst["project_name"],
                "note": _clean(params.get("note")),
            }
            preview.update({
                "before": {
                    "vehicle_id": v["id"],
                    "org_id": v["org_id"],
                    "dept": from_org["dept"] if from_org else "",
                    "project_name": from_org["project_name"] if from_org else "",
                },
                "after": {
                    "vehicle_id": v["id"],
                    "org_id": dst["id"],
                    "dept": dst["dept"],
                    "project_name": dst["project_name"],
                    "historical_orders_untouched": hist_orders,
                },
                "impact_summary": f"车辆 {v['id']}（{v['vehicle_type']}）从「{from_org['project_name'] if from_org else '未挂接'}」调拨至「{dst['project_name']}」，历史 {hist_orders} 条维修记录归属快照保持原项目不变。",
            })

        elif act == "buy_vehicle":
            vid = _clean(params.get("id") or params.get("sticker_code") or params.get("plate"))
            vtype = _clean(params.get("vehicle_type"))
            if not vid or not vtype:
                return {"ok": False, "error": "buy_vehicle 需要提供 id（贴码或车牌）和 vehicle_type"}
            if conn.execute("SELECT 1 FROM vehicles WHERE id = ?", (vid,)).fetchone():
                return {"ok": False, "error": f"车辆编号 {vid} 已存在"}
            dst = _resolve_org(conn, params.get("org_id") or params.get("project_name") or params.get("org_name") or params.get("to_project"))
            if not dst or dst["status"] != "active":
                return {"ok": False, "error": "buy_vehicle 需要有效的归属项目 org_id / project_name"}
            plate = _clean(params.get("plate")).upper() or None
            is_motor = 1 if params.get("is_motor") else (1 if plate and vid.upper() == plate else 0)
            s_code, s_color, s_num = _parse_sticker(params.get("sticker_code") or vid, plate, bool(is_motor))
            rules = get_rules(conn)
            routing = rules.get("supplier_routing", {})
            ccat = _clean(params.get("contract_category")) or _extract_type_hint(vtype) or ""
            sup = _clean(params.get("assigned_supplier")) or routing.get(ccat, "机动车招标目录" if is_motor else "")
            start_dt = _parse_iso_date(params.get("start_date")) or now_iso()[:10]
            exp_life = params.get("expected_life_months")
            planned_scrap = _parse_iso_date(params.get("planned_scrap_date")) or add_months_iso(start_dt, exp_life)
            prem_fen = params.get("insurance_premium_fen")
            if prem_fen is None and params.get("insurance_premium_yuan") is not None:
                prem_fen = _yuan_to_fen(params.get("insurance_premium_yuan"))
            claim_fen = params.get("annual_claim_fen")
            if claim_fen is None and params.get("annual_claim_yuan") is not None:
                claim_fen = _yuan_to_fen(params.get("annual_claim_yuan"))
            resolved_params = {
                "id": vid,
                "sticker_code": s_code,
                "sticker_color": s_color,
                "sticker_num": s_num,
                "plate": plate,
                "is_motor": is_motor,
                "vehicle_type": vtype,
                "model": _clean(params.get("model")),
                "contract_category": ccat,
                "assigned_supplier": sup,
                "org_id": dst["id"],
                "raw_project": dst["project_name"],
                "unit_original_value": params.get("unit_original_value"),
                "expected_life_months": exp_life,
                "depreciated_months": params.get("depreciated_months", 0),
                "residual_value": params.get("residual_value"),
                "start_date": start_dt,
                "purchase_date": _parse_iso_date(params.get("purchase_date")),
                "inspection_due_date": _parse_iso_date(params.get("inspection_due_date")),
                "planned_scrap_date": planned_scrap,
                "actual_scrap_date": None,
                "insurance_start_date": _parse_iso_date(params.get("insurance_start_date")),
                "insurance_due_date": _parse_iso_date(params.get("insurance_due_date")),
                "insurance_premium_fen": prem_fen,
                "claimed_this_year": _parse_optional_bool_int(params.get("claimed_this_year")),
                "annual_claim_fen": claim_fen,
                "model_3d_key": MODEL_3D_MAP.get(vtype, "generic_motor" if is_motor else "generic_nonmotor"),
                "note": _clean(params.get("note")),
            }
            preview.update({
                "before": None,
                "after": resolved_params,
                "impact_summary": f"新购入库车辆 {vid}（{vtype}，大类：{ccat or '待定'}，责任方：{sup or '待定'}），归属「{dst['project_name']}」。",
            })

        elif act == "scrap_vehicle":
            v_ref = _clean(params.get("vehicle_id") or params.get("query"))
            v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (v_ref,)).fetchone()
            if not v and v_ref:
                found = find_vehicle(v_ref, db_path=db_path)
                if found["status"] == "matched":
                    v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (found["vehicle"]["vehicle_id"],)).fetchone()
            if not v:
                return {"ok": False, "error": f"未找到车辆「{v_ref}」"}
            if v["status"] == "scrapped":
                return {"ok": False, "error": f"车辆 {v['id']} 已是报废状态"}
            hist_orders = conn.execute("SELECT COUNT(*) FROM repair_orders WHERE vehicle_id = ?", (v["id"],)).fetchone()[0]
            actual_scrap = _parse_iso_date(params.get("actual_scrap_date")) or now_iso()[:10]
            resolved_params = {
                "vehicle_id": v["id"],
                "from_org_id": v["org_id"],
                "actual_scrap_date": actual_scrap,
                "reason": _clean(params.get("reason") or params.get("note") or "车辆报废归档"),
            }
            preview.update({
                "before": {"vehicle_id": v["id"], "status": v["status"], "org_id": v["org_id"], "actual_scrap_date": v["actual_scrap_date"]},
                "after": {"vehicle_id": v["id"], "status": "scrapped", "actual_scrap_date": actual_scrap, "historical_orders_preserved": hist_orders},
                "impact_summary": f"软报废车辆 {v['id']}（{v['vehicle_type']}），实际报废日期 {actual_scrap}，停止常规提醒；历史 {hist_orders} 条维修记录永久保留。",
            })

        elif act == "update_vehicle":
            v_ref = _clean(params.get("vehicle_id") or params.get("query") or params.get("id"))
            v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (v_ref,)).fetchone()
            if not v and v_ref:
                found = find_vehicle(v_ref, db_path=db_path)
                if found["status"] == "matched":
                    v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (found["vehicle"]["vehicle_id"],)).fetchone()
            if not v:
                return {"ok": False, "error": f"未找到车辆「{v_ref}」"}
            updates: dict[str, Any] = {}
            date_fields = ("start_date", "purchase_date", "inspection_due_date", "planned_scrap_date", "actual_scrap_date", "insurance_start_date", "insurance_due_date")
            for df in date_fields:
                if df in params:
                    try:
                        updates[df] = _parse_iso_date(params[df])
                    except ValueError as exc:
                        return {"ok": False, "error": f"日期字段 {df} 格式无效（需 YYYY-MM-DD）: {exc}"}
            if "insurance_premium_fen" in params:
                updates["insurance_premium_fen"] = int(params["insurance_premium_fen"]) if params["insurance_premium_fen"] is not None else None
            elif "insurance_premium_yuan" in params:
                updates["insurance_premium_fen"] = _yuan_to_fen(params["insurance_premium_yuan"])
            if "annual_claim_fen" in params:
                updates["annual_claim_fen"] = int(params["annual_claim_fen"]) if params["annual_claim_fen"] is not None else None
            elif "annual_claim_yuan" in params:
                updates["annual_claim_fen"] = _yuan_to_fen(params["annual_claim_yuan"])
            if "claimed_this_year" in params:
                try:
                    updates["claimed_this_year"] = _parse_optional_bool_int(params["claimed_this_year"])
                except ValueError as exc:
                    return {"ok": False, "error": str(exc)}
            for tf in ("model", "vehicle_type", "front_spec", "rear_spec"):
                if tf in params and params[tf] is not None:
                    updates[tf] = _clean(params[tf])
            for nf in ("unit_original_value", "residual_value"):
                if nf in params:
                    updates[nf] = float(params[nf]) if params[nf] is not None else None
            for imf in ("expected_life_months", "depreciated_months"):
                if imf in params:
                    updates[imf] = int(params[imf]) if params[imf] is not None else None
            if not updates:
                return {"ok": False, "error": "update_vehicle 未提供任何可修改字段"}
            before_vals = {k: v[k] for k in updates}
            resolved_params = {"vehicle_id": v["id"], "updates": updates, "note": _clean(params.get("note"))}
            preview.update({
                "before": {"vehicle_id": v["id"], **before_vals},
                "after": {"vehicle_id": v["id"], **updates},
                "impact_summary": f"更新车辆 {v['id']} 的 {len(updates)} 项档案/保险/生命周期字段：{', '.join(updates.keys())}。",
            })

        elif act == "update_rule":
            key = _clean(params.get("key") or params.get("rule_key"))
            val_present = "value" in params or "new_value" in params or "rule_value" in params
            if not val_present or not key:
                return {"ok": False, "error": "update_rule 需要提供 key 和 value"}
            val = params["value"] if "value" in params else (params["new_value"] if "new_value" in params else params["rule_value"])
            rules = get_rules(conn)
            old_val = rules.get(key)
            # Validate numeric rules
            if key in ("depreciation_warn_ratio", "depreciation_retire_ratio", "repair_to_value_warn_ratio", "repair_to_value_red_ratio"):
                if not isinstance(val, (int, float)) or val <= 0 or val > 5:
                    return {"ok": False, "error": f"规则 {key} 必须为正数比例"}
            elif key in (
                "repeat_part_days",
                "green_auto_approve_max_fen",
                "inspection_remind_days",
                "insurance_remind_days",
                "scrap_remind_days",
            ):
                if not isinstance(val, int) or val < 0:
                    return {"ok": False, "error": f"规则 {key} 必须为非负整数"}
            elif key == "supplier_routing":
                if not isinstance(val, dict):
                    return {"ok": False, "error": "supplier_routing 必须是 {车型大类: 供应商} 映射字典"}
            resolved_params = {"key": key, "old_value": old_val, "value": val, "note": _clean(params.get("note"))}
            preview.update({
                "before": {"key": key, "value": old_val},
                "after": {"key": key, "value": val},
                "impact_summary": f"调整业务规则 `{key}`：{json.dumps(old_val, ensure_ascii=False)} → {json.dumps(val, ensure_ascii=False)}。",
            })

        draft_id = f"draft_{uuid.uuid4().hex[:10]}"
        ts = now_iso()
        with conn:
            conn.execute(
                """
                INSERT INTO change_drafts(draft_id, action, params_json, preview_json, status, created_at)
                VALUES (?, ?, ?, ?, 'pending', ?)
                """,
                (
                    draft_id,
                    act,
                    json.dumps(resolved_params, ensure_ascii=False),
                    json.dumps(preview, ensure_ascii=False),
                    ts,
                ),
            )
        return {"ok": True, "draft_id": draft_id, "requires_confirmation": True, **preview}
    finally:
        conn.close()


def commit_change(
    draft_id: str,
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Atomically apply a previously previewed change draft and write asset_events / rule_audit_logs."""
    did = _clean(draft_id)
    if not did:
        return {"ok": False, "error": "缺少 draft_id"}

    conn = init_db(db_path)
    try:
        row = conn.execute("SELECT * FROM change_drafts WHERE draft_id = ?", (did,)).fetchone()
        if not row:
            return {"ok": False, "error": f"未找到变更草稿 {did}"}
        if row["status"] == "committed":
            return {"ok": True, "already_committed": True, "draft_id": did, "action": row["action"], "message": "该草稿此前已提交，未重复写入"}
        if row["status"] != "pending":
            return {"ok": False, "error": f"草稿 {did} 状态为 {row['status']}，无法提交"}

        act = row["action"]
        p = json.loads(row["params_json"])
        ts = now_iso()
        event_ids: list[int] = []

        with conn:
            if act == "create_org":
                conn.execute(
                    """
                    INSERT INTO orgs(id, division, dept, project_name, status, merged_into_id, aliases_json, updated_at)
                    VALUES (?, ?, ?, ?, 'active', NULL, ?, ?)
                    """,
                    (p["id"], p["division"], p["dept"], p["project_name"], json.dumps(p["aliases"], ensure_ascii=False), ts),
                )
                cur = conn.execute(
                    "INSERT INTO asset_events(event_type, to_org_id, payload_json, note, created_at) VALUES ('create_org', ?, ?, ?, ?)",
                    (p["id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "rename_org":
                conn.execute(
                    "UPDATE orgs SET project_name = ?, dept = ?, aliases_json = ?, updated_at = ? WHERE id = ?",
                    (p["new_project_name"], p["new_dept"], json.dumps(p["new_aliases"], ensure_ascii=False), ts, p["org_id"]),
                )
                cur = conn.execute(
                    "INSERT INTO asset_events(event_type, from_org_id, to_org_id, payload_json, note, created_at) VALUES ('rename_org', ?, ?, ?, ?, ?)",
                    (p["org_id"], p["org_id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "merge_org":
                conn.execute(
                    "UPDATE orgs SET status = 'merged', merged_into_id = ?, updated_at = ? WHERE id = ?",
                    (p["target_org_id"], ts, p["source_org_id"]),
                )
                dst_row = conn.execute("SELECT aliases_json FROM orgs WHERE id = ?", (p["target_org_id"],)).fetchone()
                dst_aliases = json.loads(dst_row["aliases_json"] or "[]")
                if p["source_project_name"] not in dst_aliases:
                    dst_aliases.append(p["source_project_name"])
                conn.execute(
                    "UPDATE orgs SET aliases_json = ?, updated_at = ? WHERE id = ?",
                    (json.dumps(dst_aliases, ensure_ascii=False), ts, p["target_org_id"]),
                )
                for vid in p["vehicle_ids_to_move"]:
                    conn.execute(
                        "UPDATE vehicles SET org_id = ?, updated_at = ? WHERE id = ?",
                        (p["target_org_id"], ts, vid),
                    )
                    cur_v = conn.execute(
                        """
                        INSERT INTO asset_events(event_type, vehicle_id, from_org_id, to_org_id, payload_json, note, created_at)
                        VALUES ('transfer_vehicle', ?, ?, ?, ?, ?, ?)
                        """,
                        (vid, p["source_org_id"], p["target_org_id"], json.dumps({"reason": "merge_org"}, ensure_ascii=False), p.get("note", ""), ts),
                    )
                    event_ids.append(cur_v.lastrowid)
                cur = conn.execute(
                    "INSERT INTO asset_events(event_type, from_org_id, to_org_id, payload_json, note, created_at) VALUES ('merge_org', ?, ?, ?, ?, ?)",
                    (p["source_org_id"], p["target_org_id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "dissolve_org":
                conn.execute("UPDATE orgs SET status = 'dissolved', updated_at = ? WHERE id = ?", (ts, p["org_id"]))
                for vid, to_oid in p["transfer_map"].items():
                    conn.execute("UPDATE vehicles SET org_id = ?, updated_at = ? WHERE id = ?", (to_oid, ts, vid))
                    cur_v = conn.execute(
                        """
                        INSERT INTO asset_events(event_type, vehicle_id, from_org_id, to_org_id, payload_json, note, created_at)
                        VALUES ('transfer_vehicle', ?, ?, ?, ?, ?, ?)
                        """,
                        (vid, p["org_id"], to_oid, json.dumps({"reason": "dissolve_org"}, ensure_ascii=False), p.get("note", ""), ts),
                    )
                    event_ids.append(cur_v.lastrowid)
                cur = conn.execute(
                    "INSERT INTO asset_events(event_type, from_org_id, payload_json, note, created_at) VALUES ('dissolve_org', ?, ?, ?, ?)",
                    (p["org_id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "transfer_vehicle":
                conn.execute("UPDATE vehicles SET org_id = ?, updated_at = ? WHERE id = ?", (p["to_org_id"], ts, p["vehicle_id"]))
                cur = conn.execute(
                    """
                    INSERT INTO asset_events(event_type, vehicle_id, from_org_id, to_org_id, payload_json, note, created_at)
                    VALUES ('transfer_vehicle', ?, ?, ?, ?, ?, ?)
                    """,
                    (p["vehicle_id"], p["from_org_id"], p["to_org_id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "buy_vehicle":
                conn.execute(
                    """
                    INSERT INTO vehicles(
                        id, sticker_code, sticker_color, sticker_num, plate, is_motor,
                        vehicle_type, model, tender_category, contract_category, assigned_supplier,
                        org_id, raw_project, status, asset_code, asset_type,
                        unit_original_value, expected_life_months, depreciated_months, residual_value,
                        start_date, purchase_date, inspection_due_date, planned_scrap_date, actual_scrap_date,
                        insurance_start_date, insurance_due_date, insurance_premium_fen,
                        claimed_this_year, annual_claim_fen, model_3d_key, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'active', '', '账内', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        p["id"], p["sticker_code"], p["sticker_color"], p["sticker_num"], p["plate"], p["is_motor"],
                        p["vehicle_type"], p.get("model", ""), p["contract_category"], p["assigned_supplier"], p["org_id"],
                        p["raw_project"], p["unit_original_value"], p["expected_life_months"],
                        p["depreciated_months"], p["residual_value"], p["start_date"],
                        p.get("purchase_date"), p.get("inspection_due_date"), p.get("planned_scrap_date"), p.get("actual_scrap_date"),
                        p.get("insurance_start_date"), p.get("insurance_due_date"), p.get("insurance_premium_fen"),
                        p.get("claimed_this_year"), p.get("annual_claim_fen"), p["model_3d_key"], ts,
                    ),
                )
                cur = conn.execute(
                    """
                    INSERT INTO asset_events(event_type, vehicle_id, to_org_id, payload_json, note, created_at)
                    VALUES ('buy_vehicle', ?, ?, ?, ?, ?)
                    """,
                    (p["id"], p["org_id"], json.dumps(p, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "scrap_vehicle":
                conn.execute(
                    "UPDATE vehicles SET status = 'scrapped', actual_scrap_date = COALESCE(?, actual_scrap_date), updated_at = ? WHERE id = ?",
                    (p.get("actual_scrap_date"), ts, p["vehicle_id"]),
                )
                cur = conn.execute(
                    """
                    INSERT INTO asset_events(event_type, vehicle_id, from_org_id, payload_json, note, created_at)
                    VALUES ('scrap_vehicle', ?, ?, ?, ?, ?)
                    """,
                    (p["vehicle_id"], p["from_org_id"], json.dumps(p, ensure_ascii=False), p.get("reason", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "update_vehicle":
                updates = p["updates"]
                set_clause = ", ".join(f"{col} = ?" for col in updates.keys())
                conn.execute(
                    f"UPDATE vehicles SET {set_clause}, updated_at = ? WHERE id = ?",
                    (*updates.values(), ts, p["vehicle_id"]),
                )
                cur = conn.execute(
                    """
                    INSERT INTO asset_events(event_type, vehicle_id, payload_json, note, created_at)
                    VALUES ('update_vehicle', ?, ?, ?, ?)
                    """,
                    (p["vehicle_id"], json.dumps(updates, ensure_ascii=False), p.get("note", ""), ts),
                )
                event_ids.append(cur.lastrowid)

            elif act == "update_rule":
                upsert_rule(conn, p["key"], p["value"], note=p.get("note", "智能体交互调整规则"), log_audit=True)
                if p["key"] == "supplier_routing" and isinstance(p["value"], dict):
                    for cat, sup in p["value"].items():
                        conn.execute(
                            "UPDATE vehicles SET assigned_supplier = ?, updated_at = ? WHERE contract_category = ?",
                            (sup, ts, cat),
                        )

            conn.execute(
                "UPDATE change_drafts SET status = 'committed', committed_at = ? WHERE draft_id = ?",
                (ts, did),
            )

        return {
            "ok": True,
            "committed": True,
            "draft_id": did,
            "action": act,
            "event_ids": event_ids,
            "summary": json.loads(row["preview_json"]).get("impact_summary", ""),
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Deterministic Verification & Persistence for Repair Orders (Hard Red Line)
# ---------------------------------------------------------------------------

def _extract_spec_tokens(text: str) -> list[str]:
    return [_compact(m.group(0)).rstrip("型") for m in _SPEC_TOKEN_RE.finditer(text or "")]


def _check_spec_compatibility(raw_part: str, raw_spec: str, cat_row: sqlite3.Row) -> tuple[bool, str]:
    """Enforce strict exact spec & wheel-position checks so the model can never fuzzy-match tires/specs."""
    query_blob = f"{raw_part} {raw_spec}"
    cat_blob = f"{cat_row['part_name']} {cat_row['spec']} {cat_row['brand']}"
    cat_compact = _compact(cat_blob)

    # 1. Front vs rear position guard
    if ("前胎" in query_blob or "前轮" in query_blob) and ("后" in cat_row["part_name"] and "前" not in cat_row["part_name"]):
        return False, "前轮与合同项「后轮」轮位冲突"
    if ("后胎" in query_blob or "后轮" in query_blob) and ("前" in cat_row["part_name"] and "后" not in cat_row["part_name"]):
        return False, "后轮与合同项「前轮」轮位冲突"

    # 2. Explicit numeric/tire spec guard (e.g. 300-12, 185R15, 6206, 550, 72V)
    q_tokens = _extract_spec_tokens(query_blob)
    if q_tokens:
        for tok in q_tokens:
            if tok and tok not in cat_compact:
                # Allow 300-12 vs 3.00-12 equivalence
                alt = re.sub(r"^(\d)(\d{2})-(\d+)$", r"\1.\2-\3", tok)
                alt2 = re.sub(r"^(\d)\.(\d{2})-(\d+)$", r"\1\2-\3", tok)
                if alt not in cat_compact and alt2 not in cat_compact:
                    return False, f"规格 {tok} 与目录项「{cat_row['part_name']} {cat_row['spec']}」不精确匹配"
    return True, ""


def verify_and_persist_repair_order(
    *,
    raw_text: str,
    vehicle_id: str | None,
    reported_project: str = "",
    reported_shop: str = "",
    symptom: str = "",
    declared_total_yuan: float | int | str | None = None,
    lines: list[dict[str, Any]] | None = None,
    agent_trace: list[dict[str, Any]] | None = None,
    save: bool = True,
    db_path: str | Path = DEFAULT_DB_PATH,
    created_at: str | None = None,
) -> dict[str, Any]:
    """Deterministic Python audit engine: verifies all catalog IDs, specs, arithmetic, lifecycle & traffic light."""
    conn = init_db(db_path)
    try:
        rules = get_rules(conn)
        ts = created_at or now_iso()
        routing = rules.get("supplier_routing", {})

        v_row = conn.execute("SELECT * FROM vehicles WHERE id = ?", (_clean(vehicle_id),)).fetchone() if vehicle_id else None
        org_row = conn.execute("SELECT * FROM orgs WHERE id = ?", (v_row["org_id"],)).fetchone() if (v_row and v_row["org_id"]) else None
        v_card = _format_vehicle_card(conn, v_row, rules) if v_row else None

        warnings: list[dict[str, str]] = []
        if v_card:
            warnings.extend(v_card["lifecycle_warnings"])
            hint_org = _active_org_chain(conn, _resolve_org(conn, reported_project)) if reported_project else None
            mismatch = _check_project_mismatch(hint_org, reported_project, v_card)
            if mismatch:
                warnings.append({"level": "yellow", "code": "PROJECT_MISMATCH", "message": mismatch})
        else:
            warnings.append({"level": "red", "code": "VEHICLE_UNRESOLVED", "message": "未唯一锁定车辆，需人工确认车牌或完整颜色贴码"})

        # Check reported shop vs assigned contract supplier
        assigned_sup = v_card["assigned_supplier"] if v_card else ""
        if reported_shop and assigned_sup and assigned_sup != "机动车招标目录":
            shop_aliases = {"雪雪": ("雪雪", "南丰小刀", "小刀"), "杨燕": ("杨燕",)}
            allowed_names = shop_aliases.get(assigned_sup, (assigned_sup,))
            if not any(a in reported_shop for a in allowed_names):
                warnings.append({
                    "level": "yellow",
                    "code": "EXTERNAL_SHOP",
                    "message": f"报修落款维修点「{reported_shop}」非该车型合同指定方「{assigned_sup}」，请核实外修原因",
                })

        verified_lines: list[dict[str, Any]] = []
        recent_parts = v_card["recent_60d_parts"] if v_card else []
        repeat_days = int(rules.get("repeat_part_days", 60))

        sum_declared_fen = 0
        has_any_declared_line = False
        sum_catalog_fen = 0
        has_any_catalog = False
        total_overprice_fen = 0
        has_overprice = False
        has_unmatched_or_external = False

        for idx, item in enumerate(lines or [], start=1):
            raw_part = _clean(item.get("raw_part_name") or item.get("part_name"))
            raw_spec = _clean(item.get("raw_spec") or item.get("spec"))
            try:
                qty = float(item.get("quantity") if item.get("quantity") not in (None, "") else 1)
                if qty <= 0:
                    qty = 1.0
            except Exception:
                qty = 1.0

            decl_unit_fen = _yuan_to_fen(item.get("declared_unit_yuan"))
            decl_sub_fen = _yuan_to_fen(item.get("declared_subtotal_yuan"))
            if decl_sub_fen is None and decl_unit_fen is not None:
                decl_sub_fen = int((Decimal(str(qty)) * Decimal(decl_unit_fen)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            if decl_unit_fen is None and decl_sub_fen is not None and qty > 0:
                decl_unit_fen = int((Decimal(decl_sub_fen) / Decimal(str(qty))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
            if decl_sub_fen is not None:
                sum_declared_fen += decl_sub_fen
                has_any_declared_line = True

            cid = item.get("catalog_item_id")
            if isinstance(cid, str) and cid.strip().isdigit():
                cid = int(cid.strip())
            ext_id = item.get("external_supplier_id")
            if isinstance(ext_id, str) and ext_id.strip().isdigit():
                ext_id = int(ext_id.strip())
            cat_unit_fen: int | None = None
            cat_sub_fen: int | None = None
            overprice_fen: int | None = None
            match_source = "unmatched"
            note_parts: list[str] = []
            verified_cid: int | None = None
            verified_ext_id: int | None = None
            cat_meta: dict[str, Any] | None = None

            if isinstance(cid, int):
                crow = conn.execute("SELECT * FROM catalog_items WHERE id = ?", (cid,)).fetchone()
                if not crow:
                    note_parts.append(f"模型提供的 catalog_item_id={cid} 不存在，已拒绝")
                elif crow["quality_flag"] == "ocr_price_anomaly":
                    match_source = "anomaly_blocked"
                    note_parts.append(f"命中 OCR 异常价目行 #{cid}（{crow['part_name']} {crow['spec']} ¥{_fen_to_yuan(crow['unit_price_fen'])}），已拦截")
                else:
                    spec_ok, spec_err = _check_spec_compatibility(raw_part, raw_spec, crow)
                    if not spec_ok:
                        note_parts.append(f"拦截 #{cid}：{spec_err}")
                    else:
                        verified_cid = crow["id"]
                        cat_unit_fen = crow["unit_price_fen"]
                        in_own_scope = False
                        if v_card:
                            v_cat = v_card["contract_category"]
                            if crow["source_type"] == "nonmotor":
                                in_own_scope = (crow["vehicle_category"] == v_cat and crow["supplier"] == assigned_sup)
                            else:
                                in_own_scope = (crow["vehicle_category"] in (v_cat, "通用"))
                        match_source = "contract_catalog" if in_own_scope else "cross_supplier"
                        cat_meta = {
                            "supplier": crow["supplier"],
                            "contract_no": crow["contract_no"],
                            "page_no": crow["page_no"],
                            "vehicle_category": crow["vehicle_category"],
                            "part_name": crow["part_name"],
                            "spec": crow["spec"],
                            "brand": crow["brand"],
                            "unit": crow["unit"],
                            "quality_flag": crow["quality_flag"],
                        }
                        if match_source == "cross_supplier":
                            note_parts.append(f"跨目录/跨供应商参考（{crow['supplier']} · {crow['vehicle_category']}）")

            if verified_cid is None and isinstance(ext_id, int):
                erow = conn.execute("SELECT * FROM external_suppliers WHERE id = ?", (ext_id,)).fetchone()
                if erow and erow["price_fen"]:
                    verified_ext_id = erow["id"]
                    cat_unit_fen = erow["price_fen"]
                    match_source = "web_search"
                    note_parts.append(f"联网参考价：{erow['supplier_name']} ({erow['source_url']})")

            if cat_unit_fen is not None:
                cat_sub_fen = int((Decimal(str(qty)) * Decimal(cat_unit_fen)).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                sum_catalog_fen += cat_sub_fen
                has_any_catalog = True
                if decl_sub_fen is not None:
                    overprice_fen = decl_sub_fen - cat_sub_fen
                    total_overprice_fen += overprice_fen
                    if overprice_fen > 0:
                        has_overprice = True
                        note_parts.append(f"超价 ¥{overprice_fen / 100:.2f}")

            if match_source != "contract_catalog":
                has_unmatched_or_external = True

            # Repeat repair check within repeat_part_days
            for rp in recent_parts:
                same_id = verified_cid is not None and rp.get("catalog_item_id") == verified_cid
                same_name = raw_part and rp.get("raw_part_name") == raw_part
                if same_id or same_name:
                    warnings.append({
                        "level": "yellow",
                        "code": "REPEAT_PART_REPAIR",
                        "message": f"部件「{raw_part}」在近 {repeat_days} 天内（{rp['date']}，单号 {rp['order_id']}）已修过，请注意质保与复修原因",
                    })
                    break

            verified_lines.append({
                "line_no": idx,
                "raw_part_name": raw_part,
                "raw_spec": raw_spec,
                "quantity": qty,
                "declared_unit_fen": decl_unit_fen,
                "declared_subtotal_fen": decl_sub_fen,
                "catalog_item_id": verified_cid,
                "external_supplier_id": verified_ext_id,
                "match_source": match_source,
                "catalog_unit_fen": cat_unit_fen,
                "catalog_subtotal_fen": cat_sub_fen,
                "overprice_fen": overprice_fen,
                "catalog_meta": cat_meta,
                "note": "；".join(note_parts),
            })

        declared_total_fen = _yuan_to_fen(declared_total_yuan)
        computed_total_fen = sum_declared_fen if has_any_declared_line else declared_total_fen
        catalog_total_fen = sum_catalog_fen if has_any_catalog else None

        # Order-level overprice check when only lumped declared_total_fen is provided
        order_overprice_fen: int | None = None
        if has_any_declared_line and catalog_total_fen is not None:
            order_overprice_fen = total_overprice_fen
        elif declared_total_fen is not None and catalog_total_fen is not None and verified_lines and all(l["catalog_subtotal_fen"] is not None for l in verified_lines):
            order_overprice_fen = declared_total_fen - catalog_total_fen
            if order_overprice_fen > 0:
                has_overprice = True

        if declared_total_fen is not None and has_any_declared_line and declared_total_fen != sum_declared_fen:
            warnings.append({
                "level": "yellow",
                "code": "TOTAL_MISMATCH",
                "message": f"申报合计 ¥{declared_total_fen/100:.2f} 与明细之和 ¥{sum_declared_fen/100:.2f} 不一致",
            })

        if has_overprice:
            warnings.append({
                "level": "red",
                "code": "OVERPRICE",
                "message": f"存在超合同价项（超价合计 ¥{(order_overprice_fen or 0)/100:.2f}）",
            })

        if has_unmatched_or_external:
            warnings.append({
                "level": "yellow",
                "code": "NON_CONTRACT_LINE",
                "message": "包含合同外/跨目录/未命中配件，需人工复核",
            })

        # Re-evaluate 12m repair-to-value INCLUDING current order amount
        if v_card and v_card["unit_original_value"] and v_card["unit_original_value"] > 0:
            this_order_fen = computed_total_fen or catalog_total_fen or 0
            projected_fen = v_card["recent_12m_repair_fen"] + this_order_fen
            proj_ratio = (projected_fen / 100.0) / v_card["unit_original_value"]
            rtv_red = float(rules.get("repair_to_value_red_ratio", 0.30))
            rtv_warn = float(rules.get("repair_to_value_warn_ratio", 0.15))
            if proj_ratio >= rtv_red and not any(w["code"] == "REPAIR_VALUE_RED" for w in warnings):
                warnings.append({
                    "level": "red",
                    "code": "REPAIR_VALUE_RED",
                    "message": f"计入本单后近12月累计维修达 ¥{projected_fen/100:,.2f}，占单车原值 {proj_ratio*100:.1f}%（超红线 {rtv_red*100:.0f}%）",
                })
            elif proj_ratio >= rtv_warn and not any(w["code"] in ("REPAIR_VALUE_WARN", "REPAIR_VALUE_RED") for w in warnings):
                warnings.append({
                    "level": "yellow",
                    "code": "REPAIR_VALUE_WARN",
                    "message": f"计入本单后近12月累计维修达 ¥{projected_fen/100:,.2f}，占单车原值 {proj_ratio*100:.1f}%（超预警线 {rtv_warn*100:.0f}%）",
                })

        # Deduplicate warnings by (code, message)
        uniq_warnings: list[dict[str, str]] = []
        seen_w: set[tuple[str, str]] = set()
        for w in warnings:
            k = (w["code"], w["message"])
            if k not in seen_w:
                seen_w.add(k)
                uniq_warnings.append(w)

        if any(w["level"] == "red" for w in uniq_warnings):
            traffic_light = "red"
        elif uniq_warnings or not verified_lines:
            traffic_light = "yellow"
        else:
            traffic_light = "green"

        green_max = int(rules.get("green_auto_approve_max_fen", 20000))
        effective_total = computed_total_fen if computed_total_fen is not None else (catalog_total_fen or 0)
        approval_status = "auto_approved" if (traffic_light == "green" and effective_total <= green_max) else "pending"

        order_id = f"RO-{ts[:10].replace('-', '')}-{uuid.uuid4().hex[:8].upper()}"
        org_id_snap = v_row["org_id"] if v_row else None
        org_name_snap = f"{org_row['dept']}/{org_row['project_name']}" if org_row else (v_row["raw_project"] if v_row else "")

        if save:
            with conn:
                conn.execute(
                    """
                    INSERT INTO repair_orders(
                        id, vehicle_id, org_id_snapshot, org_name_snapshot, raw_text,
                        reported_project, reported_shop, symptom,
                        declared_total_fen, computed_total_fen, catalog_total_fen, overprice_fen,
                        traffic_light, lifecycle_warnings_json, agent_trace_json,
                        approval_status, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        order_id,
                        v_row["id"] if v_row else None,
                        org_id_snap,
                        org_name_snap,
                        raw_text,
                        reported_project,
                        reported_shop,
                        symptom,
                        declared_total_fen,
                        computed_total_fen,
                        catalog_total_fen,
                        order_overprice_fen,
                        traffic_light,
                        json.dumps(uniq_warnings, ensure_ascii=False),
                        json.dumps(agent_trace or [], ensure_ascii=False),
                        approval_status,
                        ts,
                    ),
                )
                for l in verified_lines:
                    conn.execute(
                        """
                        INSERT INTO repair_order_lines(
                            order_id, line_no, raw_part_name, raw_spec, quantity,
                            declared_unit_fen, declared_subtotal_fen,
                            catalog_item_id, external_supplier_id, match_source,
                            catalog_unit_fen, catalog_subtotal_fen, overprice_fen, note
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            order_id, l["line_no"], l["raw_part_name"], l["raw_spec"], l["quantity"],
                            l["declared_unit_fen"], l["declared_subtotal_fen"],
                            l["catalog_item_id"], l["external_supplier_id"], l["match_source"],
                            l["catalog_unit_fen"], l["catalog_subtotal_fen"], l["overprice_fen"], l["note"],
                        ),
                    )

        return {
            "order_id": order_id,
            "saved": save,
            "vehicle_id": v_row["id"] if v_row else None,
            "vehicle": v_card,
            "org_id_snapshot": org_id_snap,
            "org_name_snapshot": org_name_snap,
            "reported_project": reported_project,
            "reported_shop": reported_shop,
            "symptom": symptom,
            "declared_total_yuan": _fen_to_yuan(declared_total_fen),
            "computed_total_yuan": _fen_to_yuan(computed_total_fen),
            "catalog_total_yuan": _fen_to_yuan(catalog_total_fen),
            "overprice_yuan": _fen_to_yuan(order_overprice_fen),
            "traffic_light": traffic_light,
            "approval_status": approval_status,
            "lifecycle_warnings": uniq_warnings,
            "lines": verified_lines,
            "agent_trace": agent_trace or [],
        }
    finally:
        conn.close()


# OpenAI / GLM Function Calling Schema for ONLY the 6 Atomic Tools
TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "find_vehicle",
            "description": "根据车牌号、完整颜色贴码（如浅蓝50/黄98/L32）或裸数字+车型/项目线索查找车辆，同时返回资产折旧和近60天维修史。",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "车牌、完整贴码或含数字与车型的车辆描述（如 '苏EZD139'、'L32'、'30号三轮车'、'50号四轮八桶车'、'2号二轮车'）"},
                    "project_hint": {"type": "string", "description": "报修原文中提到的项目名或片区名（如 '南丰镇区环卫'、'永联环卫'、'聚成苑新丰小区'），没有则留空"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_vehicle_catalog",
            "description": "按锁定的 vehicle_id 获取该车型大类+责任供应商的全量有效合同/招标价目清单（已剔除OCR异常价），用于语义对照选择精确的 catalog_item_id。",
            "parameters": {
                "type": "object",
                "properties": {
                    "vehicle_id": {"type": "string", "description": "find_vehicle 返回的精确 vehicle_id"},
                },
                "required": ["vehicle_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_other_suppliers",
            "description": "当某配件在当前车辆所属合同/招标目录中未找到时，跨其他签约供应商和其他车型大类检索参考价目。",
            "parameters": {
                "type": "object",
                "properties": {
                    "part_name": {"type": "string", "description": "配件关键词或规格（如 '防冻液'、'大灯泡'、'刹车块'、'气门嘴'）"},
                },
                "required": ["part_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_price_search",
            "description": "当本库所有合同和招标目录均未命中该配件时，调用智谱联网搜索获取真实市场报价和链接（搜不到返回空，严禁编造价格）。",
            "parameters": {
                "type": "object",
                "properties": {
                    "vehicle_type": {"type": "string", "description": "车辆类型（如 '电动三轮车'、'摩托车'）"},
                    "part_name": {"type": "string", "description": "配件名称"},
                    "spec": {"type": "string", "description": "规格型号（没有则留空）"},
                },
                "required": ["vehicle_type", "part_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "preview_asset_or_rule_change",
            "description": "预览 7 种组织/车辆资产变动（create_org/rename_org/merge_org/dissolve_org/transfer_vehicle/buy_vehicle/scrap_vehicle）或规则阈值调整（update_rule），返回变更前后影响预览和 draft_id，不直接写库。",
            "parameters": {
                "type": "object",
                "properties": {
                    "action": {
                        "type": "string",
                        "enum": [
                            "create_org", "rename_org", "merge_org", "dissolve_org",
                            "transfer_vehicle", "buy_vehicle", "scrap_vehicle", "update_vehicle", "update_rule",
                        ],
                    },
                    "params": {
                        "type": "object",
                        "description": (
                            "各 action 对应字段："
                            "create_org={dept, project_name, division?, aliases?}; "
                            "rename_org={project_name/org_id, new_project_name, new_dept?}; "
                            "merge_org={source_project, target_project}; "
                            "dissolve_org={project_name, transfer_to_project}; "
                            "transfer_vehicle={vehicle_id, to_project, note?}; "
                            "buy_vehicle={id, vehicle_type, project_name, model?, purchase_date?, inspection_due_date?, planned_scrap_date?, insurance_start_date?, insurance_due_date?, insurance_premium_yuan?, unit_original_value?, expected_life_months?}; "
                            "scrap_vehicle={vehicle_id, actual_scrap_date?, reason?}; "
                            "update_vehicle={vehicle_id, model?, purchase_date?, inspection_due_date?, planned_scrap_date?, actual_scrap_date?, insurance_start_date?, insurance_due_date?, insurance_premium_yuan?, claimed_this_year?, annual_claim_yuan?}; "
                            "update_rule={key, value, note?}（可用key: depreciation_warn_ratio, depreciation_retire_ratio, repair_to_value_warn_ratio, repair_to_value_red_ratio, repeat_part_days, green_auto_approve_max_fen, inspection_remind_days, insurance_remind_days, scrap_remind_days, supplier_routing）"
                        ),
                    },
                },
                "required": ["action", "params"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "commit_change",
            "description": "仅在用户明确确认预览结果后调用，提交 draft_id 正式写库并记录审计日志。",
            "parameters": {
                "type": "object",
                "properties": {
                    "draft_id": {"type": "string", "description": "preview_asset_or_rule_change 返回的草稿 ID"},
                },
                "required": ["draft_id"],
            },
        },
    },
]
