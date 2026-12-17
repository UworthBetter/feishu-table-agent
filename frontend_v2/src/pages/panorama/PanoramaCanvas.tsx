import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type Node,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { unionBox, viewportForBox, type Insets } from '../../lib/flowFit'
import { PanoramaActionsContext, type PanoramaCanvasActions } from './canvasContext'
import { panoramaNodeBox, type PanoramaEdge, type PanoramaNode } from './layout'
import {
  DeptNodeAdapter,
  DivisionNodeAdapter,
  OrderNodeAdapter,
  OrgNodeAdapter,
  PaginationNodeAdapter,
  PanoramaEdgeView,
  RootNodeAdapter,
  VehicleNodeAdapter,
} from './PanoramaNodes'
import { HEALTH_COLOR, type DraftOverlay, type Selection } from './model'

const NODE_TYPES: NodeTypes = {
  root: RootNodeAdapter,
  division: DivisionNodeAdapter,
  dept: DeptNodeAdapter,
  org: OrgNodeAdapter,
  vehicle: VehicleNodeAdapter,
  pagination: PaginationNodeAdapter,
  order: OrderNodeAdapter,
}

const EDGE_TYPES: EdgeTypes = {
  panorama: PanoramaEdgeView,
}

/**
 * 视口聚焦请求：
 * - nodeIds：聚焦这些节点（为空则适配全部）
 * - branchOf：聚焦「该节点 + 其父节点 + 其直接子节点」，用于逐级展开时把当前分支摆到画面正中
 */
export interface FocusRequest {
  nodeIds: string[]
  branchOf?: string
  seq: number
}

/** 浮层占用：画布四周被目录面板、抽屉、工具条与确认栏遮住的像素 */
export type CanvasInsets = Insets

interface Props {
  nodes: PanoramaNode[]
  edges: PanoramaEdge[]
  actions: PanoramaCanvasActions
  onSelect: (sel: Selection | null) => void
  onExpandPreset: (level: 'dept' | 'org' | 'root') => void
  onlyAbnormal: boolean
  onToggleOnlyAbnormal: () => void
  insets: { left: number; right: number }
  focusRequest: FocusRequest | null
  draftOverlay: DraftOverlay | null
  committing: boolean
  onCommitDraft: () => void
  onCancelDraft: () => void
  onFocusDraft: () => void
}

const TOOLBAR_H = 60
const DRAFT_BAR_H = 76

