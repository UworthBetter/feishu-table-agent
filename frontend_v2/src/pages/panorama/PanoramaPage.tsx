import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import type { OrdersResponse, PanoramaResponse, PendingDraft } from '../../api/types'
import { CountUp } from '../../components/ui/CountUp'
import { IconRefresh, IconSearch } from '../../components/ui/Icons'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi } from '../../hooks/useApi'
import { ChangeStudio } from './ChangeStudio'
import { FilterSidebar } from './FilterSidebar'
import { InspectorDrawer } from './InspectorDrawer'
import { PAGE_SIZE, buildPanoramaGraph } from './layout'
import {
  DEFAULT_FILTER,
  HEALTH_COLOR,
  buildDraftOverlay,
  deptNodeId,
  divNodeId,
  evaluateFilter,
  indexPanorama,
  isFilterActive,
  orderNodeId,
  orgNodeId,
  vehNodeId,
  type IndexedPanorama,
  type PanoramaFilter,
  type QuickActionContext,
  type SearchCandidate,
  type Selection,
} from './model'
import { PanoramaCanvas, type FocusRequest } from './PanoramaCanvas'

function Kpi({ label, children, accent }: { label: string; children: React.ReactNode; accent?: string }) {
  return (
    <div className="relative flex min-w-[112px] flex-col justify-center px-5">
      <span className="text-[10.5px] tracking-[0.16em] text-ink-500">{label}</span>
      <span className="mt-0.5 text-[24px] font-semibold leading-none tracking-tight" style={{ color: accent ?? '#e8f1ff' }}>
        {children}
      </span>
    </div>
  )
}

function HealthTriad({ green, yellow, red }: { green: number; yellow: number; red: number }) {
  const t = green + yellow + red
  return (
    <div className="flex min-w-[205px] flex-col justify-center px-5">
      <span className="text-[10.5px] tracking-[0.16em] text-ink-500">红 · 黄 · 绿 健康分布</span>
      <div className="mt-1.5 flex items-center gap-3">
        {([
          ['red', red],
          ['yellow', yellow],
          ['green', green],
        ] as const).map(([k, v]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                background: HEALTH_COLOR[k],
                boxShadow: v ? `0 0 10px ${HEALTH_COLOR[k]}` : undefined,
                opacity: v ? 1 : 0.35,
              }}
            />
            <CountUp value={v} className="font-mono text-[18px] font-semibold text-ink-100" />
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex h-1 overflow-hidden rounded-full bg-white/[0.05]">
        {t > 0 &&
          ([
            ['red', red],
            ['yellow', yellow],
            ['green', green],
          ] as const).map(([k, v]) => (
            <motion.span
              key={k}
              initial={{ width: 0 }}
              animate={{ width: `${(v / t) * 100}%` }}
              transition={{ duration: 0.7 }}
              style={{ background: HEALTH_COLOR[k] }}
            />
          ))}
      </div>
    </div>
  )
}

const DIR_OPEN_KEY = 'fv2.panoDirOpen'
const DIR_PANEL_W = 292
const RAIL_W = 44
const DRAWER_W = 420

function readDirOpen(): boolean {
  try {
    return localStorage.getItem(DIR_OPEN_KEY) === '1'
  } catch {
    return false
  }
}

/** 收起态：窄条浮钮（目录 / 检索 / 命中提示），几乎不占画布空间 */
function DirectoryRail({
  onOpen,
  filtering,
  matched,
}: {
  onOpen: (focusSearch: boolean) => void
  filtering: boolean
  matched: number
}) {
  const btn =
    'grid h-9 w-9 place-items-center rounded-xl text-ink-300 transition-colors hover:bg-glow-azure/15 hover:text-glow-cyan'
  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -10 }}
      transition={{ duration: 0.2 }}
      className="trace-toolbar absolute left-3 top-3 z-20 flex flex-col items-center gap-1 p-1"
      style={{ width: RAIL_W }}
    >
      <button type="button" className={btn} title="展开组织目录" onClick={() => onOpen(false)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M4 6h16M4 12h10M4 18h6" />
        </svg>
      </button>
      <button type="button" className={btn} title="检索车牌 / 项目" onClick={() => onOpen(true)}>
        <IconSearch size={15} />
      </button>
      {filtering && (
        <button
          type="button"
          onClick={() => onOpen(false)}
          title="当前有筛选条件"
          className="mt-0.5 flex w-9 flex-col items-center rounded-lg bg-glow-cyan/10 py-1 font-mono text-[10px] leading-tight text-glow-cyan"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-glow-cyan shadow-[0_0_6px_#5eead4]" />
          <span className="mt-0.5">{matched}</span>
        </button>
      )}
    </motion.div>
  )
}

