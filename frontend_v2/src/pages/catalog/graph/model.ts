/**
 * 零件与报价全景图数据模型：完全由 `/api/v2/catalog/graph` 返回的真实 catalog_items 行聚合而来，
 * 不补任何占位数据。层级：根 → 双翼（机动车招标目录 / 非机动车合同目录）→ 车型大类 →（非机动车：签约供应商）→ 零件报价。
 */
import type { CatalogGraphResponse, CatalogItem, QualityFlag } from '../../../api/types'

export type Wing = 'motor' | 'nonmotor'
export type IssueFilter = 'all' | 'issues' | 'unit_missing' | 'ocr_price_anomaly'

export const WING_LABEL: Record<Wing, string> = {
  motor: '机动车招标目录',
  nonmotor: '非机动车合同目录',
}

export const WING_SUB: Record<Wing, string> = {
  motor: '统一招标价 · 按标准车型大类',
  nonmotor: '签约供应商合同价 · 按主责分工路由',
}

/** 机动车在左翼、非机动车在右翼 */
export const WING_SIDE: Record<Wing, 'left' | 'right'> = { motor: 'left', nonmotor: 'right' }

export const ISSUE_META: Record<Exclude<QualityFlag, 'ok'>, { label: string; short: string; color: string; hint: string }> = {
  unit_missing: {
    label: '缺单位',
    short: '缺单位',
    color: '#f5b301',
    hint: '合同原文未注明计量单位，价格可正常用于核价，建议补录单位',
  },
  ocr_price_anomaly: {
    label: '价格存疑',
    short: '价格存疑',
    color: '#f43f5e',
    hint: '识别出的单价疑似有误，核价时已自动拦截不采信，请核对合同原件后改价或确认',
  },
}

export interface IssueCounts {
  unit_missing: number
  ocr_price_anomaly: number
}

export interface SupplierGroup {
  key: string
  catKey: string
  supplier: string
  /** 是否为该车型大类的主责供应商 */
  primary: boolean
  items: CatalogItem[]
  issues: IssueCounts
}

export interface CategoryGroup {
  key: string
  wing: Wing
  category: string
  items: CatalogItem[]
  issues: IssueCounts
  /** 非机动车：按签约方拆分（主责在前） */
  suppliers: SupplierGroup[]
  primarySupplier: string | null
}

export interface WingInfo {
  wing: Wing
  total: number
  issues: IssueCounts
  categories: CategoryGroup[]
  supplierCounts: { supplier: string; count: number }[]
}

export interface PeerQuote {
  itemId: number
  supplier: string
  priceFen: number
}

export interface CatalogIndex {
  total: number
  issues: IssueCounts
  wings: Record<Wing, WingInfo>
  catByKey: Map<string, CategoryGroup>
  supByKey: Map<string, SupplierGroup>
  itemById: Map<number, CatalogItem>
  /** 同车型大类、同零件同规格在其他签约方的报价（价差对照） */
  peers: Map<number, PeerQuote[]>
  routing: Record<string, string>
  motorSupplier: string
  nonmotorSuppliers: string[]
}

export const catKeyOf = (wing: Wing, category: string) => `${wing}::${category}`
export const supKeyOf = (catKey: string, supplier: string) => `${catKey}::${supplier}`

export const wingOf = (it: Pick<CatalogItem, 'source_type'>): Wing => (it.source_type === 'motor' ? 'motor' : 'nonmotor')

const compact = (s: string | null | undefined) =>
  (s ?? '').replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').toUpperCase()

const emptyIssues = (): IssueCounts => ({ unit_missing: 0, ocr_price_anomaly: 0 })

function countIssues(items: CatalogItem[]): IssueCounts {
  const c = emptyIssues()
  for (const it of items) {
    if (it.quality_flag === 'unit_missing') c.unit_missing += 1
    else if (it.quality_flag === 'ocr_price_anomaly') c.ocr_price_anomaly += 1
  }
  return c
}

