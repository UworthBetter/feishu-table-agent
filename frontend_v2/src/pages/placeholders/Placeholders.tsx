import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../../components/layout/PageHeader'
import { NAV_ITEMS } from '../../components/layout/nav'
import { cardVariants } from '../../components/ui/GlassCard'

interface ShellProps {
  index: number
  description: string
  endpoints: string[]
  modules: string[]
  children?: ReactNode
}

/** 干净占位壳：只展示规划的模块框架与将对接的真实接口，不渲染任何数据 */
function PlaceholderShell({ index, description, endpoints, modules, children }: ShellProps) {
  const nav = NAV_ITEMS[index]
  const Icon = nav.icon
  return (
    <>
      <PageHeader index={index} title={nav.label} en={nav.en} description={description} />
      {children}
      <div className="grid grid-cols-12 gap-5">
        <motion.section
          variants={cardVariants}
          initial="hidden"
          animate="show"
          custom={0.05}
          className="glass col-span-12 flex min-h-[420px] flex-col items-center justify-center gap-5 p-10 text-center lg:col-span-8"
        >
          <div className="relative grid place-items-center">
            <span className="absolute h-36 w-36 animate-breathe rounded-full bg-glow-azure/10 blur-2xl" />
            <span className="absolute h-28 w-28 rounded-full border border-dashed border-glow-cyan/20 [animation:spin_24s_linear_infinite]" />
            <span className="absolute h-20 w-20 rounded-full border border-glow-azure/20" />
            <div className="relative grid h-14 w-14 place-items-center rounded-2xl bg-space-800/80 text-glow-cyan ring-1 ring-glow-cyan/25">
              <Icon size={26} />
            </div>
          </div>
          <div>
            <p className="text-lg font-medium text-ink-100">页面框架已就绪</p>
            <p className="mt-1 text-sm text-ink-500">本页将在后续轮次中精雕，届时接入以下真实接口数据</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            {endpoints.map((e) => (
              <code key={e} className="rounded-lg border border-glow-azure/15 bg-space-850/70 px-2.5 py-1 font-mono text-[11px] text-ink-300">
                {e}
              </code>
            ))}
          </div>
        </motion.section>

        <motion.section
          variants={cardVariants}
          initial="hidden"
          animate="show"
          custom={0.15}
          className="glass col-span-12 p-6 lg:col-span-4"
        >
          <h3 className="section-title mb-4">规划模块</h3>
          <ol className="space-y-2.5">
            {modules.map((m, i) => (
              <li key={m} className="flex items-center gap-3 rounded-xl border border-white/[0.04] bg-space-850/40 px-3.5 py-3 text-[13px] text-ink-300">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-glow-azure/10 font-mono text-[11px] text-glow-cyan">{i + 1}</span>
                {m}
              </li>
            ))}
          </ol>
        </motion.section>
      </div>
    </>
  )
}

export function PanoramaPage() {
  const [sp] = useSearchParams()
  const orgId = sp.get('org_id')
  const vehicleId = sp.get('vehicle_id')
  return (
    <PlaceholderShell
      index={2}
      description="事业部 → 部门 → 项目 → 车辆 组织树，单车健康红黄绿点与三表对账"
      endpoints={['GET /api/v2/panorama', 'POST /api/v2/agent/chat', 'POST /api/v2/changes/{id}/commit']}
      modules={['组织架构全景树', '车辆健康点阵', '三表对账摘要', '自然语言调拨 / 变更预览']}
    >
      {(orgId || vehicleId) && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass mb-5 flex flex-wrap items-center gap-4 px-5 py-4">
          <span className="text-xs uppercase tracking-[0.2em] text-ink-500">定位</span>
          {orgId && <span className="rounded-lg bg-glow-azure/10 px-3 py-1 font-mono text-sm text-ink-100 ring-1 ring-glow-azure/30">org_id · {orgId}</span>}
          {vehicleId && <span className="rounded-lg bg-glow-cyan/10 px-3 py-1 font-mono text-sm font-semibold text-glow-cyan ring-1 ring-glow-cyan/30">{vehicleId}</span>}
          <span className="text-xs text-ink-500">已从智能体留痕页接收定位参数，组织节点图精雕后将据此高亮</span>
        </motion.div>
      )}
    </PlaceholderShell>
  )
}

export function VehiclePage() {
  const [sp] = useSearchParams()
  const params = useParams()
  const vehicleId = sp.get('vehicle_id') ?? params.vehicleId ?? null
  return (
    <PlaceholderShell
      index={3}
      description="3D 车模 · 折旧进度 · 资产事件 · 维修时间轴 · 部位磨损热区 · 保养建议"
      endpoints={['GET /api/v2/vehicles/{vehicle_id}/lifecycle']}
      modules={['3D 车模部位热区', '折旧生命周期进度', '资产事件时间轴', '维修流水轴', '智能保养建议']}
    >
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass mb-5 flex flex-wrap items-center gap-4 px-5 py-4"
      >
        <span className="text-xs uppercase tracking-[0.2em] text-ink-500">当前车辆</span>
        {vehicleId ? (
          <>
            <span className="rounded-lg bg-glow-cyan/10 px-3 py-1 font-mono text-base font-semibold text-glow-cyan ring-1 ring-glow-cyan/30">
              {vehicleId}
            </span>
            <span className="text-xs text-ink-500">
              已接收 <code className="font-mono text-ink-300">vehicle_id</code>，下一轮将据此加载全生命周期数据
            </span>
          </>
        ) : (
          <span className="text-sm text-ink-500">
            未指定车辆 · 请从
            <Link to="/dashboard" className="mx-1 text-glow-cyan hover:underline">
              经营统计总看板
            </Link>
            点击任意车辆进入
          </span>
        )}
      </motion.div>
    </PlaceholderShell>
  )
}

export function CatalogPage() {
  return (
    <PlaceholderShell
      index={4}
      description="机动车 / 非机动车合同价目 FTS5 检索 · 合同外联网比价 · 业务规则阈值"
      endpoints={['GET /api/v2/catalog', 'GET /api/v2/suppliers/external', 'GET /api/v2/rules', 'PUT /api/v2/rules']}
      modules={['合同价目全文检索', '供应商 / 车型分类筛选', 'OCR 质量标记', '合同外比价缓存', '规则阈值与审计日志']}
    />
  )
}
