import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  BaseEdge,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  getBezierPath,
  getViewportForBounds,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { RepairOrder } from '../../api/types'
import {
  EDGES,
  REPLAY_ORDER,
  STATE_COLOR,
  STEPS,
  buildStandbyData,
  buildStepData,
  fmtMs,
  type NodeState,
  type StepKey,
  type StepNodeData,
} from './model'
import { StepIcon } from './StepIcon'
import { AlertBadge, PassBadge } from './Alerts'
import { useTechMode } from './techMode'

const X_GAP = 244
const Y_GAP = 150
const NODE_W = 204
const NODE_H = 136

type StepNode = Node<StepNodeData, 'step'>
type FlowEdgeData = { color: string; live: boolean; dashed: boolean; standby: boolean; active: boolean }
type FlowEdge = Edge<FlowEdgeData, 'flow'>

const STATE_WORD: Record<NodeState, string> = { ok: '通过', warn: '需关注', bad: '拦截', skip: '未涉及', idle: '待机' }

/* ------------------------------------------------------------------ */
/* 节点：查了什么 → 结论 → 预警徽章；技术信息仅在开关打开时出现           */
/* ------------------------------------------------------------------ */
const StepNodeView = memo(function StepNodeView({ data }: NodeProps<StepNode>) {
  const { tech } = useTechMode()
  const color = STATE_COLOR[data.state]
  const pending = data.phase === 'pending'
  const active = data.phase === 'active'
  const skip = data.state === 'skip'
  const alerts = data.alerts ?? []
  return (
    <div
      className={`trace-node group ${pending ? 'is-pending' : ''} ${active ? 'is-active' : ''} ${data.selected ? 'is-selected' : ''} ${skip ? 'is-skip' : ''} ${data.standby ? 'is-standby' : ''}`}
      style={{ width: NODE_W, ['--node-c' as string]: color }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <Handle type="source" position={Position.Right} className="trace-handle" />
      {active && <span className="trace-node-halo" />}
      <div className="flex items-center gap-2.5 px-3 pt-2.5">
        <span className="trace-node-icon grid h-7 w-7 shrink-0 place-items-center rounded-lg">
          <StepIcon k={data.key} size={15} />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[13px] font-medium text-ink-100">{data.title}</div>
          {tech ? (
            <div className="truncate font-mono text-[9px] text-glow-cyan/80">{data.tech.fn ?? data.en}</div>
          ) : (
            <div className="truncate text-[10.5px] text-ink-500">{data.standby ? '待机' : `查：${data.input}`}</div>
          )}
        </div>
        <span className="trace-lamp ml-auto" />
      </div>
      <div className="px-3 pb-1 pt-2">
        <div className="truncate text-[16px] font-semibold leading-tight tracking-wide" style={{ color: data.standby ? '#7b8fb3' : skip ? '#4a5d80' : alerts.length ? color : '#e8f1ff' }}>
          {data.headline}
        </div>
        {data.sub && <div className="mt-0.5 truncate text-[11px] text-ink-500">{data.sub}</div>}
      </div>
      {!data.standby && (alerts.length > 0 || data.pass) && (
        <div className="flex flex-wrap gap-1 px-3 pb-1.5 pt-0.5">
          {alerts.slice(0, 2).map((a, i) => (
            <AlertBadge key={i} a={a} size="sm" />
          ))}
          {alerts.length > 2 && <span className="h-[19px] rounded-md bg-white/[0.06] px-1.5 text-[10.5px] leading-[19px] text-ink-300">+{alerts.length - 2}</span>}
          {!alerts.length && data.pass && <PassBadge size="sm" />}
        </div>
      )}
      {tech && data.dots && data.dots.length > 0 && (
        <div className="flex flex-wrap gap-1 px-3 pb-1">
          {data.dots.slice(0, 16).map((s, i) => (
            <span key={i} className="h-1.5 w-3 rounded-full" style={{ background: STATE_COLOR[s], boxShadow: `0 0 6px ${STATE_COLOR[s]}` }} />
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 border-t border-white/[0.05] px-3 py-1.5 text-[10px]">
        <span className="shrink-0" style={{ color: data.standby ? '#4a5d80' : color }}>{STATE_WORD[data.state]}</span>
        {tech && <span className="truncate font-mono text-ink-500 tabular-nums" title={data.tech.extra}>{data.tech.timing ?? data.tech.extra ?? ''}</span>}
      </div>
      {tech && !data.standby && data.tech.extra && data.tech.timing && (
        <div className="truncate px-3 pb-1.5 font-mono text-[9.5px] text-ink-700">{data.tech.extra}</div>
      )}
    </div>
  )
})

/* ------------------------------------------------------------------ */
/* 连线：底轨 + 流动虚线 + 光点粒子                                     */
/* ------------------------------------------------------------------ */
const FlowEdgeView = memo(function FlowEdgeView(props: EdgeProps<FlowEdge>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props
  const [path] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, curvature: 0.35 })
  const c = data?.color ?? '#338ced'
  return (
    <>
      <BaseEdge id={id} path={path} style={{ stroke: 'rgba(120,170,255,0.10)', strokeWidth: 2 }} />
      {data?.live && (
        <>
          <path d={path} fill="none" stroke={c} strokeOpacity={data.dashed ? 0.35 : 0.55} strokeWidth={data.dashed ? 1.2 : 1.8} strokeDasharray={data.dashed ? '3 6' : undefined} />
          {!data.dashed && (
            <path d={path} fill="none" stroke={c} strokeWidth={2.4} strokeLinecap="round" className="trace-flow-dash" style={{ filter: `drop-shadow(0 0 4px ${c})` }} />
          )}
        </>
      )}
      {data?.standby && <path d={path} fill="none" stroke="#338ced" strokeOpacity={0.25} strokeWidth={1.4} strokeDasharray="2 7" className="trace-flow-dash slow" />}
      {(data?.active || data?.standby || (data?.live && !data.dashed)) && (
        <circle r={data?.active ? 4 : 2.6} fill={data?.standby ? '#5eead4' : c} style={{ filter: `drop-shadow(0 0 6px ${data?.standby ? '#5eead4' : c})` }} opacity={data?.standby ? 0.55 : 1}>
          <animateMotion dur={data?.standby ? '4.8s' : data?.active ? '0.9s' : '2.6s'} repeatCount="indefinite" path={path} />
        </circle>
      )}
    </>
  )
})

const nodeTypes = { step: StepNodeView }
const edgeTypes = { flow: FlowEdgeView }

/* ------------------------------------------------------------------ */
/* 回放节拍：按真实耗时比例压缩                                         */
/* ------------------------------------------------------------------ */
function beatDurations(order: RepairOrder | null): number[] {
  if (!order) return REPLAY_ORDER.map(() => 600)
  const trace = order.agent_trace ?? []
  const toolMs = (tool: string) => {
    const xs = trace.filter((s) => s.tool === tool)
    const llm = new Map<number, number>()
    xs.forEach((s) => typeof s.llm_ms === 'number' && llm.set(s.round, s.llm_ms))
    return xs.reduce((a, s) => a + (s.duration_ms ?? 0), 0) + [...llm.values()].reduce((a, b) => a + b, 0)
  }
  const real: Record<StepKey, number> = {
    intake: 0,
    lock: toolMs('find_vehicle'),
    catalog: toolMs('get_vehicle_catalog'),
    cross: toolMs('search_other_suppliers'),
    web: toolMs('web_price_search'),
    final: toolMs('__final_response__'),
    redline: 0,
    lifecycle: 0,
    verdict: 0,
    persist: 0,
  }
  const beats = REPLAY_ORDER.map((ks) => Math.max(...ks.map((k) => real[k])))
  const total = beats.reduce((a, b) => a + b, 0) || 1
  return beats.map((ms) => Math.min(1500, Math.max(380, (ms / total) * 4200)))
}

export function totalReasoningMs(order: RepairOrder | null): number | null {
  if (!order?.agent_trace?.length) return null
  const llm = new Map<number, number>()
  let tool = 0
  for (const s of order.agent_trace) {
    if (s.tool === '__final_response__') llm.set(s.round, s.duration_ms ?? 0)
    else {
      if (typeof s.llm_ms === 'number') llm.set(s.round, s.llm_ms)
      if (s.tool !== '__human_approval__') tool += s.duration_ms ?? 0
    }
  }
  return [...llm.values()].reduce((a, b) => a + b, 0) + tool
}

const AUTO_REPLAY_KEY = 'fv2.autoReplay'

function readAutoReplayPref(): boolean {
  try {
    return localStorage.getItem(AUTO_REPLAY_KEY) === '1'
  } catch {
    return false
  }
}

interface CanvasProps {
  order: RepairOrder | null
  selected: StepKey | null
  onSelect: (k: StepKey | null) => void
  /** 改变此值将触发重播（如审批后） */
  replayToken?: string
  /** 右侧详情抽屉打开时为其让出空间 */
  drawerOpen?: boolean
}

function CanvasInner({ order, selected, onSelect, replayToken, drawerOpen }: CanvasProps) {
  const rf = useReactFlow()
  const { tech } = useTechMode()
  const standby = !order
  const data = useMemo(() => (order ? buildStepData(order) : buildStandbyData()), [order])
  const beats = useMemo(() => beatDurations(order), [order])
  const [autoReplay, setAutoReplay] = useState<boolean>(readAutoReplayPref)
  const autoReplayRef = useRef<boolean>(autoReplay)
  const [cursor, setCursor] = useState(() => (standby || !readAutoReplayPref() ? REPLAY_ORDER.length : 0))
  const [playing, setPlaying] = useState(() => !standby && readAutoReplayPref())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const toggleAutoReplay = useCallback(() => {
    const next = !autoReplayRef.current
    autoReplayRef.current = next
    setAutoReplay(next)
    try {
      localStorage.setItem(AUTO_REPLAY_KEY, next ? '1' : '0')
    } catch {
      // ignore storage errors
    }
    if (!next) {
      setPlaying(false)
      setCursor(REPLAY_ORDER.length)
    }
  }, [])

  // 换单：默认直接完整展示结果；仅开启「自动回放」时逐步播放
  const orderId = order?.id ?? null
  useEffect(() => {
    if (!orderId || !autoReplayRef.current) {
      setCursor(REPLAY_ORDER.length)
      setPlaying(false)
      return
    }
    setCursor(0)
    setPlaying(true)
  }, [orderId])

  // 审批等就地更新：仅开启「自动回放」时重播最后一拍，否则直接展示完整结果
  const firstToken = useRef(true)
  useEffect(() => {
    if (firstToken.current) {
      firstToken.current = false
      return
    }
    if (!replayToken || !orderId) return
    if (!autoReplayRef.current) {
      setCursor(REPLAY_ORDER.length)
      setPlaying(false)
      return
    }
    setCursor(REPLAY_ORDER.length - 1)
    setPlaying(true)
  }, [replayToken, orderId])

  useEffect(() => {
    if (!playing) return
    if (cursor >= REPLAY_ORDER.length) {
      setPlaying(false)
      return
    }
    timer.current = setTimeout(() => setCursor((c) => c + 1), beats[cursor] ?? 600)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [playing, cursor, beats])

  const phaseOf = useCallback(
    (k: StepKey): StepNodeData['phase'] => {
      const idx = REPLAY_ORDER.findIndex((ks) => ks.includes(k))
      if (idx < cursor) return 'done'
      return idx === cursor && playing ? 'active' : 'pending'
    },
    [cursor, playing],
  )

  const nodes: StepNode[] = useMemo(
    () =>
      STEPS.map((s) => ({
        id: s.key,
        type: 'step' as const,
        position: { x: s.col * X_GAP, y: s.row * Y_GAP },
        data: { ...data[s.key], phase: standby ? 'done' : phaseOf(s.key), selected: selected === s.key },
        draggable: true,
        selectable: true,
      })),
    [data, phaseOf, selected, standby],
  )

  const edges: FlowEdge[] = useMemo(
    () =>
      EDGES.map(([a, b]) => {
        const pa = phaseOf(a)
        const pb = phaseOf(b)
        const tgt = data[b]
        const skip = tgt.state === 'skip' || data[a].state === 'skip'
        return {
          id: `${a}-${b}`,
          source: a,
          target: b,
          type: 'flow' as const,
          data: {
            color: STATE_COLOR[tgt.state === 'skip' ? 'skip' : tgt.state],
            live: !standby && pa === 'done' && pb !== 'pending',
            dashed: skip,
            standby,
            active: !standby && pa === 'done' && pb === 'active' && !skip,
          },
        }
      }),
    [data, phaseOf, standby],
  )

  // 视口适配：拓扑坐标固定，直接按已知包围盒计算，不依赖节点实测尺寸（回放缩放/抽屉开合时更稳定）
  const wrapRef = useRef<HTMLDivElement>(null)
  const fit = useCallback(
    (duration = 0) => {
      const el = wrapRef.current
      if (!el || !el.clientWidth || !el.clientHeight) return
      const maxCol = Math.max(...STEPS.map((s) => s.col))
      const bounds = { x: 0, y: -Y_GAP, width: maxCol * X_GAP + NODE_W, height: Y_GAP * 2 + NODE_H }
      const right = drawerOpen ? 430 : 48
      const vp = getViewportForBounds(bounds, el.clientWidth - right + 48, el.clientHeight, 0.35, 1.25, { x: '48px', y: '64px' })
      void rf.setViewport(vp, { duration })
    },
    [rf, drawerOpen],
  )
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    let t: ReturnType<typeof setTimeout> | null = null
    const ro = new ResizeObserver(() => {
      if (t) clearTimeout(t)
      t = setTimeout(() => fit(250), 60)
    })
    ro.observe(el)
    fit()
    return () => {
      ro.disconnect()
      if (t) clearTimeout(t)
    }
  }, [fit])

  const total = totalReasoningMs(order)
  const progress = Math.min(1, cursor / REPLAY_ORDER.length)

  return (
    <div ref={wrapRef} className="h-full w-full">
    <ReactFlow<StepNode, FlowEdge>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeClick={(_, n) => onSelect(n.id as StepKey)}
      onPaneClick={() => onSelect(null)}
      minZoom={0.35}
      maxZoom={1.6}
      nodesConnectable={false}
      className="trace-flow"
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="rgba(120,170,255,0.16)" />

      {/* 回放控制条 */}
      <Panel position="top-left" className="!m-3">
        <div className="trace-toolbar flex items-center gap-1.5 p-1.5">
          <button
            className="trace-tool-btn"
            disabled={standby}
            title={playing ? '暂停' : '播放推理回放'}
            onClick={() => {
              if (cursor >= REPLAY_ORDER.length) setCursor(0)
              setPlaying((p) => !p)
            }}
          >
            {playing ? (
              <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2" y="1.5" width="2.6" height="9" rx="0.8" fill="currentColor" /><rect x="7.4" y="1.5" width="2.6" height="9" rx="0.8" fill="currentColor" /></svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 1.6v8.8L10.4 6z" fill="currentColor" /></svg>
            )}
          </button>
          <button
            className="trace-tool-btn"
            disabled={standby}
            title="从头回放"
            onClick={() => {
              setCursor(0)
              setPlaying(true)
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
          </button>
          <div className="mx-1.5 flex items-center gap-[3px]">
            {REPLAY_ORDER.map((ks, i) => (
              <button
                key={i}
                disabled={standby}
                title={ks.map((k) => STEPS.find((s) => s.key === k)?.title).join(' / ')}
                onClick={() => {
                  setPlaying(false)
                  setCursor(i + 1)
                }}
                className="h-[18px] w-[14px] rounded-[3px] transition-all duration-300"
                style={{
                  background: standby ? 'rgba(51,140,237,0.15)' : i < cursor ? STATE_COLOR[data[ks[0]].state === 'skip' && ks[1] ? data[ks[1]].state : data[ks[0]].state] : 'rgba(120,170,255,0.12)',
                  opacity: standby ? 1 : i < cursor ? 0.9 : 1,
                  boxShadow: i === cursor && playing ? '0 0 0 1px #5eead4, 0 0 10px #5eead4' : undefined,
                }}
              />
            ))}
          </div>
          <div className="pr-1.5 text-[11px] tabular-nums text-ink-500">
            {standby ? '待机' : tech ? <span className="font-mono">{total !== null ? `Σ ${fmtMs(total)}` : '—'}</span> : playing ? '回放中' : '完整视图'}
          </div>
          {!standby && playing && (
            <button
              type="button"
              className="rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] text-ink-200 transition-colors hover:bg-white/[0.12] hover:text-ink-100"
              title="跳过回放，直接展示全部结果"
              onClick={() => {
                setPlaying(false)
                setCursor(REPLAY_ORDER.length)
              }}
            >
              跳过
            </button>
          )}
          <span className="mx-0.5 h-3.5 w-px bg-white/10" />
          <button
            type="button"
            onClick={toggleAutoReplay}
            title="切换工单时是否自动逐步回放分析过程（默认关闭，直接看完整结果）"
            className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] transition-colors ${
              autoReplay
                ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/35'
                : 'text-ink-500 hover:bg-white/[0.06] hover:text-ink-300'
            }`}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ background: autoReplay ? '#5eead4' : '#4a5d80', boxShadow: autoReplay ? '0 0 6px #5eead4' : undefined }}
            />
            自动回放
          </button>
        </div>
        {!standby && (
          <div className="mt-1 h-px overflow-hidden rounded bg-white/[0.04]">
            <div className="h-full bg-gradient-to-r from-glow-azure to-glow-cyan transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
      </Panel>

      <Panel position="top-right" className="!m-3">
        <div className="trace-toolbar flex items-center gap-3 px-3 py-2 text-[10.5px] text-ink-500">
          {(['ok', 'warn', 'bad', 'skip'] as NodeState[]).map((s) => (
            <span key={s} className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATE_COLOR[s], boxShadow: s !== 'skip' ? `0 0 6px ${STATE_COLOR[s]}` : undefined }} />
              {STATE_WORD[s]}
            </span>
          ))}
          <span className="h-3 w-px bg-white/10" />
          <button className="text-ink-300 hover:text-glow-cyan" title="适配视图" onClick={() => fit(400)}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
          </button>
        </div>
      </Panel>
    </ReactFlow>
    </div>
  )
}

export function FlowCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  )
}
