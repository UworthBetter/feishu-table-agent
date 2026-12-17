import { createContext, memo, useContext } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { fmtFen } from '../../../lib/format'
import type { CategoryData, MoreData, PartData, RootData, Side, SupplierData, WingData } from './layout'
import { ISSUE_META, WING_LABEL, WING_SUB, issueTotal, type IssueCounts } from './model'

export interface CatalogGraphActions {
  toggleCategory: (catKey: string) => void
  toggleSupplier: (supKey: string) => void
  showMore: (groupKey: string) => void
  showAll: (groupKey: string, total: number) => void
  collapsePage: (groupKey: string) => void
  addPart: (catKey: string, supplier?: string) => void
}

const NOOP = () => {}
export const CatalogGraphContext = createContext<CatalogGraphActions>({
  toggleCategory: NOOP,
  toggleSupplier: NOOP,
  showMore: NOOP,
  showAll: NOOP,
  collapsePage: NOOP,
  addPart: NOOP,
})
const useActions = () => useContext(CatalogGraphContext)

/** 左翼节点：入线在右、出线在左；右翼相反 */
function SideHandles({ side, leaf }: { side: Side; leaf?: boolean }) {
  const inPos = side === 'left' ? Position.Right : Position.Left
  const outPos = side === 'left' ? Position.Left : Position.Right
  return (
    <>
      <Handle type="target" position={inPos} className="trace-handle" />
      {!leaf && <Handle type="source" position={outPos} className="trace-handle" />}
    </>
  )
}

function IssueChips({ issues, compact }: { issues: IssueCounts; compact?: boolean }) {
  if (!issueTotal(issues)) {
    return <span className="text-[10.5px] text-ink-500">数据完整</span>
  }
  return (
    <span className="flex items-center gap-1.5">
      {(['ocr_price_anomaly', 'unit_missing'] as const).map((k) =>
        issues[k] ? (
          <span
            key={k}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-px text-[10px] font-medium"
            style={{ color: ISSUE_META[k].color, background: `${ISSUE_META[k].color}1a` }}
            title={ISSUE_META[k].hint}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: ISSUE_META[k].color }} />
            {compact ? '' : ISSUE_META[k].short} {issues[k]}
          </span>
        ) : null,
      )}
    </span>
  )
}

function QualityBar({ total, issues }: { total: number; issues: IssueCounts }) {
  if (!total) return <div className="h-1.5 w-full rounded-full bg-white/[0.06]" />
  const bad = issues.ocr_price_anomaly
  const warn = issues.unit_missing
  const ok = Math.max(0, total - bad - warn)
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
      {bad > 0 && <span style={{ width: `${(bad / total) * 100}%`, background: ISSUE_META.ocr_price_anomaly.color }} />}
      {warn > 0 && <span style={{ width: `${(warn / total) * 100}%`, background: ISSUE_META.unit_missing.color }} />}
      {ok > 0 && <span style={{ width: `${(ok / total) * 100}%`, background: '#22c55e' }} />}
    </div>
  )
}

function Pill({ expanded, label, onClick }: { expanded: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={`nodrag nopan flex h-6 shrink-0 items-center gap-1 rounded-lg px-2 text-[10.5px] font-medium transition-colors ${
        expanded ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/30' : 'bg-glow-azure/10 text-ink-300 hover:bg-glow-azure/20 hover:text-ink-100'
      }`}
    >
      {label}
      <span className="font-mono text-[11px] leading-none">{expanded ? '−' : '+'}</span>
    </button>
  )
}

function AddBtn({ onClick, title }: { onClick: () => void; title: string }) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className="nodrag nopan grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/[0.04] text-ink-500 transition-colors hover:bg-glow-cyan/15 hover:text-glow-cyan"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </button>
  )
}

const cls = (d: { selected: boolean; dimmed: boolean }) => `${d.selected ? 'is-selected' : ''} ${d.dimmed ? 'is-dimmed' : ''}`

export const RootNode = memo(function RootNode({ data }: { data: RootData }) {
  return (
    <div className={`pano-node w-[252px] p-4 text-center ${cls(data)}`} style={{ ['--node-c' as string]: '#5eead4' }}>
      <Handle id="l" type="source" position={Position.Left} className="trace-handle" />
      <Handle id="r" type="source" position={Position.Right} className="trace-handle" />
      <div className="text-[10px] tracking-[0.24em] text-glow-cyan">零件与报价全景</div>
      <div className="mt-1.5 font-mono text-[28px] font-semibold leading-none text-ink-100">{data.total.toLocaleString('zh-CN')}</div>
      <div className="mt-1 text-[11px] text-ink-500">条合同 / 招标单价</div>
      <div className="mt-2.5 flex items-center justify-between text-[10.5px] text-ink-300">
        <span>← 机动车 {data.motorTotal}</span>
        <span>非机动车 {data.nonmotorTotal} →</span>
      </div>
      <div className="mt-2">
        <QualityBar total={data.total} issues={data.issues} />
      </div>
    </div>
  )
})

