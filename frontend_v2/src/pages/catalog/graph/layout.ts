import type { Node } from '@xyflow/react'
import type { CatalogItem } from '../../../api/types'
import type { Box } from '../../../lib/flowFit'
import type { PanoramaEdge } from '../../panorama/layout'
import {
  ROOT_ID,
  WING_SIDE,
  catNodeId,
  itemMatches,
  itemPassesIssue,
  moreNodeId,
  partNodeId,
  peerDiff,
  supNodeId,
  wingNodeId,
  type CatalogIndex,
  type IssueCounts,
  type IssueFilter,
  type Wing,
} from './model'

export const PART_PAGE = 10

export type Side = 'left' | 'right' | 'center'

interface Base extends Record<string, unknown> {
  side: Side
  dimmed: boolean
  selected: boolean
}

export interface RootData extends Base {
  kind: 'root'
  total: number
  issues: IssueCounts
  motorTotal: number
  nonmotorTotal: number
}

export interface WingData extends Base {
  kind: 'wing'
  wing: Wing
  total: number
  catCount: number
  issues: IssueCounts
  supplierCounts: { supplier: string; count: number }[]
}

export interface CategoryData extends Base {
  kind: 'category'
  catKey: string
  wing: Wing
  category: string
  count: number
  /** 检索 / 筛选生效时的命中条数 */
  matchCount: number | null
  issues: IssueCounts
  primarySupplier: string | null
  supplierCount: number
  expanded: boolean
}

export interface SupplierData extends Base {
  kind: 'supplier'
  supKey: string
  catKey: string
  category: string
  supplier: string
  primary: boolean
  count: number
  matchCount: number | null
  issues: IssueCounts
  expanded: boolean
}

export interface PartData extends Base {
  kind: 'part'
  item: CatalogItem
  peer: { supplier: string; priceFen: number; diffPct: number; itemId: number } | null
  matched: boolean
}

export interface MoreData extends Base {
  kind: 'more'
  groupKey: string
  shown: number
  total: number
}

export type CatalogNodeData = RootData | WingData | CategoryData | SupplierData | PartData | MoreData
export type CatalogNode = Node<CatalogNodeData, CatalogNodeData['kind']>

export const NODE_W: Record<CatalogNodeData['kind'], number> = {
  root: 252,
  wing: 240,
  category: 232,
  supplier: 224,
  part: 256,
  more: 224,
}

export const NODE_H: Record<CatalogNodeData['kind'], number> = {
  root: 160,
  wing: 140,
  category: 108,
  supplier: 96,
  part: 88,
  more: 48,
}

const COL_GAP = 96
const ROW_GAP = 16
const GROUP_GAP = 40

/** 各层离画面中轴线的起始距离（右翼为节点左边缘 x，左翼镜像） */
const DEPTH_START = (() => {
  const d1 = NODE_W.root / 2 + COL_GAP
  const d2 = d1 + NODE_W.wing + COL_GAP
  const d3 = d2 + NODE_W.category + COL_GAP
  const d4 = d3 + NODE_W.supplier + COL_GAP
  return [0, d1, d2, d3, d4]
})()

export function catalogNodeBox(n: CatalogNode): Box {
  return { x: n.position.x, y: n.position.y, width: NODE_W[n.data.kind], height: NODE_H[n.data.kind] }
}

export interface CatalogLayoutParams {
  index: CatalogIndex
  expandedCats: Set<string>
  expandedSups: Set<string>
  pageLimits: Map<string, number>
  tokens: string[]
  issueFilter: IssueFilter
  selectedItemId: number | null
  selectedKey: string | null
}

interface TItem {
  id: string
  data: CatalogNodeData
  depth: number
  children: TItem[]
  edgeColor: string
  span?: number
  y?: number
}

const h = (t: TItem) => NODE_H[t.data.kind]
const gap = (a: TItem, b: TItem) => (a.children.length || b.children.length ? GROUP_GAP : ROW_GAP)

function span(t: TItem): number {
  if (!t.children.length) return (t.span = h(t))
  let s = 0
  t.children.forEach((c, i) => {
    s += span(c) + (i > 0 ? gap(t.children[i - 1], c) : 0)
  })
  return (t.span = Math.max(h(t), s))
}

function place(t: TItem, top: number, side: 'left' | 'right', parentId: string, nodes: CatalogNode[], edges: PanoramaEdge[], sourceHandle?: string) {
  const self = h(t)
  const total = t.span ?? self
  let y = top + (total - self) / 2
  if (t.children.length) {
    const childSum = t.children.reduce((a, c, i) => a + (c.span ?? 0) + (i > 0 ? gap(t.children[i - 1], c) : 0), 0)
    let cur = top + Math.max(0, (total - childSum) / 2)
    t.children.forEach((c, i) => {
      if (i > 0) cur += gap(t.children[i - 1], c)
      place(c, cur, side, t.id, nodes, edges)
      cur += c.span ?? 0
    })
    const f = t.children[0]
    const l = t.children[t.children.length - 1]
    y = ((f.y ?? 0) + h(f) / 2 + (l.y ?? 0) + h(l) / 2) / 2 - self / 2
  }
  t.y = y
  const w = NODE_W[t.data.kind]
  const start = DEPTH_START[t.depth] ?? 0
  const x = side === 'right' ? start : -start - w
  nodes.push({ id: t.id, type: t.data.kind, position: { x, y }, data: t.data, draggable: false, selectable: true })
  edges.push({
    id: `e:${parentId}->${t.id}`,
    source: parentId,
    target: t.id,
    sourceHandle,
    type: 'panorama',
    data: { kind: 'hierarchy', color: t.edgeColor, dimmed: t.data.dimmed },
  })
}

