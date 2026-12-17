import { memo } from 'react'
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  getBezierPath,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react'
import type { HealthCounts } from '../../api/types'
import { fmtFen } from '../../lib/format'
import { usePanoramaActions } from './canvasContext'
import type {
  DeptNodeData,
  DivisionNodeData,
  OrderNodeData,
  OrgNodeData,
  PanoramaEdge,
  PaginationNodeData,
  PreviewTone,
  RootNodeData,
  VehicleNodeData,
} from './layout'
import { HEALTH_COLOR, ORG_STATUS_LABEL, sumHealthCounts } from './model'

const TONE_COLOR: Record<PreviewTone, string> = {
  cyan: '#5eead4',
  warn: '#f5b301',
  bad: '#f43f5e',
  good: '#22c55e',
}

function HealthBar({ counts }: { counts: HealthCounts }) {
  const { green, yellow, red, total } = sumHealthCounts(counts)
  if (total === 0) {
    return <div className="h-1.5 w-full rounded-full bg-white/[0.06]" />
  }
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
      {red > 0 && <span style={{ width: `${(red / total) * 100}%`, background: HEALTH_COLOR.red }} />}
      {yellow > 0 && <span style={{ width: `${(yellow / total) * 100}%`, background: HEALTH_COLOR.yellow }} />}
      {green > 0 && <span style={{ width: `${(green / total) * 100}%`, background: HEALTH_COLOR.green }} />}
    </div>
  )
}

function HealthDots({ counts }: { counts: HealthCounts }) {
  const { green, yellow, red } = sumHealthCounts(counts)
  return (
    <div className="flex items-center gap-2.5 font-mono text-[10.5px] tabular-nums">
      {red > 0 && (
        <span className="flex items-center gap-1 text-state-critical">
          <span className="h-1.5 w-1.5 rounded-full bg-state-critical" />
          {red}
        </span>
      )}
      {yellow > 0 && (
        <span className="flex items-center gap-1 text-state-warn">
          <span className="h-1.5 w-1.5 rounded-full bg-state-warn" />
          {yellow}
        </span>
      )}
      <span className="flex items-center gap-1 text-state-good">
        <span className="h-1.5 w-1.5 rounded-full bg-state-good" />
        {green}
      </span>
    </div>
  )
}

function ExpandPill({
  expanded,
  label,
  onClick,
}: {
  expanded: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={`nodrag nopan flex h-6 items-center gap-1 rounded-lg px-2 text-[10.5px] font-medium transition-colors ${
        expanded
          ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/30'
          : 'bg-glow-azure/10 text-ink-300 hover:bg-glow-azure/20 hover:text-ink-100'
      }`}
    >
      <span>{label}</span>
      <span className="font-mono text-[11px] leading-none">{expanded ? '−' : '+'}</span>
    </button>
  )
}

function PreviewChip({ badge }: { badge: { text: string; tone: PreviewTone } }) {
  const c = TONE_COLOR[badge.tone]
  return (
    <span
      className="inline-flex max-w-full items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10px] font-semibold"
      style={{ color: c, background: `${c}20`, border: `1px solid ${c}55` }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} />
      <span className="truncate">{badge.text}</span>
    </span>
  )
}

export const RootNodeView = memo(function RootNodeView({ data }: { data: RootNodeData }) {
  return (
    <div
      className={`pano-node w-[224px] p-3.5 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''}`}
      style={{ ['--node-c' as string]: '#5eead4' }}
    >
      <Handle type="source" position={Position.Right} className="trace-handle" />
      <div className="flex items-center justify-between">
        <span className="text-[10px] tracking-[0.22em] text-glow-cyan">集团总览</span>
        <span className="trace-lamp" />
      </div>
      <div className="mt-1 text-[16px] font-semibold text-ink-100">永联全车队</div>
      <div className="mt-1.5 flex items-baseline gap-3 text-[11.5px] text-ink-300">
        <span>
          <strong className="font-mono text-[14px] text-ink-100">{data.totalOrgs}</strong> 组织
        </span>
        <span>
          <strong className="font-mono text-[14px] text-glow-cyan">{data.totalVehicles}</strong> 辆车
        </span>
      </div>
      <div className="mt-2.5 space-y-1.5">
        <HealthBar counts={data.healthCounts} />
        <HealthDots counts={data.healthCounts} />
      </div>
    </div>
  )
})