export const issueTotal = (c: IssueCounts) => c.unit_missing + c.ocr_price_anomaly

const FLAG_RANK: Record<QualityFlag, number> = { ocr_price_anomaly: 0, unit_missing: 1, ok: 2 }

/** 组内零件排序：待补录在前 → 被核价引用多的在前 → 名称 */
export function sortParts(items: CatalogItem[]): CatalogItem[] {
  return [...items].sort((a, b) => {
    const fa = FLAG_RANK[a.quality_flag] ?? 9
    const fb = FLAG_RANK[b.quality_flag] ?? 9
    if (fa !== fb) return fa - fb
    const ra = a.ref_count ?? 0
    const rb = b.ref_count ?? 0
    if (ra !== rb) return rb - ra
    return a.part_name.localeCompare(b.part_name, 'zh-CN') || a.id - b.id
  })
}

export function buildCatalogIndex(res: CatalogGraphResponse, items: CatalogItem[]): CatalogIndex {
  const routing = res.supplier_routing ?? {}
  const itemById = new Map<number, CatalogItem>()
  const byCat = new Map<string, CatalogItem[]>()
  for (const it of items) {
    itemById.set(it.id, it)
    const key = catKeyOf(wingOf(it), it.vehicle_category || '未分类')
    const arr = byCat.get(key)
    if (arr) arr.push(it)
    else byCat.set(key, [it])
  }

  const catByKey = new Map<string, CategoryGroup>()
  const supByKey = new Map<string, SupplierGroup>()
  const wingCats: Record<Wing, CategoryGroup[]> = { motor: [], nonmotor: [] }

  for (const [key, list] of byCat) {
    const wing = list[0] ? wingOf(list[0]) : 'nonmotor'
    const category = list[0]?.vehicle_category || '未分类'
    let suppliers: SupplierGroup[] = []
    let primarySupplier: string | null = null
    if (wing === 'nonmotor') {
      const bySup = new Map<string, CatalogItem[]>()
      for (const it of list) {
        const a = bySup.get(it.supplier)
        if (a) a.push(it)
        else bySup.set(it.supplier, [it])
      }
      // 主责：优先按分工规则；规则未覆盖时取「分工范围内」条目最多的签约方
      primarySupplier = routing[category] ?? null
      if (!primarySupplier || !bySup.has(primarySupplier)) {
        let best: string | null = null
        let bestN = -1
        for (const [s, arr] of bySup) {
          const n = arr.filter((x) => x.in_scope).length
          if (n > bestN) {
            best = s
            bestN = n
          }
        }
        primarySupplier = best
      }
      suppliers = [...bySup.entries()]
        .map(([supplier, arr]) => ({
          key: supKeyOf(key, supplier),
          catKey: key,
          supplier,
          primary: supplier === primarySupplier,
          items: sortParts(arr),
          issues: countIssues(arr),
        }))
        .sort((a, b) => Number(b.primary) - Number(a.primary) || b.items.length - a.items.length)
      for (const s of suppliers) supByKey.set(s.key, s)
    }
    const group: CategoryGroup = {
      key,
      wing,
      category,
      items: sortParts(list),
      issues: countIssues(list),
      suppliers,
      primarySupplier,
    }
    catByKey.set(key, group)
    wingCats[wing].push(group)
  }

  const sortCats = (arr: CategoryGroup[]) =>
    arr.sort((a, b) => {
      // 「通用」类放最后，其余按条目数降序
      const ga = a.category === '通用' ? 1 : 0
      const gb = b.category === '通用' ? 1 : 0
      if (ga !== gb) return ga - gb
      return b.items.length - a.items.length || a.category.localeCompare(b.category, 'zh-CN')
    })

  const mkWing = (wing: Wing): WingInfo => {
    const cats = sortCats(wingCats[wing])
    const all = cats.flatMap((c) => c.items)
    const supCount = new Map<string, number>()
    for (const it of all) supCount.set(it.supplier, (supCount.get(it.supplier) ?? 0) + 1)
    return {
      wing,
      total: all.length,
      issues: countIssues(all),
      categories: cats,
      supplierCounts: [...supCount.entries()].map(([supplier, count]) => ({ supplier, count })).sort((a, b) => b.count - a.count),
    }
  }

  // 同零件跨供应商价差：同车型大类 + 名称 + 规格一致，且双方均有有效单价
  const peerBuckets = new Map<string, CatalogItem[]>()
  for (const it of items) {
    if (it.source_type !== 'nonmotor' || !it.unit_price_fen || it.quality_flag === 'ocr_price_anomaly') continue
    const k = `${it.vehicle_category}|${compact(it.part_name)}|${compact(it.spec)}`
    const a = peerBuckets.get(k)
    if (a) a.push(it)
    else peerBuckets.set(k, [it])
  }
  const peers = new Map<number, PeerQuote[]>()
  for (const arr of peerBuckets.values()) {
    if (arr.length < 2) continue
    for (const it of arr) {
      const others = arr
        .filter((o) => o.supplier !== it.supplier)
        .map((o) => ({ itemId: o.id, supplier: o.supplier, priceFen: o.unit_price_fen as number }))
      if (others.length) peers.set(it.id, others)
    }
  }

  const motor = mkWing('motor')
  const nonmotor = mkWing('nonmotor')
  return {
    total: items.length,
    issues: countIssues(items),
    wings: { motor, nonmotor },
    catByKey,
    supByKey,
    itemById,
    peers,
    routing,
    motorSupplier: res.motor_supplier,
    nonmotorSuppliers: nonmotor.supplierCounts.map((s) => s.supplier).sort((a, b) => a.localeCompare(b, 'zh-CN')),
  }
}

