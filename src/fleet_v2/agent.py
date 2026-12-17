"""GLM-5.3-flash Tool-Calling Agent Kernel (max 4 rounds) + deterministic Python audit guardrails.

Usage:
    python -m src.fleet_v2.agent --audit "兆丰片区L32号三轮车换一个反光镜。"
    python -m src.fleet_v2.agent --chat "把黄98调拨到永联环卫"
"""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from time import perf_counter
from typing import Any

from dotenv import load_dotenv
from openai import OpenAI

from . import DEFAULT_DB_PATH, ROOT
from .tools import (
    TOOL_SCHEMAS,
    commit_change,
    find_vehicle,
    get_vehicle_catalog,
    preview_asset_or_rule_change,
    search_other_suppliers,
    verify_and_persist_repair_order,
    web_price_search,
)

load_dotenv(ROOT / ".env", override=False)

AUDIT_SYSTEM_PROMPT = """你是工程车队维修智能核价与资产管家的内核智能体。
你会收到一条来自微信/飞书群的车辆报修原文。请严格按以下 4 步以内完成工具调用，最后只输出一个合法的 JSON 对象（不要用 markdown 代码块包裹或多余解释）：

工作流：
1. 先调用 `find_vehicle(query, project_hint)` 锁定车辆（传入原文中的车牌/颜色贴码/裸数字+车型，以及原文项目名）。
2. 如果 `find_vehicle` 唯一锁定了车辆（status == "matched"），必须调用 `get_vehicle_catalog(vehicle_id)` 读取该车型的全量合同/招标价目清单。
3. 逐项阅读清单，为报修中的每个配件/维修项目选择语义最匹配、规格完全一致的 `catalog_item_id`：
   - 轮胎/型号/规格必须严格精确匹配（例如 `300-12 朝阳内胎` 必须匹配 `内胎` + `300-12` + `朝阳`，`550 型 雨刮片` 必须匹配含 `550` 的雨刮片，`6206型轴承` 必须匹配含 `6206` 的轴承，`72V手提外置充电器` 匹配 `72V` 充电器，绝不可混淆前轮/后轮或不同规格）。
   - 如果某项在本车清单中确实找不到，必须调用 `search_other_suppliers(part_name)` 查跨供应商/跨车型参考目录（一次可并行查多个配件）。如果跨目录返回了同类型车辆通用的合理参考项（例如货车共用的 24V 灯泡、防冻液，或另一签约商同大类配件），请同样把最贴切的整数 `id` 填入 `catalog_item_id`（后端 Python 会自动标为 `cross_supplier` 跨目录参考价，绝不混入正式合同价；注意优先匹配与本车同电压/同大类，如货车选 24V 而非 12V 轿车件）。
   - 如果跨目录仍找不到且允许联网比价，可调用 `web_price_search(vehicle_type, part_name, spec)`；如果联网也没结果，直接将 `catalog_item_id` 和 `external_supplier_id` 留 null，严禁编造价格或 ID！
4. 最终只输出严格 JSON：
{
  "vehicle_id": "锁定的精确 vehicle_id，若未锁定或重号未消歧则为 null",
  "reported_project": "原文提到的项目名，没有填空字符串",
  "reported_shop": "原文落款维修点/汽修厂，没有填空字符串",
  "symptom": "故障现象简述，没有填空字符串",
  "declared_total_yuan": null或原文明确写的整单合计数字,
  "lines": [
    {
      "raw_part_name": "报修原文中的配件名称（不含动词'换/更换'和数量）",
      "raw_spec": "原文中的型号规格，没有填空字符串",
      "quantity": 1,
      "declared_unit_yuan": null或原文明确写的单价数字,
      "declared_subtotal_yuan": null或原文明确写的该项小计数字,
      "catalog_item_id": "整数 id（不要加引号）：优先填 get_vehicle_catalog 本车清单中的 id；若本车清单无此件，但 search_other_suppliers 已返回同属机动车/同大类通用件（如货车24V大灯灯泡/转向灯灯泡/防冻液），必须填入该参考项的整数 id，后端会自动标注跨目录参考；仅在所有目录都确实无合理项时才填 null",
      "external_supplier_id": null或从 web_price_search 返回中选出的整数 id
    }
  ]
}
注意：
- 像“车辆年审全车灯光电路修理”这类整体故障描述/工时现象，写在 symptom 字段即可，不要塞进无件名的空配件行；只把具体更换的配件（如尾灯、大灯泡、转向灯泡、防冻液）放进 lines。
- 如果原文只写了某个配件的单价（如“换300-12朝阳内胎30元”），填在 `declared_unit_yuan`（数量为1时也可）。
- 如果原文没有报任何金额，所有 declared_* 填 null，禁止自己估算或抄合同价进 declared 字段！
- 绝不可编造不存在的 `catalog_item_id`！"""