export const DivisionNodeView = memo(function DivisionNodeView({ data }: { data: DivisionNodeData }) {
  const { toggleDivision } = usePanoramaActions()
  const hasRed = (data.healthCounts.red ?? 0) > 0
  const hasWarn = (data.healthCounts.yellow ?? 0) > 0
  const color = hasRed ? HEALTH_COLOR.red : hasWarn ? HEALTH_COLOR.yellow : '#338ced'
  return (
    <div
      className={`pano-node w-[232px] p-3 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''}`}
      style={{ ['--node-c' as string]: color }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <Handle type="source" position={Position.Right} className="trace-handle" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] tracking-[0.18em] text-ink-500">事业部</span>
        <ExpandPill expanded={data.expanded} label={`${data.deptCount} 板块`} onClick={() => toggleDivision(data.division)} />
      </div>
      <div className="mt-1 truncate text-[14.5px] font-semibold text-ink-100" title={data.division}>
        {data.division}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-ink-300">{data.vehicleCount} 辆</span>
        <HealthDots counts={data.healthCounts} />
      </div>
      <div className="mt-2">
        <HealthBar counts={data.healthCounts} />
      </div>
    </div>
  )
})

export const DeptNodeView = memo(function DeptNodeView({ data }: { data: DeptNodeData }) {
  const { toggleDept } = usePanoramaActions()
  const hasRed = (data.healthCounts.red ?? 0) > 0
  const hasWarn = (data.healthCounts.yellow ?? 0) > 0
  const color = hasRed ? HEALTH_COLOR.red : hasWarn ? HEALTH_COLOR.yellow : '#338ced'
  return (
    <div
      className={`pano-node w-[240px] p-3 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''}`}
      style={{ ['--node-c' as string]: color }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <Handle type="source" position={Position.Right} className="trace-handle" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] tracking-[0.18em] text-ink-500">业务板块</span>
        <ExpandPill expanded={data.expanded} label={`${data.projectCount} 项目`} onClick={() => toggleDept(data.deptKey)} />
      </div>
      <div className="mt-1 truncate text-[14px] font-semibold text-ink-100" title={data.dept}>
        {data.dept}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="font-mono text-[11.5px] text-ink-300">{data.vehicleCount} 辆</span>
        <HealthDots counts={data.healthCounts} />
      </div>
      <div className="mt-2">
        <HealthBar counts={data.healthCounts} />
      </div>
    </div>
  )
})