export function PanoramaPage() {
  const [sp, setSp] = useSearchParams()
  const urlOrgId = sp.get('org_id')
  const urlVehicleId = sp.get('vehicle_id')
  const [dirOpen, setDirOpenState] = useState<boolean>(readDirOpen)
  const [dirFocusSearch, setDirFocusSearch] = useState(false)
  const setDirOpen = useCallback((open: boolean, focusSearch = false) => {
    setDirOpenState(open)
    setDirFocusSearch(open && focusSearch)
    try {
      localStorage.setItem(DIR_OPEN_KEY, open ? '1' : '0')
    } catch {
      // ignore storage errors
    }
  }, [])

  const bundle = useApi<{ panorama: PanoramaResponse; orders: OrdersResponse }>(async (signal) => {
    const [panorama, orders] = await Promise.all([
      api.getPanorama({}, signal),
      api.listOrders({ limit: 500 }, signal),
    ])
    return { panorama, orders }
  }, [])

  const index: IndexedPanorama | null = useMemo(() => {
    if (!bundle.data) return null
    return indexPanorama(bundle.data.panorama, bundle.data.orders.orders)
  }, [bundle.data])

  const [filter, setFilter] = useState<PanoramaFilter>(DEFAULT_FILTER)
  const [onlyAbnormal, setOnlyAbnormal] = useState(false)
  const [expandedDivisions, setExpandedDivisions] = useState<Set<string>>(() => new Set())
  const [expandedDepts, setExpandedDepts] = useState<Set<string>>(() => new Set())
  const [expandedOrgs, setExpandedOrgs] = useState<Set<string>>(() => new Set())
  const [expandedVehicles, setExpandedVehicles] = useState<Set<string>>(() => new Set())
  const [orgPageLimits, setOrgPageLimits] = useState<Map<string, number>>(() => new Map())

  const [selection, setSelection] = useState<Selection | null>(null)
  const [studioOpen, setStudioOpen] = useState(false)
  const [studioContext, setStudioContext] = useState<QuickActionContext | null>(null)
  const [activeDraft, setActiveDraft] = useState<PendingDraft | null>(null)
  const [committing, setCommitting] = useState(false)
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  const toast = useCallback((tone: ToastMsg['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500)
  }, [])

  const triggerFocus = useCallback((nodeIds: string[]) => {
    if (!nodeIds.length) return
    setFocusRequest((prev) => ({ nodeIds, seq: (prev?.seq ?? 0) + 1 }))
  }, [])

  /** 聚焦某一分支：节点 + 父节点 + 直接子节点，居中于可视区 */
  const focusBranch = useCallback((nodeId: string) => {
    setFocusRequest((prev) => ({ nodeIds: [], branchOf: nodeId, seq: (prev?.seq ?? 0) + 1 }))
  }, [])

  const focusAll = useCallback(() => {
    setFocusRequest((prev) => ({ nodeIds: [], seq: (prev?.seq ?? 0) + 1 }))
  }, [])

  // 渐进展开时需要读取当前展开状态，以「手风琴」方式收拢无关分支
  const expandedDivisionsRef = useRef(expandedDivisions)
  expandedDivisionsRef.current = expandedDivisions
  const expandedDeptsRef = useRef(expandedDepts)
  expandedDeptsRef.current = expandedDepts
  const expandedOrgsRef = useRef(expandedOrgs)
  expandedOrgsRef.current = expandedOrgs
  const expandedVehiclesRef = useRef(expandedVehicles)
  expandedVehiclesRef.current = expandedVehicles
  const indexRef = useRef<IndexedPanorama | null>(null)
  indexRef.current = index

  const ensureVehicleVisible = useCallback(
    (idx: IndexedPanorama, vehicleId: string, snapshotOrgId?: string | null) => {
      const v = idx.vehicleById.get(vehicleId)
      if (!v) return
      const snapOrg = snapshotOrgId ? idx.orgById.get(snapshotOrgId) : undefined
      setExpandedDivisions((prev) => {
        const next = new Set(prev)
        next.add(v.division)
        if (snapOrg) next.add(snapOrg.division)
        return next
      })
      // 只保留目标车辆（及报修当时归属项目）所在分支，其余板块 / 项目收拢
      setExpandedDepts(new Set(snapOrg ? [v.deptKey, snapOrg.deptKey] : [v.deptKey]))
      setExpandedOrgs(new Set([v.orgId]))
      setExpandedVehicles((prev) => (prev.has(vehicleId) ? new Set([vehicleId]) : new Set()))
      const org = idx.orgById.get(v.orgId)
      if (org) {
        const pos = org.vehicles.findIndex((item) => item.vehicle_id === vehicleId)
        if (pos >= PAGE_SIZE) {
          setOrgPageLimits((prev) => {
            const next = new Map(prev)
            next.set(v.orgId, Math.max(next.get(v.orgId) ?? PAGE_SIZE, pos + 3))
            return next
          })
        }
      }
    },
    [],
  )

  const ensureOrgVisible = useCallback((idx: IndexedPanorama, orgId: string, openVehicles = true) => {
    const o = idx.orgById.get(orgId)
    if (!o) return
    setExpandedDivisions((prev) => new Set(prev).add(o.division))
    setExpandedDepts(new Set([o.deptKey]))
    setExpandedOrgs(openVehicles ? new Set([orgId]) : new Set())
    setExpandedVehicles(new Set())
  }, [])

  // 首屏初始化展开到「板块层」或响应 URL ?org_id=&vehicle_id=
  const didInitRef = useRef(false)
  const lastUrlKeyRef = useRef('')
  useEffect(() => {
    if (!index) return
    const urlKey = `${urlOrgId ?? ''}::${urlVehicleId ?? ''}`
    if (!didInitRef.current) {
      didInitRef.current = true
      setExpandedDivisions(new Set(index.divisions.map((d) => d.division)))
      if (urlKey === '::') focusAll()
    }
    if (urlKey !== '::' && urlKey !== lastUrlKeyRef.current) {
      lastUrlKeyRef.current = urlKey
      if (urlVehicleId && index.vehicleById.has(urlVehicleId)) {
        ensureVehicleVisible(index, urlVehicleId, urlOrgId)
        setSelection({ kind: 'vehicle', vehicleId: urlVehicleId, snapshotOrgId: urlOrgId })
        const nodesToFit = [vehNodeId(urlVehicleId)]
        if (urlOrgId && index.orgById.has(urlOrgId)) nodesToFit.push(orgNodeId(urlOrgId))
        triggerFocus(nodesToFit)
      } else if (urlOrgId && index.orgById.has(urlOrgId)) {
        ensureOrgVisible(index, urlOrgId, true)
        setSelection({ kind: 'org', orgId: urlOrgId })
        focusBranch(orgNodeId(urlOrgId))
      }
    }
  }, [index, urlOrgId, urlVehicleId, ensureOrgVisible, ensureVehicleVisible, triggerFocus, focusAll, focusBranch])

  const urlSnapshotRef = useMemo(() => {
    if (!urlOrgId || !urlVehicleId) return null
    return { orgId: urlOrgId, vehicleId: urlVehicleId }
  }, [urlOrgId, urlVehicleId])

  const matches = useMemo(() => {
    if (!index) {
      return {
        matchedVehicleIds: new Set<string>(),
        matchedOrgIds: new Set<string>(),
        matchedDeptKeys: new Set<string>(),
        matchedDivisions: new Set<string>(),
      }
    }
    return evaluateFilter(index, filter)
  }, [index, filter])

  // 筛选条件改变时：只展开命中的分支（替换而非叠加，避免越筛越乱），停止输入后再平滑聚焦命中范围
  useEffect(() => {
    if (!index || !isFilterActive(filter)) return
    setExpandedDivisions((prev) => new Set([...prev, ...matches.matchedDivisions]))
    const openDepts = matches.matchedDeptKeys.size > 0 && matches.matchedDeptKeys.size <= 4
    const openOrgs = openDepts && matches.matchedOrgIds.size <= 3 && matches.matchedVehicleIds.size > 0
    if (openDepts) setExpandedDepts(new Set(matches.matchedDeptKeys))
    if (openOrgs) {
      setExpandedOrgs(new Set(matches.matchedOrgIds))
      setExpandedVehicles(new Set())
    }
    const t = setTimeout(() => {
      const ids = openOrgs
        ? [...matches.matchedVehicleIds].slice(0, 24).map(vehNodeId).concat([...matches.matchedOrgIds].map(orgNodeId))
        : openDepts
          ? [...matches.matchedOrgIds].map(orgNodeId).concat([...matches.matchedDeptKeys].map(deptNodeId))
          : [...matches.matchedDeptKeys].map(deptNodeId)
      if (ids.length) triggerFocus(ids)
    }, 450)
    return () => clearTimeout(t)
  }, [index, filter, matches, triggerFocus])

  const draftOverlay = useMemo(() => {
    if (!index || !activeDraft) return null
    return buildDraftOverlay(activeDraft, index)
  }, [index, activeDraft])

  const syncUrlParams = useCallback(
    (sel: Selection | null) => {
      const next = new URLSearchParams()
      if (sel?.kind === 'org') next.set('org_id', sel.orgId)
      else if (sel?.kind === 'vehicle') {
        next.set('vehicle_id', sel.vehicleId)
        if (sel.snapshotOrgId) next.set('org_id', sel.snapshotOrgId)
      }
      setSp(next, { replace: true })
    },
    [setSp],
  )

  const handleSelect = useCallback(
    (sel: Selection | null) => {
      setSelection(sel)
      if (sel) setStudioOpen(false)
      if (sel?.kind === 'org' || sel?.kind === 'vehicle' || sel === null) {
        syncUrlParams(sel)
      }
    },
    [syncUrlParams],
  )

  const handleFocusOrg = useCallback(
    (orgId: string) => {
      if (!index) return
      ensureOrgVisible(index, orgId, true)
      handleSelect({ kind: 'org', orgId })
      focusBranch(orgNodeId(orgId))
    },
    [index, ensureOrgVisible, handleSelect, focusBranch],
  )

  const handleFocusDept = useCallback(
    (deptKey: string) => {
      if (!index) return
      const d = index.deptByKey.get(deptKey)
      if (!d) return
      setExpandedDivisions((prev) => new Set(prev).add(d.division))
      setExpandedDepts(new Set([deptKey]))
      setExpandedOrgs(new Set())
      setExpandedVehicles(new Set())
      handleSelect({ kind: 'dept', deptKey })
      focusBranch(deptNodeId(deptKey))
    },
    [index, handleSelect, focusBranch],
  )

  const handleFocusVehicle = useCallback(
    (vehicleId: string, snapshotOrgId?: string | null) => {
      if (!index) return
      ensureVehicleVisible(index, vehicleId, snapshotOrgId)
      handleSelect({ kind: 'vehicle', vehicleId, snapshotOrgId })
      const ids = [vehNodeId(vehicleId)]
      if (snapshotOrgId) ids.push(orgNodeId(snapshotOrgId))
      triggerFocus(ids)
    },
    [index, ensureVehicleVisible, handleSelect, triggerFocus],
  )

  const handleFocusOrder = useCallback(
    (orderId: string) => {
      if (!index) return
      const ro = index.orderById.get(orderId)
      if (ro?.vehicle_id) {
        ensureVehicleVisible(index, ro.vehicle_id, ro.org_id_snapshot)
        setExpandedVehicles(new Set([ro.vehicle_id]))
      }
      handleSelect({ kind: 'order', orderId })
      triggerFocus([orderNodeId(orderId)])
    },
    [index, ensureVehicleVisible, handleSelect, triggerFocus],
  )

  const handlePickCandidate = useCallback(
    (cand: SearchCandidate) => {
      if (cand.kind === 'org') {
        handleFocusOrg(cand.id)
      } else {
        handleFocusVehicle(cand.id)
      }
    },
    [handleFocusOrg, handleFocusVehicle],
  )

  const handleExpandPreset = useCallback(
    (level: 'root' | 'dept' | 'org') => {
      if (!index) return
      if (level === 'root') {
        setExpandedDivisions(new Set())
        setExpandedDepts(new Set())
        setExpandedOrgs(new Set())
        setExpandedVehicles(new Set())
      } else if (level === 'dept') {
        setExpandedDivisions(new Set(index.divisions.map((d) => d.division)))
        setExpandedDepts(new Set())
        setExpandedOrgs(new Set())
        setExpandedVehicles(new Set())
      } else {
        setExpandedDivisions(new Set(index.divisions.map((d) => d.division)))
        setExpandedDepts(new Set(index.allDepts.map((d) => d.deptKey)))
        setExpandedOrgs(new Set())
        setExpandedVehicles(new Set())
      }
      focusAll()
    },
    [index, focusAll],
  )

  const handlePreviewDraft = useCallback(
    (draft: PendingDraft) => {
      setActiveDraft(draft)
      if (!index) return
      const ov = buildDraftOverlay(draft, index)
      if (!ov) return
      // 预演只展开受影响分支，其余分支收拢，画面聚焦在变动本身
      setExpandedDivisions((prev) => new Set([...prev, ...ov.expandDivisions]))
      setExpandedDepts(new Set(ov.expandDepts))
      setExpandedOrgs(new Set(ov.expandOrgs))
      setExpandedVehicles(new Set())
      // 确保预演涉及的车辆不被分页遮住
      if (ov.affectedVehicleIds.size > 0) {
        setOrgPageLimits((prev) => {
          const next = new Map(prev)
          for (const vid of ov.affectedVehicleIds) {
            const v = index.vehicleById.get(vid)
            const org = v ? index.orgById.get(v.orgId) : undefined
            if (v && org) next.set(org.org_id, Math.max(next.get(org.org_id) ?? PAGE_SIZE, org.vehicles.length))
          }
          return next
        })
      }
      if (ov.focusNodeIds.length > 0) {
        triggerFocus(ov.focusNodeIds)
      }
    },
    [index, triggerFocus],
  )

  const handleCommitDraft = useCallback(
    async (draftId?: string) => {
      const id = draftId ?? activeDraft?.draft_id
      if (!id || committing) return
      setCommitting(true)
      try {
        const res = await api.commitChange(id)
        toast('success', res.summary || '变更已正式落库')
        setActiveDraft(null)
        bundle.reload()
      } catch (err) {
        toast('error', err instanceof Error ? err.message : '落库失败')
      } finally {
        setCommitting(false)
      }
    },
    [activeDraft, committing, bundle, toast],
  )

  /**
   * 渐进展开（手风琴）：展开某一分支时，同级其余分支自动收拢；收起时回到父级视角。
   * 每次操作后把「当前分支」平滑居中，任何状态下画面只呈现与当前关注点相关的节点。
   */
  const canvasActions = useMemo(() => {
    const orgsInDept = (deptKey: string) => {
      const idx = indexRef.current
      return new Set(idx ? idx.allOrgs.filter((o) => o.deptKey === deptKey).map((o) => o.org_id) : [])
    }
    const vehiclesInOrgs = (orgIds: Set<string>) => {
      const idx = indexRef.current
      return (vid: string) => {
        const v = idx?.vehicleById.get(vid)
        return Boolean(v && orgIds.has(v.orgId))
      }
    }
    return {
      toggleDivision: (division: string) => {
        if (expandedDivisionsRef.current.has(division)) {
          setExpandedDivisions((prev) => {
            const next = new Set(prev)
            next.delete(division)
            return next
          })
          focusAll()
        } else {
          setExpandedDivisions((prev) => new Set(prev).add(division))
          focusBranch(divNodeId(division))
        }
      },
      toggleDept: (deptKey: string) => {
        const idx = indexRef.current
        const division = idx?.deptByKey.get(deptKey)?.division
        if (expandedDeptsRef.current.has(deptKey)) {
          const drop = orgsInDept(deptKey)
          setExpandedDepts((prev) => {
            const next = new Set(prev)
            next.delete(deptKey)
            return next
          })
          setExpandedOrgs((prev) => new Set([...prev].filter((id) => !drop.has(id))))
          if (division) focusBranch(divNodeId(division))
        } else {
          const keep = orgsInDept(deptKey)
          setExpandedDepts(new Set([deptKey]))
          setExpandedOrgs((prev) => new Set([...prev].filter((id) => keep.has(id))))
          setExpandedVehicles((prev) => new Set([...prev].filter(vehiclesInOrgs(keep))))
          focusBranch(deptNodeId(deptKey))
        }
      },
      toggleOrg: (orgId: string) => {
        const deptKey = indexRef.current?.orgById.get(orgId)?.deptKey
        if (expandedOrgsRef.current.has(orgId)) {
          setExpandedOrgs((prev) => {
            const next = new Set(prev)
            next.delete(orgId)
            return next
          })
          if (deptKey) focusBranch(deptNodeId(deptKey))
        } else {
          setExpandedOrgs(new Set([orgId]))
          setExpandedVehicles((prev) => new Set([...prev].filter(vehiclesInOrgs(new Set([orgId])))))
          focusBranch(orgNodeId(orgId))
        }
      },
      toggleVehicleOrders: (vehicleId: string) => {
        const orgId = indexRef.current?.vehicleById.get(vehicleId)?.orgId
        if (expandedVehiclesRef.current.has(vehicleId)) {
          setExpandedVehicles((prev) => {
            const next = new Set(prev)
            next.delete(vehicleId)
            return next
          })
          if (orgId) focusBranch(orgNodeId(orgId))
        } else {
          setExpandedVehicles(new Set([vehicleId]))
          focusBranch(vehNodeId(vehicleId))
        }
      },
      showMoreVehicles: (orgId: string) => {
        setOrgPageLimits((prev) => {
          const next = new Map(prev)
          next.set(orgId, (next.get(orgId) ?? PAGE_SIZE) + PAGE_SIZE)
          return next
        })
        focusBranch(orgNodeId(orgId))
      },
      showAllVehicles: (orgId: string, total: number) => {
        setOrgPageLimits((prev) => {
          const next = new Map(prev)
          next.set(orgId, total)
          return next
        })
        focusBranch(orgNodeId(orgId))
      },
      resetOrgPage: (orgId: string) => {
        setOrgPageLimits((prev) => {
          const next = new Map(prev)
          next.set(orgId, PAGE_SIZE)
          return next
        })
        focusBranch(orgNodeId(orgId))
      },
    }
  }, [focusAll, focusBranch])

  const graph = useMemo(() => {
    if (!index) return { nodes: [], edges: [] }
    return buildPanoramaGraph({
      index,
      filter,
      matches,
      expandedDivisions,
      expandedDepts,
      expandedOrgs,
      expandedVehicles,
      orgPageLimits,
      onlyAbnormal,
      selection,
      urlSnapshotRef,
      draftOverlay,
    })
  }, [
    index,
    filter,
    matches,
    expandedDivisions,
    expandedDepts,
    expandedOrgs,
    expandedVehicles,
    orgPageLimits,
    onlyAbnormal,
    selection,
    urlSnapshotRef,
    draftOverlay,
  ])

  const recSummary = index?.reconciliation.summary ?? {}
  const discrepancyCount =
    (recSummary.asset_qty_discrepancies ?? 0) +
    (index?.reconciliation.motor_only_in_insurance.length ?? 0) +
    (index?.reconciliation.motor_only_in_finance.length ?? 0)

  const drawerOpen = Boolean(selection || studioOpen)
  const filtering = isFilterActive(filter)
  // 左右留白对称：无抽屉时两侧与窄条同宽，画面始终居中
  const canvasInsets = useMemo(
    () => ({
      left: dirOpen ? DIR_PANEL_W + 12 : RAIL_W + 12,
      right: drawerOpen ? DRAWER_W + 12 : RAIL_W + 12,
    }),
    [dirOpen, drawerOpen],
  )

  return (
    <div className="flex h-full min-h-[760px] flex-col gap-4">
      {/* 顶部栏 */}
      <div className="flex flex-wrap items-stretch gap-4">
        <div className="flex min-w-0 flex-col justify-center pr-2">
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.3em] text-glow-cyan/80">
            <span className="font-mono">Page 02</span>
            <span className="h-px w-8 bg-gradient-to-r from-glow-cyan/60 to-transparent" />
            <span>Fleet Panorama</span>
          </div>
          <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-wide text-gradient">全车队全景图</h1>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-ink-500">
            {bundle.error ? (
              <span className="text-state-critical">{bundle.error.message}</span>
            ) : (
              <span>事业部 → 板块 → 项目部 → 车辆 → 维修快照 · 组织调整实时预演</span>
            )}
          </div>
        </div>

        {index && (
          <div className="glass ml-auto flex items-stretch divide-x divide-white/[0.05] py-3">
            <Kpi label="组织节点">
              <CountUp value={index.summary.total_orgs} />
            </Kpi>
            <Kpi label="车辆总数" accent="#5eead4">
              <CountUp value={index.summary.total_vehicles} />
            </Kpi>
            <HealthTriad
              green={index.summary.health_counts.green ?? 0}
              yellow={index.summary.health_counts.yellow ?? 0}
              red={index.summary.health_counts.red ?? 0}
            />
            <button
              type="button"
              onClick={() => {
                setStudioOpen(false)
                setSelection({ kind: 'reconciliation' })
              }}
              className="flex min-w-[138px] flex-col justify-center px-5 text-left transition-colors hover:bg-white/[0.03]"
            >
              <span className="text-[10.5px] tracking-[0.16em] text-ink-500">三表对账差异</span>
              <span className="mt-0.5 flex items-baseline gap-1.5 text-[22px] font-semibold leading-none text-state-warn">
                <CountUp value={discrepancyCount} />
                <span className="text-[11px] font-normal text-ink-300">项可核对 →</span>
              </span>
            </button>
          </div>
        )}

        <div className="flex items-stretch gap-2.5">
          <button
            type="button"
            onClick={() => bundle.reload()}
            className="btn btn-ghost h-auto px-3.5"
            title="刷新全景数据"
          >
            <IconRefresh size={15} className={bundle.refreshing ? 'animate-spin text-glow-cyan' : ''} />
          </button>
          <button
            type="button"
            onClick={() => {
              setSelection(null)
              setStudioContext(null)
              setStudioOpen(true)
            }}
            className="btn btn-primary h-auto px-5 text-[14px]"
          >
            组织与车辆调整
          </button>
        </div>
      </div>

      {/* 主体 */}
      {bundle.loading ? (
        <div className="glass grid flex-1 place-items-center text-[13px] text-ink-300">
          正在加载全车队组织与车辆节点图…
        </div>
      ) : bundle.error && !index ? (
        <div className="glass grid flex-1 place-items-center gap-3 p-10 text-center">
          <p className="text-[15px] text-state-critical">{bundle.error.message}</p>
          <button type="button" onClick={() => bundle.reload()} className="btn btn-ghost">
            重试连接
          </button>
        </div>
      ) : index ? (
        <div className="flex min-h-0 flex-1">
          <div className="trace-canvas-wrap relative min-h-0 flex-1 overflow-hidden rounded-[18px]">
            <PanoramaCanvas
              nodes={graph.nodes}
              edges={graph.edges}
              actions={canvasActions}
              onSelect={handleSelect}
              onExpandPreset={handleExpandPreset}
              onlyAbnormal={onlyAbnormal}
              onToggleOnlyAbnormal={() => setOnlyAbnormal((x) => !x)}
              insets={canvasInsets}
              focusRequest={focusRequest}
              draftOverlay={draftOverlay}
              committing={committing}
              onCommitDraft={() => void handleCommitDraft()}
              onCancelDraft={() => setActiveDraft(null)}
              onFocusDraft={() => draftOverlay && triggerFocus(draftOverlay.focusNodeIds)}
            />

            {/* 左侧目录：默认收起为窄条，展开后浮于画布之上，不挤占主画布 */}
            <AnimatePresence initial={false}>
              {dirOpen ? (
                <motion.div
                  key="dir-panel"
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute bottom-3 left-3 top-3 z-20 flex"
                  style={{ width: DIR_PANEL_W }}
                >
                  <FilterSidebar
                    className="w-full"
                    index={index}
                    filter={filter}
                    onChangeFilter={setFilter}
                    matchedCount={{ vehicles: matches.matchedVehicleIds.size, orgs: matches.matchedOrgIds.size }}
                    selection={selection}
                    onPickCandidate={handlePickCandidate}
                    onPickOrg={handleFocusOrg}
                    onPickDept={handleFocusDept}
                    onCollapse={() => setDirOpen(false)}
                    autoFocusSearch={dirFocusSearch}
                  />
                </motion.div>
              ) : (
                <DirectoryRail
                  key="dir-rail"
                  onOpen={(focusSearch) => setDirOpen(true, focusSearch)}
                  filtering={filtering}
                  matched={matches.matchedVehicleIds.size}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {selection && !studioOpen && (
                <InspectorDrawer
                  key={
                    selection.kind === 'org'
                      ? `org:${selection.orgId}`
                      : selection.kind === 'vehicle'
                        ? `veh:${selection.vehicleId}`
                        : selection.kind === 'order'
                          ? `ord:${selection.orderId}`
                          : selection.kind
                  }
                  index={index}
                  selection={selection}
                  urlSnapshotRef={urlSnapshotRef}
                  onClose={() => handleSelect(null)}
                  onFocusOrg={handleFocusOrg}
                  onFocusVehicle={handleFocusVehicle}
                  onFocusOrder={handleFocusOrder}
                  onQuickSearchPlate={(plate) => {
                    setFilter({ ...DEFAULT_FILTER, q: plate })
                    const v = index.allVehicles.find((item) => item.plate === plate || item.vehicle_id === plate)
                    if (v) handleFocusVehicle(v.vehicle_id)
                  }}
                  onTriggerAction={(ctx) => {
                    setSelection(null)
                    setStudioContext(ctx)
                    setStudioOpen(true)
                  }}
                />
              )}
            </AnimatePresence>

            <AnimatePresence>
              {studioOpen && (
                <ChangeStudio
                  index={index}
                  initialContext={studioContext}
                  activeDraft={activeDraft}
                  committing={committing}
                  onPreviewDraft={handlePreviewDraft}
                  onCommitDraft={(id) => void handleCommitDraft(id)}
                  onCancelDraft={() => setActiveDraft(null)}
                  onFocusDraft={() => draftOverlay && triggerFocus(draftOverlay.focusNodeIds)}
                  onClose={() => setStudioOpen(false)}
                />
              )}
            </AnimatePresence>
          </div>
        </div>
      ) : null}

      <ToastStack items={toasts} />
    </div>
  )
}
