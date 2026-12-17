# 永联车辆维修与全生命周期智管平台 · Fleet V2

- src/fleet_v2/：Fleet V2 后端 API（FastAPI，接口说明见 src/fleet_v2/API_SPEC.md）
- frontend_v2/：Fleet V2 前端（React 19 + Vite + TypeScript + Tailwind v4 + ECharts + React Flow）

## 本地启动

本仓库不含数据库和大模型密钥。新克隆后，请把原项目里的 data/fleet.db 放到仓库根目录的 data/ 下，把 .env 放到仓库根目录（智能体进件功能需要其中的 GLM_INTAKE_API_KEY 或 CHAT_API_KEY）。如尚未建库，可先执行一次 python -m src.fleet_v2.etl_init。

后端依赖沿用原项目 requirements.txt，至少需要 fastapi、uvicorn、pydantic、openai、python-dotenv、openpyxl、pandas、python-multipart。

    # 1. 后端（仓库根目录，端口 8010）
    python -m uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010

    # 2. 前端（另开一个窗口）
    cd frontend_v2
    npm install
    npm run dev
    # 打开 http://localhost:5173 ，/api/v2 会代理到 http://127.0.0.1:8010
