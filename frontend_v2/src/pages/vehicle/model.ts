import type { PanoramaResponse, RepairOrder, TrafficLight, VehicleLifecycleResponse, VehicleStatus } from '../../api/types'
import { ASSEMBLIES, classifyPart, zoneToAssembly, type AssemblyName } from './three/classify'

export interface FleetSwitcherItem {
  vehicleId: string
  stickerCode: string | null
  plate: string | null
  vehicleType: string | null
  division: string
  dept: string
  orgId: string
  projectName: string
  healthLight: TrafficLight
  orderCount: number
  status: VehicleStatus | string
}

export function flattenPanoramaVehicles(panorama: PanoramaResponse | null | undefined): FleetSwitcherItem[] {
  if (!panorama) return []
  const list: FleetSwitcherItem[] = []
  for (const div of panorama.tree) {
    for (const dept of div.departments) {
      for (const proj of dept.projects) {
        for (const v of proj.vehicles) {
          list.push({
            vehicleId: v.vehicle_id,
            stickerCode: v.sticker_code,
            plate: v.plate,
            vehicleType: v.vehicle_type,
            division: div.division,
            dept: dept.dept,
            orgId: proj.org_id,
            projectName: proj.project_name,
            healthLight: v.health_light,
            orderCount: v.order_count,
            status: v.status,
          })
        }
      }
    }
  }
  return list
}

export interface FleetSearchResult {
  items: FleetSwitcherItem[]
  isBareNumberCollision: boolean
  bareNumber: string | null
}

/** 切车搜索：支持车牌/贴码/裸号重号消歧/车型/项目 */
export function searchFleetVehicles(items: FleetSwitcherItem[], rawQuery: string): FleetSearchResult {
  const q = rawQuery.trim()
  if (!q) {
    // 无搜索词时优先置顶有维修记录或异常状态的真实车辆
    const sorted = [...items].sort((a, b) => {
      if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount
      const rank = { red: 0, yellow: 1, green: 2 } as const
      return (rank[a.healthLight] ?? 9) - (rank[b.healthLight] ?? 9)
    })
    return { items: sorted.slice(0, 30), isBareNumberCollision: false, bareNumber: null }
  }

  const bare = /^(?:第)?0*(\d{1,5})号?$/i.exec(q)
  if (bare) {
    const num = Number(bare[1])
    const hits = items.filter((v) => {
      const code = v.stickerCode || v.vehicleId
      const m = /^(?:深蓝|浅蓝|黄|粉|绿|红|蓝|橙|紫|灰|白|黑|L)\s*0*(\d{1,5})$/i.exec(code)
      return m ? Number(m[1]) === num : false
    })
    if (hits.length > 0) {
      return {
        items: hits.slice(0, 24),
        isBareNumberCollision: hits.length > 1,
        bareNumber: String(num),
      }
    }
  }

  const ql = q.toLowerCase()
  const hits = items.filter((v) =>
    [v.vehicleId, v.stickerCode ?? '', v.plate ?? '', v.vehicleType ?? '', v.projectName, v.dept].some((f) =>
      f.toLowerCase().includes(ql),
    ),
  )
  return { items: hits.slice(0, 30), isBareNumberCollision: false, bareNumber: null }
}

export interface AssemblyHeatInfo {
  assembly: AssemblyName
  repairCount: number
  totalSpendFen: number
  lastRepairedAt: string | null
  worstLight: TrafficLight | null
  topParts: string[]
}

const LIGHT_PRIO: Record<TrafficLight, number> = { red: 2, yellow: 1, green: 0 }

export function computeAssemblyHeat(data: VehicleLifecycleResponse): Record<AssemblyName, AssemblyHeatInfo> {
  const map = {} as Record<AssemblyName, AssemblyHeatInfo>
  for (const a of ASSEMBLIES) {
    map[a] = {
      assembly: a,
      repairCount: 0,
      totalSpendFen: 0,
      lastRepairedAt: null,
      worstLight: null,
      topParts: [],
    }
  }

  const partCounts: Record<AssemblyName, Map<string, number>> = {
    车身外壳: new Map(),
    动力与油液三滤: new Map(),
    四轮与轮胎: new Map(),
    '离合/传动底盘': new Map(),
    灯具与雨刮: new Map(),
    '电气/作业总成': new Map(),
  }

  for (const ro of data.repair_timeline) {
    if (ro.approval_status === 'rejected') continue
    const dateStr = ro.created_at ? ro.created_at.slice(0, 10) : null
    for (const line of ro.lines ?? []) {
      const asm = classifyPart(line.raw_part_name ?? '', line.raw_spec ?? '')
      if (asm === '其他/未归类') continue
      const target = map[asm]
      target.repairCount += 1
      const lineFen = Number((line.declared_subtotal_fen as number | null) ?? line.catalog_subtotal_fen ?? 0)
      target.totalSpendFen += Number.isFinite(lineFen) ? lineFen : 0
      if (dateStr && (!target.lastRepairedAt || dateStr > target.lastRepairedAt)) {
        target.lastRepairedAt = dateStr
      }
      if (!target.worstLight || LIGHT_PRIO[ro.traffic_light] > LIGHT_PRIO[target.worstLight]) {
        target.worstLight = ro.traffic_light
      }
      const pm = partCounts[asm]
      pm.set(line.raw_part_name, (pm.get(line.raw_part_name) ?? 0) + 1)
    }
  }

  // 若时间轴暂无细行但 part_wear_by_zone 有统计（兜底兼容）
  const hasTimelineHits = ASSEMBLIES.some((a) => map[a].repairCount > 0)
  if (!hasTimelineHits) {
    for (const z of data.part_wear_by_zone ?? []) {
      const asm = zoneToAssembly(z.zone, Boolean(data.vehicle.is_motor))
      if (!asm) continue
      const target = map[asm]
      target.repairCount += z.repair_count
      target.totalSpendFen += z.total_spend_fen
      if (z.last_repaired_at && (!target.lastRepairedAt || z.last_repaired_at > target.lastRepairedAt)) {
        target.lastRepairedAt = z.last_repaired_at
      }
      for (const tp of z.top_parts ?? []) {
        partCounts[asm].set(tp.part_name, (partCounts[asm].get(tp.part_name) ?? 0) + tp.count)
      }
    }
  }

  for (const a of ASSEMBLIES) {
    map[a].topParts = [...partCounts[a].entries()]
      .sort((x, y) => y[1] - x[1])
      .slice(0, 4)
      .map(([name]) => name)
  }

  return map
}

