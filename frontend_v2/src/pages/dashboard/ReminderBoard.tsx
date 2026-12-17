import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { DashboardReminders, ReminderItem, ReminderKind } from '../../api/types'
import { CountUp } from '../../components/ui/CountUp'
import { EmptyState } from '../../components/ui/EmptyState'
import { IconChevron, IconClipboard, IconRecycle, IconShield } from '../../components/ui/Icons'
import { cardVariants } from '../../components/ui/GlassCard'
import { fmtDaysLeft } from '../../lib/format'

interface KindMeta {
  kind: ReminderKind
  title: string
  ruleKey: string
  icon: ReactNode
  accent: string
}

const KINDS: KindMeta[] = [
  { kind: 'inspection', title: '年检到期', ruleKey: 'inspection_remind_days', icon: <IconClipboard size={16} />, accent: '#338ced' },
  { kind: 'insurance', title: '保险到期', ruleKey: 'insurance_remind_days', icon: <IconShield size={16} />, accent: '#00a888' },
  { kind: 'planned_scrap', title: '计划报废', ruleKey: 'scrap_remind_days', icon: <IconRecycle size={16} />, accent: '#9887ef' },
]

/** 状态色 + 文字标签（不以颜色单独承载语义） */
function LevelBadge({ r }: { r: ReminderItem }) {
  const overdue = r.days_left < 0
  const cls =
    r.level === 'red'
      ? 'bg-state-critical/12 text-[#ff8aa0] ring-state-critical/30'
      : overdue
        ? 'bg-state-serious/12 text-[#ffb08a] ring-state-serious/30'
        : 'bg-state-warn/12 text-[#ffd76a] ring-state-warn/30'
  return (
    <span className={`chip ring-1 ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {fmtDaysLeft(r.days_left)}
    </span>
  )
}

type SortMode = 'urgent' | 'recent'

function ReminderColumn({
  meta,
  items,
  threshold,
  onOpen,
  index,
}: {
  meta: KindMeta
  items: ReminderItem[]
  threshold: number | null
  onOpen: (vehicleId: string) => void
  index: number
}) {
  const [sort, setSort] = useState<SortMode>('urgent')
  const overdue = items.filter((i) => i.days_left < 0).length
  const upcoming = items.length - overdue
  const sorted = useMemo(
    () => [...items].sort((a, b) => (sort === 'urgent' ? a.days_left - b.days_left : b.days_left - a.days_left)),
    [items, sort],
  )

  return (
    <motion.section
      variants={cardVariants}
      initial="hidden"
      animate="show"
      custom={0.1 + index * 0.08}
      className="glass glass-hover flex h-[400px] flex-col overflow-hidden"
    >
      <header className="flex items-center gap-3 px-5 pb-3 pt-4">
        <div className="grid h-9 w-9 place-items-center rounded-xl ring-1" style={{ color: meta.accent, background: `${meta.accent}1a`, borderColor: meta.accent, boxShadow: `0 0 18px -6px ${meta.accent}` }}>
          {meta.icon}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold text-ink-100">{meta.title}</h3>
          <p className="text-[11px] text-ink-500">{threshold !== null ? `提前 ${threshold} 天提醒（规则阈值）` : '按规则阈值提醒'}</p>
        </div>
        <div className="text-right">
          <CountUp value={items.length} className="text-[26px] font-semibold leading-none text-ink-100" />
          <div className="mt-1 text-[10px] text-ink-500">
            逾期 <span className="text-[#ffb08a]">{overdue}</span> · 临期 <span className="text-[#ffd76a]">{upcoming}</span>
          </div>
        </div>
      </header>
      {items.length > 0 && (
        <div className="flex items-center justify-between border-y border-white/[0.04] bg-space-850/30 px-5 py-1.5 text-[11px] text-ink-500">
          <span>车辆 / 所属项目</span>
          <button type="button" className="hover:text-ink-300" onClick={() => setSort((s) => (s === 'urgent' ? 'recent' : 'urgent'))}>
            {sort === 'urgent' ? '最紧急优先 ↓' : '最宽裕优先 ↑'}
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1.5">
        {items.length === 0 ? (
          <EmptyState
            compact
            title={`暂无${meta.title}提醒`}
            description={threshold !== null ? `当前范围内没有 ${threshold} 天内到期或已逾期的车辆` : undefined}
            icon={<span style={{ color: meta.accent }}>{meta.icon}</span>}
          />
        ) : (
          <ul>
            <AnimatePresence initial={false}>
              {sorted.map((r, i) => (
                <motion.li
                  key={`${r.vehicle_id}-${r.code}`}
                  layout
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0, transition: { delay: Math.min(i, 12) * 0.03 } }}
                  exit={{ opacity: 0 }}
                >
                  <button
                    type="button"
                    onClick={() => onOpen(r.vehicle_id)}
                    title={r.message}
                    className="group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-glow-azure/[0.08]"
                  >
                    <span className="h-7 w-[2px] shrink-0 rounded-full transition-all group-hover:h-8" style={{ background: meta.accent, opacity: 0.6 }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13px] font-medium text-ink-100 group-hover:text-glow-cyan">{r.vehicle_id}</span>
                        <span className="truncate text-[11px] text-ink-500">{r.vehicle_type ?? ''}</span>
                      </div>
                      <div className="truncate text-[11px] text-ink-700">
                        {r.dept} / {r.project_name} · 到期 {r.due_date}
                      </div>
                    </div>
                    <LevelBadge r={r} />
                    <IconChevron size={13} className="shrink-0 text-ink-700 transition-transform group-hover:translate-x-0.5 group-hover:text-glow-cyan" />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </motion.section>
  )
}

export function ReminderBoard({
  reminders,
  rulesMap,
  onOpen,
}: {
  reminders: DashboardReminders
  rulesMap: Record<string, unknown> | null
  onOpen: (vehicleId: string) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {KINDS.map((meta, i) => {
        const items = reminders[meta.kind]
        // 阈值优先取 /rules 真实规则，其次取提醒条目自带 threshold_days
        const fromRule = rulesMap?.[meta.ruleKey]
        const threshold = typeof fromRule === 'number' ? fromRule : (items[0]?.threshold_days ?? null)
        return <ReminderColumn key={meta.kind} meta={meta} items={items} threshold={threshold} onOpen={onOpen} index={i} />
      })}
    </div>
  )
}
