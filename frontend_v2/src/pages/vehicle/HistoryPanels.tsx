import { Link } from 'react-router-dom'
import type { RepairOrder, VehicleLifecycleResponse } from '../../api/types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { IconFactory } from '../../components/ui/Icons'
import { fmtDate, fmtFen } from '../../lib/format'
import { APPROVAL_TEXT, EVENT_TEXT, assembliesOfOrder } from './model'
import { ASSEMBLY_COLORS, zoneToAssembly, type AssemblyName } from './three/classify'

interface Props {
  data: VehicleLifecycleResponse
  selectedAssembly: AssemblyName | null
  selectedOrderId: string | null
  onSelectAssembly: (asm: AssemblyName | null) => void
  onSelectOrder: (order: RepairOrder) => void
}

const LIGHT_COLOR = {
  green: '#22c55e',
  yellow: '#f5b301',
  red: '#f43f5e',
} as const

export function HistoryPanels({
  data,
  selectedAssembly,
  selectedOrderId,
  onSelectAssembly,
  onSelectOrder,
}: Props) {
  const v = data.vehicle
  const isMotor = Boolean(v.is_motor)
  const currentOrgFull = [v.dept, v.project_name].filter(Boolean).join('/') || '未挂接项目'

  const filteredOrders = selectedAssembly
    ? data.repair_timeline.filter((ro) => assembliesOfOrder(ro).includes(selectedAssembly))
    : data.repair_timeline

  return (
    <div className="mt-5 grid grid-cols-12 gap-5">
      {/* 左侧 5 列：部位磨损热区 + 历史组织调拨轨迹 */}
      <div className="col-span-12 flex flex-col gap-5 lg:col-span-5">
        <GlassCard
          title="报修部位统计"
          subtitle="点击部位可在上方 3D 车模高亮对应总成"
          bodyClassName="px-5 pb-4 pt-1"
        >
          {data.part_wear_by_zone.length === 0 ? (
            <EmptyState
              compact
              title="暂无部位报修记录"
              description="该车产生真实维修工单后，将自动汇总各部位更换频次与费用"
            />
          ) : (
            <div className="space-y-2.5">
              {data.part_wear_by_zone.map((z) => {
                const asm = zoneToAssembly(z.zone, isMotor)
                const active = Boolean(asm && selectedAssembly === asm)
                const c = asm ? ASSEMBLY_COLORS[asm] : '#5eead4'
                return (
                  <button
                    key={z.zone}
                    type="button"
                    onClick={() => asm && onSelectAssembly(active ? null : asm)}
                    style={active ? { borderColor: c, background: `${c}18` } : undefined}
                    className={`w-full rounded-xl border p-3 text-left transition-all ${
                      active
                        ? 'text-ink-100'
                        : 'border-white/[0.06] bg-space-950/45 hover:border-glow-cyan/35'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                        <span className="text-[13px] font-semibold text-ink-100">{z.zone}</span>
                        {asm && <span className="text-[10.5px] text-ink-500">→ {asm}</span>}
                      </div>
                      <span className="font-mono text-[12px] text-glow-cyan">
                        {z.repair_count} 次 · {fmtFen(z.total_spend_fen)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-300">
                      {z.top_parts.map((tp) => (
                        <span key={tp.part_name} className="rounded bg-white/[0.05] px-2 py-0.5">
                          {tp.part_name} ×{tp.count}
                        </span>
                      ))}
                      <span className="ml-auto font-mono text-[10.5px] text-ink-500">
                        最近 {fmtDate(z.last_repaired_at)}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </GlassCard>

        <GlassCard title="历史组织调拨与资产轨迹" bodyClassName="px-5 pb-4 pt-1">
          {data.asset_events.length === 0 ? (
            <EmptyState
              compact
              title="暂无组织调拨或资产变动记录"
              description="该车发生项目调拨、档案补录或报废归档后，将按时间轴留痕"
            />
          ) : (
            <div className="relative space-y-3 pl-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-glow-azure/25">
              {data.asset_events.map((ev) => (
                <div
                  key={ev.id}
                  className="relative rounded-xl border border-white/[0.05] bg-space-950/45 p-3 text-[12px]"
                >
                  <span className="absolute -left-[15px] top-4 h-2.5 w-2.5 rounded-full border border-space-900 bg-glow-cyan shadow-[0_0_8px_#5eead4]" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-glow-cyan">
                      {EVENT_TEXT[ev.event_type] ?? ev.event_type}
                    </span>
                    <span className="font-mono text-[11px] text-ink-500">{fmtDate(ev.created_at)}</span>
                  </div>
                  {(ev.from_org_name || ev.to_org_name) && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-ink-100">
                      {ev.from_org_id ? (
                        <Link
                          to={`/panorama?org_id=${encodeURIComponent(ev.from_org_id)}&vehicle_id=${encodeURIComponent(v.vehicle_id)}`}
                          className="hover:text-glow-cyan hover:underline"
                        >
                          {ev.from_org_name || '原项目'}
                        </Link>
                      ) : (
                        <span>{ev.from_org_name || '初始建档'}</span>
                      )}
                      <span className="text-ink-500">→</span>
                      {ev.to_org_id ? (
                        <Link
                          to={`/panorama?org_id=${encodeURIComponent(ev.to_org_id)}&vehicle_id=${encodeURIComponent(v.vehicle_id)}`}
                          className="font-medium text-glow-cyan hover:underline"
                        >
                          {ev.to_org_name || '目标项目'}
                        </Link>
                      ) : (
                        <span>{ev.to_org_name || '归档'}</span>
                      )}
                    </div>
                  )}
                  {ev.note && <p className="mt-1 text-[11px] text-ink-500">{ev.note}</p>}
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      {/* 右侧 7 列：全生命周期维修时间轴 */}
      <div className="col-span-12 lg:col-span-7">
        <GlassCard
          title="全生命周期维修时间轴"
          subtitle={
            selectedAssembly
              ? `已按「${selectedAssembly}」过滤（共 ${filteredOrders.length} 条）· 点击维修单可在 3D 模型高亮报修部位`
              : `共 ${data.repair_timeline.length} 条真实维修记录 · 点击维修单可在 3D 模型高亮报修部位`
          }
          extra={
            selectedAssembly && (
              <button
                type="button"
                onClick={() => onSelectAssembly(null)}
                className="text-[11.5px] text-glow-cyan hover:underline"
              >
                显示全部部位
              </button>
            )
          }
          bodyClassName="px-5 pb-5 pt-1"
        >
          {filteredOrders.length === 0 ? (
            <EmptyState
              title={selectedAssembly ? `「${selectedAssembly}」暂无维修记录` : '该车暂无历史维修记录'}
              description={
                selectedAssembly
                  ? '可点击右上角「显示全部部位」查看其他总成维修单'
                  : '在「智能体分析留痕」页发起报修核价并保存后，将按时间顺序沉淀于此'
              }
            />
          ) : (
            <div className="relative space-y-3 pl-5 before:absolute before:bottom-3 before:left-[6px] before:top-3 before:w-px before:bg-glow-azure/25">
              {filteredOrders.map((ro) => {
                const c = LIGHT_COLOR[ro.traffic_light] ?? '#338ced'
                const active = selectedOrderId === ro.id
                const amount = ro.computed_total_fen ?? ro.declared_total_fen ?? ro.catalog_total_fen
                const orderAsms = assembliesOfOrder(ro)
                const mismatch = Boolean(ro.org_id_snapshot && v.org_id && ro.org_id_snapshot !== v.org_id)

                return (
                  <div
                    key={ro.id}
                    onClick={() => onSelectOrder(ro)}
                    className={`relative cursor-pointer rounded-xl border p-4 transition-all ${
                      active
                        ? 'border-glow-cyan/60 bg-glow-cyan/[0.07] shadow-[0_0_24px_-10px_rgba(94,234,212,0.5)]'
                        : 'border-white/[0.06] bg-space-950/50 hover:border-glow-azure/40'
                    }`}
                  >
                    <span
                      className="absolute -left-[20px] top-5 h-3 w-3 rounded-full border-2 border-space-900"
                      style={{ background: c, boxShadow: `0 0 10px ${c}` }}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] font-semibold text-ink-100">
                        {fmtDate(ro.created_at)}
                      </span>
                      <span className="chip" style={{ color: c, background: `${c}1a` }}>
                        {APPROVAL_TEXT[ro.approval_status] ?? ro.approval_status}
                      </span>
                      {mismatch && (
                        <span className="chip bg-state-serious/15 text-state-serious">
                          历史归属：{ro.org_name_snapshot}（现属 {currentOrgFull}）
                        </span>
                      )}
                      {!mismatch && ro.org_name_snapshot && (
                        <span className="text-[11px] text-ink-500">报修归属：{ro.org_name_snapshot}</span>
                      )}
                      <span className="ml-auto font-mono text-[14px] font-semibold text-glow-cyan">
                        {amount === null ? '未报价' : fmtFen(amount)}
                      </span>
                    </div>

                    <div className="mt-1.5 text-[13px] font-medium text-ink-100">
                      {ro.symptom || '常规维修单'}
                      {ro.reported_shop && (
                        <span className="ml-2 text-[11.5px] font-normal text-ink-500">· {ro.reported_shop}</span>
                      )}
                    </div>

                    {ro.lines.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {ro.lines.map((line) => (
                          <span
                            key={line.line_no}
                            className="rounded-lg border border-white/[0.06] bg-space-900/70 px-2.5 py-1 text-[11.5px] text-ink-300"
                          >
                            {line.raw_part_name}
                            {line.raw_spec ? `（${line.raw_spec}）` : ''} ×{line.quantity ?? 1}
                            {line.catalog_subtotal_fen !== null && (
                              <span className="ml-1.5 font-mono text-ink-100">
                                {fmtFen(line.catalog_subtotal_fen)}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.05] pt-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {orderAsms.map((asm) => (
                          <span
                            key={asm}
                            style={{ color: ASSEMBLY_COLORS[asm], borderColor: `${ASSEMBLY_COLORS[asm]}44` }}
                            className="rounded border px-1.5 py-0.5 text-[10px]"
                          >
                            {asm}
                          </span>
                        ))}
                        {orderAsms.length === 0 && <span className="text-ink-700">未归类部位</span>}
                      </div>

                      <Link
                        to={`/trace?order_id=${encodeURIComponent(ro.id)}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-medium text-glow-cyan hover:underline"
                      >
                        <IconFactory size={12} />
                        查看智能体核价留痕 →
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  )
}