export const WingNode = memo(function WingNode({ data }: { data: WingData }) {
  const c = data.wing === 'motor' ? '#5eead4' : '#9887ef'
  return (
    <div className={`pano-node w-[240px] p-3.5 ${cls(data)}`} style={{ ['--node-c' as string]: c }}>
      <SideHandles side={data.side} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] tracking-[0.18em]" style={{ color: c }}>
          {data.wing === 'motor' ? '左翼' : '右翼'}
        </span>
        <span className="font-mono text-[11px] text-ink-500">{data.catCount} 个车型大类</span>
      </div>
      <div className="mt-1 text-[15px] font-semibold text-ink-100">{WING_LABEL[data.wing]}</div>
      <div className="mt-0.5 truncate text-[10.5px] text-ink-500">{WING_SUB[data.wing]}</div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono text-ink-100">{data.total} 条</span>
        {data.wing === 'nonmotor' ? (
          <span className="truncate text-ink-300">{data.supplierCounts.map((s) => `${s.supplier} ${s.count}`).join(' · ')}</span>
        ) : (
          <IssueChips issues={data.issues} compact />
        )}
      </div>
      <div className="mt-2">
        <QualityBar total={data.total} issues={data.issues} />
      </div>
    </div>
  )
})

export const CategoryNode = memo(function CategoryNode({ data }: { data: CategoryData }) {
  const { toggleCategory, addPart } = useActions()
  const c = data.issues.ocr_price_anomaly ? '#f43f5e' : data.issues.unit_missing ? '#f5b301' : '#338ced'
  const n = data.matchCount ?? data.count
  return (
    <div className={`pano-node w-[232px] p-3 ${cls(data)}`} style={{ ['--node-c' as string]: c }}>
      <SideHandles side={data.side} />
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-[10px] text-ink-500">
          {data.wing === 'nonmotor' && data.primarySupplier ? `主责 ${data.primarySupplier}` : '车型大类'}
        </span>
        <div className="flex items-center gap-1">
          <AddBtn title="在该车型大类下新增零件" onClick={() => addPart(data.catKey)} />
          <Pill
            expanded={data.expanded}
            label={data.matchCount !== null ? `命中 ${n}` : `${data.count} 条`}
            onClick={() => toggleCategory(data.catKey)}
          />
        </div>
      </div>
      <div className="mt-1 truncate text-[14px] font-semibold text-ink-100" title={data.category}>
        {data.category}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <IssueChips issues={data.issues} />
        {data.wing === 'nonmotor' && data.supplierCount > 1 && (
          <span className="shrink-0 text-[10px] text-ink-500">{data.supplierCount} 家报价</span>
        )}
      </div>
    </div>
  )
})

export const SupplierNode = memo(function SupplierNode({ data }: { data: SupplierData }) {
  const { toggleSupplier, addPart } = useActions()
  const c = data.primary ? '#5eead4' : '#9887ef'
  const n = data.matchCount ?? data.count
  return (
    <div className={`pano-node w-[224px] p-3 ${cls(data)}`} style={{ ['--node-c' as string]: c }}>
      <SideHandles side={data.side} />
      <div className="flex items-center justify-between gap-1.5">
        <span
          className="rounded-md px-1.5 py-px text-[10px] font-medium"
          style={{ color: c, background: `${c}1a` }}
          title={data.primary ? '按分工规则，该车型大类默认由此供应商维修并按其合同价核价' : '非主责供应商，其报价仅作跨供应商比价参考'}
        >
          {data.primary ? '主责供应商' : '比价参考'}
        </span>
        <div className="flex items-center gap-1">
          <AddBtn title={`在 ${data.supplier} · ${data.category} 下新增零件`} onClick={() => addPart(data.catKey, data.supplier)} />
          <Pill expanded={data.expanded} label={data.matchCount !== null ? `命中 ${n}` : `${data.count} 条`} onClick={() => toggleSupplier(data.supKey)} />
        </div>
      </div>
      <div className="mt-1 truncate text-[14px] font-semibold text-ink-100">{data.supplier}</div>
      <div className="mt-1.5">
        <IssueChips issues={data.issues} />
      </div>
    </div>
  )
})

