import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type EdgeTypes, type Node, type NodeTypes } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../../api/client'
import type { CatalogGraphResponse, CatalogItem } from '../../../api/types'
import { IconClose, IconRefresh, IconSearch } from '../../../components/ui/Icons'
import { useApi } from '../../../hooks/useApi'
import { unionBox, viewportForBox, type Insets } from '../../../lib/flowFit'
import type { PanoramaEdge } from '../../panorama/layout'
import { PanoramaEdgeView } from '../../panorama/PanoramaNodes'
import { ItemDrawer, type DrawerMode } from '../ItemDrawer'
import { PART_PAGE, buildCatalogGraph, catalogNodeBox, type CatalogNode, type CatalogNodeData } from './layout'
import {
  ISSUE_META,
  ROOT_ID,
  buildCatalogIndex,
  catKeyOf,
  catNodeId,
  itemMatches,
  itemPassesIssue,
  partNodeId,
  supKeyOf,
  supNodeId,
  tokensOf,
  wingNodeId,
  wingOf,
  type CatalogIndex,
  type IssueFilter,
  type Wing,
} from './model'
import { CATALOG_NODE_TYPES, CatalogGraphContext, type CatalogGraphActions } from './nodes'

const NODE_TYPES = CATALOG_NODE_TYPES as unknown as NodeTypes
const EDGE_TYPES: EdgeTypes = { panorama: PanoramaEdgeView }
const DRAWER_W = 400
const SIDE_PAD = 24
const TOOLBAR_H = 68

interface FocusReq {
  nodeIds: string[]
  branchOf?: string
  seq: number
}