CHAT_SYSTEM_PROMPT = """你是车队资产、组织架构、业务规则与维修核价的交互式智能管家。
你只有 6 个原子工具：find_vehicle、get_vehicle_catalog、search_other_suppliers、web_price_search、preview_asset_or_rule_change、commit_change。
核心纪律：
1. 任何组织变动（新增/改名/合并/解散）、车辆变动（调拨/买新车/报废）或规则阈值修改，必须先调用 `preview_asset_or_rule_change` 生成变更预览和 `draft_id`，向用户清晰汇报受影响的车辆数、历史账目保留情况及前后对比，等待用户确认。
2. 只有在用户明确表示“确认/同意/执行 + draft_id”时，才可以调用 `commit_change(draft_id)` 写库。
3. 所有金额、编号、数量必须来自工具返回结果，严禁编造。回答简洁明了、结构清晰。"""


def _glm_config() -> tuple[str, str, str]:
    api_key = os.getenv("GLM_INTAKE_API_KEY") or os.getenv("CHAT_API_KEY") or ""
    model = os.getenv("GLM_INTAKE_MODEL") or os.getenv("CHAT_MODEL") or "glm-5.3-flash"
    # Prefer standard paas/v4 endpoint which reliably supports glm-5.3-flash tool calling
    base = os.getenv("GLM_INTAKE_API_BASE") or os.getenv("CHAT_BASE_URL") or "https://open.bigmodel.cn/api/paas/v4"
    return api_key, model, base.rstrip("/")