function CanvasInner({
  nodes,
  edges,
  actions,
  onSelect,
  onExpandPreset,
  onlyAbnormal,
  onToggleOnlyAbnormal,
  insets,
  focusRequest,
  draftOverlay,
  committing,
  onCommitDraft,
  onCancelDraft,
  onFocusDraft,
}: Props) {
  const rf = useReactFlow<PanoramaNode, PanoramaEdge>()
  const wrapRef = useRef<HTMLDivElement>(null)
  const lastSeq = useRef<number>(-1)
  /** 最近一次聚焦目标，抽屉开合 / 窗口缩放时按同一目标重新居中 */
  const lastTarget = useRef<FocusRequest | null>(null)

  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const edgesRef = useRef(edges)
  edgesRef.current = edges

  const fullInsets = useMemo<Insets>(
    () => ({
      top: TOOLBAR_H,
      left: insets.left + 12,
      right: insets.right + 12,
      bottom: (draftOverlay ? DRAFT_BAR_H + 20 : 0) + 16,
    }),
    [insets.left, insets.right, draftOverlay],
  )
  const insetsRef = useRef(fullInsets)
  insetsRef.current = fullInsets

  const resolveTargets = useCallback((req: FocusRequest | null): PanoramaNode[] => {
    const all = nodesRef.current
    if (!req) return all
    const ids = new Set(req.nodeIds)
    if (req.branchOf) {
      ids.add(req.branchOf)
      for (const e of edgesRef.current) {
        if (e.data?.kind !== 'hierarchy') continue
        if (e.source === req.branchOf) ids.add(e.target)
        if (e.target === req.branchOf) ids.add(e.source)
      }
    }
    const picked = ids.size ? all.filter((n) => ids.has(n.id)) : all
    return picked.length ? picked : all
  }, [])

  const fitTo = useCallback(
    (req: FocusRequest | null, duration = 420) => {
      const el = wrapRef.current
      if (!el || !el.clientWidth || !el.clientHeight) return
      const picked = resolveTargets(req)
      const box = unionBox(picked.map(panoramaNodeBox))
      if (!box) return
      const few = picked.length <= 2
      const vp = viewportForBox(box, { width: el.clientWidth, height: el.clientHeight }, insetsRef.current, {
        minZoom: 0.18,
        maxZoom: few ? 0.95 : 1.05,
        pad: few ? 80 : 36,
      })
      void rf.setViewport(vp, { duration })
    },
    [rf, resolveTargets],
  )

  // 外部聚焦请求（等节点重建完成后再计算）
  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastSeq.current) return
    lastSeq.current = focusRequest.seq
    lastTarget.current = focusRequest.nodeIds.length || focusRequest.branchOf ? focusRequest : null
    const t = setTimeout(() => fitTo(lastTarget.current, 460), 70)
    return () => clearTimeout(t)
  }, [focusRequest, fitTo])

  // 初次有数据时自动居中
  const didInitFit = useRef(false)
  useEffect(() => {
    if (didInitFit.current || nodes.length === 0) return
    didInitFit.current = true
    const t = setTimeout(() => fitTo(null, 0), 60)
    return () => clearTimeout(t)
  }, [nodes.length, fitTo])

  // 抽屉 / 目录 / 确认栏开合：按最近目标重新居中，保证焦点节点始终落在可视区中央
  const insetKey = `${fullInsets.left}|${fullInsets.right}|${fullInsets.bottom}`
  const prevInsetKey = useRef(insetKey)
  useEffect(() => {
    if (prevInsetKey.current === insetKey) return
    prevInsetKey.current = insetKey
    const t = setTimeout(() => fitTo(lastTarget.current, 320), 40)
    return () => clearTimeout(t)
  }, [insetKey, fitTo])

  // 容器尺寸变化
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    let t: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t)
      t = setTimeout(() => fitTo(lastTarget.current, 200), 120)
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      if (t) clearTimeout(t)
    }
  }, [fitTo])

  const handleNodeClick = useCallback(
    (_: unknown, node: Node) => {
      const d = node.data as PanoramaNode['data']
      if (d.kind === 'pagination' || ('isGhost' in d && d.isGhost)) return
      if (d.kind === 'root') onSelect({ kind: 'root' })
      else if (d.kind === 'division') onSelect({ kind: 'division', division: d.division })
      else if (d.kind === 'dept') onSelect({ kind: 'dept', deptKey: d.deptKey })
      else if (d.kind === 'org') onSelect({ kind: 'org', orgId: d.orgId })
      else if (d.kind === 'vehicle') onSelect({ kind: 'vehicle', vehicleId: d.vehicleId })
      else if (d.kind === 'order') onSelect({ kind: 'order', orderId: d.orderId })
    },
    [onSelect],
  )

  const fitAll = () => {
    lastTarget.current = null
    fitTo(null, 380)
  }

  const toolBtn = 'whitespace-nowrap rounded-lg px-2.5 py-1 text-ink-300 transition-colors hover:bg-glow-azure/15 hover:text-ink-100'

  return (
    <PanoramaActionsContext.Provider value={actions}>
      <div ref={wrapRef} className="relative h-full w-full">
        <ReactFlow<PanoramaNode, PanoramaEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onNodeClick={handleNodeClick}
          onPaneClick={() => onSelect(null)}
          minZoom={0.18}
          maxZoom={1.5}
          nodesConnectable={false}
          elementsSelectable
          className="trace-flow"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="rgba(120,170,255,0.16)" />
        </ReactFlow>

        {/* 顶部居中浮动工具条：始终居中于「可视区」，自动避让左侧目录与右侧抽屉 */}
        <div
          className="pointer-events-none absolute top-3 z-10 flex justify-center"
          style={{ left: fullInsets.left, right: fullInsets.right, transition: 'left 0.25s ease, right 0.25s ease' }}
        >
          <div className="trace-toolbar pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1 p-1.5 text-[11.5px]">
            <button type="button" onClick={() => onExpandPreset('root')} className={toolBtn} title="收起全部分支">
              总览
            </button>
            <button type="button" onClick={() => onExpandPreset('dept')} className={toolBtn}>
              展开板块
            </button>
            <button type="button" onClick={() => onExpandPreset('org')} className={toolBtn} title="一次展开全部项目（节点较多）">
              展开全部项目
            </button>
            <span className="mx-0.5 h-3.5 w-px bg-white/10" />
            <button
              type="button"
              onClick={onToggleOnlyAbnormal}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 transition-colors ${
                onlyAbnormal ? 'bg-state-warn/20 text-state-warn ring-1 ring-state-warn/40' : 'text-ink-300 hover:bg-glow-azure/15 hover:text-ink-100'
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-state-warn" />
              只看异常
            </button>
            {draftOverlay && (
              <button
                type="button"
                onClick={onFocusDraft}
                className="whitespace-nowrap rounded-lg bg-glow-cyan/15 px-2.5 py-1 font-medium text-glow-cyan ring-1 ring-glow-cyan/35 hover:bg-glow-cyan/25"
              >
                聚焦预演范围
              </button>
            )}
            <span className="mx-0.5 h-3.5 w-px bg-white/10" />
            <span className="hidden items-center gap-2.5 px-1.5 text-[10.5px] text-ink-500 lg:flex">
              {(
                [
                  ['green', '正常'],
                  ['yellow', '关注'],
                  ['red', '预警'],
                ] as const
              ).map(([k, label]) => (
                <span key={k} className="flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEALTH_COLOR[k] }} />
                  {label}
                </span>
              ))}
            </span>
            <button type="button" className="trace-tool-btn !h-7 !w-7" title="适配全部节点" onClick={fitAll}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
              </svg>
            </button>
          </div>
        </div>

        {/* 预演确认栏：贴底居中于可视区，高度已计入视口留白，不遮挡受影响节点 */}
        {draftOverlay && (
          <div
            className="pointer-events-none absolute bottom-3 z-20 flex justify-center"
            style={{ left: fullInsets.left, right: fullInsets.right, transition: 'left 0.25s ease, right 0.25s ease' }}
          >
            <div
              className="pointer-events-auto flex max-w-[720px] items-center gap-3 rounded-2xl border border-glow-cyan/35 bg-space-900/92 px-4 py-2.5 shadow-[0_18px_44px_-16px_rgba(94,234,212,0.35)] backdrop-blur-xl"
              style={{ minHeight: DRAFT_BAR_H - 20 }}
            >
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-glow-cyan opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-glow-cyan" />
              </span>
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[12.5px] font-medium text-ink-100" title={draftOverlay.impactSummary}>
                  {draftOverlay.impactSummary}
                </div>
                <div className="mt-0.5 text-[10.5px] text-ink-500">预演中 · 尚未写入台账 · 历史维修记录不受影响</div>
              </div>
              <div className="ml-2 flex shrink-0 items-center gap-2">
                <button type="button" disabled={committing} onClick={onCancelDraft} className="btn btn-ghost h-8 px-3 text-[12px]">
                  取消
                </button>
                <button type="button" disabled={committing} onClick={onCommitDraft} className="btn btn-primary h-8 px-3.5 text-[12px]">
                  {committing ? '正在保存…' : '确认调整'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PanoramaActionsContext.Provider>
  )
}

export function PanoramaCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  )
}
