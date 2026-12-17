import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { OrgOption } from '../../api/types'
import { IconChevron, IconClose, IconDownload, IconRefresh, IconSearch, IconUpload } from '../../components/ui/Icons'
import type { ExcelFormat } from '../../api/types'

export interface DashboardFilters {
  dept: string
  project: string
  start_date: string
  end_date: string
  q: string
}

export const EMPTY_FILTERS: DashboardFilters = { dept: '', project: '', start_date: '', end_date: '', q: '' }

interface Props {
  filters: DashboardFilters
  onChange: (patch: Partial<DashboardFilters>) => void
  onReset: () => void
  departments: string[]
  projects: OrgOption[]
  asOf: string | null
  refreshing: boolean
  onReload: () => void
  onExport: (format: ExcelFormat) => void
  exporting: boolean
  onImportClick: () => void
}

function Label({ children }: { children: string }) {
  return <span className="mb-1 block text-[11px] tracking-wider text-ink-500">{children}</span>
}

export function FilterBar(props: Props) {
  const { filters, onChange, onReset, departments, projects, asOf, refreshing, onReload, onExport, exporting, onImportClick } = props
  const [exportOpen, setExportOpen] = useState(false)
  const exportRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!exportOpen) return
    const close = (e: MouseEvent) => {
      if (!exportRef.current?.contains(e.target as Node)) setExportOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [exportOpen])

  // 项目选项随部门联动
  const projectOptions = useMemo(
    () => (filters.dept ? projects.filter((p) => p.dept === filters.dept) : projects),
    [projects, filters.dept],
  )

  const activeCount = (Object.keys(filters) as (keyof DashboardFilters)[]).filter((k) => filters[k]).length

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className="glass relative z-20 mb-5 flex flex-wrap items-end gap-3 px-5 py-4"
    >
      <label className="w-[150px]">
        <Label>部门</Label>
        <select
          className="field w-full cursor-pointer"
          value={filters.dept}
          onChange={(e) => onChange({ dept: e.target.value, project: '' })}
        >
          <option value="">全部部门</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>

      <label className="w-[190px]">
        <Label>项目</Label>
        <select className="field w-full cursor-pointer" value={filters.project} onChange={(e) => onChange({ project: e.target.value })}>
          <option value="">全部项目{filters.dept ? `（${projectOptions.length}）` : ''}</option>
          {projectOptions.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_name}
              {p.status !== 'active' ? `（${p.status}）` : ''}
            </option>
          ))}
        </select>
      </label>

      <div>
        <Label>维修统计时间</Label>
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            className="field w-[142px]"
            value={filters.start_date}
            max={filters.end_date || undefined}
            onChange={(e) => onChange({ start_date: e.target.value })}
          />
          <span className="text-ink-700">~</span>
          <input
            type="date"
            className="field w-[142px]"
            value={filters.end_date}
            min={filters.start_date || undefined}
            onChange={(e) => onChange({ end_date: e.target.value })}
          />
        </div>
      </div>

      <label className="min-w-[220px] flex-1 xl:max-w-[320px]">
        <Label>单车搜索</Label>
        <div className="relative">
          <IconSearch size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            className="field w-full pl-9 pr-8"
            placeholder="编号 / 车牌 / 车型 / 资产码 / 项目"
            value={filters.q}
            onChange={(e) => onChange({ q: e.target.value })}
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onChange({ q: '' })}
              className="absolute right-2 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-md text-ink-500 hover:bg-white/5 hover:text-ink-100"
              aria-label="清空搜索"
            >
              <IconClose size={12} />
            </button>
          )}
        </div>
      </label>

      <div className="flex items-center gap-2">
        <AnimatePresence>
          {activeCount > 0 && (
            <motion.button
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              type="button"
              onClick={onReset}
              className="btn btn-ghost px-3 text-ink-300"
            >
              重置 <span className="chip h-[18px] bg-glow-cyan/15 px-1.5 text-glow-cyan">{activeCount}</span>
            </motion.button>
          )}
        </AnimatePresence>
        <button type="button" className="btn btn-ghost w-[38px] px-0" onClick={onReload} title="刷新数据" aria-label="刷新数据">
          <IconRefresh size={15} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="ml-auto flex items-end gap-3">
        {asOf && (
          <div className="hidden text-right leading-tight 2xl:block">
            <div className="text-[11px] text-ink-500">观察基准日</div>
            <div className="font-mono text-[13px] text-ink-300">{asOf}</div>
          </div>
        )}
        <button type="button" className="btn btn-ghost" onClick={onImportClick}>
          <IconUpload size={15} /> 导入 Excel
        </button>
        <div ref={exportRef} className="relative">
          <button type="button" className="btn btn-primary" disabled={exporting} onClick={() => setExportOpen((o) => !o)}>
            {exporting ? <IconRefresh size={15} className="animate-spin" /> : <IconDownload size={15} />}
            {exporting ? '正在导出…' : '导出 Excel'}
            <IconChevron size={13} className={`transition-transform ${exportOpen ? '-rotate-90' : 'rotate-90'}`} />
          </button>
          <AnimatePresence>
            {exportOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.18 }}
                className="glass-strong absolute right-0 top-[calc(100%+8px)] w-[280px] p-1.5"
              >
                {(
                  [
                    ['standard_16col', '标准 16 列明细表', '按当前部门 / 项目筛选导出'],
                    ['full', '全量 6-Sheet 台账', '含原生公式，全库导出（忽略筛选）'],
                  ] as const
                ).map(([fmt, title, desc]) => (
                  <button
                    key={fmt}
                    type="button"
                    className="flex w-full flex-col items-start rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-glow-azure/10"
                    onClick={() => {
                      setExportOpen(false)
                      onExport(fmt)
                    }}
                  >
                    <span className="text-[13px] font-medium text-ink-100">{title}</span>
                    <span className="mt-0.5 text-[11px] text-ink-500">{desc}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  )
}
