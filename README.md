# 永联车辆维修与全生命周期智管平台 · Fleet V2

- `src/fleet_v2/`：Fleet V2 后端 API（FastAPI）与全新独立的 Fleet V2 飞书长连接机器人（接口说明见 `src/fleet_v2/API_SPEC.md`）
- `frontend_v2/`：Fleet V2 前端（React 19 + Vite + TypeScript + Tailwind v4 + ECharts + React Flow + Three.js）
- `vehicle_3d_demo/`：3D 车辆模型资产参考与源模块

## 页面路由一览

- `/trace`（默认首页）：智能体核价分析留痕（默认直接显示完整分析视图，支持按需勾选「自动回放」）、就地审批放行/驳回、8 秒实时轮询新进工单
- `/panorama`：组织架构与车辆全景节点图（集团 → 事业部 → 板块 → 项目部 → 车辆）、报修历史快照与当前归属对照、自然语言与图上变更预演落库
- `/vehicle`：单车 3D 检视（拆解滑块、透视、报修高频部位高亮）、折旧进度、合规倒计时、调拨与维修时间轴
- `/dashboard`：经营统计总看板、资产分布图表、到期预警与 16 列标准台账表
- `/catalog`：1,950 条合同与招标价目全文检索、OCR 价格存疑拦截视图、合同外市场比价及 10 项核价规则实时配置与审计留痕

- **双库热切换与演示沙盒**：顶栏一键切换「正式库（`data/fleet.db`）」与「演示库（`data/fleet_demo.db`）」，后端 API 与飞书 V2 机器人实时同步跟随切库；支持一键「重置演示库」（或手动运行 `python -m src.fleet_v2.demo_seed`）恢复全场景路演数据，绝不污染正式台账。

## 单车拆解演示

启动服务后打开 `/vehicle`，点击页面顶部的自卸货车、高压清洗车或电动扫路车即可播放。也可通过 `/vehicle?vehicle_id=苏U90657&showcase=1` 直接演示。拖动滑杆可暂停在任一位置，点击标注可查看清单价和来源行号。

除了下方的数据库，配件拆解还需要同版本的本地源表。请保留在本机，避免提交业务数据。

- 机动车使用 `data/sample/real_vehicle_table_lite.xlsx`。若存在 `docs/data/8.10车辆信息表+配件清单表（含价格版）.xlsx`，优先读取原件。
- 非机动车及摩托车使用 `data/pdf_catalogs.xlsx` 的「统一清单」。三轮高压清洗设备还需用 `data/sample/real_vehicle_asset_list.xlsx` 核对贴码和资产编码。

源表缺失或清单行与数据库不一致时，页面保留整车和履历，跳过无法核对的配件。三维图仅作部件定位示意，在装、换件和质保以实际凭证为准。

## 本地启动

本仓库不含数据库和大模型密钥。新克隆后，请把原项目里的 `data/fleet.db` 放到仓库根目录的 `data/` 下，把 `.env` 放到仓库根目录（智能体进件功能需要其中的 `GLM_INTAKE_API_KEY` 或 `CHAT_API_KEY`）。如在完整源仓库尚未建库，可先执行一次 `python -m src.fleet_v2.etl_init`。

后端依赖至少需要：`fastapi`、`uvicorn`、`pydantic`、`openai`、`python-dotenv`、`openpyxl`、`pandas`、`python-multipart`、`lark-oapi>=1.3.0`。

```bash
# 1. 后端 API（仓库根目录，端口 8010）
python -m uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010

# 2. 前端大屏（另开一个窗口）
cd frontend_v2
npm install
npm run dev
# 打开 http://localhost:5173 ，/api/v2 会自动代理到 http://127.0.0.1:8010

# 3. Fleet V2 独立飞书长连接机器人（另开一个窗口，可选）
# 需在 .env 配置 FEISHU_V2_APP_ID / FEISHU_V2_APP_SECRET（或 FEISHU_APP_ID / FEISHU_APP_SECRET）
# 可选：FLEET_V2_WEB_URL=http://localhost:5173 ，FLEET_V2_DB=data/fleet.db ，FLEET_V2_APPROVERS=ou_xxx,ou_yyy
python -m src.fleet_v2.feishu_bot

# 本地干跑验证（不连接飞书服务器）
python -m src.fleet_v2.feishu_bot --demo --demo-text "帮助"
```
