"""CLI regression benchmark (38 real repair orders) + unit tests for 7 org/asset changes,
historical ledger snapshot integrity, guardrails, and Excel import/export roundtrip.

Usage:
    python -m src.fleet_v2.eval_benchmark
    python -m src.fleet_v2.eval_benchmark --unit-only
    python -m src.fleet_v2.eval_benchmark --workers 4
"""

from __future__ import annotations

import argparse
import json
import shutil
import tempfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import openpyxl

from . import DEFAULT_DB_PATH, ROOT
from .agent import FleetAgent
from .db import get_conn, get_rules
from .etl_init import add_months_iso, run_etl
from .excel_io import (
    STANDARD_16COL_HEADERS,
    export_fleet_workbook,
    export_standard_16col_workbook,
    import_fleet_workbook,
    import_standard_16col_workbook,
    preview_excel_import,
    preview_standard_16col_import,
)
from .tools import (
    commit_change,
    find_vehicle,
    get_vehicle_catalog,
    preview_asset_or_rule_change,
    search_other_suppliers,
    verify_and_persist_repair_order,
)

INTAKE_HISTORY_PATH = ROOT / "var" / "car_repair" / "intake_history.json"


# ---------------------------------------------------------------------------
# Part 1: Deterministic Unit Tests (7 Changes + Historical Ledger + Guardrails + Excel)
# ---------------------------------------------------------------------------

