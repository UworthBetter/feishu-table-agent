import type {
  ChangeAction,
  HealthCounts,
  PanoramaDept,
  PanoramaDivision,
  PanoramaProject,
  PanoramaResponse,
  PanoramaVehicle,
  PendingDraft,
  RepairOrder,
  TrafficLight,
} from '../../api/types'

export const HEALTH_COLOR: Record<TrafficLight, string> = {
  green: '#22c55e',
  yellow: '#f5b301',
  red: '#f43f5e',
}

export const LIGHT_LABEL: Record<TrafficLight, string> = {
  green: '正常',
  yellow: '需关注',
  red: '异常预警',
}

export const ORG_STATUS_LABEL: Record<string, string> = {
  active: '运营中',
  merged: '已合并归档',
  dissolved: '已解散归档',
}

export const ACTION_LABEL: Record<string, string> = {
  create_org: '新增项目组织',
  rename_org: '项目更名 / 调整板块',
  merge_org: '合并项目',
  dissolve_org: '解散并转出车辆',
  transfer_vehicle: '车辆调拨',
  buy_vehicle: '购置新车入库',
  scrap_vehicle: '车辆报废归档',
  update_vehicle: '修改车辆档案',
  update_rule: '调整业务规则',
}

export interface OrgWithMeta extends PanoramaProject {
  division: string
  dept: string
  deptKey: string
}

export interface VehicleWithMeta extends PanoramaVehicle {
  division: string
  dept: string
  deptKey: string
  orgId: string
  projectName: string
  orgStatus: string
}

export interface DeptWithMeta extends PanoramaDept {
  division: string
  deptKey: string
}

export interface IndexedPanorama {
  divisions: PanoramaDivision[]
  deptByKey: Map<string, DeptWithMeta>
  orgById: Map<string, OrgWithMeta>
  vehicleById: Map<string, VehicleWithMeta>
  allDepts: DeptWithMeta[]
  allOrgs: OrgWithMeta[]
  allVehicles: VehicleWithMeta[]
  allCategories: string[]
  ordersByVehicle: Map<string, RepairOrder[]>
  ordersByOrgSnapshot: Map<string, RepairOrder[]>
  orderById: Map<string, RepairOrder>
  summary: PanoramaResponse['summary']
  reconciliation: PanoramaResponse['reconciliation']
  asOf: string
}

export type HealthFilter = 'all' | 'red' | 'yellow' | 'green' | 'abnormal' | 'scrapped' | 'has_orders'
export type MotorFilter = 'all' | 'motor' | 'nonmotor'

export interface PanoramaFilter {
  q: string
  deptKey: string
  orgId: string
  motorType: MotorFilter
  category: string
  health: HealthFilter
}

export const DEFAULT_FILTER: PanoramaFilter = {
  q: '',
  deptKey: '',
  orgId: '',
  motorType: 'all',
  category: '',
  health: 'all',
}

export type Selection =
  | { kind: 'root' }
  | { kind: 'division'; division: string }
  | { kind: 'dept'; deptKey: string }
  | { kind: 'org'; orgId: string }
  | { kind: 'vehicle'; vehicleId: string; snapshotOrgId?: string | null }
  | { kind: 'order'; orderId: string }
  | { kind: 'reconciliation' }

export interface QuickActionContext {
  action: ChangeAction
  orgId?: string
  vehicleId?: string
  splitMode?: boolean
}

export interface SearchCandidate {
  kind: 'vehicle' | 'org'
  id: string
  title: string
  subtitle: string
  healthLight?: TrafficLight
  orgId: string
  deptKey: string
  division: string
}

export interface SearchCandidateGroup {
  candidates: SearchCandidate[]
  isBareNumberCollision: boolean
  bareNumber: string | null
}

export interface PreviewEdgeSpec {
  id: string
  source: string
  target: string
  label: string
  tone: 'cyan' | 'warn' | 'bad' | 'good'
}

export interface GhostOrgSpec {
  nodeId: string
  division: string
  dept: string
  deptKey: string
  projectName: string
  badge: string
}

export interface GhostVehicleSpec {
  nodeId: string
  orgId: string
  vehicleId: string
  vehicleType: string
  contractCategory: string
  badge: string
}

