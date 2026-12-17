import type { Edge, Node } from '@xyflow/react'
import type { HealthCounts, RepairOrder, TrafficLight } from '../../api/types'
import {
  deptNodeId,
  divNodeId,
  isFilterActive,
  orderNodeId,
  orgNodeId,
  pageNodeId,
  vehNodeId,
  type DraftOverlay,
  type FilterMatchResult,
  type IndexedPanorama,
  type PanoramaFilter,
  type Selection,
  type VehicleWithMeta,
} from './model'

export const PAGE_SIZE = 12

/** 列间距按节点宽度 + 110px 呼吸留白计算，连线有足够的水平空间舒展 */
const COL_GAP = 110
const COL_X = {
  root: 0,
  division: 224 + COL_GAP,
  dept: 224 + 232 + COL_GAP * 2,
  org: 224 + 232 + 240 + COL_GAP * 3,
  vehicle: 224 + 232 + 240 + 264 + COL_GAP * 4,
  order: 224 + 232 + 240 + 264 + 256 + COL_GAP * 5,
} as const

export type PreviewTone = 'cyan' | 'warn' | 'bad' | 'good'

export interface RootNodeData extends Record<string, unknown> {
  kind: 'root'
  totalOrgs: number
  totalVehicles: number
  healthCounts: HealthCounts
  selected: boolean
  dimmed: boolean
}

export interface DivisionNodeData extends Record<string, unknown> {
  kind: 'division'
  division: string
  deptCount: number
  vehicleCount: number
  healthCounts: HealthCounts
  expanded: boolean
  selected: boolean
  dimmed: boolean
}

export interface DeptNodeData extends Record<string, unknown> {
  kind: 'dept'
  division: string
  dept: string
  deptKey: string
  projectCount: number
  vehicleCount: number
  healthCounts: HealthCounts
  expanded: boolean
  selected: boolean
  dimmed: boolean
}

export interface OrgNodeData extends Record<string, unknown> {
  kind: 'org'
  orgId: string
  projectName: string
  dept: string
  division: string
  status: string
  mergedIntoId: string | null
  aliases: string[]
  vehicleCount: number
  orderCount: number
  healthCounts: HealthCounts
  expanded: boolean
  selected: boolean
  dimmed: boolean
  isSnapshotHighlight?: boolean
  previewBadge?: { text: string; tone: PreviewTone }
  isGhost?: boolean
}

export interface VehicleNodeData extends Record<string, unknown> {
  kind: 'vehicle'
  vehicleId: string
  stickerCode: string | null
  plate: string | null
  isMotor: boolean
  vehicleType: string | null
  assignedSupplier: string | null
  status: string
  healthLight: TrafficLight
  healthReasons: string[]
  orderCount: number
  expandedOrders: boolean
  selected: boolean
  dimmed: boolean
  previewBadge?: { text: string; tone: PreviewTone }
  isGhost?: boolean
}

export interface PaginationNodeData extends Record<string, unknown> {
  kind: 'pagination'
  orgId: string
  shown: number
  total: number
  hasMore: boolean
}

export interface OrderNodeData extends Record<string, unknown> {
  kind: 'order'
  orderId: string
  vehicleId: string | null
  createdAt: string
  trafficLight: TrafficLight
  approvalStatus: string
  symptom: string | null
  amountFen: number | null
  orgSnapshotName: string | null
  orgSnapshotId: string | null
  isOrgMismatch: boolean
  selected: boolean
  dimmed: boolean
}

export type PanoramaNodeData =
  | RootNodeData
  | DivisionNodeData
  | DeptNodeData
  | OrgNodeData
  | VehicleNodeData
  | PaginationNodeData
  | OrderNodeData

export type PanoramaNode = Node<PanoramaNodeData, PanoramaNodeData['kind']>

export type PanoramaEdgeKind = 'hierarchy' | 'merged' | 'snapshot' | 'preview'

export interface PanoramaEdgeData extends Record<string, unknown> {
  kind: PanoramaEdgeKind
  color: string
  label?: string
  dimmed?: boolean
}

