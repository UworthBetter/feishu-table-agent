import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import type {
  DepreciationBucket,
  DeptDistributionItem,
  LifecycleDistribution,
  MonthlyTrendItem,
  ProjectDistributionItem,
} from '../../api/types'
import { EChart } from '../../components/ui/EChart'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { CountUp } from '../../components/ui/CountUp'
import { INK, NEUTRAL, SERIES, axisLabel, baseOption, tipRow, tipTitle, tooltipBase } from '../../lib/chartTheme'
import { fmtFen, fmtInt, fmtYuan, pct } from '../../lib/format'

/* ------------------------------------------------------------------ */
/* 通用分段切换                                                         */
/* ------------------------------------------------------------------ */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  id,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  id: string
}) {
  return (
    <div className="flex rounded-[10px] border border-white/[0.05] bg-space-850/70 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`relative rounded-lg px-2.5 py-1 text-[12px] transition-colors ${value === o.value ? 'text-ink-100' : 'text-ink-500 hover:text-ink-300'}`}
        >
          {value === o.value && (
            <motion.span
              layoutId={`seg-${id}`}
              className="absolute inset-0 rounded-lg bg-glow-azure/20 ring-1 ring-glow-cyan/20"
              transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            />
          )}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 1. 部门 / 项目分布                                                   */
/* ------------------------------------------------------------------ */

type DistDim = 'dept' | 'project'
type DistMetric = 'vehicles' | 'repair'

interface DistRow {
  key: string
  name: string
  sub: string
  vehicle_count: number
  active_count: number
  repair_fen: number
  order_count: number
  /** 可点击下钻的筛选值（未挂接组织为 null） */
  filterValue: string | null
}

interface DistributionProps {
  dept: DeptDistributionItem[]
  project: ProjectDistributionItem[]
  knownDepts: Set<string>
  knownProjects: Set<string>
  onPickDept: (dept: string) => void
  onPickProject: (orgId: string) => void
  delay?: number
}

export function DistributionCard({ dept, project, knownDepts, knownProjects, onPickDept, onPickProject, delay }: DistributionProps) {
  const [dim, setDim] = useState<DistDim>('dept')
  const [metric, setMetric] = useState<DistMetric>('vehicles')

  const rows: DistRow[] = useMemo(() => {
    const base: DistRow[] =
      dim === 'dept'
        ? dept.map((d) => ({
            key: d.dept,
            name: d.dept,
            sub: `原值 ${fmtYuan(d.total_original_value_yuan, { compact: true })}`,
            vehicle_count: d.vehicle_count,
            active_count: d.active_count,
            repair_fen: d.repair_fen,
            order_count: d.order_count,
            filterValue: knownDepts.has(d.dept) ? d.dept : null,
          }))
        : project.map((p) => ({
            key: p.org_id,
            name: p.project_name,
            sub: p.dept,
            vehicle_count: p.vehicle_count,
            active_count: p.active_count,
            repair_fen: p.repair_fen,
            order_count: p.order_count,
            filterValue: knownProjects.has(p.org_id) ? p.org_id : null,
          }))
    const sorted = [...base].sort((a, b) =>
      metric === 'vehicles' ? b.vehicle_count - a.vehicle_count : b.repair_fen - a.repair_fen,
    )
    return sorted.reverse() // 横向条形：最大值在顶部
  }, [dim, metric, dept, project, knownDepts, knownProjects])

  const repairEmpty = metric === 'repair' && rows.every((r) => r.repair_fen === 0 && r.order_count === 0)
  const visible = 10
  const needZoom = rows.length > visible

  const option = useMemo(() => {
    const names = rows.map((r) => r.name)
    const series =
      metric === 'vehicles'
        ? [
            {
              name: '在用',
              type: 'bar',
              stack: 'v',
              barWidth: 12,
              data: rows.map((r) => r.active_count),
              itemStyle: { color: { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: 'rgba(51,140,237,0.55)' }, { offset: 1, color: SERIES.azure }] }, borderRadius: [0, 0, 0, 0] },
              emphasis: { itemStyle: { shadowBlur: 16, shadowColor: 'rgba(51,140,237,0.8)' } },
              animationDelay: (i: number) => i * 40,
            },
            {
              name: '已报废',
              type: 'bar',
              stack: 'v',
              barWidth: 12,
              data: rows.map((r) => r.vehicle_count - r.active_count),
              itemStyle: { color: NEUTRAL, borderRadius: [0, 4, 4, 0], borderColor: '#0c1a33', borderWidth: 1 },
              label: {
                show: true,
                position: 'right',
                color: INK.secondary,
                fontSize: 11,
                formatter: (p: { dataIndex: number }) => fmtInt(rows[p.dataIndex].vehicle_count),
              },
              animationDelay: (i: number) => i * 40 + 120,
            },
          ]
        : [
            {
              name: '维修金额',
              type: 'bar',
              barWidth: 12,
              data: rows.map((r) => r.repair_fen / 100),
              itemStyle: { color: SERIES.aqua, borderRadius: [0, 4, 4, 0] },
              label: { show: true, position: 'right', color: INK.secondary, fontSize: 11, formatter: (p: { value: number }) => fmtYuan(p.value, { compact: true }) },
              animationDelay: (i: number) => i * 40,
            },
          ]

    return {
      ...baseOption,
      grid: { left: 8, right: needZoom ? 52 : 40, top: 28, bottom: 6, containLabel: true },
      legend:
        metric === 'vehicles'
          ? { top: 0, right: 0, itemWidth: 10, itemHeight: 10, itemGap: 14, icon: 'roundRect', textStyle: { color: INK.secondary, fontSize: 11 } }
          : undefined,
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(94,234,212,0.06)' } },
        formatter: (ps: { dataIndex: number }[]) => {
          const r = rows[ps[0].dataIndex]
          return (
            tipTitle(r.name) +
            `<div style="color:${INK.muted};font-size:11px;margin-bottom:6px">${r.sub}</div>` +
            tipRow(SERIES.azure, '在用车辆', `${fmtInt(r.active_count)} 辆`) +
            tipRow(NEUTRAL, '已报废', `${fmtInt(r.vehicle_count - r.active_count)} 辆`) +
            tipRow(SERIES.aqua, '维修金额', r.order_count ? fmtFen(r.repair_fen) : '暂无流水') +
            tipRow(SERIES.violet, '工单数', `${fmtInt(r.order_count)} 张`) +
            (r.filterValue ? `<div style="margin-top:8px;color:#5eead4;font-size:11px">点击下钻筛选 →</div>` : '')
          )
        },
      },
      xAxis: { type: 'value', splitLine: { lineStyle: { color: INK.grid } }, axisLabel: { ...axisLabel, show: false } },
      yAxis: {
        type: 'category',
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { ...axisLabel, color: INK.secondary, width: 96, overflow: 'truncate' },
      },
      dataZoom: needZoom
        ? [
            { type: 'inside', yAxisIndex: 0, startValue: rows.length - visible, endValue: rows.length - 1, zoomOnMouseWheel: false, moveOnMouseWheel: true },
            {
              type: 'slider', yAxisIndex: 0, right: 6, width: 6, startValue: rows.length - visible, endValue: rows.length - 1,
              showDetail: false, brushSelect: false, borderColor: 'transparent', backgroundColor: 'rgba(120,170,255,0.06)',
              fillerColor: 'rgba(94,234,212,0.25)', handleSize: 0, moveHandleSize: 0, dataBackground: { lineStyle: { opacity: 0 }, areaStyle: { opacity: 0 } },
            },
          ]
        : [],
      series,
    }
  }, [rows, metric, needZoom])

  return (
    <GlassCard
      delay={delay}
      title={dim === 'dept' ? '部门分布' : '项目分布'}
      subtitle={`${rows.length} 个${dim === 'dept' ? '部门' : '项目'} · 点击条形可下钻筛选${needZoom ? ' · 滚轮浏览' : ''}`}
      extra={
        <>
          <Segmented id="dist-dim" value={dim} onChange={setDim} options={[{ value: 'dept', label: '部门' }, { value: 'project', label: '项目' }]} />
          <Segmented id="dist-metric" value={metric} onChange={setMetric} options={[{ value: 'vehicles', label: '车辆' }, { value: 'repair', label: '维修' }]} />
        </>
      }
      bodyClassName="px-3 pb-3 h-[330px]"
    >
      {rows.length === 0 ? (
        <EmptyState title="当前筛选下无车辆" description="调整部门 / 项目 / 关键词后重试" />
      ) : repairEmpty ? (
        <EmptyState
          title="暂无真实维修流水"
          description="当前范围内 repair_orders 为 0 条；核价工厂产生工单后，将按报修当下的项目快照自动归集金额。"
        />
      ) : (
        <EChart
          option={option}
          onClick={(p) => {
            const r = rows.find((x) => x.name === p.name)
            if (!r?.filterValue) return
            if (dim === 'dept') onPickDept(r.filterValue)
            else onPickProject(r.filterValue)
          }}
        />
      )}
    </GlassCard>
  )
}

