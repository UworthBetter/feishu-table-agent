import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type Node,
  type NodeTypes,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { PanoramaActionsContext, type PanoramaCanvasActions } from './canvasContext'
import type { PanoramaEdge, PanoramaNode } from './layout'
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

export interface FocusRequest {
  nodeIds: string[]
  seq: number
}

interface Props {
  nodes: PanoramaNode[]
  edges: PanoramaEdge[]
  actions: PanoramaCanvasActions
  onSelect: (sel: Selection | null) => void
  onExpandPreset: (level: 'dept' | 'org' | 'root') => void
  onlyAbnormal: boolean
  onToggleOnlyAbnormal: () => void
  drawerOpen: boolean
  focusRequest: FocusRequest | null
  draftOverlay: DraftOverlay | null
  committing: boolean
  onCommitDraft: () => void
  onCancelDraft: () => void
  onFocusDraft: () => void
}

function CanvasInner({
  nodes,
  edges,
  actions,
  onSelect,
  onExpandPreset,
  onlyAbnormal,
  onToggleOnlyAbnormal,
  drawerOpen,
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

  const fitNodes = useCallback(
    (targetIds?: string[], duration = 420) => {
      const el = wrapRef.current
      if (!el || !el.clientWidth || !el.clientHeight) return
      const picked = targetIds?.length ? nodes.filter((n) => targetIds.includes(n.id)) : nodes
      if (!picked.length) return
      void rf.fitView({
        nodes: picked.map((n) => ({ id: n.id })),
        padding: picked.length <= 2 ? 0.45 : 0.2,
        maxZoom: 1.08,
        minZoom: 0.2,
        duration,
      })
    },
    [nodes, rf],
  )

  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastSeq.current) return
    lastSeq.current = focusRequest.seq
    const t = setTimeout(() => fitNodes(focusRequest.nodeIds, 420), 60)
    return () => clearTimeout(t)
  }, [focusRequest, fitNodes])

  // 初次有数据时自动适配视图
  const didInitFit = useRef(false)
  useEffect(() => {
    if (didInitFit.current || nodes.length === 0) return
    didInitFit.current = true
    const t = setTimeout(() => fitNodes(undefined, 250), 80)
    return () => clearTimeout(t)
  }, [nodes.length, fitNodes])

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

  const ctxVal = useMemo(() => actions, [actions])

  return (
    <PanoramaActionsContext.Provider value={ctxVal}>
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

          {/* 顶部浮动工具栏与图例（自动避让右侧抽屉，永不重叠） */}
          <Panel
            position="top-left"
            className="!m-3 flex flex-wrap items-start justify-between gap-2 pointer-events-none"
            style={{ right: drawerOpen ? 424 : 12, transition: 'right 0.25s ease' }}
          >
            <div className="trace-toolbar pointer-events-auto flex flex-wrap items-center gap-1.5 p-1.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => onExpandPreset('root')}
                className="whitespace-nowrap rounded-lg px-2.5 py-1 text-ink-300 transition-colors hover:bg-glow-azure/15 hover:text-ink-100"
              >
                收起到事业部
              </button>
              <button
                type="button"
                onClick={() => onExpandPreset('dept')}
                className="whitespace-nowrap rounded-lg px-2.5 py-1 text-ink-300 transition-colors hover:bg-glow-azure/15 hover:text-ink-100"
              >
                展开到板块
              </button>
              <button
                type="button"
                onClick={() => onExpandPreset('org')}
                className="whitespace-nowrap rounded-lg px-2.5 py-1 text-ink-300 transition-colors hover:bg-glow-azure/15 hover:text-ink-100"
              >
                展开到项目
              </button>
              <span className="h-3.5 w-px bg-white/10" />
              <button
                type="button"
                onClick={onToggleOnlyAbnormal}
                className={`whitespace-nowrap flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors ${
                  onlyAbnormal
                    ? 'bg-state-warn/20 text-state-warn ring-1 ring-state-warn/40'
                    : 'text-ink-300 hover:bg-glow-azure/15 hover:text-ink-100'
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-state-warn" />
                仅看异常分支
              </button>
              {draftOverlay && (
                <>
                  <span className="h-3.5 w-px bg-white/10" />
                  <button
                    type="button"
                    onClick={onFocusDraft}
                    className="whitespace-nowrap rounded-lg bg-glow-cyan/15 px-2.5 py-1 font-medium text-glow-cyan ring-1 ring-glow-cyan/35 hover:bg-glow-cyan/25"
                  >
                    聚焦预演范围
                  </button>
                </>
              )}
            </div>

            <div className="trace-toolbar pointer-events-auto flex shrink-0 items-center gap-3 px-3 py-2 text-[10.5px] text-ink-500">
              <span className="whitespace-nowrap flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEALTH_COLOR.green }} />
                正常
              </span>
              <span className="whitespace-nowrap flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEALTH_COLOR.yellow }} />
                需关注
              </span>
              <span className="whitespace-nowrap flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: HEALTH_COLOR.red }} />
                异常预警
              </span>
              <span className="hidden whitespace-nowrap items-center gap-1.5 sm:flex">
                <span className="h-1.5 w-3 rounded-full bg-state-serious" />
                报修当时归属
              </span>
              <span className="h-3 w-px bg-white/10" />
              <button
                type="button"
                className="text-ink-300 hover:text-glow-cyan"
                title="适配全部节点"
                onClick={() => fitNodes(undefined, 380)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </svg>
              </button>
            </div>
          </Panel>
        </ReactFlow>

        {/* 预演横幅 */}
        {draftOverlay && (
          <div
            className="pointer-events-auto absolute bottom-4 left-4 z-20 max-w-[660px] rounded-2xl border border-glow-cyan/40 bg-space-900/92 px-4 py-3 shadow-[0_20px_50px_-15px_rgba(94,234,212,0.35)] backdrop-blur-xl"
            style={{ right: drawerOpen ? 428 : 'auto' }}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="chip bg-glow-cyan/15 text-glow-cyan">变更预演中 · 尚未写入正式台账</span>
              <span className="text-[12.5px] font-medium text-ink-100">{draftOverlay.impactSummary}</span>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                disabled={committing}
                onClick={onCommitDraft}
                className="btn btn-primary h-8 px-3.5 text-[12px]"
              >
                {committing ? '正在落库…' : '确认正式落库'}
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={onCancelDraft}
                className="btn btn-ghost h-8 px-3 text-[12px]"
              >
                取消预演
              </button>
              <span className="ml-auto text-[11px] text-ink-500">已高亮受影响组织与车辆 · 历史维修快照不受改动</span>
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
