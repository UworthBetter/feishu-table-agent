import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import type { CatalogResponse, ExternalSuppliersResponse, QualityFlag, RulesResponse } from '../../api/types'
import { CountUp } from '../../components/ui/CountUp'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi } from '../../hooks/useApi'
import { CatalogTablePanel } from './CatalogTablePanel'
import { ExternalPricePanel } from './ExternalPricePanel'
import { RulesPanel } from './RulesPanel'

type TabKey = 'catalog' | 'external' | 'rules'

export function CatalogPage() {
  const [sp, setSp] = useSearchParams()
  const rawTab = sp.get('tab')
  const activeTab: TabKey = rawTab === 'external' || rawTab === 'rules' ? rawTab : 'catalog'

  const [qualityFilterOverride, setQualityFilterOverride] = useState<QualityFlag | ''>('')
  const [filterTriggerSeq, setFilterTriggerSeq] = useState(0)
  const [toasts, setToasts] = useState<ToastMsg[]>([])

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
    if (tab === 'catalog') next.delete('tab')
    else next.set('tab', tab)
    setSp(next, { replace: true })
  }

  const jumpToAnomalyCatalog = () => {
    setTab('catalog')
    setQualityFilterOverride('ocr_price_anomaly')
    setFilterTriggerSeq((s) => s + 1)
  }

  const catMeta = overview.data?.catalogMeta
  const extMeta = overview.data?.externalMeta
  const rulesData = overview.data?.rulesData
  const anomalyCount = catMeta?.quality_counts.ocr_price_anomaly ?? 0

  return (
    <div className="flex flex-col gap-5">
      {/* 顶部标题 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.3em] text-glow-cyan/80">
            <span className="font-mono">Page 04</span>
            <span className="h-px w-8 bg-gradient-to-r from-glow-cyan/60 to-transparent" />
            <span>Contracts &amp; Rules</span>
          </div>
          <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-wide text-gradient">
            合同价目与管控规则库
          </h1>
          <p className="mt-1 text-[12.5px] text-ink-500">
            机动车招标与非机动车签约价目全文检索、异常价目拦截清单、合同外市场比价及业务管控阈值配置
          </p>
        </div>

        {/* 3 标签导航 */}
        <div className="glass flex items-center gap-1 p-1.5">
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
              className={`rounded-xl px-4 py-2 text-[12.5px] font-medium transition-colors ${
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

      {/* 顶部真实数据 KPI 摘要条 */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setTab('catalog')
            setQualityFilterOverride('')
            setFilterTriggerSeq((s) => s + 1)
          }}
          className="glass glass-hover px-5 py-4 text-left"
        >
          <div className="text-[11px] tracking-[0.14em] text-ink-500">合同与招标价目总数</div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none text-ink-100">
            <CountUp value={catMeta?.total ?? 0} />
            <span className="ml-1.5 text-[12px] font-normal text-ink-500">条</span>
          </div>
          <div className="mt-1.5 text-[11px] text-ink-500">
            {catMeta ? `${catMeta.suppliers.length} 个目录来源 · ${catMeta.categories.length} 个车型大类` : '加载中…'}
          </div>
        </button>

        <button type="button" onClick={jumpToAnomalyCatalog} className="glass glass-hover px-5 py-4 text-left">
          <div className="text-[11px] tracking-[0.14em] text-ink-500">识别异常价目·自动拦截</div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none text-state-critical">
            <CountUp value={anomalyCount} />
            <span className="ml-1.5 text-[12px] font-normal text-ink-500">条</span>
          </div>
          <div className="mt-1.5 text-[11px] text-ink-300">点击直达异常价目清单核查 →</div>
        </button>

        <button type="button" onClick={() => setTab('external')} className="glass glass-hover px-5 py-4 text-left">
          <div className="text-[11px] tracking-[0.14em] text-ink-500">合同外市场比价缓存</div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none text-glow-cyan">
            <CountUp value={extMeta?.total ?? 0} />
            <span className="ml-1.5 text-[12px] font-normal text-ink-500">条</span>
          </div>
          <div className="mt-1.5 text-[11px] text-ink-500">仅保留带真实报价与来源链接的记录</div>
        </button>

        <button type="button" onClick={() => setTab('rules')} className="glass glass-hover px-5 py-4 text-left">
          <div className="text-[11px] tracking-[0.14em] text-ink-500">生效业务管控规则</div>
          <div className="mt-1.5 text-[28px] font-semibold leading-none text-state-good">
            <CountUp value={rulesData?.rules.length ?? 0} />
            <span className="ml-1.5 text-[12px] font-normal text-ink-500">条</span>
          </div>
          <div className="mt-1.5 text-[11px] text-ink-500">
            {rulesData ? `已留存 ${rulesData.audit_logs.length} 条变更审计记录` : '加载中…'}
          </div>
        </button>
      </div>

      {/* 主内容区 */}
      {activeTab === 'catalog' && (
        <CatalogTablePanel initialQualityFilter={qualityFilterOverride} filterTriggerSeq={filterTriggerSeq} />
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
