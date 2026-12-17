"""Rich sandbox demo database generator (`data/fleet_demo.db`).

Clones the clean baseline from `data/fleet.db` (preserving all 39 orgs, 388 vehicles,
1,950 contract/tender catalog items, and 10 default rules), then deterministically seeds
comprehensive multi-month demo scenarios covering EVERY feature across all 5 Fleet V2 pages
and the V2 Feishu bot—without ever writing to or modifying `data/fleet.db`.

Usage:
    python -m src.fleet_v2.demo_seed
"""

from __future__ import annotations

import gc
import json
import os
import shutil
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

from .db import TZ_SHANGHAI, get_conn, init_db
from .db_mode import DEMO_DB_PATH, PROD_DB_PATH
from .tools import (
    commit_change,
    preview_asset_or_rule_change,
    search_other_suppliers,
    verify_and_persist_repair_order,
)


def _iso_at_offset(days_delta: int, hhmmss: str = "10:15:00") -> str:
    d = datetime.now(TZ_SHANGHAI).date() + timedelta(days=days_delta)
    return f"{d.isoformat()}T{hhmmss}+08:00"


def _date_offset(days_delta: int) -> str:
    return (datetime.now(TZ_SHANGHAI).date() + timedelta(days=days_delta)).isoformat()


def _pick_catalog_item(
    conn: sqlite3.Connection,
    vehicle_id: str,
    *,
    keywords: tuple[str, ...] = (),
    max_yuan: float | None = None,
    min_yuan: float | None = None,
) -> dict[str, Any] | None:
    row_v = conn.execute("SELECT * FROM vehicles WHERE id = ?", (vehicle_id,)).fetchone()
    if not row_v:
        return None
    sql_parts = [
        "quality_flag = 'ok'",
        "unit_price_fen IS NOT NULL",
        "unit_price_fen > 0",
    ]
    params: list[Any] = []
    if row_v["is_motor"] and row_v["contract_category"] != "摩托车":
        sql_parts.append("source_type = 'motor'")
        sql_parts.append("vehicle_category IN (?, '通用')")
        params.append(row_v["contract_category"] or row_v["tender_category"])
    else:
        sql_parts.append("source_type = 'nonmotor'")
        if row_v["contract_category"]:
            sql_parts.append("vehicle_category = ?")
            params.append(row_v["contract_category"])
        if row_v["assigned_supplier"]:
            sql_parts.append("supplier = ?")
            params.append(row_v["assigned_supplier"])
    if max_yuan is not None:
        sql_parts.append("unit_price_fen <= ?")
        params.append(int(round(max_yuan * 100)))
    if min_yuan is not None:
        sql_parts.append("unit_price_fen >= ?")
        params.append(int(round(min_yuan * 100)))

    rows = conn.execute(
        f"""
        SELECT id, supplier, vehicle_category, part_name, spec, brand, unit, unit_price_fen
        FROM catalog_items
        WHERE {' AND '.join(sql_parts)}
        ORDER BY id ASC
        """,
        params,
    ).fetchall()
    if not rows:
        return None
    if keywords:
        for kw in keywords:
            for r in rows:
                blob = f"{r['part_name']} {r['spec']}"
                if kw in blob:
                    return dict(r)
    return dict(rows[0])


def _apply_preview_commit(db_path: Path, action: str, params: dict[str, Any]) -> dict[str, Any]:
    prev = preview_asset_or_rule_change(action, params, db_path=db_path)
    if not prev.get("ok"):
        raise RuntimeError(f"demo_seed preview failed ({action}): {prev}")
    res = commit_change(prev["draft_id"], db_path=db_path)
    if not res.get("ok"):
        raise RuntimeError(f"demo_seed commit failed ({action}): {res}")
    return res


def _approve_order(
    conn: sqlite3.Connection,
    order_id: str,
    decision: str,
    reviewer: str,
    note: str,
    ts: str,
) -> None:
    row = conn.execute("SELECT agent_trace_json FROM repair_orders WHERE id = ?", (order_id,)).fetchone()
    if not row:
        return
    trace = json.loads(row["agent_trace_json"] or "[]")
    trace.append(
        {
            "round": len(trace) + 1,
            "tool": "__human_approval__",
            "args": {"decision": decision, "reviewer": reviewer, "note": note},
            "duration_ms": 0.0,
            "result_count": 1,
            "status": decision,
            "timestamp": ts,
        }
    )
    with conn:
        conn.execute(
            "UPDATE repair_orders SET approval_status = ?, agent_trace_json = ? WHERE id = ?",
            (decision, json.dumps(trace, ensure_ascii=False), order_id),
        )


