import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconClose, IconGlobe, IconRefresh, IconSearch } from '../../components/ui/Icons'
import { searchFleetVehicles, type FleetSwitcherItem } from './model'

interface Props {
  vehicles: FleetSwitcherItem[]
  currentVehicleId: string | null
  currentOrgId: string | null
  loading: boolean
  onSelectVehicle: (vehicleId: string) => void
  onRefresh: () => void
}

const DOT_COLOR = {
  green: '#22c55e',
  yellow: '#f5b301',
  red: '#f43f5e',
} as const

export function VehicleSwitcher({
  vehicles,
  currentVehicleId,
  currentOrgId,
  loading,
  onSelectVehicle,
  onRefresh,
}: Props) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)

  const searchRes = useMemo(() => searchFleetVehicles(vehicles, query), [vehicles, query])

  const currentIdx = useMemo(
    () => (currentVehicleId ? vehicles.findIndex((v) => v.vehicleId === currentVehicleId) : -1),
    [vehicles, currentVehicleId],
  )
  const prevVehicle = currentIdx > 0 ? vehicles[currentIdx - 1] : null
  const nextVehicle = currentIdx >= 0 && currentIdx < vehicles.length - 1 ? vehicles[currentIdx + 1] : null

  const panoramaHref = currentVehicleId
    ? `/panorama?${new URLSearchParams({
        ...(currentOrgId ? { org_id: currentOrgId } : {}),
        vehicle_id: currentVehicleId,
      }).toString()}`
    : '/panorama'

  return (
    <div className="mb-5 flex flex-wrap items-center gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.3em] text-glow-cyan/80">
          <span className="font-mono">Page 03</span>
          <span className="h-px w-8 bg-gradient-to-r from-glow-cyan/60 to-transparent" />
          <span>Vehicle Lifecycle</span>
        </div>
        <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-wide text-gradient">
          单车 3D 全生命周期检视
        </h1>
      </div>

      {/* 切车检索框 */}
      <div className="relative ml-auto min-w-[280px] max-w-[420px] flex-1">
        <div className="relative">
          <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value)
              setOpen(true)
            }}
            placeholder={`切换车辆（共 ${vehicles.length || 388} 辆 · 搜车牌 / 贴码 / 裸号 / 项目）`}
            className="field w-full pl-8 pr-8 text-[12.5px]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-100"
              title="清空"
            >
              <IconClose size={13} />
            </button>
          )}
        </div>

        {open && searchRes.items.length > 0 && (
          <div className="glass-strong absolute left-0 right-0 top-[42px] z-40 max-h-80 overflow-y-auto p-1.5 shadow-2xl">
            {searchRes.isBareNumberCollision && (
              <div className="mb-1.5 rounded-lg border border-state-warn/35 bg-state-warn/10 px-2.5 py-1.5 text-[11px] leading-snug text-state-warn">
                「{searchRes.bareNumber} 号」存在多辆不同颜色贴码车辆，请核对项目与车型后点选：
              </div>
            )}
            {searchRes.items.map((item) => {
              const active = item.vehicleId === currentVehicleId
              return (
                <button
                  key={item.vehicleId}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelectVehicle(item.vehicleId)
                    setOpen(false)
                    setQuery('')
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    active ? 'bg-glow-cyan/15 ring-1 ring-glow-cyan/30' : 'hover:bg-glow-azure/15'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: DOT_COLOR[item.healthLight] ?? '#338ced' }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono text-[12.5px] font-semibold text-ink-100">
                        {item.vehicleId}
                      </span>
                      {item.orderCount > 0 && (
                        <span className="rounded bg-glow-cyan/15 px-1.5 py-px font-mono text-[10px] text-glow-cyan">
                          {item.orderCount} 维修
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-ink-500">
                      {item.dept} / {item.projectName} · {item.vehicleType || '未标注车型'}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* 前后快切与跨页联动 */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!prevVehicle}
          onClick={() => prevVehicle && onSelectVehicle(prevVehicle.vehicleId)}
          className="btn btn-ghost h-9 px-3 text-[12px]"
          title={prevVehicle ? `上一辆：${prevVehicle.vehicleId}` : '已是第一辆'}
        >
          ← 上一辆
        </button>
        <button
          type="button"
          disabled={!nextVehicle}
          onClick={() => nextVehicle && onSelectVehicle(nextVehicle.vehicleId)}
          className="btn btn-ghost h-9 px-3 text-[12px]"
          title={nextVehicle ? `下一辆：${nextVehicle.vehicleId}` : '已是最后一辆'}
        >
          下一辆 →
        </button>
        <button type="button" onClick={onRefresh} className="btn btn-ghost h-9 px-3" title="刷新当前单车数据">
          <IconRefresh size={14} className={loading ? 'animate-spin text-glow-cyan' : ''} />
        </button>
        <Link to={panoramaHref} className="btn btn-primary h-9 px-3.5 text-[12.5px]">
          <IconGlobe size={14} />
          在节点图查看归属 →
        </Link>
      </div>
    </div>
  )
}
