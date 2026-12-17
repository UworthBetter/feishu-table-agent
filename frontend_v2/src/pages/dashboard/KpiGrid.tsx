import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { DashboardKpis } from '../../api/types'
import { CountUp } from '../../components/ui/CountUp'
import { DASH, fenToYuan, fmtFen, fmtInt, pct, splitMoney } from '../../lib/format'

interface TileProps {
  label: string
  en: string
  value: number | null
  decimals?: number
  unit?: string
  accent: string
  footer?: ReactNode
  hint?: ReactNode
  index: number
}

function Tile({ label, en, value, decimals = 0, unit, accent, footer, hint, index }: TileProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.7, delay: 0.05 + index * 0.06, ease: [0.16, 1, 0.3, 1] }}
      className="glass glass-hover group relative overflow-hidden px-5 py-4"
    >
      {/* 角落柔光 */}
      <span
        className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full opacity-25 blur-2xl transition-opacity duration-500 group-hover:opacity-45"
        style={{ background: accent }}
      />
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-ink-300">{label}</span>
        <span className="text-[10px] uppercase tracking-[0.18em] text-ink-700">{en}</span>
      </div>
      <div className="mt-2.5 flex items-baseline gap-1.5">
        {value === null ? (
          <span className="text-[30px] font-semibold leading-none text-ink-500">{DASH}</span>
        ) : (
          <CountUp value={value} decimals={decimals} className="text-[30px] font-semibold leading-none tracking-tight text-ink-100" />
        )}
        {unit && value !== null && <span className="text-xs text-ink-500">{unit}</span>}
      </div>
      <div className="mt-3 min-h-[20px] text-[12px] text-ink-500">{footer}</div>
      {hint && <div className="mt-1 text-[11px] text-ink-700">{hint}</div>}
    </motion.div>
  )
}

/** 双段比例条（用于在用/报废、机动/非机动） */
function SplitBar({ a, b, colorA, colorB }: { a: number; b: number; colorA: string; colorB: string }) {
  const total = a + b
  const pa = total ? (a / total) * 100 : 0
  return (
    <div className="flex h-1.5 w-full gap-[2px] overflow-hidden rounded-full bg-space-700/50">
      <motion.span
        className="h-full rounded-full"
        style={{ background: colorA }}
        initial={{ width: 0 }}
        animate={{ width: `${pa}%` }}
        transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.3 }}
      />
      <motion.span
        className="h-full rounded-full"
        style={{ background: colorB }}
        initial={{ width: 0 }}
        animate={{ width: `${total ? 100 - pa : 0}%` }}
        transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1], delay: 0.3 }}
      />
    </div>
  )
}

function Dot({ color }: { color: string }) {
  return <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: color }} />
}

export function KpiGrid({ k }: { k: DashboardKpis }) {
  const orig = splitMoney(k.total_original_value_yuan)
  const resid = splitMoney(k.total_residual_value_yuan)
  const noRepair = k.lifetime_repair_fen === 0 && k.order_count === 0
  const lifetimeYuan = fenToYuan(k.lifetime_repair_fen) ?? 0
  const life = splitMoney(lifetimeYuan)
  const rangeYuan = fenToYuan(k.range_repair_fen) ?? 0
  const range = splitMoney(rangeYuan)
  const repairHint = noRepair ? '暂无真实维修流水，待核价工厂产生工单后自动累计' : undefined

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Tile
        index={0}
        label="车辆总数"
        en="Fleet"
        value={k.total_vehicles}
        unit="辆"
        accent="#338ced"
        footer={
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span><Dot color="#338ced" />在用 {fmtInt(k.active_vehicles)}</span>
              <span><Dot color="#5b6b8c" />已报废 {fmtInt(k.scrapped_vehicles)}</span>
            </div>
            <SplitBar a={k.active_vehicles} b={k.scrapped_vehicles} colorA="#338ced" colorB="#5b6b8c" />
          </div>
        }
      />
      <Tile
        index={1}
        label="机动车 / 非机动车"
        en="Mix"
        value={k.motor_vehicles}
        unit={`辆 / ${fmtInt(k.nonmotor_vehicles)} 辆`}
        accent="#00a888"
        footer={
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <span><Dot color="#00a888" />机动 {pct(k.motor_vehicles, k.total_vehicles)}</span>
              <span><Dot color="#9887ef" />非机动 {pct(k.nonmotor_vehicles, k.total_vehicles)}</span>
            </div>
            <SplitBar a={k.motor_vehicles} b={k.nonmotor_vehicles} colorA="#00a888" colorB="#9887ef" />
          </div>
        }
      />
      <Tile index={2} label="资产原值" en="Book Value" value={orig.value} decimals={orig.decimals} unit={orig.unit} accent="#9887ef"
        footer={<span>全口径单车原值合计</span>} />
      <Tile index={3} label="账面残值" en="Residual" value={resid.value} decimals={resid.decimals} unit={resid.unit} accent="#5eead4"
        footer={<span>残值率 <b className="font-semibold text-ink-300">{pct(k.total_residual_value_yuan, k.total_original_value_yuan)}</b></span>} />

      <Tile index={4} label="累计维修金额" en="Lifetime" value={life.value} decimals={life.decimals} unit={life.unit} accent="#338ced"
        footer={<span>本年度 <b className="font-semibold text-ink-300">{fmtFen(k.annual_repair_fen, { compact: true })}</b></span>}
        hint={repairHint} />
      <Tile index={5} label="区间维修金额" en="Range" value={range.value} decimals={range.decimals} unit={range.unit} accent="#00a888"
        footer={<span>区间工单 <b className="font-semibold text-ink-300">{fmtInt(k.order_count)}</b> 张 · 待审批 <b className={`font-semibold ${k.pending_approvals ? 'text-state-warn' : 'text-ink-300'}`}>{fmtInt(k.pending_approvals)}</b></span>} />
      <Tile index={6} label="月均维修" en="Monthly Avg" value={fenToYuan(k.month_avg_repair_fen)} decimals={2} unit="元" accent="#d28e05"
        footer={<span>年均 <b className="font-semibold text-ink-300">{fmtFen(k.year_avg_repair_fen, { compact: true })}</b> · 单次最高 <b className="font-semibold text-ink-300">{fmtFen(k.max_single_order_fen, { compact: true })}</b></span>}
        hint={k.month_avg_repair_fen === null ? '无维修流水，均值暂不可计算' : undefined} />
      <Tile index={7} label="到期提醒" en="Alerts" value={k.reminders_total} unit="条" accent="#fb7a3c"
        footer={<span>年检 · 保险 · 计划报废三类合计</span>} />
    </div>
  )
}