/* ------------------------------------------------------------------ */
/* 画布：只负责渲染与视口                                               */
/* ------------------------------------------------------------------ */
function Canvas({
  nodes,
  edges,
  focus,
  insets,
  onNodeClick,
  onPaneClick,
  fitAllSeq,
}: {
  nodes: CatalogNode[]
  edges: PanoramaEdge[]
  focus: FocusReq | null
  insets: Insets
  onNodeClick: (n: CatalogNode) => void
  onPaneClick: () => void
  fitAllSeq: number
}) {
  const rf = useReactFlow<CatalogNode, PanoramaEdge>()
  const wrapRef = useRef<HTMLDivElement>(null)
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const edgesRef = useRef(edges)
  edgesRef.current = edges
  const insetsRef = useRef(insets)
  insetsRef.current = insets
  const lastTarget = useRef<FocusReq | null>(null)

  const fitTo = useCallback(
    (req: FocusReq | null, duration = 460) => {
      const el = wrapRef.current
      if (!el || !el.clientWidth || !el.clientHeight) return
      const all = nodesRef.current
      let picked = all
      if (req) {
        const ids = new Set(req.nodeIds)
        if (req.branchOf) {
          ids.add(req.branchOf)
          for (const e of edgesRef.current) {
            if (e.source === req.branchOf) ids.add(e.target)
            if (e.target === req.branchOf) ids.add(e.source)
          }
        }
        const sel = all.filter((n) => ids.has(n.id))
        if (sel.length) picked = sel
      }
      const box = unionBox(picked.map(catalogNodeBox))
      if (!box) return
      const few = picked.length <= 2
      const vp = viewportForBox(box, { width: el.clientWidth, height: el.clientHeight }, insetsRef.current, {
        minZoom: 0.2,
        maxZoom: few ? 0.95 : 1.05,
        pad: few ? 80 : 32,
      })
      void rf.setViewport(vp, { duration })
    },
    [rf],
  )

  const lastSeq = useRef(-1)
  useEffect(() => {
    if (!focus || focus.seq === lastSeq.current) return
    lastSeq.current = focus.seq
    lastTarget.current = focus.nodeIds.length || focus.branchOf ? focus : null
    const t = setTimeout(() => fitTo(lastTarget.current), 70)
    return () => clearTimeout(t)
  }, [focus, fitTo])

  const lastFitAll = useRef(fitAllSeq)
  useEffect(() => {
    if (fitAllSeq === lastFitAll.current) return
    lastFitAll.current = fitAllSeq
    lastTarget.current = null
    fitTo(null, 380)
  }, [fitAllSeq, fitTo])

  const didInit = useRef(false)
  useEffect(() => {
    if (didInit.current || !nodes.length) return
    didInit.current = true
    const t = setTimeout(() => fitTo(lastTarget.current, 0), 60)
    return () => clearTimeout(t)
  }, [nodes.length, fitTo])

  // 抽屉开合：按最近目标重新居中
  const insetKey = `${insets.left}|${insets.right}|${insets.bottom}`
  const prevInsetKey = useRef(insetKey)
  useEffect(() => {
    if (prevInsetKey.current === insetKey) return
    prevInsetKey.current = insetKey
    const t = setTimeout(() => fitTo(lastTarget.current, 320), 40)
    return () => clearTimeout(t)
  }, [insetKey, fitTo])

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

  return (
    <div ref={wrapRef} className="h-full w-full">
      <ReactFlow<CatalogNode, PanoramaEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodeClick={(_, n: Node) => onNodeClick(n as CatalogNode)}
        onPaneClick={onPaneClick}
        minZoom={0.2}
        maxZoom={1.5}
        nodesConnectable={false}
        nodesDraggable={false}
        className="trace-flow"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="rgba(120,170,255,0.16)" />
      </ReactFlow>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* 状态容器                                                            */
/* ------------------------------------------------------------------ */
interface Props {
  /** 外部（KPI 卡片）触发的质量筛选 */
  issueSeed?: { filter: IssueFilter; seq: number }
  onToast: (tone: 'success' | 'error' | 'info', text: string) => void
  onDataChanged?: () => void
}

function GraphInner({ issueSeed, onToast, onDataChanged }: Props) {
  const [sp, setSp] = useSearchParams()
  const urlItem = sp.get('item_id')
  const urlQ = sp.get('q')

  const feed = useApi<CatalogGraphResponse>((signal) => api.getCatalogGraph(signal), [])
  const [items, setItems] = useState<CatalogItem[] | null>(null)
  useEffect(() => {
    if (feed.data) setItems(feed.data.items)
  }, [feed.data])

  const index: CatalogIndex | null = useMemo(
    () => (feed.data && items ? buildCatalogIndex(feed.data, items) : null),
    [feed.data, items],
  )
  const indexRef = useRef(index)
  indexRef.current = index

  const [qInput, setQInput] = useState(urlQ ?? '')
  const [qApplied, setQApplied] = useState(urlQ ?? '')
  useEffect(() => {
    const t = setTimeout(() => setQApplied(qInput), 320)
    return () => clearTimeout(t)
  }, [qInput])
  const [issueFilter, setIssueFilter] = useState<IssueFilter>('all')
  const tokens = useMemo(() => tokensOf(qApplied), [qApplied])
  const filtering = tokens.length > 0 || issueFilter !== 'all'

  const [expandedCats, setExpandedCats] = useState<Set<string>>(() => new Set())
  const [expandedSups, setExpandedSups] = useState<Set<string>>(() => new Set())
  const [pageLimits, setPageLimits] = useState<Map<string, number>>(() => new Map())
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<DrawerMode | null>(null)
  const [focus, setFocus] = useState<FocusReq | null>(null)
  const [fitAllSeq, setFitAllSeq] = useState(0)

  const expandedCatsRef = useRef(expandedCats)
  expandedCatsRef.current = expandedCats
  const expandedSupsRef = useRef(expandedSups)
  expandedSupsRef.current = expandedSups
  const filterRef = useRef({ tokens, issueFilter })
  filterRef.current = { tokens, issueFilter }

  const focusNodes = useCallback((nodeIds: string[], branchOf?: string) => {
    setFocus((prev) => ({ nodeIds, branchOf, seq: (prev?.seq ?? 0) + 1 }))
  }, [])

  /* ---------- URL：item_id 追溯 ---------- */
  const handledUrl = useRef<string | null>(null)
  const writeUrl = useCallback(
    (itemId: number | null, q?: string) => {
      setSp(
        (prev) => {
          const n = new URLSearchParams(prev)
          if (itemId !== null) n.set('item_id', String(itemId))
          else n.delete('item_id')
          if (q !== undefined) {
            if (q.trim()) n.set('q', q.trim())
            else n.delete('q')
          }
          handledUrl.current = `${n.get('item_id') ?? ''}|${n.get('q') ?? ''}`
          return n
        },
        { replace: true },
      )
    },
    [setSp],
  )

  const passesNow = useCallback((it: CatalogItem) => {
    const f = filterRef.current
    return itemMatches(it, f.tokens) && itemPassesIssue(it, f.issueFilter)
  }, [])

  /** 定位零件：展开所属目录与车型大类，翻页到该条，高亮并打开右侧抽屉 */
  const locate = useCallback(
    (itemId: number, opts: { silentUrl?: boolean } = {}) => {
      const idx = indexRef.current
      const it = idx?.itemById.get(itemId)
      if (!idx || !it) {
        onToast('error', `未找到合同零件 #${itemId}，可能已被删除或不在当前数据库`)
        return
      }
      const wing = wingOf(it)
      const catKey = catKeyOf(wing, it.vehicle_category || '未分类')
      const cg = idx.catByKey.get(catKey)
      if (!cg) return
      const groupKey = wing === 'nonmotor' ? supKeyOf(catKey, it.supplier) : catKey
      const group = wing === 'nonmotor' ? idx.supByKey.get(groupKey)?.items ?? [] : cg.items
      let pool = group
      if (filterRef.current.tokens.length || filterRef.current.issueFilter !== 'all') {
        if (passesNow(it)) pool = group.filter(passesNow)
        else {
          // 目标条目不在当前筛选结果内：清除筛选再定位
          setQInput('')
          setQApplied('')
          setIssueFilter('all')
          filterRef.current = { tokens: [], issueFilter: 'all' }
        }
      }
      const pos = pool.findIndex((x) => x.id === itemId)
      setExpandedCats(new Set([catKey]))
      setExpandedSups(wing === 'nonmotor' ? new Set([groupKey]) : new Set())
      setPageLimits((prev) => {
        const next = new Map(prev)
        next.set(groupKey, Math.max(prev.get(groupKey) ?? PART_PAGE, pos + 1))
        return next
      })
      setSelectedItemId(itemId)
      setSelectedKey(null)
      setDrawer({ kind: 'item', itemId })
      if (!opts.silentUrl) writeUrl(itemId)
      focusNodes([partNodeId(itemId)])
    },
    [focusNodes, onToast, passesNow, writeUrl],
  )

  useEffect(() => {
    if (!index) return
    const key = `${urlItem ?? ''}|${urlQ ?? ''}`
    if (key === handledUrl.current) return
    handledUrl.current = key
    if (urlItem) {
      const id = Number(urlItem)
      if (Number.isFinite(id)) locate(id, { silentUrl: true })
    } else if (urlQ) {
      setQInput(urlQ)
      setQApplied(urlQ)
    }
  }, [index, urlItem, urlQ, locate])

  /* ---------- 检索 / 质量筛选：自动展开命中分支并聚焦 ---------- */
  useEffect(() => {
    if (!issueSeed || issueSeed.seq === 0) return
    setIssueFilter(issueSeed.filter)
  }, [issueSeed])

  useEffect(() => {
    const idx = indexRef.current
    if (!idx || !filtering) return
    const pass = (it: CatalogItem) => itemMatches(it, tokens) && itemPassesIssue(it, issueFilter)
    const hitCats = [...idx.catByKey.values()].filter((c) => c.items.some(pass))
    const hits = hitCats.reduce((a, c) => a + c.items.filter(pass).length, 0)
    const t = setTimeout(() => {
      if (!hitCats.length) return
      // 命中集中（≤6 个车型大类且条目不多）时直接展开到零件；否则停在车型大类层，用「命中 n」提示逐类点开
      if (hitCats.length <= 6 && hits <= 80) {
        setExpandedCats(new Set(hitCats.map((c) => c.key)))
        const sups = hitCats.flatMap((c) => c.suppliers.filter((s) => s.items.some(pass)).map((s) => s.key))
        setExpandedSups(new Set(sups))
        const partIds = hitCats
          .flatMap((c) => c.items.filter(pass))
          .slice(0, 16)
          .map((x) => partNodeId(x.id))
        focusNodes([...partIds, ...hitCats.map((c) => catNodeId(c.key))])
      } else {
        setExpandedCats(new Set())
        setExpandedSups(new Set())
        focusNodes(hitCats.map((c) => catNodeId(c.key)).concat([ROOT_ID]))
      }
    }, 60)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens, issueFilter, filtering])

  // 检索词与 URL 同步（便于复制链接追溯）
  useEffect(() => {
    if (!index) return
    if ((urlQ ?? '') === qApplied.trim()) return
    writeUrl(selectedItemId, qApplied)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qApplied])

  /* ---------- 节点动作（手风琴式渐进展开） ---------- */
  const openCreate = useCallback((wing: Wing, category?: string, supplier?: string) => {
    setSelectedItemId(null)
    setDrawer({ kind: 'create', wing, category, supplier })
  }, [])

  const actions: CatalogGraphActions = useMemo(
    () => ({
      toggleCategory: (catKey: string) => {
        const idx = indexRef.current
        const cg = idx?.catByKey.get(catKey)
        if (!cg) return
        if (expandedCatsRef.current.has(catKey)) {
          setExpandedCats((prev) => {
            const n = new Set(prev)
            n.delete(catKey)
            return n
          })
          setSelectedKey(null)
          focusNodes([], wingNodeId(cg.wing))
          return
        }
        const f = filterRef.current
        const searching = f.tokens.length > 0 || f.issueFilter !== 'all'
        // 检索中允许多类并开以对照；平时只保留当前一类，其余收拢
        setExpandedCats((prev) => (searching ? new Set(prev).add(catKey) : new Set([catKey])))
        let focusBranch = catNodeId(catKey)
        const extraFocus: string[] = []
        if (cg.wing === 'nonmotor') {
          const pass = (it: CatalogItem) => itemMatches(it, f.tokens) && itemPassesIssue(it, f.issueFilter)
          const openSups = searching
            ? cg.suppliers.filter((s) => s.items.some(pass)).map((s) => s.key)
            : cg.suppliers.filter((s) => s.primary).map((s) => s.key).slice(0, 1)
          setExpandedSups((prev) => {
            const keep = searching ? [...prev] : []
            return new Set([...keep, ...openSups])
          })
          if (openSups.length > 0) {
            extraFocus.push(catNodeId(catKey))
            focusBranch = supNodeId(openSups[0])
          }
        }
        setSelectedKey(catKey)
        focusNodes(extraFocus, focusBranch)
      },
      toggleSupplier: (supKey: string) => {
        const sg = indexRef.current?.supByKey.get(supKey)
        if (!sg) return
        if (expandedSupsRef.current.has(supKey)) {
          setExpandedSups((prev) => {
            const n = new Set(prev)
            n.delete(supKey)
            return n
          })
          focusNodes([], catNodeId(sg.catKey))
        } else {
          // 同一车型大类下可同时展开两家对照价差；其他车型大类的展开收拢
          setExpandedSups((prev) => new Set([...[...prev].filter((k) => k.startsWith(`${sg.catKey}::`)), supKey]))
          focusNodes([], supNodeId(supKey))
        }
        setSelectedKey(supKey)
      },
      showMore: (groupKey: string) => {
        setPageLimits((prev) => new Map(prev).set(groupKey, (prev.get(groupKey) ?? PART_PAGE) + PART_PAGE))
        focusNodes([], groupKey.split('::').length > 2 ? supNodeId(groupKey) : catNodeId(groupKey))
      },
      showAll: (groupKey: string, total: number) => {
        setPageLimits((prev) => new Map(prev).set(groupKey, total))
        focusNodes([], groupKey.split('::').length > 2 ? supNodeId(groupKey) : catNodeId(groupKey))
      },
      collapsePage: (groupKey: string) => {
        setPageLimits((prev) => new Map(prev).set(groupKey, PART_PAGE))
        focusNodes([], groupKey.split('::').length > 2 ? supNodeId(groupKey) : catNodeId(groupKey))
      },
      addPart: (catKey: string, supplier?: string) => {
        const cg = indexRef.current?.catByKey.get(catKey)
        if (!cg) return
        openCreate(cg.wing, cg.category, supplier ?? cg.primarySupplier ?? undefined)
      },
    }),
    [focusNodes, openCreate],
  )

  const overview = useCallback(() => {
    setExpandedCats(new Set())
    setExpandedSups(new Set())
    setSelectedKey(null)
    setFitAllSeq((s) => s + 1)
  }, [])

  const onNodeClick = useCallback(
    (n: CatalogNode) => {
      const d = n.data as CatalogNodeData
      if (d.kind === 'part') locate(d.item.id)
      else if (d.kind === 'category') actions.toggleCategory(d.catKey)
      else if (d.kind === 'supplier') actions.toggleSupplier(d.supKey)
      else if (d.kind === 'wing') {
        setExpandedCats((prev) => new Set([...prev].filter((k) => k.startsWith(`${d.wing}::`))))
        setSelectedKey(d.wing)
        focusNodes([], wingNodeId(d.wing))
      } else if (d.kind === 'root') overview()
    },
    [actions, focusNodes, locate, overview],
  )

  const closeDrawer = useCallback(() => {
    setDrawer(null)
    setSelectedItemId(null)
    writeUrl(null)
  }, [writeUrl])

  const onSaved = useCallback(
    (saved: CatalogItem, created: boolean) => {
      const prev = indexRef.current?.itemById.get(saved.id)
      setItems((list) => {
        if (!list) return list
        if (created) return [...list, saved]
        return list.map((x) => (x.id === saved.id ? { ...x, ...saved } : x))
      })
      onToast('success', created ? `已新增「${saved.part_name}」，核价即刻可用` : `「${saved.part_name}」已更新并立即生效`)
      onDataChanged?.()
      const moved = prev && (prev.vehicle_category !== saved.vehicle_category || prev.supplier !== saved.supplier)
      if (created || moved || prev?.quality_flag !== saved.quality_flag) {
        // 等待索引重建后重新定位（分组 / 排序可能变化）
        setTimeout(() => locate(saved.id), 80)
      }
    },
    [locate, onDataChanged, onToast],
  )

  const graph = useMemo(() => {
    if (!index) return { nodes: [] as CatalogNode[], edges: [] as PanoramaEdge[] }
    return buildCatalogGraph({ index, expandedCats, expandedSups, pageLimits, tokens, issueFilter, selectedItemId, selectedKey })
  }, [index, expandedCats, expandedSups, pageLimits, tokens, issueFilter, selectedItemId, selectedKey])

  const insets: Insets = useMemo(
    () => ({ top: TOOLBAR_H, left: SIDE_PAD, right: drawer ? DRAWER_W + 24 : SIDE_PAD, bottom: 16 }),
    [drawer],
  )

  const hitCount = useMemo(() => {
    if (!index || !filtering) return null
    let n = 0
    for (const it of index.itemById.values()) if (itemMatches(it, tokens) && itemPassesIssue(it, issueFilter)) n += 1
    return n
  }, [index, filtering, tokens, issueFilter])

  if (feed.loading && !index) {
    return <div className="grid h-full place-items-center text-[13px] text-ink-300">正在构建零件与报价全景图…</div>
  }
  if (feed.error && !index) {
    return (
      <div className="grid h-full place-items-center gap-3 text-center">
        <p className="text-[14px] text-state-critical">{feed.error.message}</p>
        <button type="button" onClick={() => feed.reload()} className="btn btn-ghost">
          重试
        </button>
      </div>
    )
  }
  if (!index) return null

  const issuePills: [IssueFilter, string, number | null, string | undefined][] = [
    ['all', '全部', null, undefined],
    ['issues', '待补录', index.issues.unit_missing + index.issues.ocr_price_anomaly, '#f5b301'],
    ['unit_missing', '缺单位', index.issues.unit_missing, ISSUE_META.unit_missing.color],
    ['ocr_price_anomaly', '价格存疑', index.issues.ocr_price_anomaly, ISSUE_META.ocr_price_anomaly.color],
  ]

  return (
    <CatalogGraphContext.Provider value={actions}>
      <div className="relative h-full w-full">
        <Canvas
          nodes={graph.nodes}
          edges={graph.edges}
          focus={focus}
          insets={insets}
          onNodeClick={onNodeClick}
          onPaneClick={() => drawer?.kind === 'item' && closeDrawer()}
          fitAllSeq={fitAllSeq}
        />

        {/* 顶部居中工具条：检索 + 质量待办 + 新增 */}
        <div
          className="pointer-events-none absolute top-3 z-10 flex justify-center"
          style={{ left: insets.left, right: insets.right, transition: 'right 0.25s ease' }}
        >
          <div className="trace-toolbar pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 p-1.5 text-[11.5px]">
            <div className="relative w-[260px]">
              <IconSearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-500" />
              <input
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="搜零件 / 规格型号，如 300-12、48V20A"
                className="field h-8 w-full pl-7 pr-7 text-[12px]"
              />
              {qInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQInput('')
                    setQApplied('')
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-100"
                  title="清空"
                >
                  <IconClose size={12} />
                </button>
              )}
            </div>
            <span className="mx-0.5 h-3.5 w-px bg-white/10" />
            {issuePills.map(([k, label, n, c]) => (
              <button
                key={k}
                type="button"
                onClick={() => setIssueFilter(k)}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 transition-colors ${
                  issueFilter === k ? 'bg-glow-azure/20 text-ink-100 ring-1 ring-glow-cyan/30' : 'text-ink-300 hover:bg-glow-azure/12 hover:text-ink-100'
                }`}
              >
                {c && <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />}
                {label}
                {n !== null && <span className="font-mono text-[10.5px] text-ink-500">{n}</span>}
              </button>
            ))}
            {hitCount !== null && (
              <span className="whitespace-nowrap px-1.5 font-mono text-[11px] text-glow-cyan">命中 {hitCount}</span>
            )}
            <span className="mx-0.5 h-3.5 w-px bg-white/10" />
            <button type="button" onClick={overview} className="whitespace-nowrap rounded-lg px-2.5 py-1 text-ink-300 hover:bg-glow-azure/15 hover:text-ink-100" title="收起全部，回到双翼总览">
              总览
            </button>
            <button
              type="button"
              onClick={() => openCreate('nonmotor')}
              className="whitespace-nowrap rounded-lg bg-glow-cyan/15 px-2.5 py-1 font-medium text-glow-cyan ring-1 ring-glow-cyan/30 hover:bg-glow-cyan/25"
            >
              + 新增零件
            </button>
            <button type="button" className="trace-tool-btn !h-7 !w-7" title="重新读取价目库" onClick={() => feed.reload()}>
              <IconRefresh size={13} className={feed.refreshing ? 'animate-spin text-glow-cyan' : ''} />
            </button>
          </div>
        </div>
        {/* 底部操作提示 */}
        <div className="pointer-events-none absolute bottom-3 left-4 z-10 text-[11px] text-ink-500">
          点击车型大类逐级展开 · 点击零件查看出处并修改
        </div>

        {/* 右侧结构化编辑 / 新增抽屉 */}
        <AnimatePresence>
          {drawer && (
            <ItemDrawer
              key={drawer.kind === 'item' ? 'item-' + drawer.itemId : 'create-' + drawer.wing + '-' + (drawer.category ?? '')}
              mode={drawer}
              index={index}
              onClose={closeDrawer}
              onSaved={onSaved}
              onLocate={(id) => locate(id)}
              onError={(msg) => onToast('error', msg)}
            />
          )}
        </AnimatePresence>
      </div>
    </CatalogGraphContext.Provider>
  )
}

export function CatalogGraph(props: Props) {
  return (
    <ReactFlowProvider>
      <GraphInner {...props} />
    </ReactFlowProvider>
  )
}