def _extract_json_object(text: str) -> dict[str, Any]:
    s = (text or "").strip()
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```$", "", s)
    try:
        return json.loads(s)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", s, re.DOTALL)
        if m:
            return json.loads(m.group(0))
        raise


def _result_count(tool_name: str, result: Any) -> int:
    if not isinstance(result, dict):
        return 0
    if tool_name == "find_vehicle":
        return len(result.get("candidates") or [])
    if tool_name in ("get_vehicle_catalog", "search_other_suppliers"):
        return len(result.get("items") or [])
    if tool_name == "web_price_search":
        return len(result.get("results") or [])
    return 1 if result.get("ok") else 0


class FleetAgent:
    """Unified GLM-5.3-flash agent with max 4 tool-calling rounds and full execution tracing."""

    def __init__(
        self,
        db_path: str | Path = DEFAULT_DB_PATH,
        *,
        max_rounds: int = 4,
        allow_web_search: bool = True,
        timeout: float = 30.0,
    ) -> None:
        self.db_path = Path(db_path)
        self.max_rounds = max_rounds
        self.allow_web_search = allow_web_search
        api_key, model, base_url = _glm_config()
        if not api_key:
            raise RuntimeError("未检测到 GLM_INTAKE_API_KEY 或 CHAT_API_KEY，请检查 .env 配置")
        self.model = model
        self.client = OpenAI(api_key=api_key, base_url=base_url, timeout=timeout, max_retries=1)

    def _dispatch_tool(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "find_vehicle":
            return find_vehicle(
                query=args.get("query", ""),
                project_hint=args.get("project_hint", ""),
                db_path=self.db_path,
            )
        if name == "get_vehicle_catalog":
            return get_vehicle_catalog(vehicle_id=args.get("vehicle_id", ""), db_path=self.db_path)
        if name == "search_other_suppliers":
            return search_other_suppliers(part_name=args.get("part_name", ""), db_path=self.db_path)
        if name == "web_price_search":
            if not self.allow_web_search:
                return {"results": [], "grounded": False, "note": "当前会话已禁用联网搜索"}
            return web_price_search(
                vehicle_type=args.get("vehicle_type", ""),
                part_name=args.get("part_name", ""),
                spec=args.get("spec", ""),
                db_path=self.db_path,
            )
        if name == "preview_asset_or_rule_change":
            return preview_asset_or_rule_change(
                action=args.get("action", ""),
                params=args.get("params") or {},
                db_path=self.db_path,
            )
        if name == "commit_change":
            return commit_change(draft_id=args.get("draft_id", ""), db_path=self.db_path)
        return {"ok": False, "error": f"Unknown tool: {name}"}

    def _compact_tool_output_for_llm(self, name: str, result: dict[str, Any]) -> str:
        """Keep catalog payloads compact and token-efficient for GLM while preserving exact IDs and specs."""
        if name == "get_vehicle_catalog" and result.get("items"):
            lines = [
                f"{it['id']}|{it['part_name']}|{it['spec']}|{it['brand']}|{it['unit']}|{it['unit_price_yuan']}|{it['contract_no']}"
                for it in result["items"]
            ]
            compact = {
                "status": result["status"],
                "vehicle_id": result["vehicle_id"],
                "vehicle_type": result["vehicle_type"],
                "contract_category": result["contract_category"],
                "assigned_supplier": result["assigned_supplier"],
                "total_items": result["total_items"],
                "columns": "id|part_name|spec|brand|unit|unit_price_yuan|contract_no",
                "rows": lines,
            }
            return json.dumps(compact, ensure_ascii=False)
        if name == "search_other_suppliers" and result.get("items"):
            lines = [
                f"{it['id']}|{it['supplier']}|{it['vehicle_category']}|{it['part_name']}|{it['spec']}|{it['brand']}|{it['unit_price_yuan']}"
                for it in result["items"]
            ]
            return json.dumps(
                {"query": result["query"], "total": result["total"], "columns": "id|supplier|category|part_name|spec|brand|unit_price_yuan", "rows": lines},
                ensure_ascii=False,
            )
        return json.dumps(result, ensure_ascii=False)

    def _run_tool_loop(
        self,
        messages: list[dict[str, Any]],
        *,
        allowed_tools: list[dict[str, Any]] | None = None,
        json_output: bool = False,
    ) -> tuple[str, list[dict[str, Any]]]:
        tools = allowed_tools if allowed_tools is not None else TOOL_SCHEMAS
        trace: list[dict[str, Any]] = []
        final_content = ""

        for round_idx in range(1, self.max_rounds + 1):
            is_last = round_idx == self.max_rounds
            t0 = perf_counter()
            kwargs: dict[str, Any] = {
                "model": self.model,
                "temperature": 0,
                "max_tokens": 2000,
                "messages": messages,
                "extra_body": {"thinking": {"type": "disabled"}},
            }
            if not is_last and tools:
                kwargs["tools"] = tools
                kwargs["tool_choice"] = "auto"
            elif json_output:
                kwargs["response_format"] = {"type": "json_object"}

            resp = self.client.chat.completions.create(**kwargs)
            llm_ms = round((perf_counter() - t0) * 1000, 1)
            msg = resp.choices[0].message

            if msg.tool_calls and not is_last:
                messages.append({
                    "role": "assistant",
                    "content": msg.content or "",
                    "tool_calls": [
                        {
                            "id": tc.id,
                            "type": "function",
                            "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                        }
                        for tc in msg.tool_calls
                    ],
                })
                for tc in msg.tool_calls:
                    fn_name = tc.function.name
                    try:
                        fn_args = json.loads(tc.function.arguments or "{}")
                    except json.JSONDecodeError:
                        fn_args = {}
                    t_tool = perf_counter()
                    tool_res = self._dispatch_tool(fn_name, fn_args)
                    tool_ms = round((perf_counter() - t_tool) * 1000, 1)
                    trace.append({
                        "round": round_idx,
                        "tool": fn_name,
                        "args": fn_args,
                        "duration_ms": tool_ms,
                        "llm_ms": llm_ms,
                        "result_count": _result_count(fn_name, tool_res),
                        "status": tool_res.get("status", "ok" if tool_res.get("ok", True) else "error"),
                    })
                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "content": self._compact_tool_output_for_llm(fn_name, tool_res),
                    })
                continue

            final_content = msg.content or ""
            trace.append({
                "round": round_idx,
                "tool": "__final_response__",
                "args": {},
                "duration_ms": llm_ms,
                "result_count": 1,
                "status": "ok",
            })
            break

        return final_content, trace

    def audit_repair(
        self,
        raw_text: str,
        *,
        save: bool = True,
        created_at: str | None = None,
    ) -> dict[str, Any]:
        """Audit a free-text repair order using GLM tool calling + deterministic Python verification."""
        audit_tools = [
            t for t in TOOL_SCHEMAS
            if t["function"]["name"] in ("find_vehicle", "get_vehicle_catalog", "search_other_suppliers", "web_price_search")
        ]
        messages: list[dict[str, Any]] = [
            {"role": "system", "content": AUDIT_SYSTEM_PROMPT},
            {"role": "user", "content": f"请核查以下报修原文并输出严格 JSON：\n{raw_text}"},
        ]
        t_start = perf_counter()
        content, trace = self._run_tool_loop(messages, allowed_tools=audit_tools, json_output=True)
        try:
            parsed = _extract_json_object(content)
        except Exception as exc:
            parsed = {"vehicle_id": None, "symptom": raw_text[:120], "lines": []}
            trace.append({"round": len(trace) + 1, "tool": "__parse_error__", "args": {}, "duration_ms": 0, "result_count": 0, "status": str(exc)[:120]})

        result = verify_and_persist_repair_order(
            raw_text=raw_text,
            vehicle_id=parsed.get("vehicle_id"),
            reported_project=str(parsed.get("reported_project") or ""),
            reported_shop=str(parsed.get("reported_shop") or ""),
            symptom=str(parsed.get("symptom") or ""),
            declared_total_yuan=parsed.get("declared_total_yuan"),
            lines=parsed.get("lines") if isinstance(parsed.get("lines"), list) else [],
            agent_trace=trace,
            save=save,
            db_path=self.db_path,
            created_at=created_at,
        )
        result["elapsed_ms"] = round((perf_counter() - t_start) * 1000, 1)
        return result

    def chat(
        self,
        user_message: str,
        history: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        """Interactive agent for querying vehicles/catalogs and previewing/committing asset or rule changes."""
        messages: list[dict[str, Any]] = [{"role": "system", "content": CHAT_SYSTEM_PROMPT}]
        if history:
            messages.extend(history)
        messages.append({"role": "user", "content": user_message})
        t_start = perf_counter()
        reply, trace = self._run_tool_loop(messages, allowed_tools=TOOL_SCHEMAS, json_output=False)
        return {
            "reply": reply,
            "agent_trace": trace,
            "elapsed_ms": round((perf_counter() - t_start) * 1000, 1),
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="fleet_v2 GLM-5.3-flash Agent CLI")
    parser.add_argument("--db", default=str(DEFAULT_DB_PATH))
    parser.add_argument("--audit", help="Run repair audit on a raw WeChat/Feishu repair message")
    parser.add_argument("--no-save", action="store_true", help="Do not persist repair order when auditing")
    parser.add_argument("--no-web", action="store_true", help="Disable web_price_search")
    parser.add_argument("--chat", help="Send an interactive management/query message to the agent")
    args = parser.parse_args()

    agent = FleetAgent(args.db, allow_web_search=not args.no_web)
    if args.audit:
        res = agent.audit_repair(args.audit, save=not args.no_save)
        print(json.dumps(res, ensure_ascii=False, indent=2))
    elif args.chat:
        res = agent.chat(args.chat)
        print(res["reply"])
        print("\n--- AGENT TRACE ---")
        print(json.dumps(res["agent_trace"], ensure_ascii=False, indent=2))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
