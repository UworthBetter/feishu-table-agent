import { AnimatePresence } from 'framer-motion'
import { BrowserRouter, Navigate, useLocation, useRoutes } from 'react-router-dom'
import { Backdrop } from './components/layout/Backdrop'
import { PageTransition } from './components/layout/PageTransition'
import { TopNav } from './components/layout/TopNav'
import { lazy, Suspense } from 'react'

// 按路由拆包：echarts（总看板）与 React Flow（留痕画布）互不拖累首屏
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const TracePage = lazy(() => import('./pages/trace/TracePage').then((m) => ({ default: m.TracePage })))
const PanoramaPage = lazy(() => import('./pages/placeholders/Placeholders').then((m) => ({ default: m.PanoramaPage })))
const VehiclePage = lazy(() => import('./pages/placeholders/Placeholders').then((m) => ({ default: m.VehiclePage })))
const CatalogPage = lazy(() => import('./pages/placeholders/Placeholders').then((m) => ({ default: m.CatalogPage })))

/** 旧路径 /pricing 保留 query 重定向到 /trace */
function PricingRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/trace${search}`} replace />
}

/** 整屏应用（画布类页面）：占满视口高度、自身不滚动 */
const FILL_PAGES = new Set(['/trace'])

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

/**
 * 应用外壳：顶栏固定在文档流顶部，内容区独立滚动。
 * （修复第 1 轮 sticky 顶栏在整页截图 / 长页滚动时漂到页面中部遮挡内容的问题）
 */
export default function App() {
  return (
    <BrowserRouter>
      <Backdrop />
      <div className="flex h-screen flex-col overflow-hidden">
        <TopNav />
        <div id="app-scroll" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <AnimatedRoutes />
        </div>
      </div>
    </BrowserRouter>
  )
}
