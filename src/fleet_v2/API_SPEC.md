# Fleet V2 API 接口规范（`src/fleet_v2/api.py`）

独立 FastAPI 服务，直连统一数据库 `data/fleet.db`（**100% 真实数据，零假数据/示例数据**），已开启 `CORS (*)`，不影响任何旧页面、旧引擎或飞书机器人。

## 启动与公共约定

```powershell
# 如尚未建库，先执行一次幂等初始化
python -m src.fleet_v2.etl_init

# 启动独立 API 服务（默认监听 8010，可通过 FLEET_V2_DB 覆盖库路径）
uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010
```

- **Base URL**：`http://127.0.0.1:8010`
- **金额口径**：库内和核心字段统一为**整数分**（`*_fen`），部分展示字段同时附带元（`*_yuan`）；未知值返回 `null`，绝不以 `0` 替代。
- **日期口径**：ISO 字符串 `YYYY-MM-DD`（时间戳含 `+08:00`）。
- **错误响应**：FastAPI 标准格式 `{"detail": "错误说明"}`（常见状态码 `400` / `404` / `422` / `503`）。

## 接口总览

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/v2/dashboard` | 深蓝总看板 KPI、分布、月度趋势、三类提醒、16 列标准明细表 |
| `GET` | `/api/v2/orders` | 自动化核价工单列表（含 `agent_trace` 与明细行） |
| `POST` | `/api/v2/orders/intake` | 接收微信/飞书报修原文，GLM 核价 + Python 确定性校验入库 |
| `POST` | `/api/v2/orders/{id}/approve` | 人工审批放行（`approved`）或驳回（`rejected`） |
| `GET` | `/api/v2/panorama` | 事业部 → 部门 → 项目 → 车辆树（含健康红黄绿点 + 三表对账摘要） |
| `GET` | `/api/v2/vehicles/{id}/lifecycle` | 单车 3D 全生命周期页（档案、折旧、事件、维修轴、部位统计、保养建议） |
| `POST` | `/api/v2/agent/chat` | 自然语言资产/规则管理对话（返回 `pending_drafts` 预览卡） |
| `POST` | `/api/v2/changes/preview` | 确定性生成组织/车辆/规则变更预览草稿（返回与 `pending_drafts` 同构的 `draft`） |
| `POST` | `/api/v2/changes/{draft_id}/commit` | 一键提交预览草稿落库并写审计日志 |
| `GET` | `/api/v2/catalog` | 1,950 条机动车/非机动车全量合同价目检索（FTS5 + 过滤） |
| `GET` | `/api/v2/catalog/graph` | 全量价目（含核价引用次数）+ 主责分工，供「零件与报价全景图」 |
| `GET` | `/api/v2/catalog/{item_id}` | 单条价目详情 + 引用该价目的核价明细 + 人工修改记录 |
| `POST` | `/api/v2/catalog` | 人工新增零件价目（同步 FTS 与 `quality_flag`，写修改记录） |
| `PUT` | `/api/v2/catalog/{item_id}` | 人工修改单价 / 规格 / 单位 / 供应商 / 车型大类（同步 FTS 与 `quality_flag`） |
| `GET` | `/api/v2/suppliers/external` | 合同外联网比价缓存库查询 |
| `GET` | `/api/v2/rules` | 读取全部业务规则阈值与变更审计日志 |
| `PUT` | `/api/v2/rules` | 修改单个或多个规则阈值并自动记录审计日志 |
| `GET` | `/api/v2/excel/export` | 导出标准 16 列或全量 6-Sheet `.xlsx`（含原生公式） |
| `POST` | `/api/v2/excel/import` | 上传 `.xlsx` 预览差异（`dry_run=true`）或事务回导（`dry_run=false`） |

---

## 1. 深蓝总看板：`GET /api/v2/dashboard`

支撑总览大屏、筛选器、折旧/生命周期统计、三类到期提醒及客户标准 16 列明细表。

**Query 参数**：`dept`（部门）、`project`（项目名或 `org_id`）、`start_date`、`end_date`、`q`（关键词）、`as_of`（观察日，默认当天）。

**真实返回样例**：

```json
{
  "as_of": "2026-12-18",
  "filters": {"dept": null, "project": null, "start_date": null, "end_date": null, "q": null},
  "filter_options": {"departments": ["市容板块", "物业板块", "安保板块", "..."], "projects": [{"id": "org_b5834838c6", "dept": "市容板块", "project_name": "示例环卫", "status": "active"}]},
  "kpis": {
    "total_vehicles": 388,
    "active_vehicles": 379,
    "scrapped_vehicles": 9,
    "motor_vehicles": 68,
    "nonmotor_vehicles": 320,
    "total_original_value_yuan": 14707559.53,
    "total_residual_value_yuan": 721304.32,
    "lifetime_repair_fen": 0,
    "lifetime_repair_yuan": 0.0,
    "annual_repair_fen": 0,
    "annual_repair_yuan": 0.0,
    "range_repair_fen": 0,
    "range_repair_yuan": 0.0,
    "year_avg_repair_fen": null,
    "month_avg_repair_fen": null,
    "max_single_order_fen": null,
    "order_count": 0,
    "pending_approvals": 0,
    "reminders_total": 183
  },
  "dept_distribution": [
    {"dept": "市容板块", "vehicle_count": 237, "active_count": 234, "total_original_value_yuan": 3106652.07, "repair_fen": 0, "order_count": 0}
  ],
  "project_distribution": [
    {"org_id": "org_836e91673d", "dept": "市容板块", "project_name": "兆丰片区", "status": "active", "vehicle_count": 59, "active_count": 59, "repair_fen": 0, "order_count": 0}
  ],
  "monthly_trend": [],
  "depreciation_distribution": {"未知": 40, "折旧中": 66, "已满折旧": 234, "折旧临期": 4, "账外无折旧": 44},
  "lifecycle_distribution": {"active": 379, "scrapped": 9, "inspection_due": 0, "insurance_due": 0, "planned_scrap_due": 183},
  "reminders": {
    "inspection": [],
    "insurance": [],
    "planned_scrap": [
      {
        "vehicle_id": "黄125",
        "vehicle_type": "电动三轮清运车",
        "dept": "物业板块",
        "project_name": "钢村嘉园",
        "kind": "planned_scrap",
        "code": "PLANNED_SCRAP_DUE",
        "due_date": "2021-01-19",
        "days_left": -2159,
        "threshold_days": 90,
        "level": "yellow",
        "message": "计划报废已逾期 2159 天（到期日 2021-01-19）"
      }
    ],
    "total": 183,
    "all": ["..."]
  },
  "detail_16col": [
    {
      "code": "LOADER-61",
      "name": "装载机/2吨",
      "model": null,
      "purchased": null,
      "inspection": null,
      "planned_retirement": null,
      "retired": null,
      "insurance_start": null,
      "premium_fen": null,
      "claimed": null,
      "claim_paid_fen": null,
      "lifetime_fen": null,
      "annual_fen": null,
      "year_avg_fen": null,
      "month_avg_fen": null,
      "max_order_fen": null,
      "dept": "未挂接部门",
      "project_name": "未挂接项目",
      "org_id": "org_unlinked",
      "status": "active",
      "depreciation_status": "未知",
      "insurance_due_date": null,
      "model_3d_key": "wheel_loader",
      "reminders_count": 0
    }
  ]
}
```

---

## 2. 自动化核价工厂：`orders`

### 2.1 查询工单列表：`GET /api/v2/orders`

**Query 参数**：`vehicle_id`、`org_id`（按报修当下项目快照筛选）、`traffic_light`（`green|yellow|red`）、`approval_status`（`auto_approved|pending|approved|rejected`）、`start_date`、`end_date`、`limit`（默认 100）、`offset`。

**真实返回样例**：

```json
{
  "total": 1,
  "counts_by_light": {"yellow": 1},
  "counts_by_approval": {"pending": 1},
  "orders": [
    {
      "id": "RO-20261218-1021421F",
      "vehicle_id": "浅蓝50",
      "org_id_snapshot": "org_b5834838c6",
      "org_name_snapshot": "市容板块/示例环卫",
      "raw_text": "示例环卫，50 号四轮八桶车\n①雨刮臂断了，雨刮片坏了。换雨刮臂一套。\n②换 550 型 雨刮片一个 。",
      "reported_project": "示例环卫",
      "reported_shop": "",
      "symptom": "雨刮臂断裂、雨刮片损坏",
      "declared_total_fen": null,
      "computed_total_fen": null,
      "catalog_total_fen": 7000,
      "catalog_total_yuan": 70.0,
      "overprice_fen": null,
      "traffic_light": "yellow",
      "approval_status": "pending",
      "lifecycle_warnings": [
        {"level": "yellow", "code": "FULLY_DEPRECIATED", "message": "该车已满折旧（48/48个月，原值¥43,982.30），建议结合维修成本评估换车"}
      ],
      "agent_trace": [
        {"round": 1, "tool": "find_vehicle", "args": {"project_hint": "示例环卫", "query": "50号四轮八桶车"}, "duration_ms": 11.6, "llm_ms": 2652.3, "result_count": 1, "status": "matched"},
        {"round": 2, "tool": "get_vehicle_catalog", "args": {"vehicle_id": "浅蓝50"}, "duration_ms": 9.1, "llm_ms": 972.0, "result_count": 151, "status": "ok"},
        {"round": 3, "tool": "__final_response__", "args": {}, "duration_ms": 3113.3, "result_count": 1, "status": "ok"}
      ],
      "created_at": "2026-12-18T00:03:53+08:00",
      "lines": [
        {
          "line_no": 1,
          "raw_part_name": "雨刮臂",
          "raw_spec": "一套",
          "quantity": 1.0,
          "catalog_item_id": 1250,
          "match_source": "contract_catalog",
          "catalog_unit_fen": 3500,
          "catalog_unit_yuan": 35.0,
          "catalog_subtotal_fen": 3500,
          "overprice_fen": null,
          "catalog_meta": {"supplier": "定点维修方A", "contract_no": "CA-01-2606-001", "page_no": 16, "vehicle_category": "八桶车", "part_name": "雨刮臂", "spec": "适配", "brand": "原厂", "quality_flag": "unit_missing"}
        }
      ]
    }
  ]
}
```

### 2.2 提交报修原文核价：`POST /api/v2/orders/intake`

**Request Body**：

```json
{
  "raw_text": "示例环卫，50 号四轮八桶车\n①雨刮臂断了，雨刮片坏了。换雨刮臂一套。\n②换 550 型 雨刮片一个 。",
  "save": true,
  "allow_web_search": false
}
```

**返回**：与工单详情同结构（带 `order_id`、`saved`、`vehicle`、`org_id_snapshot`、`traffic_light`、`approval_status`、`lines`、`agent_trace`、`elapsed_ms`）。

### 2.3 人工审批工单：`POST /api/v2/orders/{order_id}/approve`

**Request Body**：`{"decision": "approved", "reviewer": "车管员A", "note": "合同价核对无误"}`（`decision` 仅允许 `approved` 或 `rejected`）。

**真实返回样例**：

```json
{
  "ok": true,
  "order_id": "RO-20261218-1021421F",
  "previous_status": "pending",
  "approval_status": "approved",
  "reviewed_at": "2026-12-18T00:03:53+08:00",
  "order": {"...": "更新后的完整工单对象（含 __human_approval__ 轨迹）"}
}
```

---

## 3. 全车队全景图：`GET /api/v2/panorama`

返回「事业部 → 部门 → 项目 → 车辆」完整组织树、每车健康红黄绿点与原因、以及三表对账摘要。

**Query 参数**：`dept`、`project`、`status`（`active|scrapped`）。

**真实返回样例**：

```json
{
  "as_of": "2026-12-18",
  "summary": {
    "total_orgs": 39,
    "total_vehicles": 388,
    "health_counts": {"green": 148, "yellow": 231, "red": 9}
  },
  "tree": [
    {
      "division": "社区服务事业部",
      "vehicle_count": 305,
      "health_counts": {"green": 120, "yellow": 182, "red": 3},
      "departments": [
        {
          "dept": "市容板块",
          "vehicle_count": 237,
          "health_counts": {"green": 90, "yellow": 144, "red": 3},
          "projects": [
            {
              "org_id": "org_b5834838c6",
              "project_name": "示例环卫",
              "status": "active",
              "merged_into_id": null,
              "aliases": ["示例环卫项目"],
              "vehicle_count": 16,
              "health_counts": {"green": 4, "yellow": 12, "red": 0},
              "vehicles": [
                {
                  "vehicle_id": "浅蓝50",
                  "sticker_code": "浅蓝50",
                  "plate": null,
                  "is_motor": false,
                  "vehicle_type": "电动四轮八桶车",
                  "contract_category": "八桶车",
                  "assigned_supplier": "定点维修方A",
                  "status": "active",
                  "depreciation_status": "已满折旧",
                  "depreciation_ratio": 1.0,
                  "planned_scrap_date": "2026-03-18",
                  "model_3d_key": "four_wheel_eight_bin",
                  "health_light": "yellow",
                  "health_reasons": ["已满折旧", "计划报废已逾期 275 天（到期日 2026-03-18）"],
                  "order_count": 0,
                  "reminders_count": 1
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "reconciliation": {
    "summary": {
      "motor_total_unified": 68,
      "nonmotor_exploded_total": 320,
      "unified_total_vehicles": 388,
      "t1_fully_depreciated": 107,
      "asset_qty_discrepancies": 3,
      "bare_number_collision_count": 51,
      "motor_unplated": 2
    },
    "asset_qty_discrepancies": [
      {"asset_code": "CB-Y-10007", "t1_name": "电动巡逻车", "t1_qty": 1, "t2_qty": 2, "diff": 1}
    ],
    "motor_only_in_insurance": ["演示车A01", "演示车A02", "演示车A03", "演示车A04"],
    "motor_only_in_finance": ["演示车B01", "演示车B02", "演示车B03", "演示车B04", "演示车B05", "演示车B06", "演示车B07", "演示车B08"]
  }
}
```

---

## 4. 单车 3D 全生命周期页：`GET /api/v2/vehicles/{vehicle_id}/lifecycle`

路径参数 `{vehicle_id}` 支持 URL 编码后的中文资产编号（例如 `/api/v2/vehicles/%E6%B5%85%E8%93%9D50/lifecycle`）。

**真实返回样例**：

```json
{
  "vehicle": {
    "vehicle_id": "浅蓝50",
    "sticker_code": "浅蓝50",
    "vehicle_type": "电动四轮八桶车",
    "contract_category": "八桶车",
    "assigned_supplier": "定点维修方A",
    "dept": "市容板块",
    "project_name": "示例环卫",
    "status": "active",
    "depreciation_status": "已满折旧",
    "model_3d_key": "four_wheel_eight_bin",
    "effective_planned_scrap_date": "2026-03-18"
  },
  "depreciation_progress": {
    "unit_original_value": 43982.3,
    "residual_value": 2199.12,
    "expected_life_months": 48,
    "depreciated_months": 48,
    "remaining_months": 0,
    "ratio": 1.0,
    "status": "已满折旧",
    "start_date": "2022-03-18",
    "purchase_date": null,
    "planned_scrap_date": "2026-03-18",
    "actual_scrap_date": null
  },
  "asset_events": [],
  "repair_timeline": ["...该车按时间倒序的真实维修单列表"],
  "part_wear_by_zone": [
    {
      "zone": "车身/雨刮/后视镜",
      "repair_count": 2,
      "total_qty": 2.0,
      "total_spend_fen": 7000,
      "total_spend_yuan": 70.0,
      "last_repaired_at": "2026-12-18",
      "top_parts": [{"part_name": "雨刮臂", "count": 1}, {"part_name": "雨刮片", "count": 1}]
    }
  ],
  "maintenance_suggestions": [
    {"priority": "high", "type": "retirement_evaluation", "message": "该车已达满折旧周期，大额总成维修前建议对比单车残值与换新成本。"},
    {"priority": "medium", "type": "reminder_planned_scrap", "message": "计划报废已逾期 275 天（到期日 2026-03-18）"}
  ]
}
```

---

## 5. 自然语言管理助手与变更提交

### 5.1 对话预览：`POST /api/v2/agent/chat`

支持 7 类组织/车辆变动（新增/改名/合并/解散项目，调拨/买新车/报废/编辑档案）与规则阈值修改；凡写操作均只生成草稿并随 `pending_drafts` 返回，供前端渲染“一键确认”卡片。

**Request Body**：

```json
{
  "message": "把黄98调拨到示例环卫，先预览影响，不要直接改。",
  "history": [],
  "allow_web_search": false
}
```

**真实返回样例**：

```json
{
  "reply": "已生成调拨预览，尚未写库：\n\n## 调拨预览（draft_id: draft_37a45c9bcc）...",
  "pending_drafts": [
    {
      "draft_id": "draft_37a45c9bcc",
      "action": "transfer_vehicle",
      "status": "pending",
      "preview": {
        "action": "transfer_vehicle",
        "before": {"vehicle_id": "黄98", "org_id": "org_8364fe6932", "project_name": "示范小区A/示范小区B"},
        "after": {"vehicle_id": "黄98", "org_id": "org_b5834838c6", "project_name": "示例环卫", "historical_orders_untouched": 0},
        "impact_summary": "车辆 黄98（电动三轮双桶保洁车）从「示范小区A/示范小区B」调拨至「示例环卫」，历史 0 条维修记录归属快照保持原项目不变。"
      },
      "created_at": "2026-12-18T00:03:57+08:00"
    }
  ],
  "agent_trace": [
    {"round": 1, "tool": "find_vehicle", "args": {"query": "黄98"}, "duration_ms": 8.4, "llm_ms": 2686.1, "result_count": 1, "status": "matched"},
    {"round": 2, "tool": "preview_asset_or_rule_change", "args": {"action": "transfer_vehicle", "params": {"to_project": "示例环卫", "vehicle_id": "黄98"}}, "duration_ms": 14.1, "llm_ms": 1375.5, "result_count": 1, "status": "ok"}
  ],
  "elapsed_ms": 7823.2
}
```

### 5.2 确定性变更预览：`POST /api/v2/changes/preview`

不经大模型直接按确定性参数生成变更预览草稿，返回与 `/api/v2/agent/chat` 的 `pending_drafts` 项完全同构的 `draft` 对象，与 `POST /api/v2/changes/{draft_id}/commit` 共用提交闭环。

**Request Body**：

```json
{
  "action": "transfer_vehicle",
  "params": {"vehicle_id": "黄98", "to_org_id": "org_b5834838c6", "note": "节点图调拨"}
}
```

**真实返回样例**：

```json
{
  "ok": true,
  "draft": {
    "draft_id": "draft_37a45c9bcc",
    "action": "transfer_vehicle",
    "status": "pending",
    "preview": {
      "action": "transfer_vehicle",
      "before": {"vehicle_id": "黄98", "org_id": "org_8364fe6932", "dept": "物业板块", "project_name": "示范小区A、示范小区B"},
      "after": {"vehicle_id": "黄98", "org_id": "org_b5834838c6", "dept": "市容板块", "project_name": "示例环卫", "historical_orders_untouched": 0},
      "impact_summary": "车辆 黄98（电动三轮双桶保洁车）从「示范小区A、示范小区B」调拨至「示例环卫」，历史 0 条维修记录归属快照保持原项目不变。"
    },
    "created_at": "2026-12-18T00:03:57+08:00"
  }
}
```

### 5.3 确认提交草稿：`POST /api/v2/changes/{draft_id}/commit`

**真实返回样例**：

```json
{
  "ok": true,
  "committed": true,
  "draft_id": "draft_37a45c9bcc",
  "action": "transfer_vehicle",
  "event_ids": [1],
  "summary": "车辆 黄98（电动三轮双桶保洁车）从「示范小区A/示范小区B」调拨至「示例环卫」，历史 0 条维修记录归属快照保持原项目不变。"
}
```

---

## 6. 合同价目、外采比价、规则与 Excel 导入导出

### 6.1 合同/招标价目检索：`GET /api/v2/catalog`

**Query 参数**：`q`、`source_type`（`motor|nonmotor`）、`supplier`、`vehicle_category`、`quality_flag`（`ok|ocr_price_anomaly|unit_missing`）、`in_scope`（bool）、`limit`、`offset`。

**真实返回样例**（`?q=300-12&supplier=定点维修方B`）：

```json
{
  "total": 2,
  "suppliers": ["机动车招标目录", "定点维修方A", "定点维修方B"],
  "categories": ["三轮车", "二轮车", "八桶车", "..."],
  "quality_counts": {"ocr_price_anomaly": 6, "ok": 1094, "unit_missing": 850},
  "items": [
    {
      "id": 1530,
      "source_type": "nonmotor",
      "supplier": "定点维修方B",
      "contract_no": "CA-01-2605-001",
      "source_row": 619,
      "page_no": 8,
      "vehicle_category": "三轮车",
      "part_name": "内胎",
      "spec": "300-12",
      "brand": "朝阳",
      "unit": "",
      "unit_price_fen": 3000,
      "unit_price_yuan": 30.0,
      "quality_flag": "unit_missing",
      "in_scope": true,
      "ocr_conf": 0.703
    }
  ]
}
```

### 6.1.1 零件与报价全景图数据：`GET /api/v2/catalog/graph`

一次返回全部 `catalog_items` 真实行（字段同 6.1，另含 `updated_at`、`manual_edited`、`ref_count`=被核价明细引用次数），
以及 `supplier_routing`（非机动车车型大类 → 主责供应商）、`quality_counts`、`motor_supplier`。

### 6.1.2 单条价目追溯：`GET /api/v2/catalog/{item_id}`

返回 `item`、`references`（最近 20 条引用该价目的核价明细：`order_id / vehicle_id / created_at / traffic_light / declared_unit_fen / catalog_unit_fen / overprice_fen`）
与 `audit_logs`（`catalog_audit_logs` 人工新增 / 修订记录，含 `before` / `after` 快照）。不存在返回 404。

### 6.1.3 人工新增价目：`POST /api/v2/catalog`

```json
{"source_type": "nonmotor", "supplier": "定点维修方B", "vehicle_category": "三轮车", "part_name": "外胎",
 "spec": "300-12", "brand": "", "unit": "条", "unit_price_yuan": 85, "price_verified": false, "note": "补录"}
```

- 机动车（`motor`）签约方固定为「机动车招标目录」；非机动车须为现有签约方之一，否则 422。
- 同目录、同签约方、同车型大类、同名同规格已存在时返回 409。
- `contract_no` 取该签约方现有主合同号；`source_row / page_no` 置空；`in_scope` 缺省按 `supplier_routing` 推断。
- `quality_flag` 按与 ETL 相同口径重新判定：缺价或明显识别错位 → `ocr_price_anomaly`；缺单位 → `unit_missing`；否则 `ok`。
  `price_verified=true` 表示已人工核对原件，跳过「价格偏高」类启发式判定。
- FTS5 索引由 `catalog_items_ai` 触发器同步写入，返回体 `fts_indexed` 为回读确认结果。

### 6.1.4 人工修改价目：`PUT /api/v2/catalog/{item_id}`

请求体字段均可选：`supplier / vehicle_category / part_name / spec / brand / unit / unit_price_yuan / in_scope / price_verified / note`。
只写入实际变化的字段，返回 `changed`（字段列表）、`before`（修改前快照）与最新 `item`。

- 显式传 `"unit_price_yuan": null` 表示清空单价（将被判为 `ocr_price_anomaly`，核价时拦截）。
- 非机动车改签约方时合同号随之切换，原页码 / 行号置空（原出处保留在修改记录 `before` 中）；`in_scope` 随分工规则重新推断。
- 机动车招标目录条目不可改签约方（422）。
- FTS5 由 `catalog_items_au` 触发器同步删旧写新；已完成核价单保留当时的价格快照，不受修改影响。
- 两个写接口均作用于 `db_mode` 当前激活的库（正式库 / 演示库）。

### 6.2 合同外联网比价库：`GET /api/v2/suppliers/external`

**Query 参数**：`q`、`vehicle_type`、`limit`。无数据时真实返回 `{"total": 0, "items": []}`。

### 6.3 规则查询与修改：`GET /api/v2/rules` & `PUT /api/v2/rules`

- `GET /api/v2/rules` 返回 `rules`（带中文说明）、`rules_map`（10 项键值映射）及 `audit_logs`。
- `PUT /api/v2/rules` 支持单条 `{"key": "inspection_remind_days", "value": 45, "note": "..."}` 或批量 `{"updates": [{"key": "...", "value": ...}], "note": "..."}`。

**`PUT /api/v2/rules` 真实返回样例**：

```json
{
  "ok": true,
  "applied": [{"key": "inspection_remind_days", "before": 60, "after": 45}],
  "rules": ["...10条最新规则"],
  "rules_map": {"inspection_remind_days": 45, "insurance_remind_days": 60, "scrap_remind_days": 90, "...": "..."},
  "audit_logs": [
    {"id": 1, "rule_key": "inspection_remind_days", "old_value": 60, "new_value": 45, "note": "联调自测修改", "created_at": "2026-12-18T00:03:46+08:00"}
  ]
}
```

### 6.4 Excel 导出：`GET /api/v2/excel/export`

**Query 参数**：`format`（`standard_16col` 默认 | `full`）、`dept`、`project`、`as_of`。直接返回二进制 `.xlsx` 流与响应头 `X-Export-Format`、`X-Export-Vehicles`。

### 6.5 Excel 导入：`POST /api/v2/excel/import`

**Multipart Form**：`file`（`.xlsx` 文件）；**Query 参数**：`format`（`auto` 默认 | `standard_16col` | `full`）、`dry_run`（默认 `true` 仅预览差异，传 `false` 事务入库）、`note`。

**真实返回样例**（`dry_run=true`）：

```json
{
  "format": "standard_16col",
  "dry_run": true,
  "summary": {"vehicles_add": 0, "vehicles_update": 0},
  "warnings": []
}
```

---

## 7. 双库热切换与演示沙盒重置

### 7.1 查询当前库模式与概要：`GET /api/v2/env`

返回当前激活模式（`prod` 正式库 `data/fleet.db` 或 `demo` 演示库 `data/fleet_demo.db`）、`env_override` 以及两套库的实时记录数统计。

### 7.2 切换数据库模式：`POST /api/v2/env/switch`

请求体：`{"mode": "demo"}` 或 `{"mode": "prod"}`。首次切换至 `demo` 若尚未建库将自动克隆并注入全场景演示数据；Web 大屏与 Fleet V2 飞书长连接机器人无需重启即可实时同步切换。

### 7.3 一键重置演示库：`POST /api/v2/env/demo/reset`

硬编码仅允许操作 `data/fleet_demo.db`（严禁触碰正式 `data/fleet.db`）：从正式库底表重新克隆并恢复完整演示剧情（多月红黄绿工单、全车型 3D 维修记录、年检/保险/报废到期提醒、调拨/更名/合并/新建/新购/报废事件、市场比价样本与规则审计留痕）。