export interface DraftOverlay {
  draft: PendingDraft
  impactSummary: string
  sourceOrgIds: Set<string>
  targetOrgIds: Set<string>
  affectedOrgIds: Set<string>
  affectedVehicleIds: Set<string>
  orgBadges: Map<string, { text: string; tone: 'cyan' | 'warn' | 'bad' | 'good' }>
  vehicleBadges: Map<string, { text: string; tone: 'cyan' | 'warn' | 'bad' | 'good' }>
  ghostOrg: GhostOrgSpec | null
  ghostVehicle: GhostVehicleSpec | null
  previewEdges: PreviewEdgeSpec[]
  expandDivisions: Set<string>
  expandDepts: Set<string>
  expandOrgs: Set<string>
  focusNodeIds: string[]
}

export function deptKeyOf(division: string, dept: string): string {
  return `${division}::${dept}`
}

export function divNodeId(division: string): string {
  return `div:${division}`
}

export function deptNodeId(deptKey: string): string {
  return `dept:${deptKey}`
}

export function orgNodeId(orgId: string): string {
  return `org:${orgId}`
}

export function vehNodeId(vehicleId: string): string {
  return `veh:${vehicleId}`
}

export function pageNodeId(orgId: string): string {
  return `page:${orgId}`
}

export function orderNodeId(orderId: string): string {
  return `order:${orderId}`
}

const LIGHT_ORDER: Record<TrafficLight, number> = { red: 0, yellow: 1, green: 2 }

export function sortVehiclesByRisk<T extends { health_light: TrafficLight; order_count: number; vehicle_id: string }>(
  list: T[],
): T[] {
  return [...list].sort((a, b) => {
    const la = LIGHT_ORDER[a.health_light] ?? 9
    const lb = LIGHT_ORDER[b.health_light] ?? 9
    if (la !== lb) return la - lb
    if (b.order_count !== a.order_count) return b.order_count - a.order_count
    return a.vehicle_id.localeCompare(b.vehicle_id, 'zh-CN')
  })
}

export function indexPanorama(panorama: PanoramaResponse, orders: RepairOrder[]): IndexedPanorama {
  const deptByKey = new Map<string, DeptWithMeta>()
  const orgById = new Map<string, OrgWithMeta>()
  const vehicleById = new Map<string, VehicleWithMeta>()
  const allDepts: DeptWithMeta[] = []
  const allOrgs: OrgWithMeta[] = []
  const allVehicles: VehicleWithMeta[] = []
  const catSet = new Set<string>()

  for (const div of panorama.tree) {
    for (const dept of div.departments) {
      const dk = deptKeyOf(div.division, dept.dept)
      const deptMeta: DeptWithMeta = { ...dept, division: div.division, deptKey: dk }
      deptByKey.set(dk, deptMeta)
      allDepts.push(deptMeta)

      for (const proj of dept.projects) {
        const orgMeta: OrgWithMeta = {
          ...proj,
          division: div.division,
          dept: dept.dept,
          deptKey: dk,
          vehicles: sortVehiclesByRisk(proj.vehicles),
        }
        orgById.set(proj.org_id, orgMeta)
        allOrgs.push(orgMeta)

        for (const v of orgMeta.vehicles) {
          if (v.contract_category) catSet.add(v.contract_category)
          const vMeta: VehicleWithMeta = {
            ...v,
            division: div.division,
            dept: dept.dept,
            deptKey: dk,
            orgId: proj.org_id,
            projectName: proj.project_name,
            orgStatus: proj.status,
          }
          vehicleById.set(v.vehicle_id, vMeta)
          allVehicles.push(vMeta)
        }
      }
    }
  }

  const ordersByVehicle = new Map<string, RepairOrder[]>()
  const ordersByOrgSnapshot = new Map<string, RepairOrder[]>()
  const orderById = new Map<string, RepairOrder>()
  for (const o of orders) {
    orderById.set(o.id, o)
    if (o.vehicle_id) {
      const list = ordersByVehicle.get(o.vehicle_id) ?? []
      list.push(o)
      ordersByVehicle.set(o.vehicle_id, list)
    }
    if (o.org_id_snapshot) {
      const list = ordersByOrgSnapshot.get(o.org_id_snapshot) ?? []
      list.push(o)
      ordersByOrgSnapshot.set(o.org_id_snapshot, list)
    }
  }

  return {
    divisions: panorama.tree,
    deptByKey,
    orgById,
    vehicleById,
    allDepts,
    allOrgs,
    allVehicles,
    allCategories: [...catSet].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    ordersByVehicle,
    ordersByOrgSnapshot,
    orderById,
    summary: panorama.summary,
    reconciliation: panorama.reconciliation,
    asOf: panorama.as_of,
  }
}

