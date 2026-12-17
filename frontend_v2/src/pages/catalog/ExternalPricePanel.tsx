import { useState } from 'react'
import { api } from '../../api/client'
import type { ExternalSuppliersResponse } from '../../api/types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { IconClose, IconRefresh, IconSearch } from '../../components/ui/Icons'
import { useApi, useDebounced } from '../../hooks/useApi'
import { fmtDate, fmtFen, fmtInt } from '../../lib/format'

export function ExternalPricePanel() {
  const [q, setQ] = useState('')
  const [vehicleType, setVehicleType] = useState('')
  const dq = useDebounced(q, 300)
  const dv = useDebounced(vehicleType, 300)

  const state = useApi<ExternalSuppliersResponse>(
    (signal) => api.getExternalSuppliers({ q: dq || undefined, vehicle_type: dv || undefined, limit: 100 }, signal),
    [dq, dv],
  )

  const data = state.data

  return (
    <GlassCard
      title="合同外市场比价库"
      subtitle="仅记录经真实联网检索核验、含明确报价与来源网址的市场参考价，绝不编造报价"
      extra={
        <button type="button" onClick={() => state.reload()} className="btn btn-ghost h-8 px-3 text-[12px]">
          <IconRefresh size={13} className={state.refreshing ? 'animate-spin text-glow-cyan' : ''} />
          刷新
        </button>
      }
      bodyClassName="flex flex-col gap-4 px-5 pb-5 pt-2"
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="relative">
          <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜配件名称 / 规格 / 外部商家"
            className="field w-full pl-8 pr-8 text-[12.5px]"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-100"
            >
              <IconClose size={13} />
            </button>
          )}
        </div>
        <input
          type="text"
          value={vehicleType}
          onChange={(e) => setVehicleType(e.target.value)}
          placeholder="按适用车型过滤（如 电动三轮车、轻型货车）"
          className="field w-full text-[12.5px]"
        />
      </div>

      {state.loading ? (
        <div className="grid min-h-[240px] place-items-center text-[13px] text-ink-300">正在查询市场比价缓存…</div>
      ) : state.error && !data ? (
        <div className="grid min-h-[240px] place-items-center gap-3 text-center">
          <p className="text-[14px] text-state-critical">{state.error.message}</p>
          <button type="button" onClick={() => state.reload()} className="btn btn-ghost">
            重试
          </button>
        </div>
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title="暂无合同外市场比价记录"
          description="当智能核价遇到合同目录未覆盖的配件、且开启联网比价并抓取到真实报价链接时，系统会自动沉淀于此；当前库内真实记录为 0 条。"
        />
      ) : (
        <>
          <div className="text-[12px] text-ink-500">
            共查询到 <strong className="font-mono text-glow-cyan">{fmtInt(data.total)}</strong> 条真实外部比价缓存
          </div>
          <div className="overflow-x-auto rounded-xl border border-white/[0.06]">
            <table className="w-full min-w-[780px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-white/[0.06] bg-space-950/70 text-[11px] tracking-wider text-ink-500">
                  <th className="px-3.5 py-3 font-medium">配件名称与规格</th>
                  <th className="px-3.5 py-3 font-medium">适用车型</th>
                  <th className="px-3.5 py-3 font-medium">外部商家 / 来源</th>
                  <th className="px-3.5 py-3 text-right font-medium">参考报价</th>
                  <th className="px-3.5 py-3 font-medium">抓取时间</th>
                  <th className="px-3.5 py-3 text-right font-medium">原始链接</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-glow-azure/[0.06]">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-ink-100">
                        {item.part_name}
                        {item.spec ? <span className="ml-1.5 font-mono text-[11.5px] text-ink-300">{item.spec}</span> : null}
                      </div>
                      {item.snippet && <div className="mt-0.5 line-clamp-1 text-[11px] text-ink-500">{item.snippet}</div>}
                    </td>
                    <td className="px-3.5 py-2.5 text-ink-300">{item.vehicle_type || '—'}</td>
                    <td className="px-3.5 py-2.5 text-ink-100">{item.supplier_name}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-glow-cyan">
                      {fmtFen(item.price_fen)}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11.5px] text-ink-500">{fmtDate(item.fetched_at)}</td>
                    <td className="px-3.5 py-2.5 text-right">
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[12px] font-medium text-glow-cyan hover:underline"
                      >
                        来源核验 ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </GlassCard>
  )
}
