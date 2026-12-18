<div align="center">

# 车队智能管理平台 · Fleet Intelligence V2

**面向集团化车队的「维修核价 + 资产全生命周期」一体化智能平台**

*AI 只负责看懂自然语言与现场照片 · 确定性 Python 规则负责查合同、算钱、把关 · 业务人员随时在线改价补录兜底*

![车辆](https://img.shields.io/badge/在管车辆-389_辆-38bdf8)
![组织](https://img.shields.io/badge/组织节点-40_个-22d3ee)
![价目](https://img.shields.io/badge/合同与招标价目-1%2C950_条-34d399)
![规则](https://img.shields.io/badge/核价管控规则-10_项可热配-fbbf24)
![接口](https://img.shields.io/badge/REST_接口-22_个-a78bfa)
![单测](https://img.shields.io/badge/确定性单测-7_组-f472b6)
![双库](https://img.shields.io/badge/正式库%2F演示沙盒-一键热切换-f87171)

</div>

---

## 一屏速览

| 维度 | 已落地的真实能力 |
| --- | --- |
| **业务入口** | 飞书群文字 / 拍照报修 → 独立 Fleet V2 飞书长连接机器人 → 自动核价、卡片内审批、草稿确认落库 |
| **5 大 Web 模块** | 经营统计总看板 · 智能核价留痕与审批 · 全车队组织全景图 · 单车 3D 全生命周期 · 零件与报价全景图 |
| **数据规模** | 389 辆车（机动车 68 / 非机动车 321）、40 个组织节点、1,950 条合同与招标价目（机动车 912 + 非机动车 1,038） |
| **核价把关** | 15 类预警码：超合同价、合同外配件、整单金额不符、60 天同部位复修、满折旧、折旧临期、维修费占原值黄/红线、报废车拦截、车辆未唯一锁定、项目不符等 |
| **可追溯** | 每单 `agent_trace` 记录工具、参数、耗时、命中数；每行价目带供应商 / 合同号 / 页码出处；改价写 `catalog_audit_logs`，改规则写 `rule_audit_logs` |
| **工程底座** | FastAPI + SQLite（FTS5 全文检索 + 3 个同步触发器）、金额全程整数分、历史工单归属快照、正式库 / 演示沙盒物理隔离 |
| **验证** | `eval_benchmark --unit-only` 7 组确定性单测（临时库副本运行），另有 38 单真实报修回归脚本 |


---

## 评审维度导航

本文档直接按官方 5 项评审维度组织，评审人可按权重逐项核验已落地的业务闭环、界面截图、架构代码与测试基线（精简版文字说明见 [`docs/PROJECT_INTRO.md`](docs/PROJECT_INTRO.md)）：

| 评审维度 | 权重 | 核心落点 | 直达 |
| --- | :---: | --- | --- |
| **一、业务价值** | **30%** | 直击车队维修 4 条一线真痛点（价准、价合适、减负、全生命周期管控），演示库 12 单累计核减 ¥522 | [查看业务价值](#一业务价值304-大真实痛点与已落地闭环) |
| **二、完成度与可用性** | **25%** | 6 大真实运行界面实拍 + 独立飞书 V2 机器人 + 正式库/演示沙盒一键热切换 | [查看完成度](#二完成度与可用性256-大界面--飞书机器人--双库热切换) |
| **三、创新性** | **20%** | 「AI 看懂、Python 算钱、人工兜底」防幻觉三层架构 + 全链路可解释核价闭环 | [查看创新性](#三创新性20防幻觉三层架构与可解释核价闭环) |
| **四、落地可行性** | **15%** | SQLite 13 表 + FTS5 审计底座、22 条 REST 接口、10 项热配规则、7 组确定性单测与 38 单回归 | [查看落地可行性](#四落地可行性15工程底座接口规范与自动化验证) |
| **五、演示效果** | **10%** | 本地一键启动指南 + 3 分钟全流程演示路线（可一键重置沙盒复原） | [查看演示效果](#五演示效果10本地启动与-3-分钟演示路线) |

---

## 一、业务价值（30%）：4 大真实痛点与已落地闭环

车队维修是一条高频、长链、强依赖人工的流程：司机群里报修 → 车管员翻合同找价 → 逐级审批 → 登记台账 → 期末对账。平台围绕一线最真实的 4 个难题逐一给出闭环：

| # | 业务难题 | 一线过去怎么做 | 平台的闭环做法 | 落点代码 |
| --- | --- | --- | --- | --- |
| 1 | **维修报价准不准** | 对照纸质 / PDF 合同逐项翻找 | 1,950 条合同与招标价目结构化入库并建 FTS5 全文索引；按车辆所属车型大类取合同价目，Python 逐行匹配、逐行计价，每行保存「供应商 · 合同号 · 页码」出处 | `tools.py::get_vehicle_catalog` / `verify_and_persist_repair_order` |
| 2 | **价格合不合适** | 凭经验，事后发现 | 超合同价（`OVERPRICE`）、合同外配件（`NON_CONTRACT_LINE`）、整单金额对不上（`TOTAL_MISMATCH`）、规格不符逐项打标；同一零件跨供应商比价，直接显示「本条低 40%」；合同外市场比价库补充参考 | `tools.py::search_other_suppliers`、`/catalog` |
| 3 | **上报与台账整理耗时长** | 群消息 → 手工录入 → 手工汇总 | 飞书一句话 / 一张照片即进件；绿灯且 ≤ 200 元自动通过，黄 / 红灯就地审批；标准 16 列台账与全量 6-Sheet Excel 一键导出（含原生公式），修改后回导先 `dry_run` 预览差异再事务入库 | `feishu_bot.py`、`excel_io.py` |
| 4 | **全生命周期与异常维修看不清** | 多张表来回比对 | 组织全景图统一 40 个组织节点与 389 辆车；单车页汇总折旧进度、年检 / 保险 / 计划报废倒计时、调拨与维修时间轴、高频维修部位 3D 高亮；60 天同部位复修、维修费占原值超线自动预警；三表对账自动暴露差异 | `/panorama`、`/vehicle`、`api.py::panorama` |

**为什么一线人员真愿意用**：报修人不用改习惯，照旧在飞书群里发一句话；车管员打开 `/trace` 看到的是「对照合同价 → 1/2 项有合同价 → 超合同价 ¥45.00 → 建议拦截」这样的大白话结论，点一下就能放行或驳回；发现合同缺单位，在同一屏里补上即可，下一单立刻按新价核对。

---

## 二、完成度与可用性（25%）：6 大界面 + 飞书机器人 + 双库热切换

### 2.1 6 大真实运行界面图文详解

> 以下截图均为演示沙盒中的真实运行画面。顶部黄色横幅「演示沙盒模式：当前数据来自独立演示库（12 条报修 / 22 条调拨变更）」与右上角「正式库 / 演示库」切换器在每个页面常驻。

#### 2.1.1 经营统计总看板 `/dashboard`

![经营统计总看板](docs/assets/01_dashboard.png)

- **全局资产一屏看清**：389 辆车（在用 379 / 已报废 10），机动车 68 / 非机动车 321；资产原值 1,483.56 万元、账面残值 84.50 万元、残值率 5.7%。
- **维修经营指标**：累计维修、区间维修、月均维修、单次最高金额与待审批数实时汇总；月度维修趋势同时画出「维修金额」与「合同价合计」两条线，直观看出核减空间。
- **折旧生命周期分布**：折旧中 / 账外无折旧 / 折旧临期 / 已满折旧 / 未知五态环图，已满折旧 234 辆占 60.2%，直接指向换车评估。
- **到期提醒 194 条**：年检、保险、计划报废三类合计，阈值来自可热配规则。
- **台账闭环**：部门 / 项目 / 时间 / 关键词筛选；标准 16 列明细台账；导出 Excel（16 列或全量 6-Sheet，含原生公式），导入先预览差异、确认后事务入库。

源码：`frontend_v2/src/pages/dashboard/`（`DashboardPage.tsx`、`KpiGrid.tsx`、`Charts.tsx`、`ReminderBoard.tsx`、`DetailTable.tsx`、`ImportDialog.tsx`）· 后端 `api.py::GET /api/v2/dashboard`、`excel_io.py`

#### 2.1.2 智能核价留痕与审批 `/trace`

![智能核价留痕与审批](docs/assets/02_trace.png)

- **飞书进件实时汇入**：左上「飞书群静默监听 · 8s」轮询，工单流共 12 单，按红 / 黄 / 绿 / 待审筛选；顶部 HUD 显示今日处理、待审 5 单、红黄绿 6 · 3 · 3、**累计核减 ¥522.00**。
- **多步分析链画布**：收到报修 → 确认车辆 → 对照合同价 → 其他供应商比价 / 市场行情比价 → 整理核价单 → 价格合规检查 / 车况与费用检查 → 综合判定 → 审批结果。每个节点默认用业务大白话写结论（如「1/2 项有合同价」「未找到更优参考」），打开「显示技术详情」可切换为工具名、参数、耗时。
- **预警原因写到具体**：截图中这一单报价 ¥225.00、合同价 ¥95.00、**核减 ¥45.00**，触发「超合同价」「已满折旧仍报修（48/48 个月）」「60 天内同部位复修（附上次单号）」等 4 项预警，综合判定为「建议拦截」。
- **就地审批**：底部填审批人与意见，一键「放行 / 驳回」，写入 `__human_approval__` 轨迹；「组织节点图」「单车生命周期」跳转按钮直达关联页面。
- 支持页面内「发起核价」试算，以及「自动回放」逐步重播分析过程。

源码：`frontend_v2/src/pages/trace/`（`TracePage.tsx`、`FlowCanvas.tsx`、`model.ts`、`Alerts.tsx`、`ApprovePanel.tsx`、`useOrdersFeed.ts`、`techMode.tsx`、`JumpLinks.tsx`）· 后端 `api.py::/api/v2/orders*`、`agent.py`、`tools.py::verify_and_persist_repair_order`

#### 2.1.3 零件与报价全景图 `/catalog`

![零件与报价全景图](docs/assets/03_catalog_overview.png)

- **1,950 条合同与招标价目全量可视**：中心节点汇总，左翼为机动车招标目录（912 条）按车型大类展开，右翼为非机动车合同目录（1,038 条）按车型大类与主责供应商展开，点击逐级下钻到单个零件。
- **价目质量一眼可见**：缺单位 850、价格存疑 6、待补录 856 直接显示在顶栏与每个车型节点上，核价时按标记提示或拦截。
- **三个标签页**：合同与招标价目（1950）、合同外市场比价（4）、管控规则与分工（10 项规则在线配置 + 变更审计）。
- **全景图 / 列表双视图**：列表支持 FTS5 全文检索（如「300-12」「48V」）与供应商、车型大类、质量标记过滤。

源码：`frontend_v2/src/pages/catalog/`（`CatalogPage.tsx`、`graph/CatalogGraph.tsx`、`graph/layout.ts`、`CatalogTablePanel.tsx`、`ExternalPricePanel.tsx`、`RulesPanel.tsx`）· 后端 `api.py::GET /api/v2/catalog`、`/catalog/graph`

#### 2.1.4 单价追溯与在线维护 `/catalog` 详情抽屉

![单价追溯与在线维护](docs/assets/04_catalog_edit.png)

- **从核价工单直达合同零件**：示例为非机动车合同目录 · 三轮车下的「真空胎（前）300-10 · ¥60.00」，节点上同时标注「缺单位 · 待补录」与「跨供应商 ¥100.00 · 低 40%」。
- **右侧在线维护**：单价、单位（个 / 条 / 只 / 套 / 副 … 快捷选择）、名称、规格、品牌、车型大类、签约供应商均可修改，修改说明写入审计。
- **口径一致**：保存后由与 ETL 相同的口径重新判定 `quality_flag`，FTS5 由 `catalog_items_au` 触发器同步；后续核价按新单价比对，**已完成核价单保留当时的价格快照**。
- **完整追溯**：详情返回最近引用该价目的核价明细（申报价 vs 合同价 vs 超价额）与 `catalog_audit_logs` 的 before / after 快照；同零件跨供应商报价列表直接给出价差百分比。

源码：`frontend_v2/src/pages/catalog/ItemDrawer.tsx` · 后端 `api.py::GET/PUT /api/v2/catalog/{item_id}`、`POST /api/v2/catalog`

#### 2.1.5 全车队组织全景图 `/panorama`

![全车队组织全景图](docs/assets/05_panorama.png)

- **40 个组织节点 / 389 辆车层级归属**：集团 → 事业部 → 业务板块 → 项目部 → 车辆，每层节点带车辆数与红黄绿健康条；全队健康分布 14 · 227 · 148，三表对账差异直接给出「项可核对」入口。
- **操作工具条**：总览、展开板块、展开全部项目、只看异常，以及左侧筛选与搜索。
- **报修历史快照对照**：工单保存报修当时的 `org_id_snapshot`，车辆调拨、项目改名合并后历史账目不串账，可与当前归属并排对照。
- **调拨预演落库**：「组织与车辆调整」工作台支持新增 / 改名 / 合并 / 解散项目、调拨 / 新购 / 报废 / 编辑档案 7 类变更；既可一句自然语言（`/agent/chat`），也可在图上直接操作（`/changes/preview`），先生成含影响说明的预演草稿，确认后写库并记 `asset_events`。

源码：`frontend_v2/src/pages/panorama/`（`PanoramaPage.tsx`、`PanoramaCanvas.tsx`、`PanoramaNodes.tsx`、`layout.ts`、`ChangeStudio.tsx`、`InspectorDrawer.tsx`）· 后端 `api.py::GET /api/v2/panorama`、`/changes/*`、`tools.py::preview_asset_or_rule_change` / `commit_change`

#### 2.1.6 单车 3D 全生命周期检视 `/vehicle`

![单车 3D 全生命周期检视](docs/assets/06_vehicle_3d.png)

- **三个 3D 拆解演示样例**：页面顶部「拆解演示」一键切换自卸货车、高压清洗车、电动扫路车三个样例，进入后自动播放动画拆解；也可通过 `/vehicle?showcase=1` 直接进入样例演示（需带对应车辆编号）。
- **动画拆解与多视图**：3D 舞台支持「整车 / 透视 / 清单拆解（样例中为爆炸拆解）/ 报修热度」四种视图；拆解过程可播放、暂停、合拢、展开，拖动「拆解间距」滑杆可停在任一位置，配件较多时分页查看；支持缩放、复位与全屏。
- **程序化 3D 车模与车型识别**：车型按车辆档案映射到 30+ 种车型原型（三轮保洁车、八桶清运车、扫路车、高压清洗车、压缩式垃圾车、装载机等）；后端结合登记备注与资产清单核对贴码、资产编码，细化到扫路车、高压清洗车等具体车型。全部模型由程序化几何代码生成，不含外部模型文件。
- **左侧部件目录与清单核对**：按车身与附件、动力与滤芯、车轮与轮胎、传动与制动、灯具与雨刮、电气与作业六大总成分组列出本车型配件，支持按配件名称或精确规格搜索；后端 `vehicle_visual.py` 只收录能与本地源表逐字段核对一致的清单行，源表缺失或清单行与数据库不一致时保留整车和履历，跳过无法核对的配件。
- **点选配件看清单价与来源**：点击 3D 标注或目录中的配件，右侧显示规格、单价、品牌、供应商、单位，以及来源工作表、行号、PDF 页码与合同编号，并标注「定点目录 / 其他供应商」；轮胎同时显示档案前轮、后轮规格。三维图仅作部件定位示意，在装、换件和质保以实际凭证为准。
- **生命周期事件与配件清单联动**：底部「车辆生命周期」时间轴按记录时间排列，可按关键节点、维修工单、合规计划、资产变更筛选；点击维修工单，3D 模型高亮该工单精确关联的清单配件，右侧列出申报 / 核准金额与关联配件；未关联到可核对实物清单行的工单明确提示，不推断在装配件。
- **资产、合规与折旧**：右侧汇总资产原值、启用日期、折旧进度、维修工单条数与已核对清单配件数，以及年检、保险、计划报废的合规提醒；顶部可在全车队车辆间搜索切换。

源码：`frontend_v2/src/pages/vehicle/`（`VehiclePage.tsx`、`VehicleWorkspace.tsx`、`VehicleStage3D.tsx`、`catalog.ts`、`LifecycleCards.tsx`、`HistoryPanels.tsx`、`three/`）· 后端 `api.py::GET /api/v2/vehicles/{id}/lifecycle`、`vehicle_visual.py`

### 2.2 独立飞书 V2 机器人

`src/fleet_v2/feishu_bot.py` + `feishu_cards.py`，基于 `lark-oapi` 长连接，与 Web 共用同一核价引擎与活动库：

- **报修进件**：群内文字或图文消息（富文本中的图片经视觉模型转写）→ 自动核价 → 回复「核价审计卡片」，并实时出现在 `/trace` 工单流。
- **管家指令**：自然语言资产 / 规则管理（如「把某车调拨到某项目，先预览」），回复预演草稿卡片。
- **卡片交互**：`approve_order`（放行 / 驳回）、`commit_draft`（确认落库）、`cancel_draft`（取消预演）三类回调；可配置 `FLEET_V2_APPROVERS` 审批人白名单。
- **帮助卡片**：发送「帮助 / 菜单 / 使用说明」返回功能指引与大屏入口；卡片标注当前是正式库还是演示库。
- **本地干跑**：`--demo --demo-text "帮助"` 不连飞书即可验证卡片渲染。

### 2.3 双库热切换与演示沙盒

- **一键切换**：顶栏「正式库 / 演示库」切换器调用 `POST /api/v2/env/switch`，Web 与飞书机器人无需重启即同步跟随（`db_mode.py`）。
- **沙盒即开即用**：首次切到演示库自动由 `demo_seed.py` 从正式库底表克隆，并注入多月红黄绿工单、全车型维修记录、年检 / 保险 / 报废到期提醒、调拨 / 改名 / 合并 / 新建 / 新购 / 报废事件、市场比价样本与规则审计留痕。
- **防误操作**：`POST /api/v2/env/demo/reset` 硬编码只作用于 `data/fleet_demo.db`；演示时审批、调拨、改价、改规则与飞书进件均不触碰正式台账。
- **随时复原**：横幅上「重置演示库」一键恢复完整剧情，「切回正式库」一键返回。

---

## 三、创新性（20%）：防幻觉三层架构与可解释核价闭环

### 3.1 防幻觉三层架构

大模型擅长读懂「50 号八桶车雨刮臂断了，换一套」这样的口语和现场照片，但**不该决定价格**。平台把「理解」「计算」「兜底」严格分层，大模型在结构上没有报价出口：

```mermaid
flowchart TB
    subgraph L1["第 1 层 · AI 理解层（agent.py）"]
        A1[报修原文 / 照片转写] --> A2[锁定车辆 find_vehicle]
        A2 --> A3[拆出零件 · 规格 · 数量]
        A3 --> A4["只回填原文明确写出的数字<br/>declared_unit / declared_total"]
    end
    subgraph L2["第 2 层 · 确定性规则层（tools.py）"]
        B1[按车型大类取合同价目] --> B2[逐行匹配 + 规格校验]
        B2 --> B3["整数分计价<br/>catalog_subtotal_fen / overprice_fen"]
        B3 --> B4["10 项可热配规则判灯<br/>绿 / 黄 / 红"]
    end
    subgraph L3["第 3 层 · 人工兜底层（Web + 飞书）"]
        C1[就地审批 放行 / 驳回]
        C2[在线新增 / 改价 / 补单位]
        C3[规则阈值在线调整]
        C4[变更先预览草稿 再确认落库]
    end
    A4 --> B1
    B4 --> C1
    C2 -. FTS5 触发器同步 + catalog_audit_logs .-> B1
    C3 -. rule_audit_logs .-> B4
```

| 层 | 负责什么 | 关键机制 |
| --- | --- | --- |
| **AI 理解层** | 看懂口语与照片、定位车辆、拆分零件与数量；自然语言变更意图转结构化草稿 | 工具调用式智能体，可用工具 6 个：`find_vehicle`、`get_vehicle_catalog`、`search_other_suppliers`、`web_price_search`、`preview_asset_or_rule_change`、`commit_change`；输出 JSON 只允许回填原文明确出现的金额 |
| **确定性规则层** | 查合同、算钱、判灯、写库 | `verify_and_persist_repair_order` 统一入口；金额全程整数分；车辆无法唯一锁定时宁可红灯也不乱锁；报废车直接红灯拦截 |
| **人工兜底层** | 审批、改价、改规则、变更确认 | 写操作一律「预览 → 确认」两段式；改价后新单按新价，已完成工单保留当时价格快照 |

**全链路可解释、可审计**：一张工单可以回答「用了哪个工具、查到几条价目、命中哪份合同第几页、为什么亮红灯、谁在什么时候放行」。

### 3.2 系统架构

```mermaid
flowchart LR
    subgraph 入口
        FS["飞书群 / V2 机器人<br/>文字 · 拍照 · 卡片审批"]
        WEB["Web 大屏 React 19<br/>/dashboard /trace /panorama /vehicle /catalog"]
    end
    subgraph 后端["FastAPI 服务 · src/fleet_v2"]
        API["api.py · 22 个 /api/v2 接口"]
        AG["agent.py · 工具调用智能体"]
        TL["tools.py · 确定性核价与变更引擎"]
        XL["excel_io.py · 16 列 / 6-Sheet 导入导出"]
        MODE["db_mode.py · 双库热切换"]
        SEED["demo_seed.py · 演示沙盒克隆与剧情注入"]
    end
    DB[("SQLite + FTS5<br/>fleet.db 正式库<br/>fleet_demo.db 演示沙盒")]
    LLM[("OpenAI 兼容大模型<br/>文本 / 视觉")]
    FS --> API
    WEB --> API
    API --> AG
    AG <--> LLM
    AG -- 工具调用 --> TL
    API --> TL
    API --> XL
    TL --> DB
    XL --> DB
    MODE --> DB
    SEED --> DB
    FS -. 与 Web 同步跟随活动库 .-> MODE
```

### 3.3 智能核价闭环

```mermaid
flowchart TD
    A[飞书群文字 / 拍照报修] --> B{含图片?}
    B -- 是 --> C[视觉模型转写为文字]
    B -- 否 --> D
    C --> D[大模型理解原文 · find_vehicle 锁定车辆]
    D --> E[get_vehicle_catalog 取该车型合同价目]
    E --> F[Python 逐行匹配合同价 · 规格校验 · 整数分计价]
    F --> G[跨供应商比价 / 市场行情比价]
    G --> H["规则判灯：超合同价 · 合同外配件 · 60 天复修<br/>满折旧 · 维修占原值 · 报废车 · 车辆未锁定"]
    H --> I{绿灯且 ≤ 200 元?}
    I -- 是 --> J[自动通过 · 留痕]
    I -- 否 --> K[待审批 · 列出全部预警原因]
    K --> L[/trace 或飞书卡片 就地放行 / 驳回/]
    J --> M[(工单 + 明细行 + agent_trace + 审批轨迹)]
    L --> M
    M --> N[一键直达 /catalog 对应合同零件 · 在线改价补录]
    N -. 下一单按新价核对 .-> F
```

---

## 四、落地可行性（15%）：工程底座、接口规范与自动化验证

### 4.1 数据模型与审计隔离（`src/fleet_v2/db.py`）

13 张业务表 + 1 张 FTS5 虚拟表 + 3 个同步触发器：

| 领域 | 表 |
| --- | --- |
| 组织与资产 | `orgs`（含别名、合并去向）、`vehicles`（折旧、合规日期、3D 模型键）、`asset_events`（调拨 / 新购 / 报废 / 改名 / 合并事件） |
| 价目 | `catalog_items`（来源、合同号、页码、OCR 置信度、`quality_flag`）、`catalog_items_fts` + `catalog_items_ai/ad/au` 触发器、`external_suppliers`（合同外比价） |
| 工单 | `repair_orders`（`org_id_snapshot` 归属快照、红绿灯、审批状态、`agent_trace`）、`repair_order_lines`（申报价 vs 合同价、超价额、价目快照） |
| 治理 | `app_rules`（10 项规则）、`rule_audit_logs`、`catalog_audit_logs`（before / after 快照）、`change_drafts`（预览草稿） |

### 4.2 项目目录与技术栈

```text
.
├── src/fleet_v2/                 # 后端（FastAPI）
│   ├── api.py                    # 22 个 /api/v2 接口：看板 · 工单 · 全景 · 单车 · 价目 · 规则 · Excel · 双库
│   ├── agent.py                  # 工具调用智能体：报修理解 / 自然语言资产管理
│   ├── tools.py                  # 确定性引擎：锁车 · 取价 · 比价 · 计价判灯 · 变更预览与提交
│   ├── db.py                     # 13 张表 + FTS5 + 触发器 + 10 项默认规则
│   ├── db_mode.py                # 正式库 / 演示库热切换
│   ├── demo_seed.py              # 演示沙盒克隆与剧情注入
│   ├── etl_init.py               # 合同价目 / 台账幂等建库
│   ├── excel_io.py               # 16 列 / 全量 6-Sheet 导出与回导
│   ├── feishu_bot.py             # 独立 V2 飞书长连接机器人
│   ├── feishu_cards.py           # 核价审计 / 草稿 / 帮助 / 错误卡片
│   ├── eval_benchmark.py         # 7 组单测 + 38 单真实报修回归
│   └── API_SPEC.md               # 接口规范与真实返回样例
├── frontend_v2/                  # 前端（React 19 + Vite 8 + TypeScript）
│   └── src/
│       ├── pages/dashboard/      # 经营统计总看板
│       ├── pages/trace/          # 智能核价留痕与审批
│       ├── pages/panorama/       # 全车队组织全景图
│       ├── pages/vehicle/        # 单车 3D 全生命周期（拆解演示、生命周期与清单联动；three/ 程序化车模）
│       ├── pages/catalog/        # 零件与报价全景图（graph/ 双翼布局）
│       ├── context/              # 双库环境状态
│       └── components/           # 顶栏导航、玻璃卡片、图表封装等
├── vehicle_3d_demo/              # Three.js 车模独立演示工程
└── docs/
    ├── PROJECT_INTRO.md          # 作品说明
    └── assets/                   # 6 张真实运行截图
```

后端 Python 与前端页面组件合计约 1.9 万行代码。

| 层 | 技术 |
| --- | --- |
| 后端 | Python 3 · FastAPI · Uvicorn · Pydantic · SQLite（FTS5）· openpyxl · pandas |
| 智能 | OpenAI 兼容接口（默认智谱 GLM，可替换）· 工具调用 · 可选视觉模型 |
| 前端 | React 19 · React Router 7 · TypeScript · Vite 8 · Tailwind CSS v4 · ECharts 6 · @xyflow/react · Three.js · Framer Motion |
| 协同 | 飞书开放平台 `lark-oapi` 长连接 + 交互卡片 |

### 4.3 接口清单与 10 项可热配管控规则

完整请求 / 返回样例见 [`src/fleet_v2/API_SPEC.md`](src/fleet_v2/API_SPEC.md)。

| 模块 | 方法与路径 |
| --- | --- |
| 看板 | `GET /api/v2/dashboard` |
| 核价工单 | `GET /api/v2/orders` · `POST /api/v2/orders/intake` · `POST /api/v2/orders/{id}/approve` |
| 组织全景 | `GET /api/v2/panorama` |
| 单车生命周期 | `GET /api/v2/vehicles/{id}/lifecycle` |
| 变更管理 | `POST /api/v2/agent/chat` · `POST /api/v2/changes/preview` · `POST /api/v2/changes/{draft_id}/commit` |
| 价目 | `GET /api/v2/catalog` · `GET /api/v2/catalog/graph` · `GET /api/v2/catalog/{id}` · `POST /api/v2/catalog` · `PUT /api/v2/catalog/{id}` |
| 比价与规则 | `GET /api/v2/suppliers/external` · `GET /api/v2/rules` · `PUT /api/v2/rules` |
| Excel | `GET /api/v2/excel/export` · `POST /api/v2/excel/import` |
| 双库 | `GET /api/v2/env` · `POST /api/v2/env/switch` · `POST /api/v2/env/demo/reset` |

**10 项可热配核价管控规则**（`db.py::DEFAULT_RULES`，`PUT /api/v2/rules` 修改即生效并写审计）：

| 规则键 | 默认值 | 含义 |
| --- | --- | --- |
| `depreciation_warn_ratio` | 0.85 | 折旧临期黄灯 |
| `depreciation_retire_ratio` | 1.0 | 满折旧 / 换车评估 |
| `repair_to_value_warn_ratio` | 0.15 | 近 12 月维修费占原值黄线 |
| `repair_to_value_red_ratio` | 0.30 | 近 12 月维修费占原值红线 |
| `repeat_part_days` | 60 | 同车同部件复修预警天数 |
| `green_auto_approve_max_fen` | 20000 | 绿灯免审上限（200 元） |
| `inspection_remind_days` | 60 | 年检提前提醒 |
| `insurance_remind_days` | 60 | 保险提前提醒 |
| `scrap_remind_days` | 90 | 计划报废提前提醒 |
| `supplier_routing` | 映射表 | 非机动车车型大类 → 主责供应商 |

### 4.4 自动化评测验证

```bash
python -m src.fleet_v2.eval_benchmark --unit-only     # 7 组确定性单测，不调用大模型
python -m src.fleet_v2.eval_benchmark --workers 4     # 加跑 38 单真实报修回归
```

**7 组确定性单测**（复制到临时库副本运行，正式库零改动）：

| # | 覆盖场景 |
| --- | --- |
| 1 | 组织新增与改名（草稿预览 + 幂等提交） |
| 2 | 新购入库与车辆调拨（历史维修单归属快照不串账） |
| 3 | 组织合并与解散（批量调拨 + 历史账目永久保留） |
| 4 | 车辆软报废 + 报废车报修红灯拦截 |
| 5 | 规则动态修改 + 审计日志 + OCR 价格异常 / 规格不符 / 超价硬红线 |
| 6 | Excel 白盒导出（含公式）+ 修改回导闭环 |
| 7 | 生命周期与保险字段 + 3 条到期提醒阈值 + 标准 16 列 Excel 回导 |

**38 单真实报修回归**：并发跑真实历史报修原文，统计车辆锁定正确率（跨项目歧义时「不乱锁」计为正确）、合同价目命中情况、红黄绿分布与端到端耗时。

前端以 TypeScript 严格类型检查（`tsc -b`）与 `oxlint` 守护代码质量。

### 4.5 第三方开源依赖

| 类别 | 组件 | 用途 |
| --- | --- | --- |
| 后端 | FastAPI · Uvicorn · Pydantic | API 服务与数据校验 |
| 后端 | SQLite（FTS5） | 存储与零件全文检索 |
| 后端 | openai（Python SDK） | 对接 OpenAI 兼容大模型接口 |
| 后端 | openpyxl · pandas | Excel 导出 / 回导 |
| 后端 | python-dotenv · python-multipart | 配置读取、文件上传 |
| 后端 | lark-oapi | 飞书长连接机器人与交互卡片 |
| 前端 | React 19 · React Router 7 | 页面与路由 |
| 前端 | Vite 8 · TypeScript · Tailwind CSS v4 · oxlint | 构建、样式与代码检查 |
| 前端 | ECharts 6 | 看板图表 |
| 前端 | @xyflow/react（React Flow） | 核价分析链、组织全景图、零件全景图画布 |
| 前端 | Three.js | 3D 车辆渲染 |
| 前端 | Framer Motion | 页面过渡动画 |
| 模型服务 | 智谱 GLM（OpenAI 兼容接口，可替换） | 文本理解与视觉转写 |

3D 车辆模型全部由 `frontend_v2/src/pages/vehicle/three/` 与 `vehicle_3d_demo/` 中的程序化几何代码生成，不含外部模型文件。

---

## 五、演示效果（10%）：本地启动与 3 分钟演示路线

**1）安装依赖**

```bash
pip install fastapi uvicorn pydantic openai python-dotenv openpyxl pandas python-multipart "lark-oapi>=1.3.0"
cd frontend_v2 && npm install
```

**2）准备数据库**：将初始化好的 `fleet.db` 放入 `data/`；或基于原始合同 / 台账数据执行 `python -m src.fleet_v2.etl_init` 幂等建库。

**3）配置 `.env`**（仓库根目录）

| 变量 | 用途 |
| --- | --- |
| `GLM_INTAKE_API_KEY` / `CHAT_API_KEY` | 大模型密钥（报修进件、自然语言管理） |
| `GLM_INTAKE_MODEL` / `CHAT_MODEL` | 模型名 |
| `GLM_INTAKE_API_BASE` / `CHAT_BASE_URL` | OpenAI 兼容接口地址 |
| `VISION_API_KEY` / `VISION_MODEL` / `VISION_API_BASE` | 飞书图片转写所用视觉模型 |
| `FEISHU_V2_APP_ID` / `FEISHU_V2_APP_SECRET` | 飞书机器人凭证 |
| `FLEET_V2_WEB_URL` | 卡片跳转的大屏地址（默认 `http://localhost:5173`） |
| `FLEET_V2_APPROVERS` | 飞书卡片审批人白名单（逗号分隔） |
| `FLEET_V2_ALLOW_WEB_SEARCH` | 机器人是否联网比价（默认 `false`） |
| `FLEET_V2_DB` | 强制指定数据库路径（测试用） |

**4）启动**

```bash
# 后端 API（端口 8010）
python -m uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010

# 前端大屏（/api/v2 自动代理到 8010）
cd frontend_v2 && npm run dev        # http://localhost:5173

# 飞书 V2 机器人
python -m src.fleet_v2.feishu_bot
python -m src.fleet_v2.feishu_bot --demo --demo-text "帮助"   # 本地干跑

# 预生成 / 重置演示沙盒（也可在页面顶栏完成）
python -m src.fleet_v2.demo_seed
```

**5）3 分钟演示路线**

1. 顶栏切到「演示库」→ 黄色沙盒横幅出现。
2. `/dashboard` 看 389 车资产、折旧分布与月度维修趋势。
3. `/trace` 点开一张红灯单，看分析链与「超合同价 / 满折旧 / 60 天复修」预警，填写意见后放行或驳回。
4. 从工单跳到 `/catalog`，在右侧抽屉给缺单位的零件补单位或改价，看跨供应商价差与审计记录。
5. `/panorama` 用「组织与车辆调整」预演一次调拨，确认落库后看历史工单归属快照保持不变。
6. `/vehicle` 点顶部「拆解演示」播放样例动画拆解，拖动拆解间距滑杆，再点生命周期时间轴上的维修工单，看 3D 高亮与清单配件联动。
7. 横幅点「重置演示库」，一切复原。

---

<div align="center">

作品说明见 [`docs/PROJECT_INTRO.md`](docs/PROJECT_INTRO.md) · 接口规范见 [`src/fleet_v2/API_SPEC.md`](src/fleet_v2/API_SPEC.md)

</div>