export function isFilterActive(f: PanoramaFilter): boolean {
  return (
    f.q.trim() !== '' ||
    f.deptKey !== '' ||
    f.orgId !== '' ||
    f.motorType !== 'all' ||
    f.category !== '' ||
    f.health !== 'all'
  )
}

function vehicleMatchesHealth(v: VehicleWithMeta, h: HealthFilter): boolean {
  if (h === 'all') return true
  if (h === 'red' || h === 'yellow' || h === 'green') return v.health_light === h
  if (h === 'abnormal') return v.health_light === 'red' || v.health_light === 'yellow'
  if (h === 'scrapped') return v.status === 'scrapped'
  if (h === 'has_orders') return v.order_count > 0
  return true
}

function vehicleMatchesQuery(v: VehicleWithMeta, qLower: string): boolean {
  if (!qLower) return true
  const fields = [
    v.vehicle_id,
    v.sticker_code ?? '',
    v.plate ?? '',
    v.vehicle_type ?? '',
    v.contract_category ?? '',
    v.assigned_supplier ?? '',
    v.projectName,
    v.dept,
  ]
  return fields.some((s) => s.toLowerCase().includes(qLower))
}

function orgMatchesQuery(o: OrgWithMeta, qLower: string): boolean {
  if (!qLower) return true
  const fields = [o.project_name, o.dept, o.division, ...(o.aliases ?? [])]
  return fields.some((s) => s.toLowerCase().includes(qLower))
}

export interface FilterMatchResult {
  matchedVehicleIds: Set<string>
  matchedOrgIds: Set<string>
  matchedDeptKeys: Set<string>
  matchedDivisions: Set<string>
}

export function evaluateFilter(index: IndexedPanorama, filter: PanoramaFilter): FilterMatchResult {
  const qLower = filter.q.trim().toLowerCase()
  const matchedVehicleIds = new Set<string>()
  const matchedOrgIds = new Set<string>()
  const matchedDeptKeys = new Set<string>()
  const matchedDivisions = new Set<string>()

  const hasVehicleOnlyFilter =
    filter.motorType !== 'all' || filter.category !== '' || filter.health !== 'all'

  for (const v of index.allVehicles) {
    if (filter.deptKey && v.deptKey !== filter.deptKey) continue
    if (filter.orgId && v.orgId !== filter.orgId) continue
    if (filter.motorType === 'motor' && !v.is_motor) continue
    if (filter.motorType === 'nonmotor' && v.is_motor) continue
    if (filter.category && v.contract_category !== filter.category) continue
    if (!vehicleMatchesHealth(v, filter.health)) continue
    if (qLower && !vehicleMatchesQuery(v, qLower)) continue

    matchedVehicleIds.add(v.vehicle_id)
    matchedOrgIds.add(v.orgId)
    matchedDeptKeys.add(v.deptKey)
    matchedDivisions.add(v.division)
  }

  // 当未启用车辆维度独占筛选时，关键词或组织筛选本身也应高亮匹配的空项目/部门
  if (!hasVehicleOnlyFilter) {
    for (const o of index.allOrgs) {
      if (filter.deptKey && o.deptKey !== filter.deptKey) continue
      if (filter.orgId && o.org_id !== filter.orgId) continue
      if (qLower && !orgMatchesQuery(o, qLower)) continue
      matchedOrgIds.add(o.org_id)
      matchedDeptKeys.add(o.deptKey)
      matchedDivisions.add(o.division)
    }
  }

  return { matchedVehicleIds, matchedOrgIds, matchedDeptKeys, matchedDivisions }
}