def _trace_steps(vid: str, proj: str, cat_cnt: int, *, cross_cnt: int = 0, web_cnt: int = 0) -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = [
        {"round": 1, "tool": "find_vehicle", "args": {"query": vid or "", "project_hint": proj}, "duration_ms": 4.2, "llm_ms": 620.0, "result_count": 1 if vid else 3, "status": "matched" if vid else "ambiguous"},
    ]
    rnd = 2
    if vid:
        steps.append({"round": rnd, "tool": "get_vehicle_catalog", "args": {"vehicle_id": vid}, "duration_ms": 6.8, "llm_ms": 540.0, "result_count": cat_cnt, "status": "ok"})
        rnd += 1
    if cross_cnt:
        steps.append({"round": rnd, "tool": "search_other_suppliers", "args": {"part_name": "通用配件"}, "duration_ms": 5.4, "llm_ms": 480.0, "result_count": cross_cnt, "status": "ok"})
        rnd += 1
    if web_cnt:
        steps.append({"round": rnd, "tool": "web_price_search", "args": {"part_name": "定制件"}, "duration_ms": 410.0, "llm_ms": 510.0, "result_count": web_cnt, "status": "ok"})
        rnd += 1
    steps.append({"round": rnd, "tool": "__final_response__", "args": {}, "duration_ms": 380.0, "result_count": 1, "status": "ok"})
    return steps


