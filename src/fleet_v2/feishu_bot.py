"""Standalone Fleet V2 Feishu WebSocket Long-Connection Bot.

Completely independent from legacy ``src/feishu/``. Connects directly to ``src/fleet_v2``
(``FleetAgent``, ``data/fleet.db``, ``repair_orders``, ``change_drafts``) so Feishu group
reports stream straight into the ``/trace`` live feed and interactive Feishu cards can
approve orders or commit org/vehicle changes in place.

Usage:
    python -m src.fleet_v2.feishu_bot
    python -m src.fleet_v2.feishu_bot --demo --demo-text "兆丰片区浅蓝50换2条300-12内胎，70元"
"""

from __future__ import annotations

import argparse
import base64
import json
import logging
import os
import re
from pathlib import Path
from threading import Lock, Thread
from typing import Any, Literal

from dotenv import load_dotenv

from . import ROOT
from .agent import FleetAgent
from .api import _parse_order_row
from .db import get_rules, init_db, now_iso
from .db_mode import get_active_db_path, get_active_mode
from .feishu_cards import (
    render_chat_reply_card,
    render_draft_result_card,
    render_error_card,
    render_help_card,
    render_repair_audit_card,
)
from .tools import _format_vehicle_card, commit_change

load_dotenv(ROOT / ".env", override=False)

logger = logging.getLogger("fleet_v2.feishu_bot")

_MENTION_RE = re.compile(r"@_(?:user_\d+|all)\b")
_HELP_WORDS = {"帮助", "help", "/help", "菜单", "使用说明", "指令"}
_FORCE_AUDIT_PREFIXES = ("报修：", "报修:", "报修 ", "/报修", "/audit")
_FORCE_CHAT_PREFIXES = ("/管理", "管理：", "管理:", "/chat", "/查询", "查询：", "查询:")
_CHAT_KEYWORDS = (
    "查车",
    "查价",
    "查目录",
    "查配件",
    "查询",
    "调拨",
    "合并",
    "解散",
    "撤销",
    "改名",
    "重命名",
    "新增项目",
    "新建项目",
    "新建组织",
    "新购",
    "买车",
    "买新车",
    "入库",
    "报废",
    "停用",
    "修改规则",
    "调整规则",
    "规则阈值",
    "draft_",
)


def _is_placeholder_cred(value: str) -> bool:
    v = value.strip()
    return not v or v.startswith(("cli_xxxx", "PENDING_", "your_")) or set(v) == {"x"}