export type PanoramaEdge = Edge<PanoramaEdgeData, 'panorama'>

export interface LayoutParams {
  index: IndexedPanorama
  filter: PanoramaFilter
  matches: FilterMatchResult
  expandedDivisions: Set<string>
  expandedDepts: Set<string>
  expandedOrgs: Set<string>
  expandedVehicles: Set<string>
  orgPageLimits: Map<string, number>
  onlyAbnormal: boolean
  selection: Selection | null
  urlSnapshotRef: { orgId: string; vehicleId: string } | null
  draftOverlay: DraftOverlay | null
}

/** 节点外框尺寸（与 PanoramaNodes 中的 w-[...] 与内容高度保持一致，宁大勿小以杜绝重叠） */
export const NODE_W: Record<PanoramaNodeData['kind'], number> = {
  root: 224,
  division: 232,
  dept: 240,
  org: 264,
  vehicle: 256,
  pagination: 256,
  order: 252,
}

const NODE_H: Record<PanoramaNodeData['kind'], number> = {
  root: 140,
  division: 120,
  dept: 120,
  org: 108,
  vehicle: 92,
  pagination: 48,
  order: 88,
}

export function nodeHeightOf(kind: PanoramaNodeData['kind'], data: PanoramaNodeData): number {
  const base = NODE_H[kind]
  if ((kind === 'org' || kind === 'vehicle') && 'previewBadge' in data && data.previewBadge) {
    return base + (kind === 'org' ? 28 : 6)
  }
  return base
}

export function panoramaNodeBox(n: PanoramaNode): { x: number; y: number; width: number; height: number } {
  return { x: n.position.x, y: n.position.y, width: NODE_W[n.data.kind], height: nodeHeightOf(n.data.kind, n.data) }
}

/** 同一父节点下相邻叶子间距 */
const ROW_GAP = 22
/** 相邻兄弟中任一已展开子树时的分组留白，让每个分支自成一簇、不粘连 */
const GROUP_GAP = 48

interface TreeItem {
  id: string
  type: PanoramaNodeData['kind']
  col: keyof typeof COL_X
  data: PanoramaNodeData
  children: TreeItem[]
  edgeColor?: string
  spanHeight?: number
  y?: number
}

const selfHeight = (item: TreeItem) => nodeHeightOf(item.type, item.data)

function gapBetween(a: TreeItem, b: TreeItem): number {
  return a.children.length > 0 || b.children.length > 0 ? GROUP_GAP : ROW_GAP
}

function childrenSpan(item: TreeItem): number {
  return item.children.reduce(
    (acc, c, idx) => acc + (c.spanHeight ?? 0) + (idx > 0 ? gapBetween(item.children[idx - 1], c) : 0),
    0,
  )
}

function measureTree(item: TreeItem): number {
  const selfH = selfHeight(item)
  if (item.children.length === 0) {
    item.spanHeight = selfH
    return selfH
  }
  item.children.forEach((ch) => measureTree(ch))
  item.spanHeight = Math.max(selfH, childrenSpan(item))
  return item.spanHeight
}

function assignCoords(
  item: TreeItem,
  topY: number,
  parentId: string | null,
  nodes: PanoramaNode[],
  edges: PanoramaEdge[],
) {
  const selfH = selfHeight(item)
  const span = item.spanHeight ?? selfH
  let y = topY + (span - selfH) / 2

  if (item.children.length > 0) {
    const totalChildrenH = childrenSpan(item)
    let curY = topY + Math.max(0, (span - totalChildrenH) / 2)
    item.children.forEach((ch, idx) => {
      if (idx > 0) curY += gapBetween(item.children[idx - 1], ch)
      assignCoords(ch, curY, item.id, nodes, edges)
      curY += ch.spanHeight ?? 0
    })
    const firstChild = item.children[0]
    const lastChild = item.children[item.children.length - 1]
    if (firstChild.y !== undefined && lastChild.y !== undefined) {
      const firstMid = firstChild.y + selfHeight(firstChild) / 2
      const lastMid = lastChild.y + selfHeight(lastChild) / 2
      y = (firstMid + lastMid) / 2 - selfH / 2
    }
  }

  item.y = y
  nodes.push({
    id: item.id,
    type: item.type,
    position: { x: COL_X[item.col], y },
    data: item.data,
    draggable: false,
    selectable: true,
  })

  if (parentId) {
    const dimmed = Boolean('dimmed' in item.data && item.data.dimmed)
    edges.push({
      id: `e:${parentId}->${item.id}`,
      source: parentId,
      target: item.id,
      type: 'panorama',
      data: {
        kind: 'hierarchy',
        color: item.edgeColor ?? 'rgba(120, 170, 255, 0.35)',
        dimmed,
      },
    })
  }
}

