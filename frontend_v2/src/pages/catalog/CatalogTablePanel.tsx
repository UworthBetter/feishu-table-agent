import { useEffect, useState } from 'react'
import { api } from '../../api/client'
import type { CatalogQuery, CatalogResponse, QualityFlag } from '../../api/types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { IconClose, IconSearch } from '../../components/ui/Icons'
import { useApi, useDebounced } from '../../hooks/useApi'
import { fmtFen, fmtInt } from '../../lib/format'
import { QUALITY_META, SOURCE_TYPE_LABEL } from './model'

const PAGE_SIZE = 50

interface Props {
  initialQualityFilter?: QualityFlag | ''
  filterTriggerSeq?: number
  /** 点击行：切换到全景图并定位、打开编辑抽屉 */
  onLocate?: (itemId: number) => void
}

export function CatalogTablePanel({ initialQualityFilter = '', filterTriggerSeq = 0, onLocate }: Props) {
  const [q, setQ] = useState('')
  const debouncedQ = useDebounced(q, 300)
  const [sourceType, setSourceType] = useState<'motor' | 'nonmotor' | ''>('')
  const [supplier, setSupplier] = useState('')
  const [category, setCategory] = useState('')
  const [qualityFlag, setQualityFlag] = useState<QualityFlag | ''>(initialQualityFilter)
  const [inScope, setInScope] = useState<'all' | 'true' | 'false'>('all')
  const [page, setPage] = useState(0)

  useEffect(() => {
    if (filterTriggerSeq > 0) {
      setQualityFlag(initialQualityFilter)
      setPage(0)
    }
  }, [initialQualityFilter, filterTriggerSeq])

  const queryParams: CatalogQuery = {
    q: debouncedQ || undefined,
    source_type: sourceType || undefined,
    supplier: supplier || undefined,
    vehicle_category: category || undefined,
    quality_flag: qualityFlag || undefined,
    in_scope: inScope === 'all' ? undefined : inScope === 'true',
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  }

  const state = useApi<CatalogResponse>(
    (signal) => api.getCatalog(queryParams, signal),
    [debouncedQ, sourceType, supplier, category, qualityFlag, inScope, page],
  )

  const data = state.data
  const total = data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const hasActiveFilter = Boolean(
    q.trim() || sourceType || supplier || category || qualityFlag || inScope !== 'all',
  )

  const resetFilters = () => {
    setQ('')
    setSourceType('')
    setSupplier('')
    setCategory('')
    setQualityFlag('')
    setInScope('all')
    setPage(0)
  }

  return (
    <GlassCard
      title="合同与招标价目清单"
      subtitle="支持按配件名、规格、品牌、合同号全文检索；标红条目在核价时自动拦截，不直接采信"
      extra={
        hasActiveFilter && (
          <button type="button" onClick={resetFilters} className="btn btn-ghost h-8 px-3 text-[12px]">
            重置筛选
          </button>
        )
      }
      bodyClassName="flex flex-col gap-4 px-5 pb-5 pt-2"
    >
      {/* 筛选栏 */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[230px] flex-[2_1_260px]">
          <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(0)
            }}
            placeholder="搜配件名 / 规格（如 300-12）/ 品牌 / 合同号"
            className="field w-full pl-8 pr-8 text-[12.5px]"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ('')
                setPage(0)
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-100"
            >
              <IconClose size={13} />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center rounded-xl border border-white/[0.08] bg-space-950/60 p-0.5 text-[12px]">
          {(
            [
              ['', '全部来源'],
              ['nonmotor', '非机动车合同'],
              ['motor', '机动车招标'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => {
                setSourceType(val)
                setPage(0)
              }}
              className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 transition-colors ${
                sourceType === val ? 'bg-glow-azure/25 font-medium text-ink-100' : 'text-ink-500 hover:text-ink-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          value={supplier}
          onChange={(e) => {
            setSupplier(e.target.value)
            setPage(0)
          }}
          className="field min-w-[130px] flex-1 basis-[140px]"
        >
          <option value="">全部签约方</option>
          {(data?.suppliers ?? []).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={category}
          onChange={(e) => {
            setCategory(e.target.value)
            setPage(0)
          }}
          className="field min-w-[135px] flex-1 basis-[145px]"
        >
          <option value="">全部车型大类</option>
          {(data?.categories ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={qualityFlag}
          onChange={(e) => {
            setQualityFlag(e.target.value as QualityFlag | '')
            setPage(0)
          }}
          className="field min-w-[125px] shrink-0 basis-[130px]"
        >
          <option value="">全部质量</option>
          <option value="ok">完整可用</option>
          <option value="unit_missing">未注单位</option>
          <option value="ocr_price_anomaly">价格存疑</option>
        </select>
      </div>

      {/* 快捷供应商与范围切换条 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.05] bg-space-950/45 px-3.5 py-2 text-[12px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] text-ink-500">快捷签约方：</span>
          <button
            type="button"
            onClick={() => {
              setSupplier('')
              setPage(0)
            }}
            className={`rounded-lg px-2.5 py-1 text-[11.5px] transition-colors ${
              supplier === '' ? 'bg-glow-cyan/15 text-glow-cyan' : 'text-ink-300 hover:bg-white/[0.05]'
            }`}
          >
            全部
          </button>
          {(data?.suppliers ?? []).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSupplier(supplier === s ? '' : s)
                setPage(0)
              }}
              className={`rounded-lg px-2.5 py-1 text-[11.5px] transition-colors ${
                supplier === s ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/30' : 'text-ink-300 hover:bg-white/[0.05]'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-ink-500">分工范围：</span>
          <select
            value={inScope}
            onChange={(e) => {
              setInScope(e.target.value as 'all' | 'true' | 'false')
              setPage(0)
            }}
            className="field h-7 px-2 text-[11.5px]"
          >
            <option value="all">全部条目</option>
            <option value="true">当前分工范围内</option>
            <option value="false">跨分工参考项</option>
          </select>
          <span className="ml-2 font-mono text-[11.5px] text-ink-300">
            命中 <strong className="text-glow-cyan">{fmtInt(total)}</strong> 条
          </span>
        </div>
      </div>

      {/* 数据表 */}
      {state.loading ? (
        <div className="grid min-h-[260px] place-items-center text-[13px] text-ink-300">正在检索合同价目库…</div>
      ) : state.error && !data ? (
        <div className="grid min-h-[260px] place-items-center gap-3 text-center">
          <p className="text-[14px] text-state-critical">{state.error.message}</p>
          <button type="button" onClick={() => state.reload()} className="btn btn-ghost">
            重试
          </button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState title="未检索到匹配的合同价目" description="请尝试放宽关键词、更换签约方或重置筛选条件" />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
          <table className="w-full min-w-[880px] border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-white/[0.06] bg-space-950/70 text-[11px] tracking-wider text-ink-500">
                <th className="px-3.5 py-3 font-medium">配件名称</th>
                <th className="px-3.5 py-3 font-medium">规格型号</th>
                <th className="px-3.5 py-3 font-medium">品牌</th>
                <th className="px-3.5 py-3 font-medium">适用车型大类</th>
                <th className="px-3.5 py-3 font-medium">签约方与来源出处</th>
                <th className="px-3.5 py-3 text-right font-medium">合同单价</th>
                <th className="px-3.5 py-3 font-medium">核价可用状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {data.items.map((item) => {
                const qm = QUALITY_META[item.quality_flag] ?? QUALITY_META.ok
                const isAnomaly = item.quality_flag === 'ocr_price_anomaly'
                return (
                  <tr
                    key={item.id}
                    onClick={onLocate ? () => onLocate(item.id) : undefined}
                    title={onLocate ? '在全景图中定位并修改' : undefined}
                    className={`transition-colors ${onLocate ? 'cursor-pointer' : ''} ${
                      isAnomaly ? 'bg-state-critical/[0.08] hover:bg-state-critical/[0.12]' : 'hover:bg-glow-azure/[0.06]'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-medium text-ink-100">{item.part_name}</td>
                    <td className="px-3.5 py-2.5 font-mono text-[12px] text-ink-300">{item.spec || '—'}</td>
                    <td className="px-3.5 py-2.5 text-ink-300">{item.brand || '—'}</td>
                    <td className="px-3.5 py-2.5 text-ink-300">
                      <div>{item.vehicle_category || '—'}</div>
                      <div className="text-[10.5px] text-ink-500">{SOURCE_TYPE_LABEL[item.source_type]}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="text-ink-100">{item.supplier}</div>
                      <div className="font-mono text-[10.5px] text-ink-500">
                        {item.contract_no ? `合同 ${item.contract_no}` : '招标清单'}
                        {item.page_no ? ` · 第 ${item.page_no} 页` : ''}
                        {item.source_row ? ` · 第 ${item.source_row} 行` : ''}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-glow-cyan">
                      {fmtFen(item.unit_price_fen)}
                      {item.unit ? <span className="ml-1 text-[11px] font-normal text-ink-500">/{item.unit}</span> : null}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="chip" style={{ color: qm.color, background: qm.bg }}>
                          {qm.label}
                        </span>
                        {!item.in_scope && (
                          <span className="chip bg-white/[0.06] text-ink-300">跨分工参考</span>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 分页 */}
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[12px] text-ink-500">
          <span>
            当前显示第 <strong className="font-mono text-ink-100">{page * PAGE_SIZE + 1}</strong> –{' '}
            <strong className="font-mono text-ink-100">{Math.min((page + 1) * PAGE_SIZE, total)}</strong> 条，共{' '}
            <strong className="font-mono text-ink-100">{fmtInt(total)}</strong> 条
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="btn btn-ghost h-8 px-3 text-[12px]"
            >
              上一页
            </button>
            <span className="font-mono text-ink-300">
              {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn btn-ghost h-8 px-3 text-[12px]"
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </GlassCard>
  )
}
