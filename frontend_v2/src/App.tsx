import { AnimatePresence } from 'framer-motion'
import { lazy, Suspense, useState } from 'react'
import { BrowserRouter, Navigate, useLocation, useRoutes } from 'react-router-dom'
import { Backdrop } from './components/layout/Backdrop'
import { PageTransition } from './components/layout/PageTransition'
import { TopNav } from './components/layout/TopNav'
import { EnvProvider } from './context/EnvContext'
import { useEnv } from './context/envStore'

// 按路由拆包：echarts（总看板）与 React Flow（留痕画布）互不拖累首屏
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const TracePage = lazy(() => import('./pages/trace/TracePage').then((m) => ({ default: m.TracePage })))
const PanoramaPage = lazy(() => import('./pages/panorama/PanoramaPage').then((m) => ({ default: m.PanoramaPage })))
const VehiclePage = lazy(() => import('./pages/vehicle/VehiclePage').then((m) => ({ default: m.VehiclePage })))
const CatalogPage = lazy(() => import('./pages/catalog/CatalogPage').then((m) => ({ default: m.CatalogPage })))

/** 旧路径 /pricing 保留 query 重定向到 /trace */
function PricingRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/trace${search}`} replace />
}

/** 整屏应用（画布类页面）：占满视口高度、自身不滚动 */
const FILL_PAGES = new Set(['/trace', '/panorama'])

function AnimatedRoutes() {
  const location = useLocation()
  const element = useRoutes(
    [
      { path: '/', element: <Navigate to="/trace" replace /> },
      { path: '/dashboard', element: <DashboardPage /> },
      { path: '/trace', element: <TracePage /> },
      { path: '/pricing', element: <PricingRedirect /> },
      { path: '/panorama', element: <PanoramaPage /> },
      { path: '/vehicle', element: <VehiclePage /> },
      { path: '/vehicle/:vehicleId', element: <VehiclePage /> },
      { path: '/catalog', element: <CatalogPage /> },
      { path: '*', element: <Navigate to="/trace" replace /> },
    ],
    location,
  )
  // 以一级路径作为 key：同页内 query 变化不触发整页过渡
  const key = '/' + (location.pathname.split('/')[1] ?? '')
  return (
    <AnimatePresence mode="wait" initial={false}>
      <PageTransition key={key} fill={FILL_PAGES.has(key)}>
        <Suspense fallback={null}>{element}</Suspense>
      </PageTransition>
    </AnimatePresence>
  )
}

function DemoSandboxBanner() {
  const { env, switching, resetting, error, switchMode, resetDemo } = useEnv()
  const [confirmReset, setConfirmReset] = useState(false)

  if (error) {
    return (
      <div className="relative z-30 shrink-0 border-b border-state-critical/30 bg-state-critical/15 px-6 py-1.5 text-[12px] text-[#ff9aa8]">
        数据库环境切换提示：{error}
      </div>
    )
  }

  if (env?.mode !== 'demo') return null

  return (
    <div className="relative z-30 shrink-0 border-b border-state-warn/35 bg-gradient-to-r from-state-warn/[0.16] via-state-warn/[0.09] to-space-900/70 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-2 px-6 py-1.5 text-[12px] 2xl:px-10">
        <div className="flex flex-wrap items-center gap-2 text-[#ffe299]">
          <span className="h-2 w-2 rounded-full bg-[#f5b301] shadow-[0_0_8px_#f5b301]" />
          <span className="font-medium">演示沙盒模式</span>
          <span className="text-ink-200">
            当前数据来自独立演示库（{env.demo.repair_orders} 条报修 / {env.demo.asset_events} 条调拨变更），审批、调拨、改规则与飞书机器人进件均不影响正式台账
          </span>
        </div>

        <div className="flex items-center gap-2">
          {confirmReset ? (
            <>
              <span className="text-[11.5px] text-[#ffd76a]">将还原演示库到初始全场景状态，确认？</span>
              <button
                type="button"
                disabled={resetting}
                onClick={async () => {
                  await resetDemo()
                  setConfirmReset(false)
                }}
                className="rounded-lg bg-state-warn/25 px-2.5 py-1 text-[11.5px] font-medium text-[#ffe299] ring-1 ring-state-warn/50 hover:bg-state-warn/35 disabled:opacity-50"
              >
                {resetting ? '重置中…' : '确认重置'}
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmReset(false)}
                className="rounded-lg px-2 py-1 text-[11.5px] text-ink-400 hover:text-ink-100"
              >
                取消
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={switching || resetting}
                onClick={() => setConfirmReset(true)}
                className="rounded-lg border border-state-warn/40 bg-state-warn/15 px-2.5 py-1 text-[11.5px] text-[#ffd76a] transition-colors hover:bg-state-warn/25 disabled:opacity-50"
              >
                {resetting ? '重置中…' : '重置演示库'}
              </button>
              <button
                type="button"
                disabled={switching || resetting}
                onClick={() => void switchMode('prod')}
                className="rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11.5px] text-ink-100 transition-colors hover:bg-white/[0.12] disabled:opacity-50"
              >
                {switching ? '切换中…' : '切回正式库'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Shell() {
  const { envEpoch } = useEnv()
  return (
    <>
      <Backdrop />
      <div className="flex h-screen flex-col overflow-hidden">
        <TopNav />
        <DemoSandboxBanner />
        <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <AnimatedRoutes key={envEpoch} />
        </div>
      </div>
    </>
  )
}

/**
 * 应用外壳：顶栏固定在文档流顶部，内容区独立滚动。
 * （修复第 1 轮 sticky 顶栏在整页截图 / 长页滚动时漂到页面中部遮挡内容的问题）
 */
export default function App() {
  return (
    <BrowserRouter>
      <EnvProvider>
        <Shell />
      </EnvProvider>
    </BrowserRouter>
  )
}
