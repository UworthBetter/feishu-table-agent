import type { RepairOrder } from '../../api/types'
import { STATE_COLOR, bizAlerts, orderVerdict, type BizAlert } from './model'

export const ALERT_COLOR = (level: string) => (level === 'red' ? STATE_COLOR.bad : level === 'yellow' ? STATE_COLOR.warn : STATE_COLOR.ok)

function WarnGlyph({ c, size = 11 }: { c: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <path d="M12 3 2 20h20L12 3z" />
      <path d="M12 10v4M12 17.5v.01" />
    </svg>
  )
}

/** 醒目预警徽章 */
export function AlertBadge({ a, size = 'md' }: { a: BizAlert; size?: 'sm' | 'md' }) {
  const c = ALERT_COLOR(a.level)
  const sm = size === 'sm'
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md font-semibold ${sm ? 'h-[19px] px-1.5 text-[10.5px]' : 'h-6 px-2 text-[12px]'}`}
      style={{ color: c, background: `${c}1f`, boxShadow: `inset 0 0 0 1px ${c}55` }}
      title={a.message}
    >
      <WarnGlyph c={c} size={sm ? 10 : 12} />
      <span className="truncate">{a.label}</span>
    </span>
  )
}

/** 可自动放行徽章 */
export function PassBadge({ text = '可自动放行', size = 'md' }: { text?: string; size?: 'sm' | 'md' }) {
  const c = STATE_COLOR.ok
  const sm = size === 'sm'
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md font-semibold ${sm ? 'h-[19px] px-1.5 text-[10.5px]' : 'h-6 px-2 text-[12px]'}`}
      style={{ color: c, background: `${c}17`, boxShadow: `inset 0 0 0 1px ${c}44` }}
    >
      <svg width={sm ? 10 : 12} height={sm ? 10 : 12} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
      {text}
    </span>
  )
}

/** 预警明细：徽章 + 后端原文说明 */
export function AlertList({ alerts, tech, empty }: { alerts: BizAlert[]; tech?: boolean; empty?: string }) {
  if (!alerts.length) return empty ? <p className="text-[12.5px] text-state-good">{empty}</p> : null
  return (
    <div className="space-y-2">
      {alerts.map((a, i) => {
        const c = ALERT_COLOR(a.level)
        return (
          <div key={i} className="rounded-lg px-3 py-2.5" style={{ background: `${c}0d`, boxShadow: `inset 3px 0 0 ${c}, inset 0 0 0 1px ${c}26` }}>
            <div className="flex items-center gap-2">
              <AlertBadge a={a} />
              <span className="text-[10.5px] font-medium" style={{ color: c }}>{a.level === 'red' ? '严重' : '提醒'}</span>
              {tech && <span className="ml-auto font-mono text-[9.5px] text-ink-700">{a.code}</span>}
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-100">{a.message}</p>
          </div>
        )
      })}
    </div>
  )
}

/** 工单结论摘要：有预警则亮出预警，无预警则清爽显示可放行 */
export function VerdictBanner({ order, tech }: { order: RepairOrder; tech?: boolean }) {
  const v = orderVerdict(order)
  const alerts = bizAlerts(order.lifecycle_warnings ?? [])
  const c = STATE_COLOR[v.tone]
  return (
    <div className="rounded-xl p-3.5" style={{ background: `${c}10`, boxShadow: `inset 0 0 0 1px ${c}38` }}>
      <div className="flex items-center gap-2">
        {v.pass ? <PassBadge /> : <span className="text-[15px] font-semibold" style={{ color: c }}>{v.title}</span>}
        <span className="text-[12px] text-ink-300">{v.desc}</span>
      </div>
      {alerts.length > 0 && (
        <div className="mt-3">
          <AlertList alerts={alerts} tech={tech} />
        </div>
      )}
    </div>
  )
}
