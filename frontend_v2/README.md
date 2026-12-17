# Fleet V2 Frontend

React 19 + Vite + TypeScript + Tailwind v4 + ECharts 6 + Framer Motion

```bash
# 1. 后端（仓库根目录）
uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010
# 2. 前端
npm install && npm run dev      # http://localhost:5173 ，/api/v2 代理到 127.0.0.1:8010
npm run build
```

- 代理目标可用 `FLEET_V2_API` 覆盖；生产直连可设 `VITE_API_BASE`。
- 请求层与类型：`src/api/client.ts`、`src/api/types.ts`（覆盖全部 `/api/v2/*`）。
- 页面：`/dashboard`（页0）· `/pricing` · `/panorama` · `/vehicle?vehicle_id=xxx` · `/catalog`

## 第 2 轮 · 智能体分析留痕（`/trace`，默认首页）

- React Flow 暗色节点流：进件 → 锁车 → 本车合同 → 跨供应商 / 全网比价 → 结构化输出 → 确定性红线 / 寿命审计 → 红黄绿判定 → 审批落库。
  节点结论、耗时全部取自工单 `agent_trace` / `lines` / `lifecycle_warnings`；确定性环节无耗时字段，显示「Python 确定性」，不估算。
- 回放：按真实 LLM/工具耗时比例压缩播放，可暂停、逐拍跳转、重播。
- URL：`/trace?order_id=RO-…&node=lock`（`node` 可选：intake/lock/catalog/cross/web/final/redline/lifecycle/verdict/persist）；旧 `/pricing` 自动重定向。
- 每 8s 静默轮询 `GET /api/v2/orders?limit=500`（页签隐藏时暂停），新进工单弹出提示并刷新指标，不抢占正在查看的工单。
- 穿透：`/panorama?org_id=&vehicle_id=`、`/vehicle?vehicle_id=`（取自报修时快照 `org_id_snapshot`）。
- 截图脚本：`../round2_shots/shot.mjs`。
