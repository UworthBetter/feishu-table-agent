import { motion } from 'framer-motion'
import type { RepairOrder } from '../../api/types'
import { fmtFen } from '../../lib/format'
import { ApprovePanel } from './ApprovePanel'
import { JumpLinks } from './JumpLinks'
import { useState } from 'react'
import { LIGHT_COLOR, STATE_COLOR, approvalLabel, bizAlerts, orderVerdict, priceSummary } from './model'
import { AlertBadge, PassBadge } from './Alerts'
import { useTechMode } from './techMode'

function Bar({ label, fen, max, color, hint }: { label: string; fen: number | null; max: number; color: string; hint?: string }) {
  const w = fen !== null && max > 0 ? Math.max(2, (fen / max) * 100) : 0
  return (
    <div className="grid grid-cols-[64px_1fr_92px] items-center gap-3">
      <span className="text-[11px] text-ink-500">{label}</span>
      <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.04]">
        {fen !== null ? (
          <motion.div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ background: `linear-gradient(90deg, ${color}55, ${color})`, boxShadow: `0 0 10px ${color}88` }}
            initial={{ width: 0 }}
            animate={{ width: `${w}%` }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          />
        ) : (
          <div className="absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_5px,rgba(120,170,255,0.08)_5px_6px)]" />
        )}
      </div>
      <span className="text-right font-mono text-[12.5px] tabular-nums" style={{ color: fen === null ? '#4a5d80' : '#e8f1ff' }}>
        {fen === null ? hint ?? '—' : fmtFen(fen)}
      </span>
    </div>
  )
}

export function OrderHud({ order, onApproved, preview }: { order: RepairOrder; onApproved: (o: RepairOrder) => void; preview?: boolean }) {
  const { tech } = useTechMode()
  const p = priceSummary(order)
  const max = Math.max(p.declared ?? 0, p.contract ?? 0, p.reference ?? 0)
  const light = LIGHT_COLOR[order.traffic_light] ?? '#338ced'
  const over = p.overprice
  const v = orderVerdict(order)
  const vc = STATE_COLOR[v.tone]
  const alerts = bizAlerts(order.lifecycle_warnings ?? [])
  const auto = order.approval_status === 'auto_approved'
  const [showApprove, setShowApprove] = useState(false)
  return (
    <div className="glass grid grid-cols-1 items-stretch gap-5 px-5 py-3.5 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,0.92fr)_minmax(0,1.45fr)]">
      {/* 三价对比 */}
      <div className="flex flex-col justify-center space-y-2">
        <Bar label="维修点报价" fen={p.declared} max={max} color="#9fb6dd" hint="原文未报价" />
        <Bar label="合同价" fen={p.contract} max={max} color="#5eead4" hint="未找到" />
        <Bar label="参考价" fen={p.reference} max={max} color="#9887ef" hint="无需比价" />
      </div>

      {/* 车辆 + 归属 + 穿透 */}
      <div className="flex min-w-0 items-center gap-3.5 border-l border-white/[0.05] pl-5">
        <div className="relative grid h-12 w-12 shrink-0 place-items-center">
          <span className="absolute inset-0 rounded-full opacity-25 blur-md" style={{ background: light }} />
          <span className="relative h-8 w-8 rounded-full" style={{ background: `radial-gradient(circle at 35% 30%, #fff8, ${light} 45%, ${light}55)`, boxShadow: `0 0 22px ${light}` }} />
        </div>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-[18px] font-semibold text-ink-100">{order.vehicle_id ?? '未确认车辆'}</span>
            {over !== null && over > 0 && <span className="chip bg-state-critical/15 font-mono text-state-critical">核减 {fmtFen(over)}</span>}
          </div>
          <div className="mt-0.5 truncate text-[12px] text-ink-300" title={tech ? 'org_name_snapshot' : '报修时所属项目'}>
            {order.org_name_snapshot?.split('/').at(-1) || '—'}
          </div>
          <JumpLinks compact vehicleId={order.vehicle_id} orgId={order.org_id_snapshot} className="mt-2" />
        </div>
      </div>

      {/* 结论 · 预警 · 审批 */}
      <div className="flex min-w-0 flex-col justify-center gap-2.5 border-l border-white/[0.05] pl-5">
        <div className="flex items-center gap-2.5">
          {v.pass ? <PassBadge /> : <span className="text-[15px] font-semibold" style={{ color: vc }}>{v.title}</span>}
          <span className="truncate text-[12px] text-ink-500">{v.desc}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11.5px] text-ink-300">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: order.approval_status === 'pending' ? '#f5b301' : order.approval_status === 'rejected' ? '#f43f5e' : '#22c55e' }} />
            {approvalLabel(order.approval_status)}
            {tech && <span className="font-mono text-ink-700">{order.id}</span>}
          </span>
        </div>
        {alerts.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1.5">
            {alerts.slice(0, 3).map((a, i) => (
              <div key={i} className="flex min-w-0 items-center gap-2">
                <AlertBadge a={a} />
                <span className="truncate text-[12px] text-ink-300" title={a.message}>{a.message}</span>
              </div>
            ))}
            {alerts.length > 3 && <span className="text-[11px] text-ink-500">另有 {alerts.length - 3} 项，点「综合判定」节点查看</span>}
          </div>
        )}
        {preview ? (
          <p className="text-[12px] text-ink-500">未保存的试算结果 · 无法审批</p>
        ) : auto && !showApprove ? (
          <div className="flex items-center gap-3 text-[12px] text-ink-500">
            价格合规、车况正常，系统已按规则放行，无需处理
            <button className="text-ink-300 underline-offset-2 hover:text-glow-cyan hover:underline" onClick={() => setShowApprove(true)}>人工改判</button>
          </div>
        ) : (
          <ApprovePanel compact order={order} onApproved={onApproved} />
        )}
      </div>
    </div>
  )
}
