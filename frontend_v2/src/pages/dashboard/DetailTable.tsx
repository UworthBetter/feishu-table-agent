import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { Detail16ColRow } from '../../api/types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { IconChevron, IconSearch, IconSort } from '../../components/ui/Icons'
import { DASH, fmtDate, fmtFen, fmtInt } from '../../lib/format'
import { Segmented } from './Charts'

type Kind = 'text' | 'date' | 'money' | 'bool'
type ColKey = keyof Pick<
  Detail16ColRow,
  | 'code' | 'name' | 'model' | 'purchased' | 'inspection' | 'planned_retirement' | 'retired' | 'insurance_start'
  | 'premium_fen' | 'claimed' | 'claim_paid_fen' | 'lifetime_fen' | 'annual_fen' | 'year_avg_fen' | 'month_avg_fen' | 'max_order_fen'
>

/** 客户标准 16 列（A–P），表头与导出 Excel `STANDARD_16COL_HEADERS` 一致 */
const COLUMNS: { key: ColKey; letter: string; title: string; kind: Kind; width: number }[] = [
  { key: 'code', letter: 'A', title: '车辆编码', kind: 'text', width: 150 },
  { key: 'name', letter: 'B', title: '车辆名称', kind: 'text', width: 150 },
  { key: 'model', letter: 'C', title: '车辆型号', kind: 'text', width: 120 },
  { key: 'purchased', letter: 'D', title: '购买日期', kind: 'date', width: 104 },
  { key: 'inspection', letter: 'E', title: '年检日期', kind: 'date', width: 104 },
  { key: 'planned_retirement', letter: 'F', title: '计划报废日期', kind: 'date', width: 116 },
  { key: 'retired', letter: 'G', title: '实际报废日期', kind: 'date', width: 116 },
  { key: 'insurance_start', letter: 'H', title: '保险起始日期', kind: 'date', width: 116 },
  { key: 'premium_fen', letter: 'I', title: '保费金额', kind: 'money', width: 108 },
  { key: 'claimed', letter: 'J', title: '本年是否理赔', kind: 'bool', width: 104 },
  { key: 'claim_paid_fen', letter: 'K', title: '年度理赔金额', kind: 'money', width: 116 },
  { key: 'lifetime_fen', letter: 'L', title: '累计维修金额', kind: 'money', width: 116 },
  { key: 'annual_fen', letter: 'M', title: '本年度维修金额', kind: 'money', width: 124 },
  { key: 'year_avg_fen', letter: 'N', title: '年均维修金额', kind: 'money', width: 116 },
  { key: 'month_avg_fen', letter: 'O', title: '月均维修金额', kind: 'money', width: 116 },
  { key: 'max_order_fen', letter: 'P', title: '单次维修最高金额', kind: 'money', width: 136 },
]

type StatusFilter = 'all' | 'active' | 'scrapped' | 'alert'
type SortState = { key: ColKey; dir: 'asc' | 'desc' } | null

const PAGE_SIZES = [20, 50, 100]

function compare(a: unknown, b: unknown): number {
  // null 永远排在最后，不参与大小比较
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1
  if (b === null || b === undefined) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b)
  return String(a).localeCompare(String(b), 'zh-CN', { numeric: true })
}

function renderCell(row: Detail16ColRow, key: ColKey, kind: Kind): ReactNode {
  const v = row[key]
  if (v === null || v === undefined || v === '') return <span className="text-ink-700">{DASH}</span>
  switch (kind) {
    case 'date':
      return <span className="font-mono text-[12px]">{fmtDate(v as string)}</span>
    case 'money':
      return <span className="tabular-nums">{fmtFen(v as number)}</span>
    case 'bool':
      return v ? (
        <span className="chip bg-state-warn/12 text-[#ffd76a] ring-1 ring-state-warn/25">已理赔</span>
      ) : (
        <span className="chip bg-white/[0.04] text-ink-500">未理赔</span>
      )
    default:
      return String(v)
  }
}

interface Props {
  rows: Detail16ColRow[]
  highlight: string
  onOpen: (vehicleId: string) => void
  delay?: number
}