def _safe_json_loads(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            data = json.loads(raw)
            return data if isinstance(data, dict) else {}
        except json.JSONDecodeError:
            return {}
    return {}


def _extract_post_text_and_images(content_dict: dict[str, Any]) -> tuple[str, list[str]]:
    body = content_dict.get("zh_cn") or content_dict.get("en_us") or content_dict
    title = str(body.get("title") or "").strip()
    lines: list[str] = [title] if title else []
    images: list[str] = []
    for paragraph in body.get("content") or []:
        if not isinstance(paragraph, list):
            continue
        parts: list[str] = []
        for elem in paragraph:
            if not isinstance(elem, dict):
                continue
            tag = elem.get("tag")
            if tag in ("text", "a"):
                parts.append(str(elem.get("text") or ""))
            elif tag == "img" and elem.get("image_key"):
                images.append(str(elem["image_key"]))
        if parts:
            lines.append("".join(parts))
    return "\n".join(line for line in lines if line), images


class FleetV2BotService:
    """Core message routing, persistence, and card callback logic for Fleet V2."""

    def __init__(
        self,
        db_path: str | Path | None = None,
        *,
        web_base_url: str | None = None,
        allow_web_search: bool | None = None,
        approver_ids: set[str] | None = None,
    ) -> None:
        self._explicit_db_path = Path(db_path) if db_path is not None else None
        self.web_base_url = (
            web_base_url
            if web_base_url is not None
            else os.getenv("FLEET_V2_WEB_URL", "http://localhost:5173")
        ).rstrip("/")
        if allow_web_search is None:
            self.allow_web_search = os.getenv("FLEET_V2_ALLOW_WEB_SEARCH", "false").strip().lower() == "true"
        else:
            self.allow_web_search = allow_web_search
        if approver_ids is None:
            raw_approvers = os.getenv("FLEET_V2_APPROVERS", "").strip()
            self.approver_ids = {x.strip() for x in raw_approvers.split(",") if x.strip()}
        else:
            self.approver_ids = set(approver_ids)

    @property
    def db_path(self) -> Path:
        if self._explicit_db_path is not None:
            return self._explicit_db_path
        return get_active_db_path()

    @property
    def env_mode(self) -> str:
        if self._explicit_db_path is not None or os.getenv("FLEET_V2_DB", "").strip():
            return "custom"
        return get_active_mode()

    @staticmethod
    def strip_mentions(text: str) -> str:
        cleaned = _MENTION_RE.sub("", text or "")
        lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in cleaned.splitlines()]
        return "\n".join(ln for ln in lines if ln).strip()

    @classmethod
    def classify_intent(cls, text: str) -> Literal["help", "chat", "audit"]:
        cleaned = cls.strip_mentions(text)
        low = cleaned.lower()
        if not cleaned or low in _HELP_WORDS:
            return "help"
        for prefix in _FORCE_AUDIT_PREFIXES:
            if low.startswith(prefix.lower()):
                return "audit"
        for prefix in _FORCE_CHAT_PREFIXES:
            if low.startswith(prefix.lower()):
                return "chat"
        if any(kw in low for kw in _CHAT_KEYWORDS):
            return "chat"
        return "audit"

    @staticmethod
    def _strip_prefix(text: str, prefixes: tuple[str, ...]) -> str:
        stripped = text.strip()
        low = stripped.lower()
        for prefix in prefixes:
            if low.startswith(prefix.lower()):
                return stripped[len(prefix):].strip()
        return stripped

    def extract_text_from_images(self, image_bytes_list: list[bytes]) -> str:
        """Best-effort OCR/transcription of WeChat repair screenshots via configured vision model."""
        if not image_bytes_list:
            return ""
        api_key = os.getenv("VISION_API_KEY", "").strip()
        model = os.getenv("VISION_MODEL", "").strip()
        base_url = (os.getenv("VISION_API_BASE") or os.getenv("CHAT_API_BASE") or "").strip().rstrip("/")
        if _is_placeholder_cred(api_key) or not model or not base_url:
            return ""

        try:
            from openai import OpenAI

            client = OpenAI(api_key=api_key, base_url=base_url, timeout=30.0, max_retries=1)
            content_parts: list[dict[str, Any]] = [
                {
                    "type": "text",
                    "text": (
                        "请完整准确转写这些微信/飞书车辆报修或维修清单截图中的文字信息，"
                        "保留车牌或贴码（如浅蓝50/黄98）、项目名称、故障描述、配件名称、规格型号、数量和报价金额。"
                        "不要编造图中不存在的内容，直接输出纯文本。"
                    ),
                }
            ]
            for raw in image_bytes_list[:4]:
                b64 = base64.b64encode(raw).decode("ascii")
                content_parts.append({"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}})

            resp = client.chat.completions.create(
                model=model,
                temperature=0,
                max_tokens=1200,
                messages=[{"role": "user", "content": content_parts}],
            )
            return (resp.choices[0].message.content or "").strip()
        except Exception as exc:
            logger.warning("Vision image extraction failed: %s", exc)
            return ""

    def handle_message(
        self,
        text: str,
        *,
        image_bytes: list[bytes] | None = None,
        sender_id: str = "",
        chat_type: str = "group",
    ) -> list[dict[str, Any]]:
        """Process one Feishu message and return interactive Card 1.0 JSON payloads."""
        cleaned_text = self.strip_mentions(text)
        img_text = self.extract_text_from_images(image_bytes or [])

        if img_text and cleaned_text:
            merged_text = f"{cleaned_text}\n[截图识别内容]\n{img_text}"
        elif img_text:
            merged_text = img_text
        else:
            merged_text = cleaned_text

        if not merged_text:
            if image_bytes:
                return [
                    render_error_card(
                        "截图未配置识图或未能提取文本",
                        "请补充文字报修描述，或在 .env 中配置可用的 VISION_API_KEY / VISION_MODEL。",
                    )
                ]
            return [render_help_card(web_base_url=self.web_base_url, env_mode=self.env_mode)]

        intent = self.classify_intent(merged_text)
        if intent == "help":
            return [render_help_card(web_base_url=self.web_base_url, env_mode=self.env_mode)]

        if intent == "chat":
            prompt_text = self._strip_prefix(merged_text, _FORCE_CHAT_PREFIXES)
            return [self._run_chat(prompt_text)]

        audit_text = self._strip_prefix(merged_text, _FORCE_AUDIT_PREFIXES)
        return [self._run_audit(audit_text)]

    def _run_audit(self, raw_text: str) -> dict[str, Any]:
        conn = init_db(self.db_path)
        conn.close()
        try:
            agent = FleetAgent(self.db_path, allow_web_search=self.allow_web_search)
            result = agent.audit_repair(raw_text, save=True)
            result.setdefault("raw_text", raw_text)
            return render_repair_audit_card(result, web_base_url=self.web_base_url, env_mode=self.env_mode)
        except Exception as exc:
            logger.exception("FleetV2 audit_repair failed")
            return render_error_card("报修核价处理失败", f"未能完成核价：{exc}")

    def _run_chat(self, message: str) -> dict[str, Any]:
        conn = init_db(self.db_path)
        try:
            before_ids = {r["draft_id"] for r in conn.execute("SELECT draft_id FROM change_drafts").fetchall()}
        finally:
            conn.close()

        try:
            agent = FleetAgent(self.db_path, allow_web_search=self.allow_web_search)
            result = agent.chat(message)
        except Exception as exc:
            logger.exception("FleetV2 agent.chat failed")
            return render_error_card("管家指令处理失败", f"智能体调用异常：{exc}")

        conn = init_db(self.db_path)
        try:
            new_drafts: list[dict[str, Any]] = []
            for r in conn.execute("SELECT * FROM change_drafts ORDER BY created_at DESC LIMIT 20").fetchall():
                if r["draft_id"] not in before_ids:
                    new_drafts.append(
                        {
                            "draft_id": r["draft_id"],
                            "action": r["action"],
                            "status": r["status"],
                            "preview": json.loads(r["preview_json"]),
                            "created_at": r["created_at"],
                        }
                    )
        finally:
            conn.close()

        return render_chat_reply_card(
            result.get("reply") or "",
            new_drafts,
            web_base_url=self.web_base_url,
            env_mode=self.env_mode,
        )

    def approve_order_in_db(
        self,
        order_id: str,
        decision: str,
        *,
        reviewer: str = "",
        note: str = "",
    ) -> dict[str, Any]:
        """Persist human approval on repair_orders identically to POST /api/v2/orders/{id}/approve."""
        if decision not in ("approved", "rejected"):
            return {"ok": False, "error": f"不支持的审批决定: {decision}"}

        conn = init_db(self.db_path)
        try:
            row = conn.execute("SELECT * FROM repair_orders WHERE id = ?", (order_id,)).fetchone()
            if not row:
                return {"ok": False, "error": f"未找到报修单 {order_id}"}

            ts = now_iso()
            trace = json.loads(row["agent_trace_json"] or "[]")
            trace.append(
                {
                    "round": len(trace) + 1,
                    "tool": "__human_approval__",
                    "args": {"decision": decision, "reviewer": reviewer or "feishu_user", "note": note},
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
            updated = conn.execute("SELECT * FROM repair_orders WHERE id = ?", (order_id,)).fetchone()
            order_dict = _parse_order_row(conn, updated)
            if updated["vehicle_id"]:
                v_row = conn.execute("SELECT * FROM vehicles WHERE id = ?", (updated["vehicle_id"],)).fetchone()
                if v_row:
                    order_dict["vehicle"] = _format_vehicle_card(conn, v_row, get_rules(conn))
            return {"ok": True, "order": order_dict, "reviewed_at": ts}
        finally:
            conn.close()

    def cancel_draft_in_db(self, draft_id: str) -> dict[str, Any]:
        """Cancel a pending change draft without touching orgs or vehicles."""
        conn = init_db(self.db_path)
        try:
            row = conn.execute("SELECT * FROM change_drafts WHERE draft_id = ?", (draft_id,)).fetchone()
            if not row:
                return {"ok": False, "error": f"未找到变更草稿 {draft_id}"}
            if row["status"] == "committed":
                return {"ok": False, "error": f"草稿 {draft_id} 已落库，无法取消"}
            with conn:
                conn.execute(
                    "UPDATE change_drafts SET status = 'cancelled' WHERE draft_id = ?",
                    (draft_id,),
                )
            return {"ok": True, "draft_id": draft_id, "action": row["action"], "status": "cancelled"}
        finally:
            conn.close()

    def handle_card_action(
        self,
        action_value: dict[str, Any],
        *,
        operator_id: str = "",
    ) -> tuple[dict[str, Any], str, str]:
        """Handle interactive card callbacks (`approve_order`, `commit_draft`, `cancel_draft`)."""
        if self.approver_ids and operator_id not in self.approver_ids:
            return (
                render_error_card("无操作权限", f"当前操作人（{operator_id or '未知'}）不在 FLEET_V2_APPROVERS 白名单内。"),
                "error",
                "无审批或落库权限",
            )

        act = str(action_value.get("v2_action") or "")
        if act == "approve_order":
            order_id = str(action_value.get("order_id") or "")
            decision = str(action_value.get("decision") or "")
            res = self.approve_order_in_db(
                order_id,
                decision,
                reviewer=operator_id or "feishu_reviewer",
                note="飞书卡片回调审批",
            )
            if not res.get("ok"):
                return (
                    render_error_card("审批失败", str(res.get("error") or "未知错误")),
                    "error",
                    str(res.get("error") or "审批失败"),
                )
            verb = "审批通过" if decision == "approved" else "已驳回"
            note = f"{operator_id or '飞书审批人'} 于 {res['reviewed_at']} 操作：{verb}"
            return (
                render_repair_audit_card(res["order"], web_base_url=self.web_base_url, reviewer_note=note, env_mode=self.env_mode),
                "success",
                f"工单 {order_id} {verb}",
            )

        if act == "commit_draft":
            draft_id = str(action_value.get("draft_id") or "")
            action_name = str(action_value.get("action") or "")
            res = commit_change(draft_id, db_path=self.db_path)
            card = render_draft_result_card(
                draft_id,
                action_name or str(res.get("action") or ""),
                res,
                web_base_url=self.web_base_url,
                env_mode=self.env_mode,
            )
            if res.get("ok"):
                return card, "success", f"草稿 {draft_id} 已正式落库"
            return card, "error", str(res.get("error") or "落库失败")

        if act == "cancel_draft":
            draft_id = str(action_value.get("draft_id") or "")
            action_name = str(action_value.get("action") or "")
            res = self.cancel_draft_in_db(draft_id)
            if not res.get("ok"):
                return (
                    render_error_card("取消预演失败", str(res.get("error") or "未知错误")),
                    "error",
                    str(res.get("error") or "取消失败"),
                )
            card = render_draft_result_card(
                draft_id,
                action_name or str(res.get("action") or ""),
                res,
                cancelled=True,
                web_base_url=self.web_base_url,
                env_mode=self.env_mode,
            )
            return card, "info", f"草稿 {draft_id} 已取消"

        return (
            render_error_card("未识别的卡片操作", f"不支持的动作：{act or '空'}"),
            "warning",
            "未识别的卡片动作",
        )


def _reply_cards_via_sdk(sdk_client: Any, message_id: str, card_list: list[dict[str, Any]]) -> None:
    from lark_oapi.api.im.v1 import ReplyMessageRequest, ReplyMessageRequestBody

    for card in card_list:
        body = (
            ReplyMessageRequestBody.builder()
            .msg_type("interactive")
            .content(json.dumps(card, ensure_ascii=False))
            .build()
        )
        req = ReplyMessageRequest.builder().message_id(message_id).request_body(body).build()
        resp = sdk_client.im.v1.message.reply(req)
        if not resp.success():
            logger.error("Failed to reply card: code=%s msg=%s", resp.code, resp.msg)


def _download_images_via_sdk(sdk_client: Any, message_id: str, image_keys: list[str]) -> list[bytes]:
    from lark_oapi.api.im.v1 import GetMessageResourceRequest

    downloaded: list[bytes] = []
    for key in image_keys:
        if not key:
            continue
        req = GetMessageResourceRequest.builder().message_id(message_id).file_key(key).type("image").build()
        try:
            resp = sdk_client.im.v1.message_resource.get(req)
            if resp.success() and getattr(resp, "file", None) is not None:
                downloaded.append(resp.file.read())
        except Exception as exc:
            logger.warning("Failed to download image %s: %s", key, exc)
    return downloaded


def _extract_ws_message(data: Any) -> dict[str, Any]:
    event = getattr(data, "event", None)
    message = getattr(event, "message", None)
    sender = getattr(event, "sender", None)
    sender_id_obj = getattr(sender, "sender_id", None)

    actor = str(
        getattr(sender_id_obj, "open_id", None)
        or getattr(sender_id_obj, "user_id", None)
        or getattr(sender_id_obj, "union_id", None)
        or ""
    )
    msg_id = str(getattr(message, "message_id", "") or "")
    msg_type = str(getattr(message, "message_type", "text") or "text")
    chat_type = str(getattr(message, "chat_type", "group") or "group")
    content_dict = _safe_json_loads(getattr(message, "content", None))

    text = ""
    image_keys: list[str] = []
    if msg_type == "text":
        text = str(content_dict.get("text") or "")
    elif msg_type == "post":
        text, image_keys = _extract_post_text_and_images(content_dict)
    elif msg_type == "image":
        if content_dict.get("image_key"):
            image_keys = [str(content_dict["image_key"])]
    else:
        text = str(content_dict.get("text") or "")

    return {
        "message_id": msg_id,
        "msg_type": msg_type,
        "chat_type": chat_type,
        "actor": actor,
        "text": text,
        "image_keys": image_keys,
    }


def run_ws_bot(
    service: FleetV2BotService,
    *,
    app_id: str,
    app_secret: str,
) -> None:
    """Start Feishu WebSocket long-connection bot (no public domain or HTTPS required)."""
    import lark_oapi as lark
    from lark_oapi.event.callback.model.p2_card_action_trigger import (
        CallBackCard,
        CallBackToast,
        P2CardActionTrigger,
        P2CardActionTriggerResponse,
    )

    init_db(service.db_path).close()
    sdk_client = lark.Client.builder().app_id(app_id).app_secret(app_secret).build()

    seen_lock = Lock()
    seen_ids: dict[str, None] = {}

    def _process(parsed: dict[str, Any]) -> None:
        imgs = _download_images_via_sdk(sdk_client, parsed["message_id"], parsed["image_keys"])
        cards = service.handle_message(
            parsed["text"],
            image_bytes=imgs,
            sender_id=parsed["actor"],
            chat_type=parsed["chat_type"],
        )
        if parsed["message_id"] and cards:
            _reply_cards_via_sdk(sdk_client, parsed["message_id"], cards)

    def _on_message(data: Any) -> None:
        parsed = _extract_ws_message(data)
        msg_id = parsed["message_id"]
        if not msg_id:
            return
        with seen_lock:
            if msg_id in seen_ids:
                return
            seen_ids[msg_id] = None
            if len(seen_ids) > 2000:
                seen_ids.pop(next(iter(seen_ids)))

        print(
            f"[FleetV2 Feishu] msg_id={msg_id} actor={parsed['actor']} "
            f"chat={parsed['chat_type']} type={parsed['msg_type']} "
            f"text={parsed['text']!r} imgs={len(parsed['image_keys'])}",
            flush=True,
        )
        Thread(target=_process, args=(parsed,), daemon=True).start()

    def _on_card_action(data: P2CardActionTrigger) -> P2CardActionTriggerResponse:
        ev = getattr(data, "event", None)
        operator = getattr(ev, "operator", None)
        operator_id = str(
            getattr(operator, "open_id", None)
            or getattr(operator, "user_id", None)
            or getattr(operator, "union_id", None)
            or ""
        )
        action_obj = getattr(ev, "action", None)
        val = dict(getattr(action_obj, "value", None) or {})
        card, toast_type, toast_msg = service.handle_card_action(val, operator_id=operator_id)

        resp = P2CardActionTriggerResponse()
        resp.card = CallBackCard({"type": "raw", "data": card})
        resp.toast = CallBackToast({"type": toast_type, "content": toast_msg})
        return resp

    event_handler = (
        lark.EventDispatcherHandler.builder("", "")
        .register_p2_im_message_receive_v1(_on_message)
        .register_p2_card_action_trigger(_on_card_action)
        .build()
    )
    ws_client = lark.ws.Client(
        app_id,
        app_secret,
        event_handler=event_handler,
        log_level=lark.LogLevel.INFO,
    )
    print(
        f"Fleet V2 飞书长连接机器人已启动 (mode={service.env_mode}, db={service.db_path}, web={service.web_base_url})",
        flush=True,
    )
    ws_client.start()


def main() -> None:
    parser = argparse.ArgumentParser(description="Fleet V2 Standalone Feishu WebSocket Bot")
    parser.add_argument("--db", default=None, help="显式指定 SQLite 数据库路径（默认动态跟随全局正式库/演示库切换）")
    parser.add_argument("--web-url", default=os.getenv("FLEET_V2_WEB_URL", "http://localhost:5173"), help="大屏前端根地址")
    parser.add_argument("--allow-web-search", action="store_true", help="允许合同外配件联网比价")
    parser.add_argument("--demo", action="store_true", help="本地干跑测试（不连接飞书服务器）")
    parser.add_argument("--demo-text", default="", help="配合 --demo 使用的测试消息文本")
    args = parser.parse_args()

    service = FleetV2BotService(
        db_path=args.db,
        web_base_url=args.web_url,
        allow_web_search=args.allow_web_search or None,
    )

    if args.demo:
        import lark_oapi  # noqa: F401 - verify SDK availability

        if args.demo_text.strip():
            cards = service.handle_message(args.demo_text, sender_id="demo_user", chat_type="p2p")
        else:
            cards = [render_help_card(web_base_url=service.web_base_url, env_mode=service.env_mode)]
        print(json.dumps(cards, ensure_ascii=False, indent=2))
        return

    app_id = (os.getenv("FEISHU_V2_APP_ID") or os.getenv("FEISHU_APP_ID") or "").strip()
    app_secret = (os.getenv("FEISHU_V2_APP_SECRET") or os.getenv("FEISHU_APP_SECRET") or "").strip()
    if _is_placeholder_cred(app_id) or _is_placeholder_cred(app_secret):
        print(
            "未检测到有效的飞书应用凭证（FEISHU_V2_APP_ID / FEISHU_V2_APP_SECRET 或 FEISHU_APP_ID / FEISHU_APP_SECRET）。\n"
            "请在项目根目录 .env 中配置后运行：python -m src.fleet_v2.feishu_bot"
        )
        return

    run_ws_bot(service, app_id=app_id, app_secret=app_secret)


if __name__ == "__main__":
    main()
