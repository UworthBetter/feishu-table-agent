"""Feishu Card 1.0 renderer for Fleet V2 (decoupled from legacy src/feishu/)."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

_APPROVAL_LABELS: dict[str, str] = {
    "auto_approved": "免审自动通过",
    "pending": "待人工复核",
    "approved": "已审批通过",
    "rejected": "已驳回",
}

_LIGHT_LABELS: dict[str, str] = {
    "green": "绿灯正常",
    "yellow": "黄灯待复核",
    "red": "红灯预警",
}

_MATCH_SOURCE_LABELS: dict[str, str] = {
    "contract_catalog": "合同价目",
    "cross_supplier": "跨目录参考",
    "web_search": "联网参考",
    "unmatched": "未命中",
    "anomaly_blocked": "异常拦截",
}

_ACTION_LABELS: dict[str, str] = {
    "transfer_vehicle": "调拨车辆",
    "rename_org": "组织更名",
    "merge_org": "组织合并",
    "dissolve_org": "组织解散",
    "create_org": "新建组织",
    "buy_vehicle": "新车入库",
    "scrap_vehicle": "车辆报废",
    "update_vehicle": "更新档案",
    "update_rule": "调整规则",
}


def _safe_text(value: Any) -> str:
    """Strip backticks because Feishu Card 1.0 lark_md rejects <code> tags (ErrCode 11310)."""
    return str(value if value is not None else "").replace("`", "")


def _md(content: str) -> dict[str, Any]:
    return {"tag": "div", "text": {"tag": "lark_md", "content": _safe_text(content)}}


def _hr() -> dict[str, Any]:
    return {"tag": "hr"}


def _note(content: str) -> dict[str, Any]:
    return {"tag": "note", "elements": [{"tag": "plain_text", "content": _safe_text(content)}]}


def _to_yuan(obj: dict[str, Any], yuan_key: str, fen_key: str) -> float | None:
    y = obj.get(yuan_key)
    if y is not None:
        try:
            return float(y)
        except (TypeError, ValueError):
            pass
    fen = obj.get(fen_key)
    if fen is not None:
        try:
            return round(float(fen) / 100.0, 2)
        except (TypeError, ValueError):
            pass
    return None


def _fmt_yuan(val: float | None, fallback: str = "未报") -> str:
    if val is None:
        return fallback
    return f"¥{val:,.2f}"


def _fmt_qty(qty: Any) -> str:
    try:
        num = float(qty)
    except (TypeError, ValueError):
        return str(qty or 1)
    return str(int(num)) if num.is_integer() else f"{num:.2f}".rstrip("0").rstrip(".")


def _link_button(label: str, url: str) -> dict[str, Any]:
    return {
        "tag": "button",
        "text": {"tag": "plain_text", "content": label},
        "type": "default",
        "multi_url": {
            "url": url,
            "pc_url": url,
            "android_url": url,
            "ios_url": url,
        },
    }


def _action_button(label: str, btn_type: str, value: dict[str, str]) -> dict[str, Any]:
    return {
        "tag": "button",
        "text": {"tag": "plain_text", "content": label},
        "type": btn_type,
        "value": {str(k): str(v) for k, v in value.items()},
    }


def _resolve_header_color(traffic_light: str, approval_status: str) -> str:
    if approval_status in ("approved", "auto_approved"):
        return "green"
    if approval_status == "rejected":
        return "grey"
    return {"red": "red", "yellow": "orange", "green": "green"}.get(traffic_light, "blue")


def _env_badge(env_mode: str) -> str:
    if env_mode == "demo":
        return "【演示沙盒库】"
    if env_mode == "prod":
        return "【正式库】"
    return ""


def render_repair_audit_card(
    order: dict[str, Any],
    *,
    web_base_url: str = "http://localhost:5173",
    reviewer_note: str = "",
    env_mode: str = "",
) -> dict[str, Any]:
    """Render an interactive audit card compatible with both audit_repair() and _parse_order_row()."""
    order_id = str(order.get("order_id") or order.get("id") or "")
    traffic_light = str(order.get("traffic_light") or "yellow")
    approval_status = str(order.get("approval_status") or "pending")
    vehicle_id = order.get("vehicle_id")
    vehicle = order.get("vehicle") or {}

    header_color = _resolve_header_color(traffic_light, approval_status)
    light_text = _LIGHT_LABELS.get(traffic_light, traffic_light)
    approval_text = _APPROVAL_LABELS.get(approval_status, approval_status)
    title_text = f"报修核价 · {light_text} | {approval_text}"

    elements: list[dict[str, Any]] = []

    # 1. Vehicle & ownership snapshot block
    v_label = "未锁定车辆"
    if vehicle_id:
        sticker = vehicle.get("sticker_code") or ""
        plate = vehicle.get("plate") or ""
        id_parts = [p for p in (vehicle_id, sticker if sticker != vehicle_id else "", plate) if p]
        v_type = vehicle.get("vehicle_type") or "车型未知"
        supplier = vehicle.get("assigned_supplier") or "未分配供应商"
        v_label = f"{' / '.join(id_parts)}（{v_type} · 签约商：{supplier}）"

    org_snapshot = order.get("org_name_snapshot") or order.get("reported_project") or "未归属项目"
    shop = order.get("reported_shop") or "未注明维修点"
    symptom = order.get("symptom") or ""

    meta_lines = [
        f"**工单编号**：{order_id}",
        f"**锁定车辆**：{v_label}",
        f"**归属快照**：{org_snapshot}    **维修点**：{shop}",
    ]
    if symptom:
        meta_lines.append(f"**故障简述**：{symptom}")
    elements.append(_md("\n".join(meta_lines)))

    # 2. Totals block
    declared_total = _to_yuan(order, "declared_total_yuan", "declared_total_fen")
    computed_total = _to_yuan(order, "computed_total_yuan", "computed_total_fen")
    catalog_total = _to_yuan(order, "catalog_total_yuan", "catalog_total_fen")
    overprice_total = _to_yuan(order, "overprice_yuan", "overprice_fen")

    effective_declared = computed_total if computed_total is not None else declared_total
    overprice_str = (
        f"+¥{overprice_total:,.2f}（超合同价）"
        if overprice_total is not None and overprice_total > 0
        else (_fmt_yuan(overprice_total, "无") if overprice_total is not None else "待核")
    )
    elements.append(
        _md(
            "**金额核算**：申报 "
            f"{_fmt_yuan(effective_declared)}  ｜  标准参考 {_fmt_yuan(catalog_total, '无匹配')}  ｜  差额 {overprice_str}"
        )
    )

    # 3. Line items (max 12)
    lines = order.get("lines") or []
    elements.append(_hr())
    if lines:
        item_rows: list[str] = ["**配件核价明细**"]
        for line in lines[:12]:
            part = line.get("raw_part_name") or "未命名配件"
            spec = f"（{line['raw_spec']}）" if line.get("raw_spec") else ""
            qty = _fmt_qty(line.get("quantity", 1))
            src = _MATCH_SOURCE_LABELS.get(str(line.get("match_source") or ""), str(line.get("match_source") or ""))
            decl_sub = _to_yuan(line, "declared_subtotal_yuan", "declared_subtotal_fen")
            cat_sub = _to_yuan(line, "catalog_subtotal_yuan", "catalog_subtotal_fen")
            over = _to_yuan(line, "overprice_yuan", "overprice_fen")
            extra = f" · 超价 +¥{over:,.2f}" if over is not None and over > 0 else ""
            note = f" · {line['note']}" if line.get("note") and not extra else ""
            item_rows.append(
                f"• {part}{spec} × {qty} ｜ 报 {_fmt_yuan(decl_sub)} / 标 {_fmt_yuan(cat_sub, '无')} ｜ {src}{extra}{note}"
            )
        if len(lines) > 12:
            item_rows.append(f"…其余 {len(lines) - 12} 项请点击下方「大屏留痕详情」查看。")
        elements.append(_md("\n".join(item_rows)))
    else:
        elements.append(_md("**配件核价明细**：未拆分出具体配件行，请结合原报修描述人工复核。"))

    # 4. Warnings
    warnings = order.get("lifecycle_warnings") or []
    if warnings:
        warn_lines = ["**风控与生命周期预警**"]
        for w in warnings[:8]:
            lvl = "红" if w.get("level") == "red" else "黄"
            warn_lines.append(f"• [{lvl}标] {w.get('message') or w.get('code') or ''}")
        elements.append(_hr())
        elements.append(_md("\n".join(warn_lines)))

    # 5. Approval controls or decision receipt
    if approval_status == "pending" and order_id:
        elements.append(_hr())
        elements.append(
            {
                "tag": "action",
                "actions": [
                    _action_button(
                        "审批通过",
                        "primary",
                        {"v2_action": "approve_order", "order_id": order_id, "decision": "approved"},
                    ),
                    _action_button(
                        "驳回此单",
                        "danger",
                        {"v2_action": "approve_order", "order_id": order_id, "decision": "rejected"},
                    ),
                ],
            }
        )
    elif reviewer_note:
        elements.append(_hr())
        elements.append(_md(f"**人工处理记录**：{reviewer_note}"))

    # 6. Deep links to Fleet V2 frontend
    base = (web_base_url or "").rstrip("/")
    if base and order_id:
        link_buttons = [_link_button("大屏留痕详情", f"{base}/trace?order_id={quote(order_id)}")]
        if vehicle_id:
            vid_q = quote(str(vehicle_id))
            link_buttons.append(_link_button("单车 3D 档案", f"{base}/vehicle?vehicle_id={vid_q}"))
            org_snap_id = order.get("org_id_snapshot")
            pano_url = f"{base}/panorama?vehicle_id={vid_q}"
            if org_snap_id:
                pano_url += f"&org_id={quote(str(org_snap_id))}"
            link_buttons.append(_link_button("组织全景定位", pano_url))
        elements.append({"tag": "action", "actions": link_buttons})

    raw_preview = _safe_text(order.get("raw_text") or "").replace("\n", " ").strip()
    if len(raw_preview) > 80:
        raw_preview = raw_preview[:80] + "…"
    badge = _env_badge(env_mode)
    footer_text = f"Fleet V2 智管内核{badge} · {approval_text}"
    if raw_preview:
        footer_text += f" ｜ 原文：{raw_preview}"
    elements.append(_note(footer_text))

    return {
        "config": {"wide_screen_mode": True, "enable_forward": True},
        "header": {"template": header_color, "title": {"tag": "plain_text", "content": _safe_text(title_text)}},
        "elements": elements,
    }


def render_chat_reply_card(
    reply: str,
    pending_drafts: list[dict[str, Any]],
    *,
    web_base_url: str = "http://localhost:5173",
    title: str = "车队资产智能管家",
    env_mode: str = "",
) -> dict[str, Any]:
    """Render agent chat response plus 1-click confirmation buttons for change drafts."""
    has_pending = any(d.get("status") == "pending" for d in pending_drafts)
    header_color = "orange" if has_pending else "blue"
    elements: list[dict[str, Any]] = [_md(reply or "已完成查询。")]

    for d in pending_drafts:
        if d.get("status") != "pending":
            continue
        draft_id = str(d.get("draft_id") or "")
        action = str(d.get("action") or "")
        action_cn = _ACTION_LABELS.get(action, action)
        preview = d.get("preview") or {}
        impact = preview.get("impact_summary") or "请核对变更影响范围后确认落库。"
        elements.append(_hr())
        elements.append(
            _md(
                f"**待确认变更草稿**：{action_cn}（草稿号 {draft_id}）\n"
                f"**影响预演**：{impact}"
            )
        )
        elements.append(
            {
                "tag": "action",
                "actions": [
                    _action_button(
                        "确认落库",
                        "primary",
                        {"v2_action": "commit_draft", "draft_id": draft_id, "action": action},
                    ),
                    _action_button(
                        "取消预演",
                        "default",
                        {"v2_action": "cancel_draft", "draft_id": draft_id, "action": action},
                    ),
                ],
            }
        )

    base = (web_base_url or "").rstrip("/")
    if base:
        elements.append(
            {
                "tag": "action",
                "actions": [
                    _link_button("组织全景图", f"{base}/panorama"),
                    _link_button("合同与规则中心", f"{base}/catalog"),
                ],
            }
        )

    elements.append(_note(f"Fleet V2 交互式管家{_env_badge(env_mode)} · 变更均须先预演再确认落库"))
    return {
        "config": {"wide_screen_mode": True, "enable_forward": True},
        "header": {"template": header_color, "title": {"tag": "plain_text", "content": _safe_text(title)}},
        "elements": elements,
    }


def render_draft_result_card(
    draft_id: str,
    action: str,
    result: dict[str, Any],
    *,
    cancelled: bool = False,
    web_base_url: str = "http://localhost:5173",
    env_mode: str = "",
) -> dict[str, Any]:
    """Render updated card after commit_draft or cancel_draft callback."""
    action_cn = _ACTION_LABELS.get(action, action or "台账变更")
    if cancelled:
        color = "grey"
        title = f"已取消预演 · {action_cn}"
        body = f"草稿 **{draft_id}** 已取消，正式台账与组织架构未发生任何修改。"
    elif result.get("ok"):
        color = "green"
        title = f"变更已正式落库 · {action_cn}"
        msg = result.get("message") or "台账与审计日志已更新。"
        body = f"草稿 **{draft_id}** 已事务提交。\n{msg}"
    else:
        color = "red"
        title = f"变更提交失败 · {action_cn}"
        err = result.get("error") or "未知错误"
        body = f"草稿 **{draft_id}** 未落库：{err}"

    elements: list[dict[str, Any]] = [_md(body)]
    base = (web_base_url or "").rstrip("/")
    if base:
        elements.append(
            {
                "tag": "action",
                "actions": [_link_button("打开组织全景图核对", f"{base}/panorama")],
            }
        )
    elements.append(_note(f"Fleet V2 事务变更回执{_env_badge(env_mode)}"))
    return {
        "config": {"wide_screen_mode": True, "enable_forward": True},
        "header": {"template": color, "title": {"tag": "plain_text", "content": _safe_text(title)}},
        "elements": elements,
    }


def render_help_card(*, web_base_url: str = "http://localhost:5173", env_mode: str = "") -> dict[str, Any]:
    """Render concise Fleet V2 Feishu bot usage guide."""
    elements: list[dict[str, Any]] = [
        _md(
            "**1. 报修核价（自动写入大屏留痕）**\n"
            "• 直接发送报修文字或微信报修截图（例如：兆丰片区浅蓝50号电动三轮车换2条朝阳300-12内胎，共70元）\n"
            "• 机器人自动锁定车型、核对合同价与质保周期，并返回带审批按钮的红黄绿核价卡片\n\n"
            "**2. 资产调拨 / 查车查价 / 组织调整**\n"
            "• 发送查询或调拨指令（例如：查车 浅蓝50 / 把黄98调拨到永联环卫 / 把绿12报废）\n"
            "• 所有写操作均先生成影响预演卡片，点击「确认落库」后才写入台账\n\n"
            "**3. 强制走报修入口**\n"
            "• 若文本含容易误判为查询的字眼，请在开头加上 报修："
        )
    ]
    base = (web_base_url or "").rstrip("/")
    if base:
        elements.append(
            {
                "tag": "action",
                "actions": [
                    _link_button("分析留痕", f"{base}/trace"),
                    _link_button("全景架构", f"{base}/panorama"),
                    _link_button("经营看板", f"{base}/dashboard"),
                ],
            }
        )
    elements.append(_note(f"Fleet V2 独立长连接机器人{_env_badge(env_mode)}"))
    return {
        "config": {"wide_screen_mode": True, "enable_forward": True},
        "header": {"template": "blue", "title": {"tag": "plain_text", "content": "永联车队智管 V2 · 使用说明"}},
        "elements": elements,
    }


def render_error_card(title: str, message: str) -> dict[str, Any]:
    """Render user-friendly error notice card."""
    return {
        "config": {"wide_screen_mode": True, "enable_forward": False},
        "header": {"template": "red", "title": {"tag": "plain_text", "content": _safe_text(title)}},
        "elements": [
            _md(message),
            _note("Fleet V2 智管机器人 · 请补充信息后重试"),
        ],
    }