export const OrgNodeView = memo(function OrgNodeView({ data }: { data: OrgNodeData }) {
  const { toggleOrg } = usePanoramaActions()
  const isArchived = data.status !== 'active'
  const hasRed = (data.healthCounts.red ?? 0) > 0
  const hasWarn = (data.healthCounts.yellow ?? 0) > 0
  const color = data.previewBadge
    ? TONE_COLOR[data.previewBadge.tone]
    : data.isSnapshotHighlight
      ? '#fb7a3c'
      : isArchived
        ? '#7b8fb3'
        : hasRed
          ? HEALTH_COLOR.red
          : hasWarn
            ? HEALTH_COLOR.yellow
            : '#22c55e'

  return (
    <div
      className={`pano-node w-[264px] p-3 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''} ${
        isArchived ? 'is-archived' : ''
      } ${data.isGhost ? 'is-preview-add' : ''} ${data.previewBadge ? 'is-preview-active' : ''}`}
      style={{ ['--node-c' as string]: color }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <Handle type="source" position={Position.Right} className="trace-handle" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="text-[10px] text-ink-500">项目部</span>
          {isArchived && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] text-ink-300">
              {ORG_STATUS_LABEL[data.status] ?? data.status}
            </span>
          )}
          {data.isSnapshotHighlight && (
            <span className="rounded bg-state-serious/15 px-1.5 py-0.5 text-[9.5px] text-state-serious">报修当时归属</span>
          )}
        </div>
        {!data.isGhost && (
          <ExpandPill
            expanded={data.expanded}
            label={`${data.vehicleCount} 车`}
            onClick={() => toggleOrg(data.orgId)}
          />
        )}
      </div>

      <div className="mt-1 truncate text-[14px] font-semibold text-ink-100" title={data.projectName}>
        {data.projectName}
      </div>

      {data.previewBadge && (
        <div className="mt-1.5">
          <PreviewChip badge={data.previewBadge} />
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <HealthDots counts={data.healthCounts} />
        <div className="flex items-center gap-2 text-[10px] text-ink-500">
          {data.aliases.length > 0 && <span title={`曾用名/别名：${data.aliases.join('、')}`}>{data.aliases.length} 别名</span>}
          {data.orderCount > 0 && <span className="font-mono text-glow-cyan">{data.orderCount} 单</span>}
        </div>
      </div>
    </div>
  )
})

export const VehicleNodeView = memo(function VehicleNodeView({ data }: { data: VehicleNodeData }) {
  const { toggleVehicleOrders } = usePanoramaActions()
  const c = data.previewBadge ? TONE_COLOR[data.previewBadge.tone] : HEALTH_COLOR[data.healthLight] ?? '#338ced'
  const reason = data.healthReasons[0]

  return (
    <div
      className={`pano-node w-[256px] p-2.5 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''} ${
        data.isGhost ? 'is-preview-add' : ''
      } ${data.previewBadge ? 'is-preview-active' : ''}`}
      style={{ ['--node-c' as string]: c }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <Handle type="source" position={Position.Right} className="trace-handle" />
      <div className="flex items-center gap-2">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
        <span className="truncate font-mono text-[13.5px] font-semibold text-ink-100">{data.vehicleId}</span>
        {data.status === 'scrapped' && (
          <span className="rounded bg-state-critical/15 px-1.5 py-0.5 text-[9.5px] text-state-critical">已报废</span>
        )}
        {!data.isGhost && data.orderCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              toggleVehicleOrders(data.vehicleId)
            }}
            className={`nodrag nopan ml-auto flex h-5 items-center gap-1 rounded px-1.5 font-mono text-[10px] transition-colors ${
              data.expandedOrders
                ? 'bg-glow-cyan/20 text-glow-cyan ring-1 ring-glow-cyan/35'
                : 'bg-glow-azure/12 text-ink-300 hover:bg-glow-azure/25 hover:text-ink-100'
            }`}
            title="展开或收起维修记录"
          >
            {data.orderCount} 维修 {data.expandedOrders ? '−' : '+'}
          </button>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-ink-300">
        <span className="truncate" title={data.vehicleType ?? ''}>
          {data.vehicleType || '未标注车型'}
        </span>
        <span className="shrink-0 text-[10px] text-ink-500">
          {data.isMotor ? '机动车' : data.assignedSupplier || '非机动车'}
        </span>
      </div>

      {data.previewBadge ? (
        <div className="mt-1.5">
          <PreviewChip badge={data.previewBadge} />
        </div>
      ) : (
        <div className="mt-1.5 truncate text-[10.5px]" style={{ color: reason ? c : '#7b8fb3' }} title={reason ?? '状况正常'}>
          {reason ?? '状态正常 · 无到期或超支预警'}
        </div>
      )}
    </div>
  )
})

export const PaginationNodeView = memo(function PaginationNodeView({ data }: { data: PaginationNodeData }) {
  const { showMoreVehicles, showAllVehicles, resetOrgPage } = usePanoramaActions()
  return (
    <div className="nodrag nopan flex w-[256px] items-center justify-between gap-2 rounded-xl border border-dashed border-glow-azure/30 bg-space-900/80 px-3 py-2 text-[11px]">
      <span className="text-ink-300">
        已显示 <strong className="font-mono text-ink-100">{data.shown}</strong> / {data.total} 辆
      </span>
      <div className="flex items-center gap-1.5">
        {data.hasMore ? (
          <>
            <button
              type="button"
              onClick={() => showMoreVehicles(data.orgId)}
              className="rounded-md bg-glow-azure/15 px-2 py-1 text-[10.5px] font-medium text-ink-100 hover:bg-glow-azure/30"
            >
              +12 辆
            </button>
            <button
              type="button"
              onClick={() => showAllVehicles(data.orgId, data.total)}
              className="rounded-md bg-glow-cyan/15 px-2 py-1 text-[10.5px] font-medium text-glow-cyan hover:bg-glow-cyan/25"
            >
              展开全部
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => resetOrgPage(data.orgId)}
            className="rounded-md bg-white/[0.06] px-2 py-1 text-[10.5px] text-ink-300 hover:text-ink-100"
          >
            收起至 12 辆
          </button>
        )}
      </div>
    </div>
  )
})