/* ------------------------------------------------------------------ */
/* 检索与筛选                                                          */
/* ------------------------------------------------------------------ */

export function tokensOf(q: string): string[] {
  return q
    .trim()
    .split(/[\s,，/、]+/)
    .map((t) => compact(t))
    .filter(Boolean)
}

export function itemMatches(it: CatalogItem, tokens: string[]): boolean {
  if (!tokens.length) return true
  const blob = compact(`${it.part_name} ${it.spec ?? ''} ${it.brand ?? ''} ${it.vehicle_category ?? ''} ${it.supplier}`)
  return tokens.every((t) => blob.includes(t))
}

export function itemPassesIssue(it: CatalogItem, f: IssueFilter): boolean {
  if (f === 'all') return true
  if (f === 'issues') return it.quality_flag !== 'ok'
  return it.quality_flag === f
}

/** 与当前单价相比的跨供应商价差（取最低的对手报价） */
export function peerDiff(index: CatalogIndex, it: CatalogItem): { supplier: string; priceFen: number; diffPct: number; itemId: number } | null {
  const ps = index.peers.get(it.id)
  if (!ps?.length || !it.unit_price_fen) return null
  const best = ps.reduce((a, b) => (b.priceFen < a.priceFen ? b : a))
  const diffPct = Math.round(((it.unit_price_fen - best.priceFen) / best.priceFen) * 1000) / 10
  return { supplier: best.supplier, priceFen: best.priceFen, diffPct, itemId: best.itemId }
}

/* ------------------------------------------------------------------ */
/* 节点 ID                                                             */
/* ------------------------------------------------------------------ */

export const ROOT_ID = 'cat-root'
export const wingNodeId = (w: Wing) => `wing:${w}`
export const catNodeId = (catKey: string) => `cat:${catKey}`
export const supNodeId = (supKey: string) => `sup:${supKey}`
export const partNodeId = (id: number) => `part:${id}`
export const moreNodeId = (groupKey: string) => `more:${groupKey}`
