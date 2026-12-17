import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, saveBlob } from '../../api/client'
import type { ExcelFormat, ExcelImportResponse } from '../../api/types'
import { PageHeader } from '../../components/layout/PageHeader'
import { vehiclePath } from '../../components/layout/nav'
import { IconAlert, IconRefresh } from '../../components/ui/Icons'
import { Skeleton } from '../../components/ui/Skeleton'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi, useDebounced } from '../../hooks/useApi'
import { DepreciationCard, DistributionCard, TrendCard } from './Charts'
import { DetailTable } from './DetailTable'
import { EMPTY_FILTERS, FilterBar, type DashboardFilters } from './FilterBar'
import { ImportDialog } from './ImportDialog'
import { KpiGrid } from './KpiGrid'
import { ReminderBoard } from './ReminderBoard'

const FILTER_KEYS = Object.keys(EMPTY_FILTERS) as (keyof DashboardFilters)[]

function readFilters(sp: URLSearchParams): DashboardFilters {
  const f = { ...EMPTY_FILTERS }
  for (const k of FILTER_KEYS) f[k] = sp.get(k) ?? ''
  return f
}

function SectionLabel({ children, right }: { children: string; right?: ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-center gap-3">
      <span className="text-[11px] uppercase tracking-[0.3em] text-ink-500">{children}</span>
      <span className="h-px flex-1 bg-gradient-to-r from-glow-azure/25 via-glow-azure/5 to-transparent" />
      {right}
    </div>
  )
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-[132px]" />
        ))}
      </div>
      <div className="grid grid-cols-12 gap-4">
        <Skeleton className="col-span-12 h-[390px] xl:col-span-5" />
        <Skeleton className="col-span-12 h-[390px] xl:col-span-4" />
        <Skeleton className="col-span-12 h-[390px] xl:col-span-3" />
      </div>
    </div>
  )
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass flex flex-col items-center gap-4 px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-state-critical/10 text-state-critical ring-1 ring-state-critical/30">
        <IconAlert size={24} />
      </span>
      <div>
        <p className="text-base font-medium text-ink-100">数据加载失败</p>
        <p className="mt-1 max-w-lg text-[13px] text-ink-500">{message}</p>
        <p className="mt-2 font-mono text-[11px] text-ink-700">uvicorn src.fleet_v2.api:app --host 127.0.0.1 --port 8010</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        <IconRefresh size={15} /> 重试
      </button>
    </motion.div>
  )
}

