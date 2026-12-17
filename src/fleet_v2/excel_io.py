"""Excel export & re-import for fleet_v2 (`data/fleet.db`).

Exports a white-box multi-sheet Excel workbook closely matching the enterprise's
existing workbook layout (`车辆编号资产主表`, `组织架构`, `合同价目清单`, `维修台账明细`,
`变更与审计日志`, `规则配置`), complete with native Excel formulas (`=SUM`, `=COUNTA`,
subtotal/overprice formulas) and cell highlighting for anomalies.

Supports deterministic diff preview (`preview_excel_import`) and transactional
re-import (`import_fleet_workbook`) back into `data/fleet.db`.
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from . import DEFAULT_DB_PATH
from .db import TZ_SHANGHAI, get_conn, get_rules, init_db, now_iso, rebuild_fts, upsert_rule
from .etl_init import MODEL_3D_MAP, _org_id, _parse_sticker, add_months_iso
from .tools import _parse_iso_date, _parse_optional_bool_int, compute_vehicle_reminders

HEADER_FILL = PatternFill(start_color="1F4E78", end_color="1F4E78", fill_type="solid")
HEADER_FONT = Font(color="FFFFFF", bold=True, size=10)
SUMMARY_FILL = PatternFill(start_color="E9EDF4", end_color="E9EDF4", fill_type="solid")
SUMMARY_FONT = Font(bold=True, size=10)
WARN_FILL = PatternFill(start_color="FFF2CC", end_color="FFF2CC", fill_type="solid")
RED_FILL = PatternFill(start_color="FCE4D6", end_color="FCE4D6", fill_type="solid")
GREEN_FILL = PatternFill(start_color="E2EFDA", end_color="E2EFDA", fill_type="solid")

VEHICLE_HEADERS = [
    "资产编号(必填唯一)",
    "贴码颜色",
    "贴码数字",
    "车牌号",
    "车辆分类(机/非)",
    "所属部门",
    "所属项目",
    "车辆类型",
    "招标大类路由",
    "合同分类",
    "定点供应商",
    "使用状态",
    "财务资产编码",
    "资产类型",
    "单车资产原值",
    "预计寿命(月)",
    "已折旧寿命(月)",
    "单车净残值",
    "折旧比例",
    "启用日期",
    "保险到期日",
    "前轮规格",
    "后轮规格",
    "3D模型Key",
    "组织ID",
    "车辆型号",
    "购买日期",
    "年检日期",
    "计划报废日期",
    "实际报废日期",
    "保险起始日期",
    "保费金额(元)",
    "本年是否理赔",
    "年度理赔金额(元)",
]

# Customer's standard 16-column detail template (A-P exact order, see docs/10-FLEET-DETAIL-AND-GROUP-INPUT.md)
STANDARD_16COL_HEADERS = [
    "车辆编码",
    "车辆名称",
    "车辆型号",
    "购买日期",
    "年检日期",
    "计划报废日期",
    "实际报废日期",
    "保险起始日期",
    "保费金额",
    "本年是否理赔",
    "年度理赔金额",
    "累计维修金额",
    "本年度维修金额",
    "年均维修金额",
    "月均维修金额",
    "单次维修最高金额",
]

REMINDER_HEADERS = [
    "车辆编码",
    "车辆名称",
    "所属部门",
    "所属项目",
    "提醒类型",
    "到期日期",
    "剩余天数",
    "提前提醒阈值(天)",
    "级别",
    "提醒说明",
]

ORG_HEADERS = [
    "组织ID",
    "事业部名称",
    "部门/板块名称",
    "项目名称",
    "状态",
    "合并目标ID",
    "项目别名(逗号分隔)",
]

CATALOG_HEADERS = [
    "价目ID",
    "来源类型",
    "供应商",
    "合同归档号",
    "页码",
    "车辆大类",
    "物资名称",
    "规格型号",
    "品牌",
    "单位",
    "单价(元)",
    "质检标记",
    "分工内",
]

REPAIR_HEADERS = [
    "报修单号",
    "报修时间",
    "资产编号",
    "报修当下项目快照",
    "红黄绿灯",
    "审批状态",
    "行号",
    "报修配件原文",
    "规格",
    "数量",
    "申报单价(元)",
    "申报小计(元)",
    "合同单价(元)",
    "合同小计(元)",
    "超价(元)",
    "比价来源",
    "备注",
]

RULE_HEADERS = ["规则键", "当前值(JSON)", "说明", "更新时间"]
EVENT_HEADERS = ["日志来源", "事件/规则类型", "车辆ID", "原组织ID", "新组织ID", "变更详情", "备注", "时间"]


def _style_header(ws, headers: list[str]) -> None:
    ws.append(headers)
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(headers))}1"
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)


def _auto_fit(ws, max_width: int = 38) -> None:
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        best = 10
        for cell in col[:200]:
            val = "" if cell.value is None else str(cell.value)
            if val.startswith("="):
                val = "123456.78"
            # Approximate CJK width
            width = sum(2 if ord(ch) > 127 else 1 for ch in val) + 3
            if width > best:
                best = width
        ws.column_dimensions[col_letter].width = min(best, max_width)


def _fen_to_yuan(fen: int | None) -> float | None:
    if fen is None:
        return None
    return round(fen / 100.0, 2)


def _yuan_to_fen(val: Any) -> int | None:
    if val is None or str(val).strip() == "":
        return None
    dec = Decimal(str(val).strip())
    return int((dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def export_fleet_workbook(
    output_path: str | Path,
    db_path: str | Path = DEFAULT_DB_PATH,
) -> dict[str, Any]:
    """Export the full unified database into a white-box Excel workbook."""
    conn = get_conn(db_path)
    try:
        wb = openpyxl.Workbook()

        # 1. 车辆编号资产主表
        ws_veh = wb.active
        ws_veh.title = "车辆编号资产主表"
        _style_header(ws_veh, VEHICLE_HEADERS)
        v_rows = conn.execute(
            """
            SELECT v.*, o.dept AS org_dept, o.project_name AS org_project
            FROM vehicles v
            LEFT JOIN orgs o ON v.org_id = o.id
            ORDER BY v.is_motor DESC, v.id ASC
            """
        ).fetchall()
        for idx, v in enumerate(v_rows, start=2):
            ws_veh.append([
                v["id"],
                v["sticker_color"] or "",
                v["sticker_num"],
                v["plate"] or "",
                "机动车" if v["is_motor"] else "非机动车",
                v["org_dept"] or "",
                v["org_project"] or v["raw_project"] or "",
                v["vehicle_type"],
                v["tender_category"],
                v["contract_category"],
                v["assigned_supplier"],
                "在用" if v["status"] == "active" else "报废/停用",
                v["asset_code"],
                v["asset_type"],
                v["unit_original_value"],
                v["expected_life_months"],
                v["depreciated_months"],
                v["residual_value"],
                f'=IF(AND(ISNUMBER(P{idx}),P{idx}>0,ISNUMBER(Q{idx})),ROUND(Q{idx}/P{idx},4),"")',
                v["start_date"] or "",
                v["insurance_due_date"] or "",
                v["front_spec"],
                v["rear_spec"],
                v["model_3d_key"],
                v["org_id"] or "",
                v["model"] or "",
                v["purchase_date"] or "",
                v["inspection_due_date"] or "",
                v["planned_scrap_date"] or add_months_iso(v["start_date"], v["expected_life_months"]) or "",
                v["actual_scrap_date"] or "",
                v["insurance_start_date"] or "",
                _fen_to_yuan(v["insurance_premium_fen"]),
                "" if v["claimed_this_year"] is None else ("是" if v["claimed_this_year"] else "否"),
                _fen_to_yuan(v["annual_claim_fen"]),
            ])
            if v["status"] == "scrapped":
                ws_veh.cell(row=idx, column=12).fill = RED_FILL
            elif v["expected_life_months"] and v["depreciated_months"] is not None:
                if v["depreciated_months"] >= v["expected_life_months"]:
                    ws_veh.cell(row=idx, column=19).fill = WARN_FILL

        if v_rows:
            sum_row = len(v_rows) + 2
            ws_veh.cell(row=sum_row, column=1, value="合计/统计")
            ws_veh.cell(row=sum_row, column=2, value=f"=COUNTA(A2:A{sum_row - 1})")
            ws_veh.cell(row=sum_row, column=15, value=f"=SUM(O2:O{sum_row - 1})")
            ws_veh.cell(row=sum_row, column=18, value=f"=SUM(R2:R{sum_row - 1})")
            for c in range(1, len(VEHICLE_HEADERS) + 1):
                ws_veh.cell(row=sum_row, column=c).fill = SUMMARY_FILL
                ws_veh.cell(row=sum_row, column=c).font = SUMMARY_FONT

        # 2. 组织架构
        ws_org = wb.create_sheet("组织架构")
        _style_header(ws_org, ORG_HEADERS)
        org_rows = conn.execute("SELECT * FROM orgs ORDER BY dept, project_name").fetchall()
        for idx, o in enumerate(org_rows, start=2):
            aliases = json.loads(o["aliases_json"] or "[]")
            ws_org.append([
                o["id"],
                o["division"],
                o["dept"],
                o["project_name"],
                o["status"],
                o["merged_into_id"] or "",
                ", ".join(aliases),
            ])
            if o["status"] != "active":
                ws_org.cell(row=idx, column=5).fill = WARN_FILL

        # 3. 合同价目清单
        ws_cat = wb.create_sheet("合同价目清单")
        _style_header(ws_cat, CATALOG_HEADERS)
        cat_rows = conn.execute("SELECT * FROM catalog_items ORDER BY source_type, supplier, vehicle_category, id").fetchall()
        for idx, c in enumerate(cat_rows, start=2):
            ws_cat.append([
                c["id"],
                "机动车招标" if c["source_type"] == "motor" else "非机动车合同",
                c["supplier"],
                c["contract_no"],
                c["page_no"],
                c["vehicle_category"],
                c["part_name"],
                c["spec"],
                c["brand"],
                c["unit"],
                _fen_to_yuan(c["unit_price_fen"]),
                c["quality_flag"],
                "是" if c["in_scope"] else "否",
            ])
            if c["quality_flag"] == "ocr_price_anomaly":
                ws_cat.cell(row=idx, column=12).fill = RED_FILL
            elif c["quality_flag"] == "unit_missing":
                ws_cat.cell(row=idx, column=12).fill = WARN_FILL

        # 4. 维修台账明细
        ws_rep = wb.create_sheet("维修台账明细")
        _style_header(ws_rep, REPAIR_HEADERS)
        rep_rows = conn.execute(
            """
            SELECT r.id AS order_id, r.created_at, r.vehicle_id, r.org_name_snapshot,
                   r.traffic_light, r.approval_status,
                   l.line_no, l.raw_part_name, l.raw_spec, l.quantity,
                   l.declared_unit_fen, l.declared_subtotal_fen,
                   l.catalog_unit_fen, l.catalog_subtotal_fen,
                   l.overprice_fen, l.match_source, l.note
            FROM repair_orders r
            LEFT JOIN repair_order_lines l ON r.id = l.order_id
            ORDER BY r.created_at DESC, r.id, l.line_no
            """
        ).fetchall()
        for idx, r in enumerate(rep_rows, start=2):
            ws_rep.append([
                r["order_id"],
                r["created_at"],
                r["vehicle_id"] or "",
                r["org_name_snapshot"] or "",
                r["traffic_light"],
                r["approval_status"],
                r["line_no"] or 1,
                r["raw_part_name"] or "",
                r["raw_spec"] or "",
                r["quantity"] if r["quantity"] is not None else 1,
                _fen_to_yuan(r["declared_unit_fen"]),
                f'=IF(AND(ISNUMBER(J{idx}),ISNUMBER(K{idx})),ROUND(J{idx}*K{idx},2),"")',
                _fen_to_yuan(r["catalog_unit_fen"]),
                f'=IF(AND(ISNUMBER(J{idx}),ISNUMBER(M{idx})),ROUND(J{idx}*M{idx},2),"")',
                f'=IF(AND(ISNUMBER(L{idx}),ISNUMBER(N{idx})),ROUND(L{idx}-N{idx},2),"")',
                r["match_source"] or "",
                r["note"] or "",
            ])
            light_cell = ws_rep.cell(row=idx, column=5)
            if r["traffic_light"] == "red":
                light_cell.fill = RED_FILL
            elif r["traffic_light"] == "yellow":
                light_cell.fill = WARN_FILL
            else:
                light_cell.fill = GREEN_FILL

        if rep_rows:
            srow = len(rep_rows) + 2
            ws_rep.cell(row=srow, column=1, value="合计")
            ws_rep.cell(row=srow, column=12, value=f"=SUM(L2:L{srow - 1})")
            ws_rep.cell(row=srow, column=14, value=f"=SUM(N2:N{srow - 1})")
            ws_rep.cell(row=srow, column=15, value=f"=SUM(O2:O{srow - 1})")
            for c in range(1, len(REPAIR_HEADERS) + 1):
                ws_rep.cell(row=srow, column=c).fill = SUMMARY_FILL
                ws_rep.cell(row=srow, column=c).font = SUMMARY_FONT

        # 5. 变更与审计日志
        ws_evt = wb.create_sheet("变更与审计日志")
        _style_header(ws_evt, EVENT_HEADERS)
        for ev in conn.execute("SELECT * FROM asset_events ORDER BY id DESC").fetchall():
            ws_evt.append([
                "资产/组织变动", ev["event_type"], ev["vehicle_id"] or "",
                ev["from_org_id"] or "", ev["to_org_id"] or "",
                ev["payload_json"], ev["note"], ev["created_at"],
            ])
        for rl in conn.execute("SELECT * FROM rule_audit_logs ORDER BY id DESC").fetchall():
            ws_evt.append([
                "规则变更", rl["rule_key"], "", "", "",
                f"{rl['old_value_json']} -> {rl['new_value_json']}",
                rl["note"], rl["created_at"],
            ])

        # 6. 规则配置
        ws_rule = wb.create_sheet("规则配置")
        _style_header(ws_rule, RULE_HEADERS)
        for rl in conn.execute("SELECT * FROM app_rules ORDER BY key").fetchall():
            ws_rule.append([rl["key"], rl["value_json"], rl["description"], rl["updated_at"]])

        for ws in wb.worksheets:
            _auto_fit(ws)

        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        wb.save(out)
        return {
            "output_path": str(out.resolve()),
            "vehicles_exported": len(v_rows),
            "orgs_exported": len(org_rows),
            "catalog_items_exported": len(cat_rows),
            "repair_lines_exported": len(rep_rows),
        }
    finally:
        conn.close()


def _parse_workbook_changes(xlsx_path: str | Path, conn) -> dict[str, Any]:
    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    result: dict[str, Any] = {
        "orgs": {"add": [], "update": []},
        "vehicles": {"add": [], "update": []},
        "catalog_items": {"add": [], "update": []},
        "rules": {"update": []},
        "warnings": [],
    }
    try:
        existing_orgs = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM orgs").fetchall()}
        org_by_proj = {r["project_name"]: r["id"] for r in existing_orgs.values()}
        existing_vehicles = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM vehicles").fetchall()}
        existing_catalog = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM catalog_items").fetchall()}
        existing_rules = {r["key"]: r["value_json"] for r in conn.execute("SELECT key, value_json FROM app_rules").fetchall()}

        # Sheet: 组织架构 (or Sheet1 with 事业部名称/部门/板块名称/项目名称)
        if "组织架构" in wb.sheetnames:
            ws = wb["组织架构"]
            rows = ws.values
            headers = next(rows, None) or ()
            for raw in rows:
                rec = dict(zip(headers, raw))
                dept = str(rec.get("部门/板块名称") or "").strip()
                proj = str(rec.get("项目名称") or "").strip()
                if not dept and not proj:
                    continue
                oid = str(rec.get("组织ID") or "").strip() or _org_id(dept or "待归类板块", proj or dept)
                aliases_str = str(rec.get("项目别名(逗号分隔)") or "").strip()
                aliases = [a.strip() for a in re.split(r"[,，、;；]+", aliases_str) if a.strip()]
                status = str(rec.get("状态") or "active").strip()
                if status not in ("active", "merged", "dissolved"):
                    status = "active"
                payload = {
                    "id": oid,
                    "division": str(rec.get("事业部名称") or "").strip(),
                    "dept": dept or "待归类板块",
                    "project_name": proj or dept,
                    "status": status,
                    "merged_into_id": str(rec.get("合并目标ID") or "").strip() or None,
                    "aliases_json": json.dumps(aliases, ensure_ascii=False),
                }
                org_by_proj[payload["project_name"]] = oid
                if oid not in existing_orgs:
                    result["orgs"]["add"].append(payload)
                else:
                    cur = existing_orgs[oid]
                    if any(cur.get(k) != payload[k] for k in ("division", "dept", "project_name", "status", "merged_into_id", "aliases_json")):
                        result["orgs"]["update"].append(payload)

        # Sheet: 车辆编号资产主表 (supports both fleet_v2 export AND legacy prefill workbook!)
        if "车辆编号资产主表" in wb.sheetnames:
            ws = wb["车辆编号资产主表"]
            rows = ws.values
            headers = next(rows, None) or ()
            for raw in rows:
                rec = dict(zip(headers, raw))
                vid = str(rec.get("资产编号(必填唯一)") or "").strip()
                if not vid or vid in {"合计", "合计/统计"}:
                    continue
                plate = str(rec.get("车牌号") or "").strip().upper() or None
                if plate == "/":
                    plate = None
                kind_str = str(rec.get("车辆分类(机/非)") or "").strip()
                is_motor = 1 if kind_str == "机动车" else (0 if kind_str == "非机动车" else (1 if (plate and vid == plate) else 0))
                s_code, s_color, s_num = _parse_sticker(vid, plate, bool(is_motor))
                if rec.get("贴码颜色"):
                    s_color = str(rec["贴码颜色"]).strip()
                if rec.get("贴码数字") is not None and str(rec["贴码数字"]).strip() != "":
                    try:
                        s_num = int(rec["贴码数字"])
                    except Exception:
                        pass

                raw_proj = str(rec.get("所属项目") or "").strip()
                org_id = str(rec.get("组织ID") or "").strip() or org_by_proj.get(raw_proj) or "org_unlinked"
                status_raw = str(rec.get("使用状态") or "在用").strip()
                status = "scrapped" if status_raw in {"停用", "报废", "报废/停用", "scrapped"} else "active"
                vtype = str(rec.get("车辆类型") or "").strip()
                payload = {
                    "id": vid,
                    "sticker_code": s_code,
                    "sticker_color": s_color,
                    "sticker_num": s_num,
                    "plate": plate,
                    "is_motor": is_motor,
                    "vehicle_type": vtype,
                    "tender_category": "".join(str(rec.get("招标大类路由") or "").split()),
                    "contract_category": str(rec.get("合同分类") or "").strip() or "".join(str(rec.get("招标大类路由") or "").split()),
                    "assigned_supplier": str(rec.get("定点供应商") or "").strip(),
                    "org_id": org_id,
                    "raw_project": raw_proj,
                    "status": status,
                    "asset_code": str(rec.get("财务资产编码") or "").strip(),
                    "asset_type": str(rec.get("资产类型") or "").strip(),
                    "unit_original_value": float(rec["单车资产原值"]) if isinstance(rec.get("单车资产原值"), (int, float)) else None,
                    "expected_life_months": int(rec["预计寿命(月)"]) if isinstance(rec.get("预计寿命(月)"), (int, float)) else None,
                    "depreciated_months": int(rec["已折旧寿命(月)"]) if isinstance(rec.get("已折旧寿命(月)"), (int, float)) else None,
                    "residual_value": float(rec["单车净残值"]) if isinstance(rec.get("单车净残值"), (int, float)) else None,
                    "start_date": _parse_iso_date(rec.get("启用日期")),
                    "purchase_date": _parse_iso_date(rec.get("购买日期")),
                    "inspection_due_date": _parse_iso_date(rec.get("年检日期")),
                    "planned_scrap_date": _parse_iso_date(rec.get("计划报废日期")),
                    "actual_scrap_date": _parse_iso_date(rec.get("实际报废日期")),
                    "insurance_start_date": _parse_iso_date(rec.get("保险起始日期")),
                    "insurance_due_date": _parse_iso_date(rec.get("保险到期日")),
                    "insurance_premium_fen": _yuan_to_fen(rec.get("保费金额(元)") if rec.get("保费金额(元)") is not None else rec.get("保费金额")),
                    "claimed_this_year": _parse_optional_bool_int(rec.get("本年是否理赔")),
                    "annual_claim_fen": _yuan_to_fen(rec.get("年度理赔金额(元)") if rec.get("年度理赔金额(元)") is not None else rec.get("年度理赔金额")),
                    "model": str(rec.get("车辆型号") or "").strip(),
                    "front_spec": str(rec.get("前轮规格") or "").strip(),
                    "rear_spec": str(rec.get("后轮规格") or "").strip(),
                    "model_3d_key": str(rec.get("3D模型Key") or "").strip() or MODEL_3D_MAP.get(vtype, "generic_vehicle"),
                }
                if vid not in existing_vehicles:
                    result["vehicles"]["add"].append(payload)
                else:
                    cur = existing_vehicles[vid]
                    changed = any(
                        cur.get(k) != payload[k]
                        for k in (
                            "sticker_color", "sticker_num", "plate", "vehicle_type", "model",
                            "tender_category", "contract_category", "assigned_supplier",
                            "org_id", "status", "unit_original_value", "expected_life_months",
                            "depreciated_months", "residual_value", "start_date", "purchase_date",
                            "inspection_due_date", "planned_scrap_date", "actual_scrap_date",
                            "insurance_start_date", "insurance_due_date", "insurance_premium_fen",
                            "claimed_this_year", "annual_claim_fen",
                            "front_spec", "rear_spec", "model_3d_key",
                        )
                    )
                    if changed:
                        result["vehicles"]["update"].append(payload)

        # Sheet: 合同价目清单
        if "合同价目清单" in wb.sheetnames:
            ws = wb["合同价目清单"]
            rows = ws.values
            headers = next(rows, None) or ()
            for raw in rows:
                rec = dict(zip(headers, raw))
                part_name = str(rec.get("物资名称") or "").strip()
                if not part_name:
                    continue
                cid_raw = rec.get("价目ID")
                cid = int(cid_raw) if isinstance(cid_raw, (int, float)) else None
                src_label = str(rec.get("来源类型") or "").strip()
                src_type = "motor" if "机动" in src_label and "非" not in src_label else ("motor" if src_label == "motor" else "nonmotor")
                qflag = str(rec.get("质检标记") or "ok").strip()
                if qflag not in ("ok", "ocr_price_anomaly", "unit_missing"):
                    qflag = "ok"
                payload = {
                    "id": cid,
                    "source_type": src_type,
                    "supplier": str(rec.get("供应商") or "").strip(),
                    "contract_no": str(rec.get("合同归档号") or "EXCEL-IMPORT").strip(),
                    "page_no": int(rec["页码"]) if isinstance(rec.get("页码"), (int, float)) else None,
                    "vehicle_category": "".join(str(rec.get("车辆大类") or "").split()),
                    "part_name": part_name,
                    "spec": str(rec.get("规格型号") or "").strip(),
                    "brand": str(rec.get("品牌") or "").strip(),
                    "unit": str(rec.get("单位") or "").strip(),
                    "unit_price_fen": _yuan_to_fen(rec.get("单价(元)")),
                    "quality_flag": qflag,
                    "in_scope": 1 if str(rec.get("分工内") or "是").strip() in {"是", "1", "true", "True"} else 0,
                }
                if cid and cid in existing_catalog:
                    cur = existing_catalog[cid]
                    if any(
                        cur.get(k) != payload[k]
                        for k in ("supplier", "vehicle_category", "part_name", "spec", "brand", "unit", "unit_price_fen", "quality_flag", "in_scope")
                    ):
                        result["catalog_items"]["update"].append(payload)
                else:
                    result["catalog_items"]["add"].append(payload)

        # Sheet: 规则配置
        if "规则配置" in wb.sheetnames:
            ws = wb["规则配置"]
            rows = ws.values
            headers = next(rows, None) or ()
            for raw in rows:
                rec = dict(zip(headers, raw))
                key = str(rec.get("规则键") or "").strip()
                val_str = str(rec.get("当前值(JSON)") or "").strip()
                if not key or not val_str:
                    continue
                try:
                    parsed = json.loads(val_str)
                except json.JSONDecodeError:
                    result["warnings"].append(f"规则 {key} JSON 格式无效，已跳过: {val_str}")
                    continue
                norm_json = json.dumps(parsed, ensure_ascii=False)
                if existing_rules.get(key) != norm_json:
                    result["rules"]["update"].append({
                        "key": key,
                        "value": parsed,
                        "description": str(rec.get("说明") or "").strip(),
                    })
    finally:
        wb.close()
    return result


def preview_excel_import(xlsx_path: str | Path, db_path: str | Path = DEFAULT_DB_PATH) -> dict[str, Any]:
    conn = init_db(db_path)
    try:
        diff = _parse_workbook_changes(xlsx_path, conn)
        return {
            "source_file": str(Path(xlsx_path).resolve()),
            "summary": {
                "orgs_add": len(diff["orgs"]["add"]),
                "orgs_update": len(diff["orgs"]["update"]),
                "vehicles_add": len(diff["vehicles"]["add"]),
                "vehicles_update": len(diff["vehicles"]["update"]),
                "catalog_add": len(diff["catalog_items"]["add"]),
                "catalog_update": len(diff["catalog_items"]["update"]),
                "rules_update": len(diff["rules"]["update"]),
            },
            "warnings": diff["warnings"],
            "details": diff,
        }
    finally:
        conn.close()


def import_fleet_workbook(
    xlsx_path: str | Path,
    db_path: str | Path = DEFAULT_DB_PATH,
    note: str = "Excel 导入同步",
) -> dict[str, Any]:
    """Atomically apply Excel changes to fleet.db and record audit logs."""
    conn = init_db(db_path)
    ts = now_iso()
    try:
        diff = _parse_workbook_changes(xlsx_path, conn)
        with conn:
            for o in diff["orgs"]["add"] + diff["orgs"]["update"]:
                conn.execute(
                    """
                    INSERT INTO orgs(id, division, dept, project_name, status, merged_into_id, aliases_json, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        division=excluded.division, dept=excluded.dept,
                        project_name=excluded.project_name, status=excluded.status,
                        merged_into_id=excluded.merged_into_id, aliases_json=excluded.aliases_json,
                        updated_at=excluded.updated_at
                    """,
                    (o["id"], o["division"], o["dept"], o["project_name"], o["status"], o["merged_into_id"], o["aliases_json"], ts),
                )

            for v in diff["vehicles"]["add"] + diff["vehicles"]["update"]:
                conn.execute(
                    """
                    INSERT INTO vehicles(
                        id, sticker_code, sticker_color, sticker_num, plate, is_motor,
                        vehicle_type, model, tender_category, contract_category, assigned_supplier,
                        org_id, raw_project, status, asset_code, asset_type,
                        unit_original_value, expected_life_months, depreciated_months, residual_value,
                        start_date, purchase_date, inspection_due_date, planned_scrap_date, actual_scrap_date,
                        insurance_start_date, insurance_due_date, insurance_premium_fen,
                        claimed_this_year, annual_claim_fen, front_spec, rear_spec, model_3d_key, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        sticker_code=excluded.sticker_code, sticker_color=excluded.sticker_color,
                        sticker_num=excluded.sticker_num, plate=excluded.plate,
                        is_motor=excluded.is_motor, vehicle_type=excluded.vehicle_type,
                        model=excluded.model,
                        tender_category=excluded.tender_category, contract_category=excluded.contract_category,
                        assigned_supplier=excluded.assigned_supplier, org_id=excluded.org_id,
                        raw_project=excluded.raw_project, status=excluded.status,
                        asset_code=excluded.asset_code, asset_type=excluded.asset_type,
                        unit_original_value=excluded.unit_original_value,
                        expected_life_months=excluded.expected_life_months,
                        depreciated_months=excluded.depreciated_months,
                        residual_value=excluded.residual_value,
                        start_date=excluded.start_date,
                        purchase_date=excluded.purchase_date,
                        inspection_due_date=excluded.inspection_due_date,
                        planned_scrap_date=excluded.planned_scrap_date,
                        actual_scrap_date=excluded.actual_scrap_date,
                        insurance_start_date=excluded.insurance_start_date,
                        insurance_due_date=excluded.insurance_due_date,
                        insurance_premium_fen=excluded.insurance_premium_fen,
                        claimed_this_year=excluded.claimed_this_year,
                        annual_claim_fen=excluded.annual_claim_fen,
                        front_spec=excluded.front_spec, rear_spec=excluded.rear_spec,
                        model_3d_key=excluded.model_3d_key, updated_at=excluded.updated_at
                    """,
                    (
                        v["id"], v["sticker_code"], v["sticker_color"], v["sticker_num"], v["plate"],
                        v["is_motor"], v["vehicle_type"], v.get("model", ""), v["tender_category"], v["contract_category"],
                        v["assigned_supplier"], v["org_id"], v["raw_project"], v["status"],
                        v["asset_code"], v["asset_type"], v["unit_original_value"],
                        v["expected_life_months"], v["depreciated_months"], v["residual_value"],
                        v["start_date"], v.get("purchase_date"), v.get("inspection_due_date"),
                        v.get("planned_scrap_date"), v.get("actual_scrap_date"),
                        v.get("insurance_start_date"), v["insurance_due_date"], v.get("insurance_premium_fen"),
                        v.get("claimed_this_year"), v.get("annual_claim_fen"),
                        v["front_spec"], v["rear_spec"], v["model_3d_key"], ts,
                    ),
                )

            for c in diff["catalog_items"]["update"]:
                conn.execute(
                    """
                    UPDATE catalog_items SET
                        supplier=?, vehicle_category=?, part_name=?, spec=?, brand=?,
                        unit=?, unit_price_fen=?, quality_flag=?, in_scope=?, updated_at=?
                    WHERE id=?
                    """,
                    (
                        c["supplier"], c["vehicle_category"], c["part_name"], c["spec"],
                        c["brand"], c["unit"], c["unit_price_fen"], c["quality_flag"],
                        c["in_scope"], ts, c["id"],
                    ),
                )

            for c in diff["catalog_items"]["add"]:
                conn.execute(
                    """
                    INSERT INTO catalog_items(
                        source_type, supplier, contract_no, source_row, page_no,
                        vehicle_category, part_name, spec, brand, unit,
                        unit_price_fen, quality_flag, in_scope, ocr_conf, raw_flags, updated_at
                    ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'excel_import', ?)
                    """,
                    (
                        c["source_type"], c["supplier"], c["contract_no"], c["page_no"],
                        c["vehicle_category"], c["part_name"], c["spec"], c["brand"],
                        c["unit"], c["unit_price_fen"], c["quality_flag"], c["in_scope"], ts,
                    ),
                )

            for r in diff["rules"]["update"]:
                upsert_rule(conn, r["key"], r["value"], description=r["description"], note=note, log_audit=True)

            if diff["catalog_items"]["add"] or diff["catalog_items"]["update"]:
                rebuild_fts(conn)

            summary = {
                "orgs_add": len(diff["orgs"]["add"]),
                "orgs_update": len(diff["orgs"]["update"]),
                "vehicles_add": len(diff["vehicles"]["add"]),
                "vehicles_update": len(diff["vehicles"]["update"]),
                "catalog_add": len(diff["catalog_items"]["add"]),
                "catalog_update": len(diff["catalog_items"]["update"]),
                "rules_update": len(diff["rules"]["update"]),
            }
            if any(summary.values()):
                conn.execute(
                    """
                    INSERT INTO asset_events(event_type, payload_json, note, created_at)
                    VALUES ('excel_import', ?, ?, ?)
                    """,
                    (json.dumps({"file": Path(xlsx_path).name, **summary}, ensure_ascii=False), note, ts),
                )
        return {"committed": True, "summary": summary, "warnings": diff["warnings"]}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Standard 16-Column Customer Template Export & Import (A-P exact order)
# ---------------------------------------------------------------------------

def _repair_stats_by_vehicle(conn, as_of_date: date) -> dict[str, dict[str, Any]]:
    """Aggregate repair order spend strictly at the order level (never by single line item)."""
    year_prefix = f"{as_of_date.year:04d}-"
    as_of_end = f"{as_of_date.isoformat()}T23:59:59+99:99"
    rows = conn.execute(
        """
        SELECT vehicle_id, created_at,
               COALESCE(computed_total_fen, declared_total_fen, catalog_total_fen, 0) AS order_fen
        FROM repair_orders
        WHERE vehicle_id IS NOT NULL
          AND approval_status != 'rejected'
          AND created_at <= ?
        """,
        (as_of_end,),
    ).fetchall()
    by_v: dict[str, dict[str, Any]] = {}
    for r in rows:
        vid = r["vehicle_id"]
        amt = int(r["order_fen"] or 0)
        st = by_v.setdefault(vid, {"lifetime_fen": 0, "annual_fen": 0, "max_order_fen": 0, "order_count": 0, "years": set(), "months": set()})
        st["lifetime_fen"] += amt
        st["order_count"] += 1
        if amt > st["max_order_fen"]:
            st["max_order_fen"] = amt
        created = str(r["created_at"] or "")
        if created.startswith(year_prefix):
            st["annual_fen"] += amt
        if len(created) >= 7:
            st["years"].add(created[:4])
            st["months"].add(created[:7])
    return by_v


def export_standard_16col_workbook(
    output_path: str | Path,
    db_path: str | Path = DEFAULT_DB_PATH,
    *,
    dept: str | None = None,
    project: str | None = None,
    as_of: str | None = None,
) -> dict[str, Any]:
    """Export the customer's standard 16-column Excel template (`详细信息界面` + `到期提醒清单`)."""
    conn = init_db(db_path)
    try:
        as_of_dt = date.fromisoformat(as_of[:10]) if as_of else datetime.now(TZ_SHANGHAI).date()
        rules = get_rules(conn)
        rep_stats = _repair_stats_by_vehicle(conn, as_of_dt)

        where = ["1=1"]
        params: list[Any] = []
        if dept:
            where.append("o.dept = ?")
            params.append(dept)
        if project:
            where.append("(o.project_name = ? OR v.raw_project = ?)")
            params.extend([project, project])

        v_rows = conn.execute(
            f"""
            SELECT v.*, o.dept AS org_dept, o.project_name AS org_project
            FROM vehicles v
            LEFT JOIN orgs o ON v.org_id = o.id
            WHERE {' AND '.join(where)}
            ORDER BY v.is_motor DESC, v.id ASC
            """,
            params,
        ).fetchall()

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "详细信息界面"
        _style_header(ws, STANDARD_16COL_HEADERS)

        all_reminders: list[list[Any]] = []
        for idx, v in enumerate(v_rows, start=2):
            planned, rems = compute_vehicle_reminders(v, rules, today_date=as_of_dt)
            for rm in rems:
                all_reminders.append([
                    v["id"],
                    v["vehicle_type"],
                    v["org_dept"] or "",
                    v["org_project"] or v["raw_project"] or "",
                    rm["kind"],
                    rm["due_date"],
                    rm["days_left"],
                    rm["threshold_days"],
                    rm["level"],
                    rm["message"],
                ])

            st = rep_stats.get(v["id"])
            lifetime_yuan = _fen_to_yuan(st["lifetime_fen"]) if st else None
            annual_yuan = _fen_to_yuan(st["annual_fen"]) if st else None
            max_order_yuan = _fen_to_yuan(st["max_order_fen"]) if st else None
            # Only compute year/month averages when vehicle has active service duration or repair records
            year_avg_yuan: float | None = None
            month_avg_yuan: float | None = None
            if st and st["order_count"] > 0:
                ref_start = v["purchase_date"] or v["start_date"]
                months_active: float | None = None
                if ref_start:
                    try:
                        sd = date.fromisoformat(str(ref_start)[:10])
                        end_d = date.fromisoformat(str(v["actual_scrap_date"])[:10]) if v["actual_scrap_date"] else as_of_dt
                        days_span = max(1, (end_d - sd).days)
                        months_active = max(1.0, days_span / 30.4375)
                    except ValueError:
                        months_active = None
                if months_active is None:
                    months_active = float(max(1, len(st["months"])))
                month_avg_yuan = round((st["lifetime_fen"] / 100.0) / months_active, 2)
                years_active = max(1.0, months_active / 12.0)
                year_avg_yuan = round((st["lifetime_fen"] / 100.0) / years_active, 2)

            claimed_str = "" if v["claimed_this_year"] is None else ("是" if v["claimed_this_year"] else "否")
            ws.append([
                v["id"],
                v["vehicle_type"],
                v["model"] or "",
                v["purchase_date"] or "",
                v["inspection_due_date"] or "",
                planned or "",
                v["actual_scrap_date"] or "",
                v["insurance_start_date"] or "",
                _fen_to_yuan(v["insurance_premium_fen"]),
                claimed_str,
                _fen_to_yuan(v["annual_claim_fen"]),
                lifetime_yuan,
                annual_yuan,
                year_avg_yuan,
                month_avg_yuan,
                max_order_yuan,
            ])
            if v["status"] == "scrapped" or v["actual_scrap_date"]:
                ws.cell(row=idx, column=7).fill = RED_FILL
            elif any(rm["kind"] == "inspection" for rm in rems):
                ws.cell(row=idx, column=5).fill = WARN_FILL
            if any(rm["kind"] == "planned_scrap" for rm in rems):
                ws.cell(row=idx, column=6).fill = WARN_FILL

        if v_rows:
            srow = len(v_rows) + 2
            ws.cell(row=srow, column=1, value="合计")
            ws.cell(row=srow, column=2, value=f"=COUNTA(A2:A{srow - 1})")
            ws.cell(row=srow, column=9, value=f"=SUM(I2:I{srow - 1})")
            ws.cell(row=srow, column=11, value=f"=SUM(K2:K{srow - 1})")
            ws.cell(row=srow, column=12, value=f"=SUM(L2:L{srow - 1})")
            ws.cell(row=srow, column=13, value=f"=SUM(M2:M{srow - 1})")
            ws.cell(row=srow, column=16, value=f"=MAX(P2:P{srow - 1})")
            for c in range(1, len(STANDARD_16COL_HEADERS) + 1):
                ws.cell(row=srow, column=c).fill = SUMMARY_FILL
                ws.cell(row=srow, column=c).font = SUMMARY_FONT

        ws_rem = wb.create_sheet("到期提醒清单")
        _style_header(ws_rem, REMINDER_HEADERS)
        for idx, row in enumerate(all_reminders, start=2):
            ws_rem.append(row)
            ws_rem.cell(row=idx, column=9).fill = RED_FILL if row[8] == "red" else WARN_FILL

        for sheet in wb.worksheets:
            _auto_fit(sheet)

        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        wb.save(out)
        return {
            "output_path": str(out.resolve()),
            "as_of": as_of_dt.isoformat(),
            "columns": len(STANDARD_16COL_HEADERS),
            "vehicles_exported": len(v_rows),
            "reminders_count": len(all_reminders),
        }
    finally:
        conn.close()


def _parse_standard_16col(xlsx_path: str | Path, conn) -> dict[str, Any]:
    wb = openpyxl.load_workbook(xlsx_path, read_only=True, data_only=True)
    diff: dict[str, Any] = {"add": [], "update": [], "warnings": []}
    try:
        ws = wb["详细信息界面"] if "详细信息界面" in wb.sheetnames else wb.active
        rows = ws.values
        headers = next(rows, None) or ()
        if "车辆编码" not in headers:
            raise ValueError(f"未在工作表 {ws.title!r} 首行检测到标准 16 列必需字段「车辆编码」")

        existing = {r["id"]: dict(r) for r in conn.execute("SELECT * FROM vehicles").fetchall()}
        for row_idx, raw in enumerate(rows, start=2):
            rec = dict(zip(headers, raw))
            vid = str(rec.get("车辆编码") or "").strip()
            if not vid or vid in {"合计", "总计", "合计/统计"}:
                continue
            try:
                purchase_date = _parse_iso_date(rec.get("购买日期"))
                inspection_due_date = _parse_iso_date(rec.get("年检日期"))
                planned_scrap_date = _parse_iso_date(rec.get("计划报废日期"))
                actual_scrap_date = _parse_iso_date(rec.get("实际报废日期"))
                insurance_start_date = _parse_iso_date(rec.get("保险起始日期"))
                insurance_premium_fen = _yuan_to_fen(rec.get("保费金额"))
                claimed_this_year = _parse_optional_bool_int(rec.get("本年是否理赔"))
                annual_claim_fen = _yuan_to_fen(rec.get("年度理赔金额"))
            except Exception as exc:
                diff["warnings"].append(f"第 {row_idx} 行（{vid}）字段解析失败，已跳过：{exc}")
                continue

            vname = str(rec.get("车辆名称") or "").strip()
            vmodel = str(rec.get("车辆型号") or "").strip()
            # Only A-K master/lifecycle/insurance fields are imported; L-P derived repair stats are never overwritten!
            payload = {
                "id": vid,
                "vehicle_type": vname,
                "model": vmodel,
                "purchase_date": purchase_date,
                "inspection_due_date": inspection_due_date,
                "planned_scrap_date": planned_scrap_date,
                "actual_scrap_date": actual_scrap_date,
                "insurance_start_date": insurance_start_date,
                "insurance_premium_fen": insurance_premium_fen,
                "claimed_this_year": claimed_this_year,
                "annual_claim_fen": annual_claim_fen,
            }
            if vid not in existing:
                s_code, s_color, s_num = _parse_sticker(vid, None, False)
                payload.update({
                    "sticker_code": s_code,
                    "sticker_color": s_color,
                    "sticker_num": s_num,
                    "status": "scrapped" if actual_scrap_date else "active",
                    "model_3d_key": MODEL_3D_MAP.get(vname, "generic_vehicle"),
                })
                diff["add"].append(payload)
            else:
                cur = existing[vid]
                # Preserve existing vehicle_type if blank in import
                if not payload["vehicle_type"]:
                    payload["vehicle_type"] = cur["vehicle_type"]
                new_status = "scrapped" if actual_scrap_date else cur["status"]
                payload["status"] = new_status
                changed = any(
                    cur.get(k) != payload[k]
                    for k in (
                        "vehicle_type", "model", "purchase_date", "inspection_due_date",
                        "planned_scrap_date", "actual_scrap_date", "insurance_start_date",
                        "insurance_premium_fen", "claimed_this_year", "annual_claim_fen", "status",
                    )
                )
                if changed:
                    diff["update"].append(payload)
    finally:
        wb.close()
    return diff


def preview_standard_16col_import(xlsx_path: str | Path, db_path: str | Path = DEFAULT_DB_PATH) -> dict[str, Any]:
    conn = init_db(db_path)
    try:
        diff = _parse_standard_16col(xlsx_path, conn)
        return {
            "source_file": str(Path(xlsx_path).resolve()),
            "summary": {"vehicles_add": len(diff["add"]), "vehicles_update": len(diff["update"])},
            "warnings": diff["warnings"],
            "details": diff,
        }
    finally:
        conn.close()


def import_standard_16col_workbook(
    xlsx_path: str | Path,
    db_path: str | Path = DEFAULT_DB_PATH,
    note: str = "标准16列Excel导入",
) -> dict[str, Any]:
    """Atomically import A-K lifecycle & insurance fields from a standard 16-column Excel workbook."""
    conn = init_db(db_path)
    ts = now_iso()
    try:
        diff = _parse_standard_16col(xlsx_path, conn)
        with conn:
            for v in diff["add"]:
                conn.execute(
                    """
                    INSERT INTO vehicles(
                        id, sticker_code, sticker_color, sticker_num, plate, is_motor,
                        vehicle_type, model, org_id, status,
                        purchase_date, inspection_due_date, planned_scrap_date, actual_scrap_date,
                        insurance_start_date, insurance_premium_fen, claimed_this_year, annual_claim_fen,
                        model_3d_key, updated_at
                    ) VALUES (?, ?, ?, ?, NULL, 0, ?, ?, 'org_unlinked', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        v["id"], v["sticker_code"], v["sticker_color"], v["sticker_num"],
                        v["vehicle_type"], v["model"], v["status"],
                        v["purchase_date"], v["inspection_due_date"], v["planned_scrap_date"], v["actual_scrap_date"],
                        v["insurance_start_date"], v["insurance_premium_fen"], v["claimed_this_year"], v["annual_claim_fen"],
                        v["model_3d_key"], ts,
                    ),
                )
            for v in diff["update"]:
                conn.execute(
                    """
                    UPDATE vehicles SET
                        vehicle_type = ?, model = ?, status = ?,
                        purchase_date = ?, inspection_due_date = ?, planned_scrap_date = ?,
                        actual_scrap_date = ?, insurance_start_date = ?,
                        insurance_premium_fen = ?, claimed_this_year = ?, annual_claim_fen = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        v["vehicle_type"], v["model"], v["status"],
                        v["purchase_date"], v["inspection_due_date"], v["planned_scrap_date"],
                        v["actual_scrap_date"], v["insurance_start_date"],
                        v["insurance_premium_fen"], v["claimed_this_year"], v["annual_claim_fen"],
                        ts, v["id"],
                    ),
                )
            summary = {"vehicles_add": len(diff["add"]), "vehicles_update": len(diff["update"])}
            if any(summary.values()):
                conn.execute(
                    """
                    INSERT INTO asset_events(event_type, payload_json, note, created_at)
                    VALUES ('excel_import', ?, ?, ?)
                    """,
                    (json.dumps({"format": "standard_16col", "file": Path(xlsx_path).name, **summary}, ensure_ascii=False), note, ts),
                )
        return {"committed": True, "summary": summary, "warnings": diff["warnings"]}
    finally:
        conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Export or import fleet_v2 Excel workbooks.")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_exp = sub.add_parser("export", help="Export full 6-sheet fleet.db to Excel workbook")
    p_exp.add_argument("output", help="Output .xlsx path")
    p_exp.add_argument("--db", default=str(DEFAULT_DB_PATH))

    p_pre = sub.add_parser("preview-import", help="Preview full Excel import diff without writing")
    p_pre.add_argument("input", help="Input .xlsx path")
    p_pre.add_argument("--db", default=str(DEFAULT_DB_PATH))

    p_imp = sub.add_parser("import", help="Import full Excel workbook changes into fleet.db")
    p_imp.add_argument("input", help="Input .xlsx path")
    p_imp.add_argument("--db", default=str(DEFAULT_DB_PATH))
    p_imp.add_argument("--note", default="Excel 导入同步")

    p_e16 = sub.add_parser("export-16col", help="Export customer standard 16-column detail template")
    p_e16.add_argument("output", help="Output .xlsx path")
    p_e16.add_argument("--db", default=str(DEFAULT_DB_PATH))
    p_e16.add_argument("--dept", default=None)
    p_e16.add_argument("--project", default=None)
    p_e16.add_argument("--as-of", default=None)

    p_p16 = sub.add_parser("preview-import-16col", help="Preview standard 16-column Excel import diff")
    p_p16.add_argument("input", help="Input .xlsx path")
    p_p16.add_argument("--db", default=str(DEFAULT_DB_PATH))

    p_i16 = sub.add_parser("import-16col", help="Import standard 16-column Excel lifecycle/insurance fields")
    p_i16.add_argument("input", help="Input .xlsx path")
    p_i16.add_argument("--db", default=str(DEFAULT_DB_PATH))
    p_i16.add_argument("--note", default="标准16列Excel导入")

    args = parser.parse_args()
    if args.cmd == "export":
        print(json.dumps(export_fleet_workbook(args.output, args.db), ensure_ascii=False, indent=2))
    elif args.cmd == "preview-import":
        res = preview_excel_import(args.input, args.db)
        print(json.dumps({"source_file": res["source_file"], "summary": res["summary"], "warnings": res["warnings"]}, ensure_ascii=False, indent=2))
    elif args.cmd == "import":
        print(json.dumps(import_fleet_workbook(args.input, args.db, note=args.note), ensure_ascii=False, indent=2))
    elif args.cmd == "export-16col":
        print(json.dumps(export_standard_16col_workbook(args.output, args.db, dept=args.dept, project=args.project, as_of=args.as_of), ensure_ascii=False, indent=2))
    elif args.cmd == "preview-import-16col":
        res = preview_standard_16col_import(args.input, args.db)
        print(json.dumps({"source_file": res["source_file"], "summary": res["summary"], "warnings": res["warnings"]}, ensure_ascii=False, indent=2))
    elif args.cmd == "import-16col":
        print(json.dumps(import_standard_16col_workbook(args.input, args.db, note=args.note), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