export function assembliesOfOrder(order: RepairOrder): AssemblyName[] {
  const set = new Set<AssemblyName>()
  for (const line of order.lines ?? []) {
    const asm = classifyPart(line.raw_part_name ?? '', line.raw_spec ?? '')
    if (asm !== '其他/未归类') set.add(asm)
  }
  return [...set]
}

export interface ComplianceCardItem {
  kind: 'inspection' | 'insurance' | 'planned_scrap'
  label: string
  dueDate: string | null
  daysLeft: number | null
  tone: 'good' | 'yellow' | 'red' | 'missing' | 'scrapped'
  statusText: string
  detailText: string
}

export function buildComplianceCards(data: VehicleLifecycleResponse): ComplianceCardItem[] {
  const v = data.vehicle
  const isScrapped = v.status === 'scrapped' || Boolean(v.actual_scrap_date)
  const remByKind = new Map(data.vehicle.reminders?.map((r) => [r.kind, r]) ?? [])

  const todayMs = Date.now()
  const calcDays = (iso: string | null | undefined): number | null => {
    if (!iso) return null
    const d = new Date(`${iso.slice(0, 10)}T00:00:00+08:00`)
    if (Number.isNaN(d.getTime())) return null
    return Math.ceil((d.getTime() - todayMs) / 86_400_000)
  }

  const makeItem = (
    kind: ComplianceCardItem['kind'],
    label: string,
    dueDate: string | null | undefined,
  ): ComplianceCardItem => {
    const rem = remByKind.get(kind)
    if (isScrapped) {
      return {
        kind,
        label,
        dueDate: dueDate ? dueDate.slice(0, 10) : null,
        daysLeft: null,
        tone: 'scrapped',
        statusText: '已报废停用',
        detailText: v.actual_scrap_date ? `实际报废日 ${v.actual_scrap_date.slice(0, 10)}` : '常规到期提醒已关闭',
      }
    }
    if (!dueDate) {
      return {
        kind,
        label,
        dueDate: null,
        daysLeft: null,
        tone: 'missing',
        statusText: '未录入',
        detailText: '台账暂缺该到期日期，可点击右上角补录',
      }
    }
    const days = rem ? rem.days_left : calcDays(dueDate)
    const tone: ComplianceCardItem['tone'] = rem
      ? rem.level === 'red'
        ? 'red'
        : 'yellow'
      : days !== null && days < 0
        ? kind === 'planned_scrap'
          ? 'yellow'
          : 'red'
        : 'good'
    const statusText =
      days === null
        ? '已录入'
        : days < 0
          ? `已逾期 ${-days} 天`
          : days === 0
            ? '今日到期'
            : `剩余 ${days} 天`
    return {
      kind,
      label,
      dueDate: dueDate.slice(0, 10),
      daysLeft: days,
      tone,
      statusText,
      detailText: rem ? rem.message : `到期日 ${dueDate.slice(0, 10)} · 在有效期内`,
    }
  }

  return [
    makeItem('inspection', '车辆年检', v.inspection_due_date),
    makeItem('insurance', '车辆保险', v.insurance_due_date),
    makeItem('planned_scrap', '计划报废', v.effective_planned_scrap_date ?? v.planned_scrap_date),
  ]
}

export const APPROVAL_TEXT: Record<string, string> = {
  auto_approved: '自动放行',
  pending: '待人工审批',
  approved: '审批通过',
  rejected: '已驳回',
}

export const EVENT_TEXT: Record<string, string> = {
  transfer_vehicle: '组织调拨',
  buy_vehicle: '购置入库',
  scrap_vehicle: '报废归档',
  update_vehicle: '档案补录/变更',
  merge_org: '项目合并承接',
  dissolve_org: '项目解散转入',
  rename_org: '项目更名',
  create_org: '新增项目',
  excel_import: '台账批量导入',
}