export function buildPanoramaGraph(p: LayoutParams): { nodes: PanoramaNode[]; edges: PanoramaEdge[] } {
  const filtering = isFilterActive(p.filter)
  const hasPreview = Boolean(p.draftOverlay)
  const overlay = p.draftOverlay

  const isSelected = (kind: Selection['kind'], id?: string) => {
    const sel = p.selection
    if (!sel || sel.kind !== kind) return false
    switch (sel.kind) {
      case 'root':
      case 'reconciliation':
        return true
      case 'division':
        return sel.division === id
      case 'dept':
        return sel.deptKey === id
      case 'org':
        return sel.orgId === id
      case 'vehicle':
        return sel.vehicleId === id
      case 'order':
        return sel.orderId === id
    }
  }

  const visibleNodeIds = new Set<string>(['root'])

  const divItems: TreeItem[] = []
  for (const div of p.index.divisions) {
    if (p.onlyAbnormal && (div.health_counts.red ?? 0) + (div.health_counts.yellow ?? 0) === 0) {
      if (!overlay?.expandDivisions.has(div.division)) continue
    }
    const divMatched = !filtering || p.matches.matchedDivisions.has(div.division)
    const divDimmed = (filtering && !divMatched) || (hasPreview && !overlay?.expandDivisions.has(div.division))
    const divExpanded = p.expandedDivisions.has(div.division)

    const deptItems: TreeItem[] = []
    if (divExpanded) {
      for (const dept of div.departments) {
        const dk = `${div.division}::${dept.dept}`
        if (p.onlyAbnormal && (dept.health_counts.red ?? 0) + (dept.health_counts.yellow ?? 0) === 0) {
          if (!overlay?.expandDepts.has(dk)) continue
        }
        const deptMatched = !filtering || p.matches.matchedDeptKeys.has(dk)
        const deptDimmed = (filtering && !deptMatched) || (hasPreview && !overlay?.expandDepts.has(dk))
        const deptExpanded = p.expandedDepts.has(dk)

        const orgItems: TreeItem[] = []
        if (deptExpanded) {
          for (const proj of dept.projects) {
            const orgMeta = p.index.orgById.get(proj.org_id)
            if (!orgMeta) continue
            const abnCnt = (proj.health_counts.red ?? 0) + (proj.health_counts.yellow ?? 0)
            if (p.onlyAbnormal && abnCnt === 0 && !overlay?.affectedOrgIds.has(proj.org_id)) continue

            const orgMatched = !filtering || p.matches.matchedOrgIds.has(proj.org_id)
            const orgDimmed =
              (filtering && !orgMatched) ||
              (hasPreview && !overlay?.affectedOrgIds.has(proj.org_id))
            const orgExpanded = p.expandedOrgs.has(proj.org_id)
            const orgOrders = p.index.ordersByOrgSnapshot.get(proj.org_id) ?? []

            const vehItems: TreeItem[] = []
            if (orgExpanded) {
              let pool: VehicleWithMeta[] = orgMeta.vehicles.map((v) => ({
                ...v,
                division: div.division,
                dept: dept.dept,
                deptKey: dk,
                orgId: proj.org_id,
                projectName: proj.project_name,
                orgStatus: proj.status,
              }))
              if (p.onlyAbnormal) {
                pool = pool.filter((v) => v.health_light !== 'green' || overlay?.affectedVehicleIds.has(v.vehicle_id))
              }
              if (filtering) {
                const matchedSlice = pool.filter((v) => p.matches.matchedVehicleIds.has(v.vehicle_id))
                if (matchedSlice.length > 0) {
                  const rest = pool.filter((v) => !p.matches.matchedVehicleIds.has(v.vehicle_id))
                  pool = [...matchedSlice, ...rest]
                }
              }
              if (overlay?.affectedVehicleIds.size) {
                const aff = pool.filter((v) => overlay.affectedVehicleIds.has(v.vehicle_id))
                const rest = pool.filter((v) => !overlay.affectedVehicleIds.has(v.vehicle_id))
                pool = [...aff, ...rest]
              }

              const limit = p.orgPageLimits.get(proj.org_id) ?? PAGE_SIZE
              const shownVehicles = pool.slice(0, limit)

              for (const v of shownVehicles) {
                const vMatched = !filtering || p.matches.matchedVehicleIds.has(v.vehicle_id)
                const vDimmed =
                  (filtering && !vMatched) ||
                  (hasPreview && !overlay?.affectedVehicleIds.has(v.vehicle_id))
                const vExpanded = p.expandedVehicles.has(v.vehicle_id)
                const vOrders: RepairOrder[] = p.index.ordersByVehicle.get(v.vehicle_id) ?? []

                const orderItems: TreeItem[] = []
                if (vExpanded) {
                  for (const ro of vOrders.slice(0, 8)) {
                    const amount = ro.computed_total_fen ?? ro.declared_total_fen ?? ro.catalog_total_fen
                    const mismatch = Boolean(ro.org_id_snapshot && ro.org_id_snapshot !== v.orgId)
                    const oidNode = orderNodeId(ro.id)
                    visibleNodeIds.add(oidNode)
                    orderItems.push({
                      id: oidNode,
                      type: 'order',
                      col: 'order',
                      edgeColor: ro.traffic_light === 'red' ? '#f43f5e' : ro.traffic_light === 'yellow' ? '#f5b301' : '#22c55e',
                      children: [],
                      data: {
                        kind: 'order',
                        orderId: ro.id,
                        vehicleId: ro.vehicle_id,
                        createdAt: ro.created_at,
                        trafficLight: ro.traffic_light,
                        approvalStatus: ro.approval_status,
                        symptom: ro.symptom,
                        amountFen: amount,
                        orgSnapshotName: ro.org_name_snapshot,
                        orgSnapshotId: ro.org_id_snapshot,
                        isOrgMismatch: mismatch,
                        selected: isSelected('order', ro.id),
                        dimmed: vDimmed,
                      },
                    })
                  }
                }

                const vNodeId = vehNodeId(v.vehicle_id)
                visibleNodeIds.add(vNodeId)
                vehItems.push({
                  id: vNodeId,
                  type: 'vehicle',
                  col: 'vehicle',
                  edgeColor: v.health_light === 'red' ? 'rgba(244,63,94,0.55)' : v.health_light === 'yellow' ? 'rgba(245,179,1,0.45)' : 'rgba(94,234,212,0.35)',
                  children: orderItems,
                  data: {
                    kind: 'vehicle',
                    vehicleId: v.vehicle_id,
                    stickerCode: v.sticker_code,
                    plate: v.plate,
                    isMotor: v.is_motor,
                    vehicleType: v.vehicle_type,
                    assignedSupplier: v.assigned_supplier,
                    status: v.status,
                    healthLight: v.health_light,
                    healthReasons: v.health_reasons,
                    orderCount: v.order_count,
                    expandedOrders: vExpanded,
                    selected: isSelected('vehicle', v.vehicle_id),
                    dimmed: vDimmed,
                    previewBadge: overlay?.vehicleBadges.get(v.vehicle_id),
                  },
                })
              }

              if (overlay?.ghostVehicle && overlay.ghostVehicle.orgId === proj.org_id) {
                const gv = overlay.ghostVehicle
                visibleNodeIds.add(gv.nodeId)
                vehItems.push({
                  id: gv.nodeId,
                  type: 'vehicle',
                  col: 'vehicle',
                  edgeColor: 'rgba(34,197,94,0.7)',
                  children: [],
                  data: {
                    kind: 'vehicle',
                    vehicleId: gv.vehicleId,
                    stickerCode: gv.vehicleId,
                    plate: null,
                    isMotor: false,
                    vehicleType: gv.vehicleType,
                    assignedSupplier: null,
                    status: 'active',
                    healthLight: 'green',
                    healthReasons: [],
                    orderCount: 0,
                    expandedOrders: false,
                    selected: false,
                    dimmed: false,
                    previewBadge: { text: gv.badge, tone: 'good' },
                    isGhost: true,
                  },
                })
              }

              if (pool.length > PAGE_SIZE) {
                const pId = pageNodeId(proj.org_id)
                visibleNodeIds.add(pId)
                vehItems.push({
                  id: pId,
                  type: 'pagination',
                  col: 'vehicle',
                  edgeColor: 'rgba(120,170,255,0.2)',
                  children: [],
                  data: {
                    kind: 'pagination',
                    orgId: proj.org_id,
                    shown: shownVehicles.length,
                    total: pool.length,
                    hasMore: shownVehicles.length < pool.length,
                  },
                })
              }
            }

            const oNodeId = orgNodeId(proj.org_id)
            visibleNodeIds.add(oNodeId)
            orgItems.push({
              id: oNodeId,
              type: 'org',
              col: 'org',
              edgeColor: proj.status !== 'active' ? 'rgba(123,143,179,0.35)' : 'rgba(51,140,237,0.4)',
              children: vehItems,
              data: {
                kind: 'org',
                orgId: proj.org_id,
                projectName: proj.project_name,
                dept: dept.dept,
                division: div.division,
                status: proj.status,
                mergedIntoId: proj.merged_into_id,
                aliases: proj.aliases,
                vehicleCount: proj.vehicle_count,
                orderCount: orgOrders.length,
                healthCounts: proj.health_counts,
                expanded: orgExpanded,
                selected: isSelected('org', proj.org_id),
                dimmed: orgDimmed,
                isSnapshotHighlight: p.urlSnapshotRef?.orgId === proj.org_id,
                previewBadge: overlay?.orgBadges.get(proj.org_id),
              },
            })
          }

          if (overlay?.ghostOrg && overlay.ghostOrg.deptKey === dk) {
            const go = overlay.ghostOrg
            visibleNodeIds.add(go.nodeId)
            orgItems.push({
              id: go.nodeId,
              type: 'org',
              col: 'org',
              edgeColor: 'rgba(34,197,94,0.7)',
              children: [],
              data: {
                kind: 'org',
                orgId: go.nodeId,
                projectName: go.projectName,
                dept: go.dept,
                division: go.division,
                status: 'active',
                mergedIntoId: null,
                aliases: [],
                vehicleCount: 0,
                orderCount: 0,
                healthCounts: { green: 0, yellow: 0, red: 0 },
                expanded: false,
                selected: false,
                dimmed: false,
                previewBadge: { text: go.badge, tone: 'good' },
                isGhost: true,
              },
            })
          }
        }

        const dNodeId = deptNodeId(dk)
        visibleNodeIds.add(dNodeId)
        deptItems.push({
          id: dNodeId,
          type: 'dept',
          col: 'dept',
          edgeColor: 'rgba(51,140,237,0.45)',
          children: orgItems,
          data: {
            kind: 'dept',
            division: div.division,
            dept: dept.dept,
            deptKey: dk,
            projectCount: dept.projects.length,
            vehicleCount: dept.vehicle_count,
            healthCounts: dept.health_counts,
            expanded: deptExpanded,
            selected: isSelected('dept', dk),
            dimmed: deptDimmed,
          },
        })
      }
    }

    const dvId = divNodeId(div.division)
    visibleNodeIds.add(dvId)
    divItems.push({
      id: dvId,
      type: 'division',
      col: 'division',
      edgeColor: 'rgba(94,234,212,0.4)',
      children: deptItems,
      data: {
        kind: 'division',
        division: div.division,
        deptCount: div.departments.length,
        vehicleCount: div.vehicle_count,
        healthCounts: div.health_counts,
        expanded: divExpanded,
        selected: isSelected('division', div.division),
        dimmed: divDimmed,
      },
    })
  }

  const rootItem: TreeItem = {
    id: 'root',
    type: 'root',
    col: 'root',
    children: divItems,
    data: {
      kind: 'root',
      totalOrgs: p.index.summary.total_orgs,
      totalVehicles: p.index.summary.total_vehicles,
      healthCounts: p.index.summary.health_counts,
      selected: isSelected('root'),
      dimmed: false,
    },
  }

  measureTree(rootItem)
  const nodes: PanoramaNode[] = []
  const edges: PanoramaEdge[] = []
  assignCoords(rootItem, 0, null, nodes, edges)

  // 1. 已合并项目指向目标项目的归档虚线
  for (const o of p.index.allOrgs) {
    if (o.status === 'merged' && o.merged_into_id) {
      const sId = orgNodeId(o.org_id)
      const tId = orgNodeId(o.merged_into_id)
      if (visibleNodeIds.has(sId) && visibleNodeIds.has(tId)) {
        edges.push({
          id: `merged:${sId}->${tId}`,
          source: sId,
          target: tId,
          type: 'panorama',
          data: { kind: 'merged', color: '#7b8fb3', label: '已合并入' },
        })
      }
    }
  }

  // 2. 报修当时归属快照与当前归属不一致的跨项目对照线
  const snapshotPairs = new Set<string>()
  const addSnapshotEdge = (snapOrgId: string | null | undefined, vehicleId: string | null | undefined, label: string) => {
    if (!snapOrgId || !vehicleId) return
    const v = p.index.vehicleById.get(vehicleId)
    if (!v || v.orgId === snapOrgId) return
    const sId = orgNodeId(snapOrgId)
    const tId = vehNodeId(vehicleId)
    if (!visibleNodeIds.has(sId) || !visibleNodeIds.has(tId)) return
    const key = `${sId}->${tId}`
    if (snapshotPairs.has(key)) return
    snapshotPairs.add(key)
    edges.push({
      id: `snap:${key}`,
      source: sId,
      target: tId,
      type: 'panorama',
      data: { kind: 'snapshot', color: '#fb7a3c', label },
    })
  }

  if (p.urlSnapshotRef) {
    addSnapshotEdge(p.urlSnapshotRef.orgId, p.urlSnapshotRef.vehicleId, '报修当时归属')
  }
  if (p.selection?.kind === 'vehicle') {
    const vOrders = p.index.ordersByVehicle.get(p.selection.vehicleId) ?? []
    for (const ro of vOrders) {
      addSnapshotEdge(ro.org_id_snapshot, ro.vehicle_id, '报修当时归属')
    }
  }
  if (p.selection?.kind === 'order') {
    const ro = p.index.orderById.get(p.selection.orderId)
    if (ro) addSnapshotEdge(ro.org_id_snapshot, ro.vehicle_id, '报修当时归属')
  }

  // 3. 组织与车辆变更预演连线
  if (overlay) {
    for (const pe of overlay.previewEdges) {
      if (visibleNodeIds.has(pe.source) && visibleNodeIds.has(pe.target)) {
        const color =
          pe.tone === 'good'
            ? '#22c55e'
            : pe.tone === 'warn'
              ? '#f5b301'
              : pe.tone === 'bad'
                ? '#f43f5e'
                : '#5eead4'
        edges.push({
          id: pe.id,
          source: pe.source,
          target: pe.target,
          type: 'panorama',
          data: { kind: 'preview', color, label: pe.label },
        })
      }
    }
  }

  return { nodes, edges }
}