/** 检索候选与裸数字跨色重号识别（绝不默认选第一辆） */
export function searchCandidates(index: IndexedPanorama, rawQuery: string): SearchCandidateGroup {
  const trimmed = rawQuery.trim()
  if (!trimmed) return { candidates: [], isBareNumberCollision: false, bareNumber: null }

  const bareMatch = /^(?:第)?0*(\d{1,5})号?$/i.exec(trimmed)
  if (bareMatch) {
    const num = Number(bareMatch[1])
    const hits = index.allVehicles.filter((v) => {
      const code = v.sticker_code || v.vehicle_id
      const m = /^(?:深蓝|浅蓝|黄|粉|绿|红|蓝|橙|紫|灰|白|黑|L)\s*0*(\d{1,5})$/i.exec(code)
      return m ? Number(m[1]) === num : false
    })
    if (hits.length > 0) {
      return {
        isBareNumberCollision: hits.length > 1,
        bareNumber: String(num),
        candidates: hits.slice(0, 16).map((v) => ({
          kind: 'vehicle',
          id: v.vehicle_id,
          title: v.vehicle_id,
          subtitle: `${v.projectName} · ${v.vehicle_type || '未分类'}`,
          healthLight: v.health_light,
          orgId: v.orgId,
          deptKey: v.deptKey,
          division: v.division,
        })),
      }
    }
  }

  const qLower = trimmed.toLowerCase()
  const orgHits: SearchCandidate[] = []
  for (const o of index.allOrgs) {
    if (orgMatchesQuery(o, qLower)) {
      orgHits.push({
        kind: 'org',
        id: o.org_id,
        title: o.project_name,
        subtitle: `${o.dept} · ${o.vehicle_count} 辆车${o.aliases.length ? ` · 别名: ${o.aliases.join('/')}` : ''}`,
        orgId: o.org_id,
        deptKey: o.deptKey,
        division: o.division,
      })
    }
  }

  const vehHits: SearchCandidate[] = []
  for (const v of index.allVehicles) {
    if (
      v.vehicle_id.toLowerCase().includes(qLower) ||
      (v.plate ?? '').toLowerCase().includes(qLower) ||
      (v.sticker_code ?? '').toLowerCase().includes(qLower) ||
      (v.vehicle_type ?? '').toLowerCase().includes(qLower)
    ) {
      vehHits.push({
        kind: 'vehicle',
        id: v.vehicle_id,
        title: v.plate && v.plate !== v.vehicle_id ? `${v.vehicle_id} (${v.plate})` : v.vehicle_id,
        subtitle: `${v.projectName} · ${v.vehicle_type || '未分类'}`,
        healthLight: v.health_light,
        orgId: v.orgId,
        deptKey: v.deptKey,
        division: v.division,
      })
    }
  }

  return {
    isBareNumberCollision: false,
    bareNumber: null,
    candidates: [...orgHits.slice(0, 6), ...vehHits.slice(0, 12)],
  }
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** 将后端返回的草稿预览投影到画布高亮、虚拟节点和动态预演连线 */
export function buildDraftOverlay(draft: PendingDraft | null, index: IndexedPanorama): DraftOverlay | null {
  if (!draft) return null
  const preview = draft.preview ?? {}
  const before = asRecord(preview.before)
  const after = asRecord(preview.after)
  const action = draft.action || preview.action

  const sourceOrgIds = new Set<string>()
  const targetOrgIds = new Set<string>()
  const affectedOrgIds = new Set<string>()
  const affectedVehicleIds = new Set<string>()
  const orgBadges = new Map<string, { text: string; tone: 'cyan' | 'warn' | 'bad' | 'good' }>()
  const vehicleBadges = new Map<string, { text: string; tone: 'cyan' | 'warn' | 'bad' | 'good' }>()
  let ghostOrg: GhostOrgSpec | null = null
  let ghostVehicle: GhostVehicleSpec | null = null
  const previewEdges: PreviewEdgeSpec[] = []

  const expandDivisions = new Set<string>()
  const expandDepts = new Set<string>()
  const expandOrgs = new Set<string>()
  const focusNodeIds: string[] = []

  const markOrgChain = (orgId: string | undefined | null) => {
    if (!orgId) return
    const org = index.orgById.get(orgId)
    if (!org) return
    expandDivisions.add(org.division)
    expandDepts.add(org.deptKey)
    focusNodeIds.push(orgNodeId(org.org_id))
  }

  if (action === 'create_org') {
    const dept = asStr(after.dept)
    const division = asStr(after.division) || index.allDepts.find((d) => d.dept === dept)?.division || '社区服务事业部'
    const projectName = asStr(after.project_name) || '新项目'
    const dk = deptKeyOf(division, dept)
    const gId = `ghost-org:${asStr(after.id) || 'new'}`
    ghostOrg = { nodeId: gId, division, dept, deptKey: dk, projectName, badge: '待新增项目' }
    expandDivisions.add(division)
    expandDepts.add(dk)
    previewEdges.push({ id: `prev-create-${gId}`, source: deptNodeId(dk), target: gId, label: '待新增', tone: 'good' })
    focusNodeIds.push(deptNodeId(dk), gId)
  } else if (action === 'rename_org') {
    const oid = asStr(before.id) || asStr(after.id)
    const newName = asStr(after.project_name)
    const newDept = asStr(after.dept)
    if (oid) {
      affectedOrgIds.add(oid)
      targetOrgIds.add(oid)
      const oldDept = asStr(before.dept)
      const badgeText = newDept && oldDept && newDept !== oldDept ? `→ ${newDept}/${newName}` : `改名为 ${newName}`
      orgBadges.set(oid, { text: badgeText, tone: 'cyan' })
      markOrgChain(oid)
    }
  } else if (action === 'merge_org') {
    const src = asRecord(before.source)
    const dst = asRecord(before.target)
    const srcId = asStr(src.id)
    const dstId = asStr(dst.id) || asStr(after.merged_into_id)
    const movedIds = Array.isArray(after.vehicle_ids_to_move) ? (after.vehicle_ids_to_move as string[]) : []
    if (srcId) {
      sourceOrgIds.add(srcId)
      affectedOrgIds.add(srcId)
      orgBadges.set(srcId, { text: '待合并归档', tone: 'warn' })
      markOrgChain(srcId)
      expandOrgs.add(srcId)
    }
    if (dstId) {
      targetOrgIds.add(dstId)
      affectedOrgIds.add(dstId)
      orgBadges.set(dstId, { text: `承接 ${movedIds.length || Number(after.moved_vehicles_count ?? 0)} 辆`, tone: 'good' })
      markOrgChain(dstId)
    }
    for (const vid of movedIds) {
      affectedVehicleIds.add(vid)
      vehicleBadges.set(vid, { text: `迁入 ${asStr(dst.project_name) || '目标项目'}`, tone: 'cyan' })
      focusNodeIds.push(vehNodeId(vid))
    }
    if (srcId && dstId) {
      previewEdges.push({
        id: `prev-merge-${srcId}-${dstId}`,
        source: orgNodeId(srcId),
        target: orgNodeId(dstId),
        label: `合并迁入 ${movedIds.length || Number(after.moved_vehicles_count ?? 0)} 辆`,
        tone: 'warn',
      })
    }
  } else if (action === 'dissolve_org') {
    const orgObj = asRecord(before.org)
    const srcId = asStr(orgObj.id)
    const transferMap = asRecord(after.transfer_map) as Record<string, string>
    if (srcId) {
      sourceOrgIds.add(srcId)
      affectedOrgIds.add(srcId)
      orgBadges.set(srcId, { text: '待解散归档', tone: 'bad' })
      markOrgChain(srcId)
      expandOrgs.add(srcId)
    }
    const targetCounts = new Map<string, number>()
    for (const [vid, toId] of Object.entries(transferMap)) {
      affectedVehicleIds.add(vid)
      const dstOrg = index.orgById.get(toId)
      vehicleBadges.set(vid, { text: `转至 ${dstOrg?.project_name ?? toId}`, tone: 'warn' })
      targetCounts.set(toId, (targetCounts.get(toId) ?? 0) + 1)
      targetOrgIds.add(toId)
      affectedOrgIds.add(toId)
      markOrgChain(toId)
      focusNodeIds.push(vehNodeId(vid))
      previewEdges.push({
        id: `prev-dissolve-v-${vid}-${toId}`,
        source: vehNodeId(vid),
        target: orgNodeId(toId),
        label: `转至 ${dstOrg?.project_name ?? '目标'}`,
        tone: 'warn',
      })
    }
    for (const [toId, cnt] of targetCounts.entries()) {
      orgBadges.set(toId, { text: `接收 ${cnt} 辆`, tone: 'good' })
    }
  } else if (action === 'transfer_vehicle') {
    const vid = asStr(before.vehicle_id) || asStr(after.vehicle_id)
    const fromOrgId = asStr(before.org_id)
    const toOrgId = asStr(after.org_id)
    const toProj = asStr(after.project_name)
    if (fromOrgId) {
      sourceOrgIds.add(fromOrgId)
      affectedOrgIds.add(fromOrgId)
      orgBadges.set(fromOrgId, { text: '调出车辆', tone: 'warn' })
      markOrgChain(fromOrgId)
      expandOrgs.add(fromOrgId)
    }
    if (toOrgId) {
      targetOrgIds.add(toOrgId)
      affectedOrgIds.add(toOrgId)
      orgBadges.set(toOrgId, { text: '调入车辆', tone: 'good' })
      markOrgChain(toOrgId)
    }
    if (vid) {
      affectedVehicleIds.add(vid)
      vehicleBadges.set(vid, { text: `调拨 → ${toProj}`, tone: 'cyan' })
      focusNodeIds.push(vehNodeId(vid))
      if (toOrgId) {
        previewEdges.push({
          id: `prev-transfer-${vid}-${toOrgId}`,
          source: vehNodeId(vid),
          target: orgNodeId(toOrgId),
          label: `调拨至 ${toProj}`,
          tone: 'cyan',
        })
      }
    }
  } else if (action === 'buy_vehicle') {
    const oid = asStr(after.org_id)
    const vid = asStr(after.id) || '新车'
    const vtype = asStr(after.vehicle_type) || '待定车型'
    const ccat = asStr(after.contract_category)
    if (oid) {
      targetOrgIds.add(oid)
      affectedOrgIds.add(oid)
      orgBadges.set(oid, { text: '拟新购 1 辆', tone: 'good' })
      markOrgChain(oid)
      expandOrgs.add(oid)
      const gId = `ghost-veh:${vid}`
      ghostVehicle = { nodeId: gId, orgId: oid, vehicleId: vid, vehicleType: vtype, contractCategory: ccat, badge: '待购置入库' }
      previewEdges.push({ id: `prev-buy-${gId}`, source: orgNodeId(oid), target: gId, label: '新购入库', tone: 'good' })
      focusNodeIds.push(gId)
    }
  } else if (action === 'scrap_vehicle') {
    const vid = asStr(before.vehicle_id) || asStr(after.vehicle_id)
    const oid = asStr(before.org_id) || index.vehicleById.get(vid)?.orgId
    if (oid) {
      affectedOrgIds.add(oid)
      markOrgChain(oid)
      expandOrgs.add(oid)
    }
    if (vid) {
      affectedVehicleIds.add(vid)
      vehicleBadges.set(vid, { text: '待报废停用', tone: 'bad' })
      focusNodeIds.push(vehNodeId(vid))
    }
  } else if (action === 'update_vehicle') {
    const vid = asStr(before.vehicle_id) || asStr(after.vehicle_id)
    const oid = index.vehicleById.get(vid)?.orgId
    if (oid) {
      affectedOrgIds.add(oid)
      markOrgChain(oid)
      expandOrgs.add(oid)
    }
    if (vid) {
      affectedVehicleIds.add(vid)
      vehicleBadges.set(vid, { text: '待更新档案', tone: 'cyan' })
      focusNodeIds.push(vehNodeId(vid))
    }
  }

  return {
    draft,
    impactSummary: preview.impact_summary ?? '已生成变更预览，确认后落库',
    sourceOrgIds,
    targetOrgIds,
    affectedOrgIds,
    affectedVehicleIds,
    orgBadges,
    vehicleBadges,
    ghostOrg,
    ghostVehicle,
    previewEdges,
    expandDivisions,
    expandDepts,
    expandOrgs,
    focusNodeIds: [...new Set(focusNodeIds)],
  }
}

export function sumHealthCounts(counts: HealthCounts): { green: number; yellow: number; red: number; total: number } {
  const green = counts.green ?? 0
  const yellow = counts.yellow ?? 0
  const red = counts.red ?? 0
  return { green, yellow, red, total: green + yellow + red }
}
