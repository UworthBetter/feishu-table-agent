import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import type { CatalogResponse, ExternalSuppliersResponse, QualityFlag, RulesResponse } from '../../api/types'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi } from '../../hooks/useApi'
import { CatalogTablePanel } from './CatalogTablePanel'
import { ExternalPricePanel } from './ExternalPricePanel'
import { RulesPanel } from './RulesPanel'
import { CatalogGraph } from './graph/CatalogGraph'
import type { IssueFilter } from './graph/model'

type TabKey = 'catalog' | 'external' | 'rules'
type ViewMode = 'graph' | 'table'

export function CatalogPage() {
  const [sp, setSp] = useSearchParams()
  const rawTab = sp.get('tab')
  const rawItemId = sp.get('item_id')
  const rawQuery = sp.get('q') ?? ''
  const hasTraceParam = Boolean((rawItemId && /^d+$/.test(rawItemId)) || rawQuery)

  const activeTab: TabKey = hasTraceParam
    ? 'catalog'
    : rawTab === 'external' || rawTab === 'rules'
      ? rawTab
      : 'catalog'

  const [viewMode, setViewMode] = useState<ViewMode>(
    sp.get('view') === 'table' && !hasTraceParam ? 'table' : 'graph',
  )
  const [qualityFilterOverride, setQualityFilterOverride] = useState<QualityFlag | ''>('')
  const [issueSeed, setIssueSeed] = useState<{ filter: IssueFilter; seq: number } | undefined>(undefined)
  const [filterTriggerSeq, setFilterTriggerSeq] = useState(0)
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  useEffect(() => {
    if (hasTraceParam) setViewMode('graph')
  }, [hasTraceParam])

  const toast = useCallback((tone: ToastMsg['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const overview = useApi<{
    catalogMeta: CatalogResponse
    externalMeta: ExternalSuppliersResponse
    rulesData: RulesResponse
  }>(async (signal) => {
    const [catalogMeta, externalMeta, rulesData] = await Promise.all([
      api.getCatalog({ limit: 1 }, signal),
      api.getExternalSuppliers({ limit: 1 }, signal),
      api.getRules(signal),
    ])
    return { catalogMeta, externalMeta, rulesData }
  }, [])

  const setTab = (tab: TabKey) => {
    const next = new URLSearchParams(sp)
    next.delete('item_id')
    next.delete('q')
    if (tab === 'catalog') next.delete('tab')
    else next.set('tab', tab)
    setSp(next, { replace: true })
  }

  const switchView = (mode: ViewMode) => {
    setViewMode(mode)
    const next = new URLSearchParams(sp)
    if (mode === 'table') next.set('view', 'table')
    else next.delete('view')
    setSp(next, { replace: true })
  }

  const triggerIssue = (f: IssueFilter, qf: QualityFlag | '') => {
    setTab('catalog')
    setIssueSeed((prev) => ({ filter: f, seq: (prev?.seq ?? 0) + 1 }))
    setQualityFilterOverride(qf)
    setFilterTriggerSeq((s) => s + 1)
  }

  const catMeta = overview.data?.catalogMeta
  const extMeta = overview.data?.externalMeta
  const rulesData = overview.data?.rulesData
  const anomalyCount = catMeta?.quality_counts.ocr_price_anomaly ?? 0
  const unitMissingCount = catMeta?.quality_counts.unit_missing ?? 0

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-[22px] font-semibold tracking-wide text-gradient">零件与报价全景图</h1>
          {catMeta && (
            <div className="flex items-center gap-2 text-[12px] text-ink-400">
              <span>
                共 <b className="font-mono text-ink-100">{catMeta.total.toLocaleString()}</b> 条合同价目
              </span>
              {anomalyCount > 0 && (
                <button
                  type="button"
                  onClick={() => triggerIssue('ocr_price_anomaly', 'ocr_price_anomaly')}
                  className="rounded-md bg-state-critical/15 px-2 py-0.5 font-mono text-[11px] text-state-critical hover:bg-state-critical/25"
                >
                  价格存疑 {anomalyCount}
                </button>
              )}
              {unitMissingCount > 0 && (
                <button
                  type="button"
                  onClick={() => triggerIssue('unit_missing', 'unit_missing')}
                  className="rounded-md bg-state-warn/15 px-2 py-0.5 font-mono text-[11px] text-state-warn hover:bg-state-warn/25"
                >
                  缺单位 {unitMissingCount}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab === 'catalog' && (
            <div className="glass flex items-center gap-1 p-1">
              {(
                [
                  ['graph', '全景图'],
                  ['table', '列表'],
                ] as [ViewMode, string][]
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchView(m)}
                  className={`rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                    viewMode === m
                      ? 'bg-glow-cyan/20 text-glow-cyan ring-1 ring-glow-cyan/35'
                      : 'text-ink-400 hover:text-ink-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="glass flex items-center gap-1 p-1">
            {(
              [
                ['catalog', `合同与招标价目${catMeta ? ` (${catMeta.total})` : ''}`],
                ['external', `合同外市场比价${extMeta ? ` (${extMeta.total})` : ''}`],
                ['rules', `管控规则与分工${rulesData ? ` (${rulesData.rules.length})` : ''}`],
              ] as [TabKey, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-lg px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                  activeTab === key
                    ? 'bg-gradient-to-b from-glow-azure/30 to-glow-azure/10 text-ink-100 ring-1 ring-glow-cyan/30'
                    : 'text-ink-500 hover:text-ink-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {activeTab === 'catalog' && viewMode === 'graph' && (
        <div className="h-[calc(100vh-195px)] min-h-[640px]">
          <CatalogGraph
            issueSeed={issueSeed}
            onToast={toast}
            onDataChanged={() => overview.reload()}
          />
        </div>
      )}

      {activeTab === 'catalog' && viewMode === 'table' && (
        <CatalogTablePanel
          initialQualityFilter={qualityFilterOverride}
          filterTriggerSeq={filterTriggerSeq}
        />
      )}

      {activeTab === 'external' && <ExternalPricePanel />}

      {activeTab === 'rules' && (
        overview.loading && !rulesData ? (
          <div className="glass grid min-h-[280px] place-items-center text-[13px] text-ink-300">
            正在读取管控规则配置…
          </div>
        ) : overview.error && !rulesData ? (
          <div className="glass grid min-h-[280px] place-items-center gap-3 text-center">
            <p className="text-[14px] text-state-critical">{overview.error.message}</p>
            <button type="button" onClick={() => overview.reload()} className="btn btn-ghost">
              重试
            </button>
          </div>
        ) : rulesData ? (
          <RulesPanel
            key={rulesData.rules.map((r) => `${r.key}:${r.updated_at ?? ''}`).join('|')}
            rulesData={rulesData}
            supplierOptions={catMeta?.suppliers ?? []}
            onSaved={(_next, summary) => {
              toast('success', summary)
              overview.reload()
            }}
            onError={(msg) => toast('error', msg)}
          />
        ) : null
      )}

      <ToastStack items={toasts} />
    </div>
  )
}
