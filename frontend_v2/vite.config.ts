import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 开发代理：/api/v2 → 真实 Fleet V2 后端（uvicorn src.fleet_v2.api:app --port 8010）
const API_TARGET = process.env.FLEET_V2_API ?? 'http://127.0.0.1:8010'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/v2': { target: API_TARGET, changeOrigin: true },
    },
  },
  preview: {
    proxy: {
      '/api/v2': { target: API_TARGET, changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rolldownOptions: {
      onwarn(warning, defaultHandler) {
        // react-compiler-runtime（@xyflow 依赖）的模块级 "use no memo" 指令对打包无影响
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return
        defaultHandler(warning)
      },
    },
  },
})