const QUALITY_EDGE: Record<string, string> = {
  ok: 'rgba(94,234,212,0.32)',
  unit_missing: 'rgba(245,179,1,0.55)',
  ocr_price_anomaly: 'rgba(244,63,94,0.6)',
}

export function buildCatalogGraph(p: CatalogLayoutParams): { nodes: CatalogNode[]; edges: PanoramaEdge[] } {
  const { index } = p
  const filtering = p.tokens.length > 0 || p.issueFilter !== 'all'
  const passes = (it: CatalogItem) => itemMatches(it, p.tokens) && itemPassesIssue(it, p.issueFilter)

  const partItems = (groupKey: string, pool: CatalogItem[], side: Side, depth: number): TItem[] => {
    const limit = p.pageLimits.get(groupKey) ?? PART_PAGE
    const shown = pool.slice(0, limit)
    const out: TItem[] = shown.map((it) => ({
      id: partNodeId(it.id),
      depth,
      children: [],
      edgeColor: QUALITY_EDGE[it.quality_flag] ?? QUALITY_EDGE.ok,
      data: {
        kind: 'part' as const,
        side,
        item: it,
        peer: peerDiff(index, it),
        matched: filtering,
        dimmed: false,
        selected: p.selectedItemId === it.id,
      },
    }))
    if (pool.length > PART_PAGE) {
      out.push({
        id: moreNodeId(groupKey),
        depth,
        children: [],
        edgeColor: 'rgba(120,170,255,0.18)',
        data: { kind: 'more' as const, side, groupKey, shown: shown.length, total: pool.length, dimmed: false, selected: false },
      })
    }
    return out
  }

  const wingTree = (wing: Wing): TItem => {
    const info = index.wings[wing]
    const side = WING_SIDE[wing]
    let wingHits = 0
    const cats: TItem[] = info.categories.map((cg) => {
      const pool = filtering ? cg.items.filter(passes) : cg.items
      wingHits += pool.length
      const expanded = p.expandedCats.has(cg.key)
      const dimmed = filtering && pool.length === 0
      let children: TItem[] = []
      if (expanded && pool.length) {
        if (wing === 'motor') {
          children = partItems(cg.key, pool, side, 3)
        } else {
          children = cg.suppliers
            .map((sg) => {
              const sPool = filtering ? sg.items.filter(passes) : sg.items
              const sExpanded = p.expandedSups.has(sg.key)
              return {
                id: supNodeId(sg.key),
                depth: 3,
                edgeColor: sg.primary ? 'rgba(94,234,212,0.5)' : 'rgba(152,135,239,0.45)',
                children: sExpanded && sPool.length ? partItems(sg.key, sPool, side, 4) : [],
                data: {
                  kind: 'supplier' as const,
                  side,
                  supKey: sg.key,
                  catKey: cg.key,
                  category: cg.category,
                  supplier: sg.supplier,
                  primary: sg.primary,
                  count: sg.items.length,
                  matchCount: filtering ? sPool.length : null,
                  issues: sg.issues,
                  expanded: sExpanded,
                  dimmed: filtering && sPool.length === 0,
                  selected: p.selectedKey === sg.key,
                },
              }
            })
        }
      }
      const issueN = cg.issues.unit_missing + cg.issues.ocr_price_anomaly
      return {
        id: catNodeId(cg.key),
        depth: 2,
        edgeColor: cg.issues.ocr_price_anomaly ? 'rgba(244,63,94,0.45)' : issueN ? 'rgba(245,179,1,0.4)' : 'rgba(51,140,237,0.45)',
        children,
        data: {
          kind: 'category' as const,
          side,
          catKey: cg.key,
          wing,
          category: cg.category,
          count: cg.items.length,
          matchCount: filtering ? pool.length : null,
          issues: cg.issues,
          primarySupplier: cg.primarySupplier,
          supplierCount: cg.suppliers.length,
          expanded,
          dimmed,
          selected: p.selectedKey === cg.key,
        },
      }
    })
    return {
      id: wingNodeId(wing),
      depth: 1,
      edgeColor: wing === 'motor' ? 'rgba(94,234,212,0.45)' : 'rgba(152,135,239,0.5)',
      children: cats,
      data: {
        kind: 'wing',
        side,
        wing,
        total: info.total,
        catCount: info.categories.length,
        issues: info.issues,
        supplierCounts: info.supplierCounts,
        dimmed: filtering && wingHits === 0,
        selected: p.selectedKey === wing,
      },
    }
  }

  const nodes: CatalogNode[] = []
  const edges: PanoramaEdge[] = []

  nodes.push({
    id: ROOT_ID,
    type: 'root',
    position: { x: -NODE_W.root / 2, y: -NODE_H.root / 2 },
    data: {
      kind: 'root',
      side: 'center',
      total: index.total,
      issues: index.issues,
      motorTotal: index.wings.motor.total,
      nonmotorTotal: index.wings.nonmotor.total,
      dimmed: false,
      selected: false,
    },
    draggable: false,
    selectable: true,
  })

  for (const wing of ['motor', 'nonmotor'] as Wing[]) {
    const t = wingTree(wing)
    const s = span(t)
    // 每一翼都以根节点为中轴上下居中 → 左右对称
    place(t, -s / 2, WING_SIDE[wing] === 'left' ? 'left' : 'right', ROOT_ID, nodes, edges, WING_SIDE[wing] === 'left' ? 'l' : 'r')
  }

  return { nodes, edges }
}