export function DashboardPage() {
  const navigate = useNavigate()
  const [sp, setSp] = useSearchParams()
  const [filters, setFilters] = useState<DashboardFilters>(() => readFilters(sp))
  const debouncedQ = useDebounced(filters.q, 380)

  // 筛选状态同步到 URL，返回本页时可还原
  useEffect(() => {
    const next = new URLSearchParams()
    for (const k of FILTER_KEYS) {
      const v = k === 'q' ? debouncedQ : filters[k]
      if (v) next.set(k, v)
    }
    if (next.toString() !== sp.toString()) setSp(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.dept, filters.project, filters.start_date, filters.end_date, debouncedQ])

  const query = useMemo(
    () => ({
      dept: filters.dept || undefined,
      project: filters.project || undefined,
      start_date: filters.start_date || undefined,
      end_date: filters.end_date || undefined,
      q: debouncedQ.trim() || undefined,
    }),
    [filters.dept, filters.project, filters.start_date, filters.end_date, debouncedQ],
  )

  const dash = useApi((signal) => api.getDashboard(query, signal), [query])
  const rules = useApi((signal) => api.getRules(signal), [])

  /* ---------- toasts ---------- */
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const toastId = useRef(0)
  const toast = useCallback((tone: ToastMsg['tone'], text: string) => {
    const id = ++toastId.current
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  /* ---------- excel ---------- */
  const [exporting, setExporting] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  const onExport = async (format: ExcelFormat) => {
    setExporting(true)
    try {
      const res = await api.exportExcel(
        format === 'standard_16col' ? { format, dept: query.dept, project: query.project } : { format },
      )
      saveBlob(res.blob, res.filename)
      toast('success', `已导出 ${res.filename}${res.vehicles !== null ? `（${res.vehicles} 辆）` : ''}`)
    } catch (e) {
      toast('error', `导出失败：${(e as Error).message}`)
    } finally {
      setExporting(false)
    }
  }

  const onImported = (res: ExcelImportResponse) => {
    const n = Object.values(res.summary).reduce((s, v) => s + (v || 0), 0)
    toast('success', `导入完成，共写入 ${n} 项变更`)
    dash.reload()
  }

  /* ---------- derived ---------- */
  const d = dash.data
  const knownDepts = useMemo(() => new Set(d?.filter_options.departments ?? []), [d])
  const knownProjects = useMemo(() => new Set((d?.filter_options.projects ?? []).map((p) => p.id)), [d])
  const openVehicle = useCallback((id: string) => navigate(vehiclePath(id)), [navigate])
  const patch = (p: Partial<DashboardFilters>) => setFilters((f) => ({ ...f, ...p }))

  const scopeLabel = useMemo(() => {
    if (!d) return null
    const parts: string[] = []
    if (filters.dept) parts.push(filters.dept)
    if (filters.project) parts.push(d.filter_options.projects.find((p) => p.id === filters.project)?.project_name ?? filters.project)
    if (filters.start_date || filters.end_date) parts.push(`${filters.start_date || '…'} ~ ${filters.end_date || d.as_of}`)
    if (debouncedQ) parts.push(`“${debouncedQ}”`)
    return parts.length ? parts.join(' · ') : '全车队'
  }, [d, filters, debouncedQ])

  return (
    <>
      <PageHeader
        index={0}
        title="经营统计总看板"
        en="Operations Dashboard"
        description={
          <>
            直连 <code className="font-mono text-ink-300">data/fleet.db</code> 真实台账 · 资产、折旧、维修、到期提醒一屏总览
            {scopeLabel && (
              <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-glow-cyan/10 px-2.5 py-0.5 text-[12px] text-glow-cyan ring-1 ring-glow-cyan/20">
                <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-glow-cyan" /> 当前范围：{scopeLabel}
              </span>
            )}
          </>
        }
      />

      <FilterBar
        filters={filters}
        onChange={patch}
        onReset={() => setFilters(EMPTY_FILTERS)}
        departments={d?.filter_options.departments ?? []}
        projects={d?.filter_options.projects ?? []}
        asOf={d?.as_of ?? null}
        refreshing={dash.refreshing}
        onReload={dash.reload}
        onExport={onExport}
        exporting={exporting}
        onImportClick={() => setImportOpen(true)}
      />

      {dash.loading ? (
        <LoadingSkeleton />
      ) : dash.error && !d ? (
        <ErrorPanel message={dash.error.message} onRetry={dash.reload} />
      ) : d ? (
        <motion.div animate={{ opacity: dash.refreshing ? 0.6 : 1 }} transition={{ duration: 0.25 }}>
          {dash.error && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-state-critical/25 bg-state-critical/[0.07] px-4 py-2.5 text-[12px] text-[#ff8aa0]">
              <IconAlert size={14} /> 刷新失败，当前展示上一次成功加载的数据：{dash.error.message}
            </div>
          )}

          <KpiGrid k={d.kpis} />

          <SectionLabel>Distribution &amp; Trend</SectionLabel>
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-12 xl:col-span-5">
              <DistributionCard
                delay={0.1}
                dept={d.dept_distribution}
                project={d.project_distribution}
                knownDepts={knownDepts}
                knownProjects={knownProjects}
                onPickDept={(dept) => patch({ dept, project: '' })}
                onPickProject={(project) => {
                  const p = d.filter_options.projects.find((x) => x.id === project)
                  patch({ project, dept: p?.dept ?? filters.dept })
                }}
              />
            </div>
            <div className="col-span-12 lg:col-span-7 xl:col-span-4">
              <TrendCard delay={0.18} data={d.monthly_trend} />
            </div>
            <div className="col-span-12 lg:col-span-5 xl:col-span-3">
              <DepreciationCard delay={0.26} depreciation={d.depreciation_distribution} lifecycle={d.lifecycle_distribution} />
            </div>
          </div>

          <SectionLabel right={<span className="text-[12px] text-ink-500">共 {d.reminders.total} 条 · 点击车辆进入单车页</span>}>
            Expiry Alerts
          </SectionLabel>
          <ReminderBoard reminders={d.reminders} rulesMap={rules.data?.rules_map ?? null} onOpen={openVehicle} />

          <SectionLabel>Standard Detail · 16 Columns</SectionLabel>
          <DetailTable rows={d.detail_16col} highlight={debouncedQ} onOpen={openVehicle} delay={0.1} />
        </motion.div>
      ) : null}

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onCommitted={onImported} />
      <ToastStack items={toasts} />
    </>
  )
}