def reset_demo_db(
    prod_db: Path = PROD_DB_PATH,
    demo_db: Path = DEMO_DB_PATH,
) -> dict[str, Any]:
    """Safely clone prod_db into demo_db and populate rich multi-feature scenarios."""
    if not prod_db.is_file():
        raise FileNotFoundError(f"正式数据库不存在: {prod_db}")
    if demo_db.resolve() == prod_db.resolve() or demo_db.name.lower() == "fleet.db":
        raise ValueError("安全拦截：禁止对正式数据库 data/fleet.db 执行演示重置")

    demo_db.parent.mkdir(parents=True, exist_ok=True)
    build_db = demo_db.with_suffix(".db.building")
    for sidecar in (build_db, Path(f"{build_db}-wal"), Path(f"{build_db}-shm")):
        if sidecar.exists():
            sidecar.unlink()

    # Copy clean baseline using sqlite online backup so active WAL pages are included cleanly
    src_conn = sqlite3.connect(f"file:{prod_db}?mode=ro", uri=True, timeout=10.0)
    dst_conn = sqlite3.connect(str(build_db), timeout=10.0)
    try:
        src_conn.backup(dst_conn)
    finally:
        dst_conn.close()
        src_conn.close()

    init_db(build_db).close()
    conn = get_conn(build_db)
    try:
        with conn:
            for tbl in (
                "repair_order_lines",
                "repair_orders",
                "asset_events",
                "change_drafts",
                "external_suppliers",
                "rule_audit_logs",
            ):
                conn.execute(f"DELETE FROM {tbl}")

        # ------------------------------------------------------------------
        # 1. Assign key motor vehicles into real orgs + seed compliance dates
        # ------------------------------------------------------------------
        motor_plan = [
            # (vid, target_project, insp_delta, ins_delta, prem_yuan, claimed, claim_yuan)
            ("苏U90657", "永联环卫", -12, 18, 3600, 1, 1850),       # 逾期年检 + 18天内保险到期
            ("苏EDX209", "兆丰片区", 9, -6, 5200, 1, 4200),         # 9天内年检 + 已逾期保险
            ("苏E57XU2", "南丰镇区环卫", 26, 42, 3100, 0, 0),       # 年检/保险均在60天提醒窗内
            ("苏EFP301", "南丰村级环卫三区", 48, 130, 4400, 0, 0),  # 48天内年检
            ("苏ELH560", "综合管理部", 140, 22, 3800, 0, 0),        # 22天内保险到期
            ("苏EBS8881", "综合管理部", 210, 195, 2900, 0, 0),      # 全合规绿车（低折旧）
            ("苏E2F198", "兆丰片区", 16, 35, 680, 0, 0),            # 摩托车：年检/保险临期
            ("苏ELG336", "永联环卫", 38, 85, 3400, 1, 950),         # 38天内年检
        ]
        for vid, proj_name, insp_d, ins_d, prem, claimed, claim_y in motor_plan:
            v_exists = conn.execute("SELECT org_id FROM vehicles WHERE id = ?", (vid,)).fetchone()
            if not v_exists:
                continue
            target_org = conn.execute("SELECT id FROM orgs WHERE project_name = ? AND status='active'", (proj_name,)).fetchone()
            if target_org and v_exists["org_id"] != target_org["id"]:
                _apply_preview_commit(
                    build_db,
                    "transfer_vehicle",
                    {"vehicle_id": vid, "to_org_id": target_org["id"], "note": "演示库初始化：机动车归属对齐业务项目"},
                )
            _apply_preview_commit(
                build_db,
                "update_vehicle",
                {
                    "vehicle_id": vid,
                    "inspection_due_date": _date_offset(insp_d),
                    "insurance_start_date": _date_offset(ins_d - 365),
                    "insurance_due_date": _date_offset(ins_d),
                    "insurance_premium_yuan": prem,
                    "claimed_this_year": claimed,
                    "annual_claim_yuan": claim_y,
                    "note": "演示库初始化：补全机动车年检与保险周期",
                },
            )

        # ------------------------------------------------------------------
        # 2. Seed External Market Prices (`external_suppliers`)
        # ------------------------------------------------------------------
        ext_rows = [
            ("电动三轮防雨棚加强支架", "定制加固型", "电动三轮车", "京东政企五金专营", 13500, "https://item.jd.com/10098211.html", "电动三轮车加厚镀锌防雨棚支撑架含安装卡扣，参考报价 ¥135/套", _iso_at_offset(-4)),
            ("重型货车LED警示爆闪灯", "24V长条", "重型自卸货车", "苏南汽配批发中心", 16800, "https://b2b.example.cn/item/led-24v-bar", "24V重卡工程车专用防水LED长条警示爆闪灯，市场含税价 ¥168", _iso_at_offset(-3)),
            ("环卫扫地车尼龙边刷总成", "500mm加粗", "电动扫地车", "洁霸环保设备直营", 18500, "https://detail.1688.com/offer/66920188.html", "新能源环卫清扫车前置边刷500mm耐磨尼龙丝盘刷 ¥185/套", _iso_at_offset(-2)),
            ("轿车空调冷凝器总成", "适配全铝", "小型轿车", "途虎养车官方旗舰", 42000, "https://www.tuhu.cn/parts/condenser-al.html", "紧凑型轿车原厂标准全铝空调冷凝器含密封圈参考价 ¥420", _iso_at_offset(-1)),
        ]
        ext_ids: list[int] = []
        with conn:
            for r in ext_rows:
                cur = conn.execute(
                    """
                    INSERT INTO external_suppliers(
                        part_name, spec, vehicle_type, supplier_name, price_fen, source_url, snippet, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    r,
                )
                ext_ids.append(int(cur.lastrowid))

        # ------------------------------------------------------------------
        # 3. Seed Rich Multi-Month, Multi-State Repair Orders (13 orders)
        # ------------------------------------------------------------------
        created_orders: list[str] = []

        # (A) Green auto_approved #1: 深蓝18 (钢村嘉园, 两轮电瓶车)
        cat_18 = _pick_catalog_item(conn, "深蓝18", keywords=("内胎", "刹车", "保养"), max_yuan=150)
        if cat_18:
            p_y = round(cat_18["unit_price_fen"] / 100.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"钢村嘉园深蓝18两轮电瓶车换{cat_18['part_name']}，按合同价{p_y:g}元",
                vehicle_id="深蓝18",
                reported_project="钢村嘉园",
                reported_shop="雪雪",
                symptom="常规易损件更换",
                declared_total_yuan=p_y,
                lines=[{
                    "raw_part_name": cat_18["part_name"],
                    "raw_spec": cat_18["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": p_y,
                    "declared_subtotal_yuan": p_y,
                    "catalog_item_id": cat_18["id"],
                }],
                agent_trace=_trace_steps("深蓝18", "钢村嘉园", 42),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-1, "09:20:00"),
            )
            created_orders.append(res["order_id"])

        # (B) Green auto_approved #2: 苏EBS8881 (综合管理部, 小型轿车)
        cat_sedan = _pick_catalog_item(conn, "苏EBS8881", keywords=("机油滤芯", "空气滤芯", "机油"), max_yuan=160)
        if cat_sedan:
            p_y = round(cat_sedan["unit_price_fen"] / 100.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"综合管理部苏EBS8881更换{cat_sedan['part_name']}，结算{p_y:g}元",
                vehicle_id="苏EBS8881",
                reported_project="综合管理部",
                reported_shop="中标定点汽修",
                symptom="常规小保养换滤芯",
                declared_total_yuan=p_y,
                lines=[{
                    "raw_part_name": cat_sedan["part_name"],
                    "raw_spec": cat_sedan["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": p_y,
                    "declared_subtotal_yuan": p_y,
                    "catalog_item_id": cat_sedan["id"],
                }],
                agent_trace=_trace_steps("苏EBS8881", "综合管理部", 18),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-2, "14:05:00"),
            )
            created_orders.append(res["order_id"])

        # (C) Red pending #1: 浅蓝50 (永联环卫, 八桶车) - 明显超合同价 + 满折旧预警
        cat_50_brake = _pick_catalog_item(conn, "浅蓝50", keywords=("刹车", "总泵", "刹"))
        cat_50_axle = _pick_catalog_item(conn, "浅蓝50", keywords=("前桥", "轴承", "胎"))
        if cat_50_brake and cat_50_axle:
            p1 = round(cat_50_brake["unit_price_fen"] / 100.0, 2)
            p2 = round(cat_50_axle["unit_price_fen"] / 100.0, 2)
            d1 = round(p1 + 75.0, 2)
            d2 = round(p2 + 90.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"永联环卫浅蓝50号八桶车换{cat_50_brake['part_name']}({d1:g}元)和{cat_50_axle['part_name']}({d2:g}元)",
                vehicle_id="浅蓝50",
                reported_project="永联环卫",
                reported_shop="杨燕",
                symptom="制动偏软及前桥异响检修",
                declared_total_yuan=round(d1 + d2, 2),
                lines=[
                    {
                        "raw_part_name": cat_50_brake["part_name"],
                        "raw_spec": cat_50_brake["spec"],
                        "quantity": 1,
                        "declared_unit_yuan": d1,
                        "declared_subtotal_yuan": d1,
                        "catalog_item_id": cat_50_brake["id"],
                    },
                    {
                        "raw_part_name": cat_50_axle["part_name"],
                        "raw_spec": cat_50_axle["spec"],
                        "quantity": 1,
                        "declared_unit_yuan": d2,
                        "declared_subtotal_yuan": d2,
                        "catalog_item_id": cat_50_axle["id"],
                    },
                ],
                agent_trace=_trace_steps("浅蓝50", "永联环卫", 56),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-14, "11:10:00"),
            )
            created_orders.append(res["order_id"])

        # (D) Red pending #2: 浅蓝50 近14天复修同部件 + 灯光电池更换（触发 REPEAT_PART_REPAIR + 3D多部位热区）
        if cat_50_brake:
            p1 = round(cat_50_brake["unit_price_fen"] / 100.0, 2)
            d1 = round(p1 + 45.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"永联环卫浅蓝50再次更换{cat_50_brake['part_name']}，加修大灯开关与电瓶接线，共{d1 + 85:g}元",
                vehicle_id="浅蓝50",
                reported_project="永联环卫",
                reported_shop="杨燕",
                symptom="同部件短期复修及夜间大灯故障",
                declared_total_yuan=round(d1 + 85.0, 2),
                lines=[
                    {
                        "raw_part_name": cat_50_brake["part_name"],
                        "raw_spec": cat_50_brake["spec"],
                        "quantity": 1,
                        "declared_unit_yuan": d1,
                        "declared_subtotal_yuan": d1,
                        "catalog_item_id": cat_50_brake["id"],
                    },
                    {
                        "raw_part_name": "大灯总成开关与电瓶接线",
                        "raw_spec": "48V/60V",
                        "quantity": 1,
                        "declared_unit_yuan": 85.0,
                        "declared_subtotal_yuan": 85.0,
                        "catalog_item_id": None,
                    },
                ],
                agent_trace=_trace_steps("浅蓝50", "永联环卫", 56, web_cnt=1),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(0, "09:40:00"),
            )
            created_orders.append(res["order_id"])

        # (E) Yellow pending with ALL THREE prices (contract + cross_supplier + web_search) on 黄98 BEFORE transfer!
        cat_98 = _pick_catalog_item(conn, "黄98", keywords=("内胎", "胎", "刹车", "保养"))
        cross_98 = search_other_suppliers("雨刮", exclude_supplier="雪雪", db_path=build_db)
        cross_item = cross_98["items"][0] if cross_98.get("items") else None
        if cat_98:
            c_price = round(cat_98["unit_price_fen"] / 100.0, 2)
            lines_98: list[dict[str, Any]] = [
                {
                    "raw_part_name": cat_98["part_name"],
                    "raw_spec": cat_98["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": c_price,
                    "declared_subtotal_yuan": c_price,
                    "catalog_item_id": cat_98["id"],
                },
                {
                    "raw_part_name": "电动三轮防雨棚加强支架",
                    "raw_spec": "定制加固型",
                    "quantity": 1,
                    "declared_unit_yuan": 160.0,
                    "declared_subtotal_yuan": 160.0,
                    "catalog_item_id": None,
                    "external_supplier_id": ext_ids[0],
                },
            ]
            if cross_item:
                lines_98.append({
                    "raw_part_name": cross_item["part_name"],
                    "raw_spec": cross_item["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": float(cross_item["unit_price_yuan"] or 35),
                    "declared_subtotal_yuan": float(cross_item["unit_price_yuan"] or 35),
                    "catalog_item_id": cross_item["id"],
                })
            decl_sum = round(sum(l["declared_subtotal_yuan"] for l in lines_98), 2)
            res = verify_and_persist_repair_order(
                raw_text=f"聚成苑/新丰小区黄98三轮车检修：换{cat_98['part_name']}、防雨棚支架等共{decl_sum:g}元",
                vehicle_id="黄98",
                reported_project="聚成苑/新丰小区",
                reported_shop="雪雪",
                symptom="棚架松动加固及常规检修（含合同外网查参考）",
                declared_total_yuan=decl_sum,
                lines=lines_98,
                agent_trace=_trace_steps("黄98", "聚成苑/新丰小区", 45, cross_cnt=4, web_cnt=2),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-6, "15:25:00"),
            )
            created_orders.append(res["order_id"])

        # (F) Yellow pending: 跨项目借调提醒 (L32 属兆丰片区，原文报南丰镇区环卫)
        l32_row = conn.execute("SELECT id FROM vehicles WHERE id = 'L32'").fetchone()
        if l32_row:
            cat_l32 = _pick_catalog_item(conn, "L32", keywords=("内胎", "刹车", "保养"))
            if cat_l32:
                p_y = round(cat_l32["unit_price_fen"] / 100.0, 2)
                res = verify_and_persist_repair_order(
                    raw_text=f"南丰镇区环卫借调L32三轮车换{cat_l32['part_name']}，报价{p_y:g}元",
                    vehicle_id="L32",
                    reported_project="南丰镇区环卫",
                    reported_shop="雪雪",
                    symptom="跨项目临时支援期间爆胎换胎",
                    declared_total_yuan=p_y,
                    lines=[{
                        "raw_part_name": cat_l32["part_name"],
                        "raw_spec": cat_l32["spec"],
                        "quantity": 1,
                        "declared_unit_yuan": p_y,
                        "declared_subtotal_yuan": p_y,
                        "catalog_item_id": cat_l32["id"],
                    }],
                    agent_trace=_trace_steps("L32", "南丰镇区环卫", 38),
                    save=True,
                    db_path=build_db,
                    created_at=_iso_at_offset(-3, "16:40:00"),
                )
                created_orders.append(res["order_id"])

        # (G) Yellow pending: 裸数字重号未锁定车辆兜底单 ("50号车换前胎80元")
        res_amb = verify_and_persist_repair_order(
            raw_text="50号车上午前轮扎钉，在路边换一条前胎外胎共80元",
            vehicle_id=None,
            reported_project="",
            reported_shop="路边快修店",
            symptom="群内未写颜色贴码（50号跨色重号：L50/黄50/浅蓝50），待内勤补充确认",
            declared_total_yuan=80.0,
            lines=[{
                "raw_part_name": "前轮外胎",
                "raw_spec": "",
                "quantity": 1,
                "declared_unit_yuan": 80.0,
                "declared_subtotal_yuan": 80.0,
                "catalog_item_id": None,
            }],
            agent_trace=[
                {"round": 1, "tool": "find_vehicle", "args": {"query": "50"}, "duration_ms": 5.1, "llm_ms": 580.0, "result_count": 3, "status": "ambiguous"},
                {"round": 2, "tool": "__final_response__", "args": {}, "duration_ms": 340.0, "result_count": 1, "status": "ok"},
            ],
            save=True,
            db_path=build_db,
            created_at=_iso_at_offset(0, "08:50:00"),
        )
        created_orders.append(res_amb["order_id"])

        # (H) Approved order: 苏U90657 (轻型自卸货车) 18天前已审批放行
        cat_u = _pick_catalog_item(conn, "苏U90657", keywords=("机油", "滤芯", "刹车"))
        if cat_u:
            p_u = round(cat_u["unit_price_fen"] / 100.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"永联环卫苏U90657定期保养更换{cat_u['part_name']}，费用{p_u:g}元",
                vehicle_id="苏U90657",
                reported_project="永联环卫",
                reported_shop="机动车招标定点厂",
                symptom="常规保养与制动系统检查",
                declared_total_yuan=p_u,
                lines=[{
                    "raw_part_name": cat_u["part_name"],
                    "raw_spec": cat_u["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": p_u,
                    "declared_subtotal_yuan": p_u,
                    "catalog_item_id": cat_u["id"],
                }],
                agent_trace=_trace_steps("苏U90657", "永联环卫", 64),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-18, "10:30:00"),
            )
            _approve_order(conn, res["order_id"], "approved", "张建国·车队主管", "符合定期保养计划，准予报销", _iso_at_offset(-17, "09:15:00"))
            created_orders.append(res["order_id"])

        # (I) Rejected order: 苏EDX209 (重型自卸货车) 虚报高价件已驳回
        cat_heavy = _pick_catalog_item(conn, "苏EDX209", keywords=("机油", "黄油", "滤芯"))
        if cat_heavy:
            p_h = round(cat_heavy["unit_price_fen"] / 100.0, 2)
            over_h = round(p_h + 260.0, 2)
            res = verify_and_persist_repair_order(
                raw_text=f"兆丰片区苏EDX209更换{cat_heavy['part_name']}，外厂报价{over_h:g}元并加装爆闪灯195元",
                vehicle_id="苏EDX209",
                reported_project="兆丰片区",
                reported_shop="社会汽修厂",
                symptom="核出超合同招标价260元，未走定点采购",
                declared_total_yuan=round(over_h + 195.0, 2),
                lines=[
                    {
                        "raw_part_name": cat_heavy["part_name"],
                        "raw_spec": cat_heavy["spec"],
                        "quantity": 1,
                        "declared_unit_yuan": over_h,
                        "declared_subtotal_yuan": over_h,
                        "catalog_item_id": cat_heavy["id"],
                    },
                    {
                        "raw_part_name": "重型货车LED警示爆闪灯",
                        "raw_spec": "24V长条",
                        "quantity": 1,
                        "declared_unit_yuan": 195.0,
                        "declared_subtotal_yuan": 195.0,
                        "catalog_item_id": None,
                        "external_supplier_id": ext_ids[1],
                    },
                ],
                agent_trace=_trace_steps("苏EDX209", "兆丰片区", 52, web_cnt=1),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(-10, "14:20:00"),
            )
            _approve_order(conn, res["order_id"], "rejected", "李敏·财务核价", "未按招标目录价格执行，退回重报", _iso_at_offset(-9, "11:05:00"))
            created_orders.append(res["order_id"])

        # (J) Multi-month historical trend orders (-150d, -120d, -90d, -60d) for Dashboard & 3D diversity
        hist_candidates = [
            ("电动三轮双桶保洁车", -145, "车身外饰与雨刮更换", ("雨刮", "镜", "锁"), "李伟·片区负责人"),
            ("电动扫地车", -112, "前置清扫刷与液压保养", ("扫地车", "边刷", "保养"), "张建国·车队主管"),
            ("中型普通客车", -84, "空调滤芯与夏季油液保养", ("滤芯", "机油", "冷却"), "李伟·片区负责人"),
            ("电动巡逻车", -52, "电瓶组检测与转向灯光维修", ("电瓶", "灯", "保养"), "张建国·车队主管"),
        ]
        for vtype_kw, d_off, symp, part_kws, rev_name in hist_candidates:
            v_pick = conn.execute(
                """
                SELECT v.id, COALESCE(o.project_name, v.raw_project) AS proj, v.assigned_supplier
                FROM vehicles v LEFT JOIN orgs o ON v.org_id = o.id
                WHERE v.status='active' AND v.vehicle_type LIKE ?
                ORDER BY (v.org_id != 'org_unlinked') DESC, v.id ASC LIMIT 1
                """,
                (f"%{vtype_kw}%",),
            ).fetchone()
            if not v_pick:
                continue
            vid_h = v_pick["id"]
            c_item = _pick_catalog_item(conn, vid_h, keywords=part_kws)
            if c_item:
                unit_y = round(c_item["unit_price_fen"] / 100.0, 2)
                lines_h = [{
                    "raw_part_name": c_item["part_name"],
                    "raw_spec": c_item["spec"],
                    "quantity": 1,
                    "declared_unit_yuan": unit_y,
                    "declared_subtotal_yuan": unit_y,
                    "catalog_item_id": c_item["id"],
                }]
                decl_h = unit_y
            else:
                lines_h = [{
                    "raw_part_name": "常规维护保养工时与配件",
                    "raw_spec": "标准件",
                    "quantity": 1,
                    "declared_unit_yuan": 180.0,
                    "declared_subtotal_yuan": 180.0,
                    "catalog_item_id": None,
                }]
                decl_h = 180.0

            res_h = verify_and_persist_repair_order(
                raw_text=f"{v_pick['proj']}{vid_h}{symp}，费用{decl_h:g}元",
                vehicle_id=vid_h,
                reported_project=v_pick["proj"],
                reported_shop=v_pick["assigned_supplier"] or "杨燕",
                symptom=symp,
                declared_total_yuan=decl_h,
                lines=lines_h,
                agent_trace=_trace_steps(vid_h, v_pick["proj"], 30),
                save=True,
                db_path=build_db,
                created_at=_iso_at_offset(d_off, "13:30:00"),
            )
            _approve_order(conn, res_h["order_id"], "approved", rev_name, "月度台账已核销归档", _iso_at_offset(d_off + 1, "10:00:00"))
            created_orders.append(res_h["order_id"])

        # ------------------------------------------------------------------
        # 4. Seed Full Org & Lifecycle Change Events (6 distinct action types)
        # ------------------------------------------------------------------
        # 4.1 Transfer 黄98 from 聚成苑/新丰小区 -> 综合管理部 AFTER its repair order snapshot!
        v98 = conn.execute("SELECT id, org_id FROM vehicles WHERE id = '黄98'").fetchone()
        zonghe = conn.execute("SELECT id FROM orgs WHERE project_name = '综合管理部' AND status='active'").fetchone()
        if v98 and zonghe and v98["org_id"] != zonghe["id"]:
            _apply_preview_commit(
                build_db,
                "transfer_vehicle",
                {"vehicle_id": "黄98", "to_org_id": zonghe["id"], "note": "演示调拨：抽调黄98至综合管理部（保留原聚成苑报修快照）"},
            )

        # 4.2 Rename 零星业务 -> 零星维保专班
        lingxing = conn.execute("SELECT id FROM orgs WHERE project_name = '零星业务' AND status='active'").fetchone()
        if lingxing:
            _apply_preview_commit(
                build_db,
                "rename_org",
                {"org_id": lingxing["id"], "new_name": "零星维保专班", "note": "演示更名：保留原名别名不丢历史账目"},
            )

        # 4.3 Merge 永钢车间保洁 -> 永钢道路保洁
        yg_shop = conn.execute("SELECT id FROM orgs WHERE project_name = '永钢车间保洁' AND status='active'").fetchone()
        yg_road = conn.execute("SELECT id FROM orgs WHERE project_name = '永钢道路保洁' AND status='active'").fetchone()
        if yg_shop and yg_road:
            _apply_preview_commit(
                build_db,
                "merge_org",
                {"source_org_id": yg_shop["id"], "target_org_id": yg_road["id"], "note": "演示组织合并：保洁作业队整合"},
            )

        # 4.4 Create new org 新能源示范车队 + Buy new vehicle 绿888
        _apply_preview_commit(
            build_db,
            "create_org",
            {"division": "社区服务事业部", "dept": "市容板块", "project_name": "新能源示范车队", "aliases": ["示范车队"], "note": "演示新建组织节点"},
        )
        new_fleet = conn.execute("SELECT id FROM orgs WHERE project_name = '新能源示范车队' AND status='active'").fetchone()
        if new_fleet:
            _apply_preview_commit(
                build_db,
                "buy_vehicle",
                {
                    "id": "绿888",
                    "vehicle_type": "电动扫地车",
                    "org_id": new_fleet["id"],
                    "unit_original_value": 128000,
                    "expected_life_months": 60,
                    "depreciated_months": 2,
                    "residual_value": 123733,
                    "start_date": _date_offset(-60),
                    "purchase_date": _date_offset(-62),
                    "inspection_due_date": _date_offset(300),
                    "insurance_start_date": _date_offset(-60),
                    "insurance_due_date": _date_offset(305),
                    "insurance_premium_yuan": 2400,
                    "claimed_this_year": 0,
                    "note": "演示新购入库：2026批次新能源电动扫地车",
                },
            )

        # 4.5 Scrap 1 old retired vehicle (excluding showcase vehicles)
        scrap_cand = conn.execute(
            """
            SELECT id FROM vehicles
            WHERE status='active' AND expected_life_months IS NOT NULL
              AND depreciated_months >= expected_life_months
              AND id NOT IN ('浅蓝50','黄98','深蓝18','L32','绿888','苏U90657','苏EDX209','苏E57XU2','苏EFP301','苏ELH560','苏EBS8881','苏E2F198','苏ELG336')
            LIMIT 1
            """
        ).fetchone()
        if scrap_cand:
            _apply_preview_commit(
                build_db,
                "scrap_vehicle",
                {"vehicle_id": scrap_cand["id"], "actual_scrap_date": _date_offset(-5), "reason": "已满折旧且维修经济性不足，办理退役报废"},
            )

        # ------------------------------------------------------------------
        # 5. Seed Rule Audit Logs (2 real rule edits)
        # ------------------------------------------------------------------
        _apply_preview_commit(
            build_db,
            "update_rule",
            {"key": "green_auto_approve_max_fen", "value": 25000, "note": "演示调参：小额绿灯自动放行上限上调至 ¥250"},
        )
        _apply_preview_commit(
            build_db,
            "update_rule",
            {"key": "repeat_part_days", "value": 45, "note": "演示调参：易损件同部件复修预警窗口收紧至 45 天"},
        )

        summary = {
            "orgs": conn.execute("SELECT COUNT(*) FROM orgs WHERE status='active'").fetchone()[0],
            "vehicles": conn.execute("SELECT COUNT(*) FROM vehicles").fetchone()[0],
            "repair_orders": conn.execute("SELECT COUNT(*) FROM repair_orders").fetchone()[0],
            "pending_orders": conn.execute("SELECT COUNT(*) FROM repair_orders WHERE approval_status='pending'").fetchone()[0],
            "asset_events": conn.execute("SELECT COUNT(*) FROM asset_events").fetchone()[0],
            "external_suppliers": conn.execute("SELECT COUNT(*) FROM external_suppliers").fetchone()[0],
            "rule_audit_logs": conn.execute("SELECT COUNT(*) FROM rule_audit_logs").fetchone()[0],
            "demo_orders": created_orders,
        }
    finally:
        conn.close()

    # Release any pooled/cached connections and atomically swap into demo_db
    gc.collect()
    for sidecar in (Path(f"{demo_db}-wal"), Path(f"{demo_db}-shm")):
        if sidecar.exists():
            try:
                sidecar.unlink()
            except OSError:
                pass
    if build_db.exists():
        os.replace(build_db, demo_db)
    return summary


def main() -> None:
    res = reset_demo_db()
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