/* ------------------------------------------------------------------ */
/* 2. 月度维修趋势                                                       */
/* ------------------------------------------------------------------ */

export function TrendCard({ data, delay }: { data: MonthlyTrendItem[]; delay?: number }) {
  const option = useMemo(() => {
    const months = data.map((d) => d.month)
    return {
      ...baseOption,
      grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
      legend: { top: 0, right: 0, itemWidth: 12, itemHeight: 8, itemGap: 14, textStyle: { color: INK.secondary, fontSize: 11 } },
      tooltip: {
        ...tooltipBase,
        trigger: 'axis',
        axisPointer: { type: 'line', lineStyle: { color: 'rgba(94,234,212,0.45)', width: 1, type: 'dashed' } },
        formatter: (ps: { dataIndex: number }[]) => {
          const d = data[ps[0].dataIndex]
          return (
            tipTitle(d.month) +
            tipRow(SERIES.azure, '维修金额', fmtFen(d.total_fen)) +
            tipRow(SERIES.aqua, '合同价合计', fmtFen(d.catalog_fen)) +
            tipRow(SERIES.magenta, '超价金额', fmtFen(d.overprice_fen)) +
            tipRow(SERIES.violet, '工单数', `${fmtInt(d.order_count)} 张`)
          )
        },
      },
      xAxis: {
        type: 'category',
        data: months,
        boundaryGap: true,
        axisLine: { lineStyle: { color: INK.axis } },
        axisTick: { show: false },
        axisLabel,
      },
      yAxis: {
        type: 'value',
        name: '元',
        nameTextStyle: { color: INK.muted, fontSize: 10, align: 'right' },
        splitLine: { lineStyle: { color: INK.grid } },
        axisLabel: { ...axisLabel, formatter: (v: number) => (v >= 10000 ? `${v / 10000}万` : `${v}`) },
      },
      series: [
        {
          name: '维修金额',
          type: 'bar',
          barMaxWidth: 18,
          data: data.map((d) => d.total_fen / 100),
          itemStyle: {
            borderRadius: [4, 4, 0, 0],
            color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: SERIES.azure }, { offset: 1, color: 'rgba(51,140,237,0.15)' }] },
          },
          animationDelay: (i: number) => i * 60,
        },
        {
          name: '合同价合计',
          type: 'line',
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 8,
          showSymbol: data.length <= 18,
          data: data.map((d) => d.catalog_fen / 100),
          lineStyle: { width: 2, color: SERIES.aqua, shadowBlur: 12, shadowColor: 'rgba(0,168,136,0.6)' },
          itemStyle: { color: SERIES.aqua, borderColor: '#0c1a33', borderWidth: 2 },
          areaStyle: {
            color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(0,168,136,0.25)' }, { offset: 1, color: 'rgba(0,168,136,0)' }] },
          },
          animationDuration: 1800,
        },
      ],
    }
  }, [data])

  const totalOrders = data.reduce((s, d) => s + d.order_count, 0)

  return (
    <GlassCard
      delay={delay}
      title="月度维修趋势"
      subtitle={data.length ? `${data[0].month} ~ ${data[data.length - 1].month} · ${fmtInt(totalOrders)} 张工单` : '按报修创建月份汇总（已排除驳回单）'}
      bodyClassName="px-3 pb-3 h-[330px]"
    >
      {data.length === 0 ? (
        <EmptyState
          title="暂无真实维修流水"
          description="所选时间范围内尚无核价工单。报修原文经「智能体分析留痕」入库后，此处将按月自动生成金额与合同价趋势。"
        />
      ) : (
        <EChart option={option} />
      )}
    </GlassCard>
  )
}