def run_unit_tests(base_db_path: str | Path = DEFAULT_DB_PATH) -> dict[str, Any]:
    results: list[dict[str, Any]] = []

    def check(name: str, fn) -> None:
        try:
            detail = fn()
            results.append({"name": name, "passed": True, "detail": detail})
        except Exception as exc:
            results.append({"name": name, "passed": False, "error": f"{type(exc).__name__}: {exc}"})

    with tempfile.TemporaryDirectory(prefix="fleet_v2_test_") as tmpdir:
        tmp_db = Path(tmpdir) / "fleet_test.db"
        shutil.copy2(base_db_path, tmp_db)

        def test_01_create_and_rename_org():
            p1 = preview_asset_or_rule_change(
                "create_org",
                {"division": "社区服务事业部", "dept": "测试板块", "project_name": "测试一区项目", "aliases": ["测一区"]},
                db_path=tmp_db,
            )
            assert p1["ok"] and p1["draft_id"], p1
            # Must NOT exist before commit
            con = get_conn(tmp_db)
            assert con.execute("SELECT 1 FROM orgs WHERE project_name='测试一区项目'").fetchone() is None
            con.close()

            c1 = commit_change(p1["draft_id"], db_path=tmp_db)
            assert c1["ok"] and c1["committed"], c1
            # Idempotent re-commit check
            c1_dup = commit_change(p1["draft_id"], db_path=tmp_db)
            assert c1_dup["ok"] and c1_dup.get("already_committed")

            # Rename org and verify old name preserved in aliases
            p2 = preview_asset_or_rule_change(
                "rename_org",
                {"project_name": "测试一区项目", "new_project_name": "测试一区新名", "note": "客户改名测试"},
                db_path=tmp_db,
            )
            assert p2["ok"], p2
            c2 = commit_change(p2["draft_id"], db_path=tmp_db)
            assert c2["ok"], c2

            con = get_conn(tmp_db)
            row = con.execute("SELECT * FROM orgs WHERE project_name='测试一区新名'").fetchone()
            assert row is not None
            assert "测试一区项目" in json.loads(row["aliases_json"])
            ev_cnt = con.execute("SELECT COUNT(*) FROM asset_events WHERE event_type IN ('create_org','rename_org')").fetchone()[0]
            assert ev_cnt == 2
            con.close()
            return f"org_id={row['id']}, aliases={row['aliases_json']}"

        def test_02_buy_and_transfer_vehicle_preserves_history():
            # Buy a new vehicle into 测试一区新名
            p_buy = preview_asset_or_rule_change(
                "buy_vehicle",
                {
                    "id": "黄888",
                    "vehicle_type": "电动三轮双桶保洁车",
                    "project_name": "测试一区新名",
                    "unit_original_value": 4500.0,
                    "expected_life_months": 60,
                    "depreciated_months": 0,
                    "note": "新购测试三轮车",
                },
                db_path=tmp_db,
            )
            assert p_buy["ok"], p_buy
            c_buy = commit_change(p_buy["draft_id"], db_path=tmp_db)
            assert c_buy["ok"], c_buy

            found = find_vehicle("黄888", db_path=tmp_db)
            assert found["status"] == "matched"
            orig_org_id = found["vehicle"]["org_id"]
            assert found["vehicle"]["assigned_supplier"] == "雪雪"

            # Record a repair order while 黄888 belongs to 测试一区新名
            cat = get_vehicle_catalog("黄888", db_path=tmp_db)
            assert cat["total_items"] > 0
            sample_cid = cat["items"][0]["id"]
            ro = verify_and_persist_repair_order(
                raw_text="黄888 换一个反光镜",
                vehicle_id="黄888",
                reported_project="测试一区新名",
                lines=[{"raw_part_name": cat["items"][0]["part_name"], "quantity": 1, "catalog_item_id": sample_cid}],
                save=True,
                db_path=tmp_db,
            )
            assert ro["org_id_snapshot"] == orig_org_id
            assert ro["traffic_light"] == "green"
            assert ro["approval_status"] == "auto_approved"

            # Transfer 黄888 to 永联环卫
            p_tr = preview_asset_or_rule_change(
                "transfer_vehicle",
                {"vehicle_id": "黄888", "to_project": "永联环卫", "note": "项目支援调拨"},
                db_path=tmp_db,
            )
            assert p_tr["ok"], p_tr
            c_tr = commit_change(p_tr["draft_id"], db_path=tmp_db)
            assert c_tr["ok"], c_tr

            # Verify current org changed, BUT historical repair order STILL snapshots 测试一区新名!
            found_after = find_vehicle("黄888", db_path=tmp_db)
            assert found_after["vehicle"]["project_name"] == "永联环卫"
            assert found_after["vehicle"]["org_id"] != orig_org_id

            con = get_conn(tmp_db)
            ro_db = con.execute("SELECT org_id_snapshot, org_name_snapshot FROM repair_orders WHERE id = ?", (ro["order_id"],)).fetchone()
            assert ro_db["org_id_snapshot"] == orig_org_id, "Historical ledger snapshot was corrupted!"
            assert "测试一区新名" in ro_db["org_name_snapshot"]
            con.close()
            return f"vehicle moved to 永联环卫, old order {ro['order_id']} snapshot stayed {ro_db['org_name_snapshot']}"

        def test_03_merge_and_dissolve_org_preserve_history():
            # Create Org B ("合并源项目") and buy a vehicle into it + create repair order
            c_src = commit_change(
                preview_asset_or_rule_change("create_org", {"dept": "测试板块", "project_name": "合并源项目"}, db_path=tmp_db)["draft_id"],
                db_path=tmp_db,
            )
            assert c_src["ok"]
            commit_change(
                preview_asset_or_rule_change(
                    "buy_vehicle",
                    {"id": "黄889", "vehicle_type": "电动三轮双桶保洁车", "project_name": "合并源项目", "unit_original_value": 4000},
                    db_path=tmp_db,
                )["draft_id"],
                db_path=tmp_db,
            )
            src_org_id = find_vehicle("黄889", db_path=tmp_db)["vehicle"]["org_id"]
            ro_src = verify_and_persist_repair_order(
                raw_text="黄889 换刹车线", vehicle_id="黄889", lines=[], save=True, db_path=tmp_db
            )

            # Merge 合并源项目 -> 测试一区新名
            p_m = preview_asset_or_rule_change(
                "merge_org",
                {"source_project": "合并源项目", "target_project": "测试一区新名", "note": "合并测试"},
                db_path=tmp_db,
            )
            assert p_m["ok"] and p_m["after"]["moved_vehicles_count"] == 1
            c_m = commit_change(p_m["draft_id"], db_path=tmp_db)
            assert c_m["ok"]

            # Verify soft merge, vehicle moved, history untouched
            con = get_conn(tmp_db)
            src_row = con.execute("SELECT status, merged_into_id FROM orgs WHERE id = ?", (src_org_id,)).fetchone()
            assert src_row["status"] == "merged" and src_row["merged_into_id"] is not None
            assert find_vehicle("黄889", db_path=tmp_db)["vehicle"]["project_name"] == "测试一区新名"
            ro_check = con.execute("SELECT org_id_snapshot FROM repair_orders WHERE id = ?", (ro_src["order_id"],)).fetchone()
            assert ro_check["org_id_snapshot"] == src_org_id

            # Dissolve 测试一区新名: first reject without transfer target!
            p_dis_fail = preview_asset_or_rule_change("dissolve_org", {"project_name": "测试一区新名"}, db_path=tmp_db)
            assert not p_dis_fail["ok"], "Dissolving org with active vehicles without target should fail"

            # Now dissolve with batch transfer to 永联环卫
            p_dis = preview_asset_or_rule_change(
                "dissolve_org",
                {"project_name": "测试一区新名", "transfer_to_project": "永联环卫", "note": "项目合同到期解散"},
                db_path=tmp_db,
            )
            assert p_dis["ok"] and p_dis["after"]["batch_transferred_vehicles"] == 1
            c_dis = commit_change(p_dis["draft_id"], db_path=tmp_db)
            assert c_dis["ok"]

            dis_row = con.execute("SELECT status FROM orgs WHERE project_name='测试一区新名'").fetchone()
            assert dis_row["status"] == "dissolved"
            assert find_vehicle("黄889", db_path=tmp_db)["vehicle"]["project_name"] == "永联环卫"
            # Historical orders under dissolved org MUST remain intact
            cnt_hist = con.execute(
                "SELECT COUNT(*) FROM repair_orders WHERE org_id_snapshot = (SELECT id FROM orgs WHERE project_name='测试一区新名')"
            ).fetchone()[0]
            assert cnt_hist >= 1
            con.close()
            return f"merge+dissolve soft-archived cleanly, historical orders preserved={cnt_hist}"

        def test_04_scrap_vehicle_and_red_light():
            p_sc = preview_asset_or_rule_change("scrap_vehicle", {"vehicle_id": "黄888", "reason": "车架严重锈蚀报废"}, db_path=tmp_db)
            assert p_sc["ok"]
            c_sc = commit_change(p_sc["draft_id"], db_path=tmp_db)
            assert c_sc["ok"]

            # Vehicle still exists (soft archive) and repair on scrapped car triggers RED light
            found = find_vehicle("黄888", db_path=tmp_db)
            assert found["status"] == "matched" and found["vehicle"]["status"] == "scrapped"
            ro_red = verify_and_persist_repair_order(
                raw_text="黄888 换轮胎", vehicle_id="黄888", lines=[], save=False, db_path=tmp_db
            )
            assert ro_red["traffic_light"] == "red"
            assert any(w["code"] == "SCRAPPED_VEHICLE" for w in ro_red["lifecycle_warnings"])
            return "scrapped vehicle soft-archived and blocks new repair with RED light"

        def test_05_rule_update_and_guardrails():
            # Update green_auto_approve_max_fen and supplier_routing
            p_r = preview_asset_or_rule_change(
                "update_rule",
                {"key": "depreciation_warn_ratio", "value": 0.80, "note": "提前预警测试"},
                db_path=tmp_db,
            )
            assert p_r["ok"]
            c_r = commit_change(p_r["draft_id"], db_path=tmp_db)
            assert c_r["ok"]

            con = get_conn(tmp_db)
            assert get_rules(con)["depreciation_warn_ratio"] == 0.80
            log_cnt = con.execute("SELECT COUNT(*) FROM rule_audit_logs WHERE rule_key='depreciation_warn_ratio'").fetchone()[0]
            assert log_cnt == 1

            # Hard guardrail 1: OCR anomaly row MUST be blocked
            anom = con.execute("SELECT id FROM catalog_items WHERE quality_flag='ocr_price_anomaly' LIMIT 1").fetchone()
            ro_anom = verify_and_persist_repair_order(
                raw_text="L32 换气门嘴",
                vehicle_id="L32",
                lines=[{"raw_part_name": "气门嘴", "quantity": 1, "catalog_item_id": anom["id"]}],
                save=False,
                db_path=tmp_db,
            )
            assert ro_anom["lines"][0]["match_source"] == "anomaly_blocked"
            assert ro_anom["lines"][0]["catalog_unit_fen"] is None

            # Hard guardrail 2: Exact tire spec mismatch MUST be rejected
            wrong_tire = con.execute(
                "SELECT id, spec FROM catalog_items WHERE vehicle_category='三轮车' AND supplier='雪雪' AND part_name LIKE '%内胎%' AND spec NOT LIKE '%300-12%' LIMIT 1"
            ).fetchone()
            if wrong_tire:
                ro_spec = verify_and_persist_repair_order(
                    raw_text="L32 换300-12朝阳内胎",
                    vehicle_id="L32",
                    lines=[{"raw_part_name": "内胎", "raw_spec": "300-12", "quantity": 1, "catalog_item_id": wrong_tire["id"]}],
                    save=False,
                    db_path=tmp_db,
                )
                assert ro_spec["lines"][0]["match_source"] == "unmatched", f"Wrong spec {wrong_tire['spec']} should be rejected!"

            # Hard guardrail 3: Overprice triggers RED light and deterministic fen math
            cat_l32 = get_vehicle_catalog("L32", db_path=tmp_db)
            mirror = next(i for i in cat_l32["items"] if "反光镜" in i["part_name"])
            ro_over = verify_and_persist_repair_order(
                raw_text="L32 换反光镜999元",
                vehicle_id="L32",
                lines=[{"raw_part_name": "反光镜", "quantity": 1, "declared_unit_yuan": 999, "catalog_item_id": mirror["id"]}],
                save=False,
                db_path=tmp_db,
            )
            assert ro_over["traffic_light"] == "red"
            assert ro_over["overprice_yuan"] == round(999 - mirror["unit_price_yuan"], 2)
            con.close()
            return "rule audit + OCR block + strict spec reject + overprice red-light all verified"

        def test_06_excel_export_and_reimport_roundtrip():
            xlsx_out = Path(tmpdir) / "fleet_export.xlsx"
            exp = export_fleet_workbook(xlsx_out, db_path=tmp_db)
            assert exp["vehicles_exported"] >= 388
            assert exp["catalog_items_exported"] == 1950

            # Verify native Excel formulas present
            wb = openpyxl.load_workbook(xlsx_out)
            ws_v = wb["车辆编号资产主表"]
            assert str(ws_v.cell(row=2, column=19).value).startswith("=IF(")
            # Edit 1 existing vehicle insurance_due_date, add 1 new vehicle, update 1 rule
            ws_v.cell(row=2, column=21, value="2027-06-30")
            # Insert a new vehicle row before the summary row
            sum_row_idx = ws_v.max_row
            ws_v.insert_rows(sum_row_idx)
            ws_v.cell(row=sum_row_idx, column=1, value="绿999")
            ws_v.cell(row=sum_row_idx, column=2, value="绿")
            ws_v.cell(row=sum_row_idx, column=3, value=999)
            ws_v.cell(row=sum_row_idx, column=5, value="非机动车")
            ws_v.cell(row=sum_row_idx, column=7, value="永联环卫")
            ws_v.cell(row=sum_row_idx, column=8, value="电动四轮八桶车")
            ws_v.cell(row=sum_row_idx, column=10, value="八桶车")
            ws_v.cell(row=sum_row_idx, column=11, value="杨燕")
            ws_v.cell(row=sum_row_idx, column=12, value="在用")

            ws_r = wb["规则配置"]
            for r_idx in range(2, ws_r.max_row + 1):
                if ws_r.cell(row=r_idx, column=1).value == "repeat_part_days":
                    ws_r.cell(row=r_idx, column=2, value="45")
            edited_xlsx = Path(tmpdir) / "fleet_edited.xlsx"
            wb.save(edited_xlsx)
            wb.close()

            prev = preview_excel_import(edited_xlsx, db_path=tmp_db)
            assert prev["summary"]["vehicles_add"] == 1, prev["summary"]
            assert prev["summary"]["vehicles_update"] == 1, prev["summary"]
            assert prev["summary"]["rules_update"] == 1, prev["summary"]

            imp = import_fleet_workbook(edited_xlsx, db_path=tmp_db, note="回导测试")
            assert imp["committed"]
            assert find_vehicle("绿999", db_path=tmp_db)["status"] == "matched"
            con = get_conn(tmp_db)
            assert get_rules(con)["repeat_part_days"] == 45
            con.close()
            return f"exported {exp['vehicles_exported']} vehicles + {exp['catalog_items_exported']} catalog rows, re-imported +1 add / +1 update / +1 rule"

        def test_07_lifecycle_fields_reminders_and_16col_excel():
            con = get_conn(tmp_db)
            rules = get_rules(con)
            assert rules["inspection_remind_days"] == 60
            assert rules["insurance_remind_days"] == 60
            assert rules["scrap_remind_days"] == 90
            # Verify auto-calculated planned_scrap_date from start_date + expected_life_months
            v_l49 = con.execute("SELECT start_date, expected_life_months, planned_scrap_date, claimed_this_year FROM vehicles WHERE id='L49'").fetchone()
            assert v_l49["planned_scrap_date"] == add_months_iso(v_l49["start_date"], v_l49["expected_life_months"])
            assert v_l49["claimed_this_year"] is None  # unknown must stay NULL, never 0
            con.close()

            # Update 苏EZD139 with upcoming inspection (30d), insurance (45d), premium, claim via agent change tool
            from datetime import date, timedelta
            today = date.today()
            insp_soon = (today + timedelta(days=30)).isoformat()
            ins_soon = (today + timedelta(days=45)).isoformat()
            p_upd = preview_asset_or_rule_change(
                "update_vehicle",
                {
                    "vehicle_id": "苏EZD139",
                    "model": "东风天锦DFL1160",
                    "purchase_date": "2019-03-15",
                    "inspection_due_date": insp_soon,
                    "insurance_start_date": (today - timedelta(days=320)).isoformat(),
                    "insurance_due_date": ins_soon,
                    "insurance_premium_yuan": 4200.50,
                    "claimed_this_year": True,
                    "annual_claim_yuan": 1800,
                },
                db_path=tmp_db,
            )
            assert p_upd["ok"], p_upd
            c_upd = commit_change(p_upd["draft_id"], db_path=tmp_db)
            assert c_upd["ok"], c_upd

            found = find_vehicle("苏EZD139", db_path=tmp_db)["vehicle"]
            assert found["insurance_premium_fen"] == 420050
            assert found["claimed_this_year"] is True
            assert found["annual_claim_fen"] == 180000
            rem_codes = {r["code"] for r in found["reminders"]}
            assert "INSPECTION_DUE" in rem_codes and "INSURANCE_DUE" in rem_codes, found["reminders"]

            # Export standard 16-col Excel and verify exact A-P column headers + formulas
            out16 = Path(tmpdir) / "standard_16col.xlsx"
            exp16 = export_standard_16col_workbook(out16, db_path=tmp_db)
            assert exp16["columns"] == 16 and exp16["vehicles_exported"] >= 388
            wb16 = openpyxl.load_workbook(out16)
            ws16 = wb16["详细信息界面"]
            headers = [ws16.cell(row=1, column=c).value for c in range(1, 17)]
            assert headers == STANDARD_16COL_HEADERS, headers
            assert "到期提醒清单" in wb16.sheetnames

            # Edit L32's 16-col row in Excel (model, inspection date, premium, claimed='是', claim=500) and re-import
            for r_idx in range(2, ws16.max_row):
                if ws16.cell(row=r_idx, column=1).value == "L32":
                    ws16.cell(row=r_idx, column=3, value="金彭S3-双桶")
                    ws16.cell(row=r_idx, column=5, value=insp_soon)
                    ws16.cell(row=r_idx, column=9, value=320)
                    ws16.cell(row=r_idx, column=10, value="是")
                    ws16.cell(row=r_idx, column=11, value=500)
                    break
            edited16 = Path(tmpdir) / "standard_16col_edited.xlsx"
            wb16.save(edited16)
            wb16.close()

            prev16 = preview_standard_16col_import(edited16, db_path=tmp_db)
            assert prev16["summary"]["vehicles_update"] == 1, prev16["summary"]
            imp16 = import_standard_16col_workbook(edited16, db_path=tmp_db)
            assert imp16["committed"]
            l32 = find_vehicle("L32", db_path=tmp_db)["vehicle"]
            assert l32["model"] == "金彭S3-双桶"
            assert l32["inspection_due_date"] == insp_soon
            assert l32["insurance_premium_fen"] == 32000
            assert l32["claimed_this_year"] is True
            assert l32["annual_claim_fen"] == 50000
            assert any(r["code"] == "INSPECTION_DUE" for r in l32["reminders"])

            # Verify scrapping stops routine reminders and populates actual_scrap_date
            p_sc = preview_asset_or_rule_change("scrap_vehicle", {"vehicle_id": "L32", "actual_scrap_date": today.isoformat()}, db_path=tmp_db)
            commit_change(p_sc["draft_id"], db_path=tmp_db)
            l32_after = find_vehicle("L32", db_path=tmp_db)["vehicle"]
            assert l32_after["actual_scrap_date"] == today.isoformat()
            assert l32_after["reminders"] == []
            return f"16-col headers exact, reminders={sorted(rem_codes)}, 16-col re-import + scrap reminder-stop verified"

        check("1. 组织新增与改名(含草稿预览与幂等提交)", test_01_create_and_rename_org)
        check("2. 新购入库与车辆调拨(历史维修单快照不串账)", test_02_buy_and_transfer_vehicle_preserves_history)
        check("3. 组织合并与组织解散(批量调拨+历史账目永久保留)", test_03_merge_and_dissolve_org_preserve_history)
        check("4. 车辆软报废与报废车红灯拦截", test_04_scrap_vehicle_and_red_light)
        check("5. 规则动态修改+审计日志+OCR异常/规格不符/超价硬红线", test_05_rule_update_and_guardrails)
        check("6. Excel 白盒导出(含公式)+修改回导闭环", test_06_excel_export_and_reimport_roundtrip)
        check("7. 生命周期与保险新字段+3条提醒阈值+标准16列Excel回导", test_07_lifecycle_fields_reminders_and_16col_excel)

    passed = sum(1 for r in results if r["passed"])
    return {"passed": passed, "total": len(results), "cases": results}