export const PartNode = memo(function PartNode({ data }: { data: PartData }) {
  const it = data.item
  const flag = it.quality_flag
  const meta = flag !== 'ok' ? ISSUE_META[flag] : null
  const c = meta?.color ?? '#22c55e'
  const peer = data.peer
  return (
    <div
      className={`pano-node w-[256px] px-3 py-2.5 ${cls(data)}`}
      style={{ ['--node-c' as string]: c, ...(meta ? { boxShadow: `0 0 0 1px ${c}55, 0 0 22px -8px ${c}` } : null) }}
    >
      <SideHandles side={data.side} leaf />
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[13px] font-medium text-ink-100" title={it.part_name}>
          {it.part_name}
        </span>
        <span className="shrink-0 font-mono text-[13px] font-semibold" style={{ color: flag === 'ocr_price_anomaly' ? c : '#5eead4' }}>
          {it.unit_price_fen === null ? '未定价' : fmtFen(it.unit_price_fen)}
          {it.unit ? <span className="ml-0.5 text-[10px] font-normal text-ink-500">/{it.unit}</span> : null}
        </span>
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px]">
        <span className="truncate font-mono text-ink-500" title={it.spec || ''}>
          {it.spec || '无规格型号'}
          {it.brand ? ` · ${it.brand}` : ''}
        </span>
        {(it.ref_count ?? 0) > 0 && <span className="shrink-0 text-glow-cyan/80">核价引用 {it.ref_count}</span>}
      </div>
      <div className="mt-1.5 flex min-h-[18px] items-center gap-1.5 overflow-hidden text-[10px]">
        {meta ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-px font-medium" style={{ color: c, background: `${c}1f` }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
            {meta.label} · 待补录
          </span>
        ) : it.manual_edited ? (
          <span className="shrink-0 rounded-md bg-glow-azure/15 px-1.5 py-px text-ink-300">已人工修订</span>
        ) : null}
        {peer && (
          <span
            className="truncate rounded-md px-1.5 py-px"
            style={{
              color: peer.diffPct > 0 ? '#fb7a3c' : peer.diffPct < 0 ? '#22c55e' : '#b4c6e4',
              background: 'rgba(255,255,255,0.04)',
            }}
            title={`${peer.supplier} 同零件报价 ${fmtFen(peer.priceFen)}`}
          >
            {peer.supplier} {fmtFen(peer.priceFen)} · {peer.diffPct > 0 ? '高' : peer.diffPct < 0 ? '低' : '持平'}
            {peer.diffPct !== 0 ? ` ${Math.abs(peer.diffPct)}%` : ''}
          </span>
        )}
        {!meta && !peer && !it.manual_edited && <span className="text-ink-700">{it.in_scope ? '可直接用于核价' : '跨分工参考价'}</span>}
      </div>
    </div>
  )
})

export const MoreNode = memo(function MoreNode({ data }: { data: MoreData }) {
  const { showMore, showAll, collapsePage } = useActions()
  const hasMore = data.shown < data.total
  return (
    <div
      className="nodrag nopan flex w-[224px] items-center justify-between gap-2 rounded-xl border border-dashed border-glow-azure/30 bg-space-900/80 px-3 py-2 text-[11px]"
      style={{ ['--node-c' as string]: '#338ced' }}
    >
      <SideHandles side={data.side} leaf />
      <span className="text-ink-300">
        <strong className="font-mono text-ink-100">{data.shown}</strong> / {data.total}
      </span>
      <div className="flex items-center gap-1.5">
        {hasMore ? (
          <>
            <button type="button" onClick={() => showMore(data.groupKey)} className="rounded-md bg-glow-azure/15 px-2 py-1 text-[10.5px] text-ink-100 hover:bg-glow-azure/30">
              再看 10 条
            </button>
            <button type="button" onClick={() => showAll(data.groupKey, data.total)} className="rounded-md bg-glow-cyan/15 px-2 py-1 text-[10.5px] text-glow-cyan hover:bg-glow-cyan/25">
              全部
            </button>
          </>
        ) : (
          <button type="button" onClick={() => collapsePage(data.groupKey)} className="rounded-md bg-white/[0.06] px-2 py-1 text-[10.5px] text-ink-300 hover:text-ink-100">
            收起
          </button>
        )}
      </div>
    </div>
  )
})

function asData<T>(p: NodeProps): T {
  return p.data as unknown as T
}

export const CATALOG_NODE_TYPES = {
  root: (p: NodeProps) => <RootNode data={asData<RootData>(p)} />,
  wing: (p: NodeProps) => <WingNode data={asData<WingData>(p)} />,
  category: (p: NodeProps) => <CategoryNode data={asData<CategoryData>(p)} />,
  supplier: (p: NodeProps) => <SupplierNode data={asData<SupplierData>(p)} />,
  part: (p: NodeProps) => <PartNode data={asData<PartData>(p)} />,
  more: (p: NodeProps) => <MoreNode data={asData<MoreData>(p)} />,
}