/* ------------------------------------------------------------------ */
/* 3. 折旧 & 生命周期分布                                               */
/* ------------------------------------------------------------------ */

const DEPR_ORDER: { key: DepreciationBucket; color: string }[] = [
  { key: '折旧中', color: SERIES.azure },
  { key: '账外无折旧', color: SERIES.aqua },
  { key: '折旧临期', color: SERIES.amber },
  { key: '已满折旧', color: SERIES.violet },
  { key: '未知', color: NEUTRAL },
]
const EXTRA_COLORS = [SERIES.magenta]

export function DepreciationCard({
  depreciation,
  lifecycle,
  delay,
}: {
  depreciation: Record<string, number>
  lifecycle: LifecycleDistribution
  delay?: number
}) {
  const items = useMemo(() => {
    const known = DEPR_ORDER.filter((d) => depreciation[d.key] !== undefined).map((d) => ({ name: d.key, value: depreciation[d.key], color: d.color }))
    // 后端新增未知分桶时也能如实展示
    const extra = Object.keys(depreciation)
      .filter((k) => !DEPR_ORDER.some((d) => d.key === k))
      .map((k, i) => ({ name: k, value: depreciation[k], color: EXTRA_COLORS[i] ?? NEUTRAL }))
    return [...known, ...extra]
  }, [depreciation])
  const total = items.reduce((s, i) => s + i.value, 0)

  const option = useMemo(
    () => ({
      ...baseOption,
      tooltip: {
        ...tooltipBase,
        trigger: 'item',
        formatter: (p: { name: string; value: number; color: string }) =>
          tipTitle('折旧状态') + tipRow(p.color, p.name, `${fmtInt(p.value)} 辆 · ${pct(p.value, total)}`),
      },
      series: [
        {
          type: 'pie',
          radius: ['62%', '84%'],
          center: ['50%', '50%'],
          padAngle: 2,
          itemStyle: { borderRadius: 4, borderColor: '#0c1a33', borderWidth: 2 },
          label: { show: false },
          emphasis: { scale: true, scaleSize: 6, itemStyle: { shadowBlur: 20, shadowColor: 'rgba(94,234,212,0.35)' } },
          data: items.map((i) => ({ name: i.name, value: i.value, itemStyle: { color: i.color } })),
          animationType: 'expansion',
          animationDuration: 1600,
        },
      ],
    }),
    [items, total],
  )

  const lifeRows: { label: string; value: number; tone: string }[] = [
    { label: '在用', value: lifecycle.active, tone: 'text-glow-azure' },
    { label: '已报废', value: lifecycle.scrapped, tone: 'text-ink-300' },
    { label: '年检临期', value: lifecycle.inspection_due, tone: 'text-state-warn' },
    { label: '保险临期', value: lifecycle.insurance_due, tone: 'text-state-warn' },
    { label: '报废临期', value: lifecycle.planned_scrap_due, tone: 'text-state-serious' },
  ]

  return (
    <GlassCard delay={delay} title="折旧生命周期分布" subtitle="按折旧规则阈值实时分桶" bodyClassName="px-4 pb-4 h-[330px] flex flex-col">
      {total === 0 ? (
        <EmptyState title="当前筛选下无车辆" />
      ) : (
        <>
          <div className="flex min-h-0 flex-1 items-center gap-2">
            <div className="relative h-full min-h-[170px] w-[52%]">
              <EChart option={option} />
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <CountUp value={total} className="text-2xl font-semibold text-ink-100" />
                <span className="text-[10px] tracking-widest text-ink-500">辆</span>
              </div>
            </div>
            <ul className="flex-1 space-y-1.5">
              {items.map((i) => (
                <li key={i.name} className="flex items-center gap-2 text-[12px]">
                  <span className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: i.color, boxShadow: `0 0 8px ${i.color}` }} />
                  <span className="text-ink-300">{i.name}</span>
                  <span className="ml-auto font-medium tabular-nums text-ink-100">{fmtInt(i.value)}</span>
                  <span className="w-11 text-right tabular-nums text-ink-500">{pct(i.value, total)}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-2 grid grid-cols-5 gap-1.5 border-t border-white/[0.05] pt-3">
            {lifeRows.map((r) => (
              <div key={r.label} className="rounded-lg bg-space-850/50 px-1 py-2 text-center">
                <CountUp value={r.value} className={`block text-[15px] font-semibold ${r.tone}`} />
                <span className="text-[10px] text-ink-500">{r.label}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </GlassCard>
  )
}