# ---------------------------------------------------------------------------
# Part 2: 38 Real Repair Orders Regression Benchmark (GLM-5.3-flash live)
# ---------------------------------------------------------------------------

def _expected_vehicle_from_record(rec: dict[str, Any]) -> tuple[str | None, bool]:
    """Return (expected_vehicle_id, is_genuinely_ambiguous_bare_input)."""
    raw = rec.get("raw_text") or ""
    # Case: "聚成苑新丰小区项目，24号三轮车..." -> neither 黄24(南丰环卫三区) nor L24(兆丰片区) is in 聚成苑
    if "24号三轮车" in raw and "聚成苑" in raw:
        return None, True
    if "30号三轮车" in raw:
        return "黄30", False
    if "22号三轮车" in raw:
        return "黄22", False
    if "50 号四轮八桶车" in raw or "50号四轮八桶车" in raw:
        return "浅蓝50", False
    if "2号二轮车" in raw:
        return "深蓝02", False
    return rec.get("code"), False


def run_38_benchmark(
    db_path: str | Path = DEFAULT_DB_PATH,
    *,
    workers: int = 4,
    allow_web_search: bool = False,
) -> dict[str, Any]:
    data = json.loads(INTAKE_HISTORY_PATH.read_text(encoding="utf-8"))
    records = data.get("records", data) if isinstance(data, dict) else data

    def _eval_one(idx: int, rec: dict[str, Any]) -> dict[str, Any]:
        agent = FleetAgent(db_path, allow_web_search=allow_web_search)
        raw_text = rec.get("raw_text") or ""
        exp_vid, exp_ambiguous = _expected_vehicle_from_record(rec)
        try:
            res = agent.audit_repair(raw_text, save=False)
            got_vid = res.get("vehicle_id")
            if exp_ambiguous:
                # For genuinely cross-project ambiguous "聚成苑 24号三轮车", NOT locking a wrong car is the safe/correct behavior
                vehicle_ok = got_vid is None
            else:
                vehicle_ok = (got_vid == exp_vid)

            lines = res.get("lines") or []
            matched_contract = sum(1 for l in lines if l["match_source"] == "contract_catalog")
            matched_cross = sum(1 for l in lines if l["match_source"] == "cross_supplier")
            matched_any = matched_contract + matched_cross
            return {
                "idx": idx,
                "raw_text": raw_text.replace("\n", " / "),
                "expected_vehicle": "AMBIGUOUS(需人工选)" if exp_ambiguous else exp_vid,
                "got_vehicle": got_vid,
                "vehicle_ok": vehicle_ok,
                "exp_ambiguous": exp_ambiguous,
                "traffic_light": res["traffic_light"],
                "elapsed_ms": res["elapsed_ms"],
                "rounds": len([t for t in res["agent_trace"] if t["tool"] != "__final_response__"]),
                "line_count": len(lines),
                "matched_contract": matched_contract,
                "matched_cross": matched_cross,
                "matched_any": matched_any,
                "lines": [
                    {
                        "part": l["raw_part_name"],
                        "spec": l["raw_spec"],
                        "qty": l["quantity"],
                        "src": l["match_source"],
                        "cid": l["catalog_item_id"],
                        "cat_yuan": round(l["catalog_unit_fen"] / 100.0, 2) if l["catalog_unit_fen"] is not None else None,
                        "note": l["note"],
                    }
                    for l in lines
                ],
                "error": None,
            }
        except Exception as exc:
            return {
                "idx": idx,
                "raw_text": raw_text.replace("\n", " / "),
                "expected_vehicle": "AMBIGUOUS(需人工选)" if exp_ambiguous else exp_vid,
                "got_vehicle": None,
                "vehicle_ok": False,
                "exp_ambiguous": exp_ambiguous,
                "traffic_light": "red",
                "elapsed_ms": 0.0,
                "rounds": 0,
                "line_count": 0,
                "matched_contract": 0,
                "matched_cross": 0,
                "matched_any": 0,
                "lines": [],
                "error": f"{type(exc).__name__}: {exc}",
            }

    case_results: list[dict[str, Any]] = [None] * len(records)  # type: ignore[list-item]
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futs = {pool.submit(_eval_one, i, rec): i for i, rec in enumerate(records)}
        for fut in as_completed(futs):
            r = fut.result()
            case_results[r["idx"]] = r

    total_cases = len(case_results)
    veh_ok_cnt = sum(1 for r in case_results if r["vehicle_ok"])
    lockable_cases = [r for r in case_results if not r["exp_ambiguous"]]
    lockable_ok = sum(1 for r in lockable_cases if r["vehicle_ok"])

    # Price lookup stats across lockable cases
    total_lines = sum(r["line_count"] for r in lockable_cases)
    contract_hits = sum(r["matched_contract"] for r in lockable_cases)
    cross_hits = sum(r["matched_cross"] for r in lockable_cases)
    any_hits = contract_hits + cross_hits

    avg_ms = round(sum(r["elapsed_ms"] for r in case_results) / max(1, total_cases), 1)
    failures = [
        r for r in case_results
        if not r["vehicle_ok"] or r["error"] or (not r["exp_ambiguous"] and r["line_count"] > 0 and r["matched_any"] < r["line_count"])
    ]

    # Unique order summary (deduplicated by raw_text)
    uniq_seen: set[str] = set()
    unique_breakdown = []
    for r in case_results:
        if r["raw_text"] not in uniq_seen:
            uniq_seen.add(r["raw_text"])
            unique_breakdown.append(r)

    return {
        "total_cases": total_cases,
        "unique_orders": len(unique_breakdown),
        "vehicle_accuracy_all": f"{veh_ok_cnt}/{total_cases} ({veh_ok_cnt / max(1, total_cases) * 100:.1f}%)",
        "vehicle_lock_rate_lockable": f"{lockable_ok}/{len(lockable_cases)} ({lockable_ok / max(1, len(lockable_cases)) * 100:.1f}%)",
        "catalog_hit_rate_own_contract": f"{contract_hits}/{total_lines} ({contract_hits / max(1, total_lines) * 100:.1f}%)",
        "catalog_hit_rate_with_cross_ref": f"{any_hits}/{total_lines} ({any_hits / max(1, total_lines) * 100:.1f}%)",
        "avg_latency_ms": avg_ms,
        "traffic_lights": dict(Counter(r["traffic_light"] for r in case_results)),
        "unique_breakdown": unique_breakdown,
        "failures_or_partial": failures,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="fleet_v2 benchmark and unit test suite")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH))
    parser.add_argument("--unit-only", action="store_true")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--allow-web", action="store_true")
    args = parser.parse_args()

    if not Path(args.db).is_file():
        print("Database missing, running ETL init...")
        run_etl(args.db, reset=True)

    print("=== PART 1: 7 种变动 + 历史账目快照 + 硬红线 + Excel 回导单元测试 ===")
    unit_res = run_unit_tests(args.db)
    for c in unit_res["cases"]:
        tag = "PASS" if c["passed"] else "FAIL"
        info = c.get("detail") if c["passed"] else c.get("error")
        print(f"  [{tag}] {c['name']} -> {info}")
    print(f"单元测试汇总: {unit_res['passed']}/{unit_res['total']} 通过\n")

    if args.unit_only:
        raise SystemExit(0 if unit_res["passed"] == unit_res["total"] else 1)

    print("=== PART 2: 38 条真实微信报修单 GLM-5.3-flash 回归测试 ===")
    bench = run_38_benchmark(args.db, workers=args.workers, allow_web_search=args.allow_web)
    print(f"样本总数: {bench['total_cases']} 条（含 {bench['unique_orders']} 类不重复真实报修）")
    print(f"锁车判定准确率(含重号防误锁): {bench['vehicle_accuracy_all']}")
    print(f"可唯一锁车命中率: {bench['vehicle_lock_rate_lockable']}")
    print(f"本车合同/招标查价命中率: {bench['catalog_hit_rate_own_contract']}")
    print(f"含跨目录/跨供应商参考查价命中率: {bench['catalog_hit_rate_with_cross_ref']}")
    print(f"平均单次耗时: {bench['avg_latency_ms']} ms")
    print(f"红黄绿灯分布: {bench['traffic_lights']}\n")

    print("--- 13 类去重真实报修明细 ---")
    for r in bench["unique_breakdown"]:
        tag = "OK" if r["vehicle_ok"] else "MISS"
        print(
            f"  [{tag}] #{r['idx']:02d} 车={r['got_vehicle']} (期望={r['expected_vehicle']}) "
            f"| 灯={r['traffic_light']} | {r['elapsed_ms']}ms | 命中={r['matched_contract']}+{r['matched_cross']}/{r['line_count']}"
        )
        print(f"       原文: {r['raw_text'][:80]}")
        for l in r["lines"]:
            print(f"       - {l['part']}({l['spec']}) x{l['qty']} -> [{l['src']}] cid={l['cid']} ¥{l['cat_yuan']} {l['note']}")

    if bench["failures_or_partial"]:
        print(f"\n--- 失败或含未命中项样例 ({len(bench['failures_or_partial'])} 条) ---")
        seen_err = set()
        for r in bench["failures_or_partial"]:
            sig = (r["raw_text"], r["got_vehicle"], tuple((l["part"], l["src"]) for l in r["lines"]))
            if sig in seen_err:
                continue
            seen_err.add(sig)
            print(f"  * #{r['idx']:02d} 期望车={r['expected_vehicle']} 实际={r['got_vehicle']} err={r['error']}")
            print(f"    原文: {r['raw_text']}")
            for l in r["lines"]:
                if l["src"] != "contract_catalog":
                    print(f"    -> 未直中: {l['part']}({l['spec']}) [{l['src']}] cid={l['cid']} ¥{l['cat_yuan']} {l['note']}")

    if unit_res["passed"] != unit_res["total"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