export function DetailTable({ rows, highlight, onOpen, delay }: Props) {
  const [sort, setSort] = useState<SortState>(null)
  const [status, setStatus] = useState<StatusFilter>('all')
  const [depr, setDepr] = useState('')
  const [kw, setKw] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(20)

  const deprOptions = useMemo(() => [...new Set(rows.map((r) => r.depreciation_status))].sort(), [rows])

  const counts = useMemo(
    () => ({
      all: rows.length,
      active: rows.filter((r) => r.status === 'active').length,
      scrapped: rows.filter((r) => r.status === 'scrapped').length,
      alert: rows.filter((r) => r.reminders_count > 0).length,
    }),
    [rows],
  )

  const filtered = useMemo(() => {
    const k = kw.trim().toLowerCase()
    let out = rows.filter((r) => {
      if (status === 'active' && r.status !== 'active') return false
      if (status === 'scrapped' && r.status !== 'scrapped') return false
      if (status === 'alert' && r.reminders_count === 0) return false
      if (depr && r.depreciation_status !== depr) return false
      if (k) {
        const hay = `${r.code} ${r.name ?? ''} ${r.model ?? ''} ${r.dept} ${r.project_name}`.toLowerCase()
        if (!hay.includes(k)) return false
      }
      return true
    })
    if (sort) {
      const { key, dir } = sort
      out = [...out].sort((a, b) => {
        const av = a[key]
        const bv = b[key]
        // null 始终置底，与方向无关
        if (av === null || av === undefined || bv === null || bv === undefined) return compare(av, bv)
        return dir === 'asc' ? compare(av, bv) : compare(bv, av)
      })
    }
    return out
  }, [rows, status, depr, kw, sort])

  useEffect(() => setPage(0), [status, depr, kw, sort, rows, pageSize])

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const pageRows = filtered.slice(page * pageSize, page * pageSize + pageSize)
  const hl = highlight.trim().toLowerCase()

  const toggleSort = (key: ColKey) =>
    setSort((s) => (!s || s.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null))

  return (
    <GlassCard
      delay={delay}
      title="车辆标准 16 列明细"
      subtitle={`共 ${fmtInt(rows.length)} 辆 · 当前显示 ${fmtInt(filtered.length)} 辆 · 点击任意行进入单车全生命周期`}
      extra={
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            id="tbl-status"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: `全部 ${counts.all}` },
              { value: 'active', label: `在用 ${counts.active}` },
              { value: 'scrapped', label: `报废 ${counts.scrapped}` },
              { value: 'alert', label: `有提醒 ${counts.alert}` },
            ]}
          />
          <select className="field h-[30px] cursor-pointer rounded-lg text-[12px]" value={depr} onChange={(e) => setDepr(e.target.value)}>
            <option value="">全部折旧状态</option>
            {deprOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <div className="relative">
            <IconSearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-500" />
            <input
              className="field h-[30px] w-[180px] rounded-lg pl-8 text-[12px]"
              placeholder="表内筛选：编码/名称/项目"
              value={kw}
              onChange={(e) => setKw(e.target.value)}
            />
          </div>
        </div>
      }
      bodyClassName="flex flex-col"
    >
      {filtered.length === 0 ? (
        <div className="h-[280px]">
          <EmptyState title="没有匹配的车辆" description="调整表内筛选条件或顶栏筛选后重试" />
        </div>
      ) : (
        <div className="mx-3 max-h-[640px] overflow-auto rounded-xl border border-white/[0.04]">
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10">
              <tr>
                {COLUMNS.map((c, ci) => {
                  const active = sort?.key === c.key
                  return (
                    <th
                      key={c.key}
                      style={{ minWidth: c.width }}
                      className={`border-b border-white/[0.06] bg-space-800/95 px-3 py-2.5 text-left font-normal backdrop-blur ${
                        ci === 0 ? 'sticky left-0 z-20' : ''
                      } ${c.kind === 'money' ? 'text-right' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${active ? 'text-glow-cyan' : 'text-ink-300 hover:text-ink-100'}`}
                      >
                        <span className="font-mono text-[10px] text-ink-700">{c.letter}</span>
                        {c.title}
                        <IconSort dir={active ? sort!.dir : null} />
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, ri) => {
                const isHl = !!hl && (r.code.toLowerCase().includes(hl) || (r.name ?? '').toLowerCase().includes(hl))
                const scrapped = r.status === 'scrapped'
                return (
                  <motion.tr
                    key={r.code}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, delay: Math.min(ri, 20) * 0.015 }}
                    onClick={() => onOpen(r.code)}
                    className={`group cursor-pointer transition-colors ${
                      isHl ? 'bg-glow-cyan/[0.07]' : ri % 2 ? 'bg-white/[0.012]' : ''
                    } hover:bg-glow-azure/[0.1]`}
                  >
                    {COLUMNS.map((c, ci) => (
                      <td
                        key={c.key}
                        className={`whitespace-nowrap border-b border-white/[0.03] px-3 py-2.5 ${
                          c.kind === 'money' ? 'text-right' : ''
                        } ${scrapped ? 'text-ink-500' : 'text-ink-300'} ${
                          ci === 0 ? 'sticky left-0 z-[1] bg-space-850/95 backdrop-blur group-hover:bg-space-700/95' : ''
                        }`}
                      >
                        {ci === 0 ? (
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-6 w-[3px] shrink-0 rounded-full transition-all group-hover:h-8 ${
                                r.reminders_count > 0 ? 'bg-state-serious shadow-[0_0_8px_rgba(251,122,60,0.7)]' : scrapped ? 'bg-ink-700' : 'bg-glow-azure/50'
                              }`}
                              title={r.reminders_count > 0 ? `${r.reminders_count} 条到期提醒` : undefined}
                            />
                            <div className="leading-tight">
                              <div className={`font-mono font-medium ${isHl ? 'text-glow-cyan' : 'text-ink-100'} group-hover:text-glow-cyan`}>
                                {r.code}
                                {scrapped && <span className="chip ml-1.5 h-[16px] bg-white/[0.05] px-1.5 text-[10px] text-ink-500">已报废</span>}
                              </div>
                              <div className="max-w-[130px] truncate text-[10px] text-ink-700">{r.project_name}</div>
                            </div>
                          </div>
                        ) : (
                          renderCell(r, c.key, c.kind)
                        )}
                      </td>
                    ))}
                  </motion.tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtered.length > 0 && (
        <footer className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[12px] text-ink-500">
          <div className="flex items-center gap-3">
            <span>
              第 {page * pageSize + 1}–{Math.min(filtered.length, (page + 1) * pageSize)} 条 / 共 {fmtInt(filtered.length)} 条
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-[3px] rounded-full bg-state-serious" /> 有到期提醒
            </span>
            {hl && (
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-glow-cyan/30" /> 匹配顶栏搜索
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select className="field h-[30px] cursor-pointer rounded-lg text-[12px]" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s} 条/页
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost h-[30px] w-[30px] rounded-lg px-0" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="上一页">
              <IconChevron size={13} className="rotate-180" />
            </button>
            <span className="min-w-[64px] text-center font-mono text-ink-300">
              {page + 1} / {pageCount}
            </span>
            <button type="button" className="btn btn-ghost h-[30px] w-[30px] rounded-lg px-0" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)} aria-label="下一页">
              <IconChevron size={13} />
            </button>
          </div>
        </footer>
      )}
    </GlassCard>
  )
}
