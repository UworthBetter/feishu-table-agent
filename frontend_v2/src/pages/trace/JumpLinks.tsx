import { Link } from 'react-router-dom'
import { IconBook, IconCube, IconGlobe } from '../../components/ui/Icons'

export function panoramaPath(orgId: string | null | undefined, vehicleId: string | null | undefined): string {
  const sp = new URLSearchParams()
  if (orgId) sp.set('org_id', orgId)
  if (vehicleId) sp.set('vehicle_id', vehicleId)
  const s = sp.toString()
  return `/panorama${s ? `?${s}` : ''}`
}

export function vehicleLifecyclePath(vehicleId: string): string {
  return `/vehicle?vehicle_id=${encodeURIComponent(vehicleId)}`
}

/** 零件与报价全景图：按价目 ID 精确定位，或按零件名/规格检索 */
export function catalogItemPath(itemId: number): string {
  return `/catalog?item_id=${itemId}`
}

export function catalogSearchPath(q: string): string {
  return `/catalog?q=${encodeURIComponent(q.trim())}`
}

/** 核价明细 → 合同零件：让 AI 采用的单价依据一键可查、发现偏差随时可改 */
export function CatalogTraceLink({
  itemId,
  query,
  blocked,
  className = '',
}: {
  itemId: number | null | undefined
  query?: string | null
  blocked?: boolean
  className?: string
}) {
  const to = itemId ? catalogItemPath(itemId) : query?.trim() ? catalogSearchPath(query) : null
  if (!to) return null
  return (
    <Link
      to={to}
      title={itemId ? '在零件与报价全景图中定位该合同零件，可查看出处并修改' : '在零件与报价全景图中检索同名零件'}
      className={`group inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-glow-azure/20 bg-glow-azure/[0.06] px-1.5 py-0.5 text-[10.5px] text-ink-300 transition-colors hover:border-glow-cyan/45 hover:text-glow-cyan ${className}`}
    >
      <IconBook size={11} className="text-glow-cyan" />
      {itemId ? (blocked ? '核对存疑价目' : '查看合同零件') : '在价目库中查找'}
      <span className="transition-transform group-hover:translate-x-0.5">→</span>
    </Link>
  )
}

/** 跨页穿透：组织节点图 / 单车生命周期（携带 org_id、vehicle_id） */
export function JumpLinks({ vehicleId, orgId, className = '', compact }: { vehicleId: string | null; orgId: string | null; className?: string; compact?: boolean }) {
  const base = 'group flex items-center gap-2 whitespace-nowrap rounded-xl border border-glow-azure/20 bg-glow-azure/[0.06] text-ink-100 transition-all hover:border-glow-cyan/45 hover:bg-glow-cyan/[0.08] hover:shadow-[0_0_18px_-6px_rgba(94,234,212,0.7)]'
  const size = compact ? 'h-8 px-2.5 text-[11.5px]' : 'h-9 flex-1 justify-center px-3 text-[12px]'
  const disabled = 'pointer-events-none opacity-40'
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      <Link
        to={panoramaPath(orgId, vehicleId)}
        className={`${base} ${size} ${!orgId && !vehicleId ? disabled : ''}`}
        title={`组织节点图 · org_id=${orgId ?? '—'}`}
      >
        <IconGlobe size={14} className="text-glow-cyan" />
        组织节点图
        <span className="text-ink-500 transition-transform group-hover:translate-x-0.5">→</span>
      </Link>
      <Link
        to={vehicleId ? vehicleLifecyclePath(vehicleId) : '#'}
        className={`${base} ${size} ${!vehicleId ? disabled : ''}`}
        title={`单车生命周期 · vehicle_id=${vehicleId ?? '—'}`}
      >
        <IconCube size={14} className="text-glow-cyan" />
        单车生命周期
        <span className="text-ink-500 transition-transform group-hover:translate-x-0.5">→</span>
      </Link>
    </div>
  )
}
