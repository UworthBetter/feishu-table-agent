import { Link } from 'react-router-dom'
import { IconCube, IconGlobe } from '../../components/ui/Icons'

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