export const OrderNodeView = memo(function OrderNodeView({ data }: { data: OrderNodeData }) {
  const c = HEALTH_COLOR[data.trafficLight] ?? '#338ced'
  return (
    <div
      className={`pano-node w-[252px] p-2.5 ${data.selected ? 'is-selected' : ''} ${data.dimmed ? 'is-dimmed' : ''}`}
      style={{ ['--node-c' as string]: c }}
    >
      <Handle type="target" position={Position.Left} className="trace-handle" />
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
        <span className="font-mono text-[11px] font-semibold text-ink-100">{data.createdAt.slice(0, 10)}</span>
        {data.isOrgMismatch && (
          <span className="rounded bg-state-serious/15 px-1.5 py-0.5 text-[9.5px] text-state-serious">跨项目快照</span>
        )}
        <span className="ml-auto font-mono text-[11.5px] font-medium text-glow-cyan">
          {data.amountFen === null ? '未报价' : fmtFen(data.amountFen)}
        </span>
      </div>
      <div className="mt-1 truncate text-[12px] text-ink-100" title={data.symptom || data.orderId}>
        {data.symptom || '常规维修单'}
      </div>
      <div className="mt-1 truncate text-[10.5px] text-ink-500">
        报修归属：{data.orgSnapshotName || '未记录'}
      </div>
    </div>
  )
})

export const PanoramaEdgeView = memo(function PanoramaEdgeView(props: EdgeProps<PanoramaEdge>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data } = props
  const [path, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    curvature: 0.35,
  })

  const kind = data?.kind ?? 'hierarchy'
  const c = data?.color ?? 'rgba(120,170,255,0.35)'

  if (kind === 'hierarchy') {
    return (
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: c,
          strokeWidth: data?.dimmed ? 1 : 1.5,
          opacity: data?.dimmed ? 0.16 : 0.72,
        }}
      />
    )
  }

  const isPreview = kind === 'preview'
  const isSnapshot = kind === 'snapshot'

  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        style={{
          stroke: c,
          strokeWidth: isPreview ? 2.4 : 1.8,
          strokeDasharray: isPreview ? '6 6' : '4 5',
          opacity: 0.9,
          filter: isPreview ? `drop-shadow(0 0 6px ${c})` : undefined,
        }}
      />
      {(isPreview || isSnapshot) && (
        <circle r={isPreview ? 3.5 : 2.8} fill={c} style={{ filter: `drop-shadow(0 0 6px ${c})` }}>
          <animateMotion dur={isPreview ? '1.3s' : '2.4s'} repeatCount="indefinite" path={path} />
        </circle>
      )}
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              borderColor: `${c}66`,
              color: c,
            }}
            className="pointer-events-none rounded-full border bg-space-950/92 px-2 py-0.5 text-[10px] font-medium shadow-lg backdrop-blur"
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
})

// Wrapper adapters matching NodeProps<Node<...>> signature cleanly
export function RootNodeAdapter(props: NodeProps) {
  return <RootNodeView data={props.data as RootNodeData} />
}
export function DivisionNodeAdapter(props: NodeProps) {
  return <DivisionNodeView data={props.data as DivisionNodeData} />
}
export function DeptNodeAdapter(props: NodeProps) {
  return <DeptNodeView data={props.data as DeptNodeData} />
}
export function OrgNodeAdapter(props: NodeProps) {
  return <OrgNodeView data={props.data as OrgNodeData} />
}
export function VehicleNodeAdapter(props: NodeProps) {
  return <VehicleNodeView data={props.data as VehicleNodeData} />
}
export function PaginationNodeAdapter(props: NodeProps) {
  return <PaginationNodeView data={props.data as PaginationNodeData} />
}
export function OrderNodeAdapter(props: NodeProps) {
  return <OrderNodeView data={props.data as OrderNodeData} />
}
