import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useSearchParams } from 'react-router-dom'
import type { IntakeResponse, RepairOrder, TrafficLight } from '../../api/types'
import { CountUp } from '../../components/ui/CountUp'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { fmtFen } from '../../lib/format'
import { FlowCanvas } from './FlowCanvas'
import { IntakeDialog } from './IntakeDialog'
import { NodeDetail } from './NodeDetail'
import { OrderHud } from './OrderHud'
import { LIGHT_COLOR, STEPS, approvalLabel, todayShanghai, type StepKey } from './model'
import { POLL_MS, useOrdersFeed } from './useOrdersFeed'
import { TechModeProvider, TechToggle } from './techMode'

type QueueFilter = 'all' | TrafficLight | 'pending'

const yuanFromFen = (y: unknown) => (typeof y === 'number' ? Math.round(y * 100) : null)

/** 不落库预览：把 intake 返回体规整为工单结构（仅字段改名，不补任何值） */
function normalizeIntake(res: IntakeResponse, rawText: string): RepairOrder {
  return {
    id: res.order_id ?? 'PREVIEW',
    vehicle_id: (res.vehicle_id as string | null) ?? null,
    org_id_snapshot: res.org_id_snapshot ?? null,
    org_name_snapshot: res.org_name_snapshot ?? null,
    raw_text: rawText,
    reported_project: res.reported_project ?? null,
    reported_shop: res.reported_shop ?? null,
    symptom: res.symptom ?? null,
    declared_total_fen: yuanFromFen(res.declared_total_yuan),
    computed_total_fen: yuanFromFen(res.computed_total_yuan),
    catalog_total_fen: yuanFromFen(res.catalog_total_yuan),
    catalog_total_yuan: (res.catalog_total_yuan as number | null) ?? null,
    overprice_fen: yuanFromFen(res.overprice_yuan),
    traffic_light: (res.traffic_light ?? 'yellow') as TrafficLight,
    approval_status: res.approval_status ?? 'pending',
    lifecycle_warnings: res.lifecycle_warnings ?? [],
    agent_trace: res.agent_trace ?? [],
    created_at: new Date().toISOString(),
    lines: res.lines ?? [],
  }
}

function Kpi({ label, children, accent }: { label: string; children: React.ReactNode; accent?: string }) {
  return (
    <div className="relative flex min-w-[118px] flex-col justify-center px-5">
      <span className="text-[10.5px] tracking-[0.16em] text-ink-500">{label}</span>
      <span className="mt-0.5 text-[24px] font-semibold leading-none tracking-tight" style={{ color: accent ?? '#e8f1ff' }}>
        {children}
      </span>
    </div>
  )
}

function LightTriad({ counts }: { counts: Partial<Record<TrafficLight, number>> }) {
  const r = counts.red ?? 0
  const y = counts.yellow ?? 0
  const g = counts.green ?? 0
  const t = r + y + g
  return (
    <div className="flex min-w-[210px] flex-col justify-center px-5">
      <span className="text-[10.5px] tracking-[0.16em] text-ink-500">红 · 黄 · 绿</span>
      <div className="mt-1.5 flex items-center gap-3">
        {([['red', r], ['yellow', y], ['green', g]] as const).map(([k, v]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: LIGHT_COLOR[k], boxShadow: v ? `0 0 10px ${LIGHT_COLOR[k]}` : undefined, opacity: v ? 1 : 0.35 }} />
            <CountUp value={v} className="font-mono text-[18px] font-semibold text-ink-100" />
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex h-1 overflow-hidden rounded-full bg-white/[0.05]">
        {t > 0 &&
          ([['red', r], ['yellow', y], ['green', g]] as const).map(([k, v]) => (
            <motion.span key={k} initial={{ width: 0 }} animate={{ width: `${(v / t) * 100}%` }} transition={{ duration: 0.8 }} style={{ background: LIGHT_COLOR[k] }} />
          ))}
      </div>
    </div>
  )
}

function QueueItem({ o, active, fresh, onClick }: { o: RepairOrder; active: boolean; fresh: boolean; onClick: () => void }) {
  const c = LIGHT_COLOR[o.traffic_light] ?? '#338ced'
  const amount = o.computed_total_fen ?? o.declared_total_fen ?? o.catalog_total_fen
  const project = o.org_name_snapshot?.split('/').at(-1) || o.reported_project || '—'
  return (
    <motion.button
      layout
      initial={fresh ? { opacity: 0, x: -24, scale: 0.97 } : false}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
      onClick={onClick}
      className={`trace-queue-item relative w-full rounded-xl px-3 py-2.5 text-left ${active ? 'is-active' : ''} ${fresh ? 'is-fresh' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
        <span className="truncate font-mono text-[13.5px] font-semibold text-ink-100">{o.vehicle_id ?? '未锁定'}</span>
        {fresh && <span className="chip h-[17px] bg-glow-cyan/15 px-1.5 text-[9.5px] font-semibold tracking-wider text-glow-cyan">NEW</span>}
        <span className="ml-auto font-mono text-[11px] text-ink-500">{o.created_at?.slice(11, 16)}</span>
      </div>
      <div className="mt-1 flex items-center gap-2 pl-[18px] text-[11px]">
        <span className="truncate text-ink-500">{project}</span>
        <span className="ml-auto shrink-0 font-mono text-ink-300">{amount === null ? '未报价' : fmtFen(amount)}</span>
      </div>
      {o.approval_status === 'pending' && <span className="absolute right-0 top-3 h-4 w-[2px] rounded-l bg-state-warn" title="待审" />}
    </motion.button>
  )
}

export function TracePage() {
  const feed = useOrdersFeed()
  const [sp, setSp] = useSearchParams()
  const [filter, setFilter] = useState<QueueFilter>('all')
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [preview, setPreview] = useState<RepairOrder | null>(null)
  const [banner, setBanner] = useState<{ seq: number; orders: RepairOrder[] } | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [replayToken, setReplayToken] = useState<string | undefined>()

  const orders = useMemo(() => feed.data?.orders ?? [], [feed.data])
  const urlOrderId = sp.get('order_id')
  const nodeParam = sp.get('node') as StepKey | null
  const selectedNode = nodeParam && STEPS.some((s) => s.key === nodeParam) ? nodeParam : null

  const selected: RepairOrder | null = useMemo(() => {
    if (preview && (!urlOrderId || urlOrderId === preview.id)) return preview
    if (urlOrderId) return orders.find((o) => o.id === urlOrderId) ?? null
    return orders[0] ?? null
  }, [orders, urlOrderId, preview])
  const notFound = !!urlOrderId && !!feed.data && !selected

  const toast = (tone: ToastMsg['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }

  const setParams = (orderId: string | null, node: StepKey | null) => {
    const next = new URLSearchParams(sp)
    if (orderId) next.set('order_id', orderId)
    else next.delete('order_id')
    if (node) next.set('node', node)
    else next.delete('node')
    setSp(next, { replace: true })
  }

  // 未指定 order_id 时钉住首屏看到的最新一单：后续新进只弹提示，不抢占正在查看的画布
  useEffect(() => {
    if (!urlOrderId && !preview && orders.length) setParams(orders[0].id, selectedNode)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlOrderId, orders.length > 0])

  // 飞书群新进提示
  useEffect(() => {
    if (!feed.arrival) return
    setBanner(feed.arrival)
    const id = setTimeout(() => setBanner((b) => (b?.seq === feed.arrival!.seq ? null : b)), 7000)
    return () => clearTimeout(id)
  }, [feed.arrival])

  // 指标
  const today = todayShanghai()
  const todayCount = orders.filter((o) => o.created_at?.slice(0, 10) === today).length
  const pending = feed.data?.counts_by_approval.pending ?? 0
  const cut = orders.reduce((s, o) => s + Math.max(0, o.overprice_fen ?? 0), 0)
  const truncated = (feed.data?.total ?? 0) > orders.length

  const filtered = orders.filter((o) => (filter === 'all' ? true : filter === 'pending' ? o.approval_status === 'pending' : o.traffic_light === filter))

  const onApproved = (o: RepairOrder) => {
    feed.patchOrder(o)
    setReplayToken(`${o.id}:${o.approval_status}:${Date.now()}`)
    toast('success', `${o.id} 已${approvalLabel(o.approval_status)}，留痕已写入`)
    void feed.refresh()
  }

  const onIntakeDone = async (res: IntakeResponse, saved: boolean, rawText: string) => {
    if (saved && res.order_id) {
      setPreview(null)
      await feed.refresh()
      setParams(res.order_id, null)
      toast('success', `核价完成 · ${res.order_id}`)
    } else {
      const p = normalizeIntake(res, rawText)
      setPreview(p)
      setParams(p.id, null)
      toast('info', '核价完成（未落库预览）')
    }
  }

  const standby = !selected

  return (
    <TechModeProvider>
    <div className="flex h-full min-h-[760px] flex-col gap-4">
      {/* ===== 顶部：标题 + 实时指标 ===== */}
      <div className="flex items-stretch gap-4">
        <div className="flex min-w-0 flex-col justify-center pr-2">
          <div className="flex items-center gap-2 text-[10.5px] uppercase tracking-[0.3em] text-glow-cyan/80">
            <span className="font-mono">Page 01</span>
            <span className="h-px w-8 bg-gradient-to-r from-glow-cyan/60 to-transparent" />
            <span>Agent Trace</span>
          </div>
          <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-wide text-gradient">智能体分析留痕</h1>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-ink-500">
            <span className="relative flex h-1.5 w-1.5">
              {!feed.error && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-glow-cyan opacity-70" />}
              <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${feed.error ? 'bg-state-critical' : 'bg-glow-cyan'}`} />
            </span>
            {feed.error ? (
              <span className="text-state-critical">{feed.error.message}</span>
            ) : (
              <>
                飞书群静默监听 · {POLL_MS / 1000}s
                <span className="font-mono text-ink-700">{feed.lastSync ? feed.lastSync.toLocaleTimeString('zh-CN', { hour12: false }) : '--:--:--'}</span>
              </>
            )}
          </div>
        </div>

        <div className="glass ml-auto flex items-stretch divide-x divide-white/[0.05] py-3">
          <Kpi label="今日处理">
            <CountUp value={todayCount} />
          </Kpi>
          <Kpi label="待审" accent={pending ? '#f5b301' : undefined}>
            <CountUp value={pending} />
          </Kpi>
          <LightTriad counts={feed.data?.counts_by_light ?? {}} />
          <Kpi label={truncated ? '累计核减 · 近500单' : '累计核减'} accent={cut ? '#5eead4' : undefined}>
            <CountUp value={cut / 100} decimals={2} prefix="¥" />
          </Kpi>
          <Kpi label="工单总数">
            <CountUp value={feed.data?.total ?? 0} />
          </Kpi>
        </div>

        <div className="flex items-start pt-1"><TechToggle /></div>
        <button className="btn btn-primary h-auto px-6 text-[14px]" onClick={() => setIntakeOpen(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          发起核价
        </button>
      </div>

      {/* ===== 主体 ===== */}
      <div className="grid min-h-0 flex-1 grid-cols-[296px_minmax(0,1fr)] gap-4">
        {/* 工单队列 */}
        <aside className="glass flex min-h-0 flex-col">
          <div className="flex items-center justify-between px-4 pb-2 pt-4">
            <h3 className="section-title">工单流</h3>
            <span className="font-mono text-[11px] text-ink-500">{filtered.length}</span>
          </div>
          <div className="flex gap-1 px-3 pb-3">
            {(
              [
                ['all', '全部'],
                ['red', '红'],
                ['yellow', '黄'],
                ['green', '绿'],
                ['pending', '待审'],
              ] as [QueueFilter, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={`flex h-7 flex-1 items-center justify-center gap-1 rounded-lg text-[11.5px] transition-colors ${filter === k ? 'bg-glow-azure/20 text-ink-100 ring-1 ring-glow-cyan/25' : 'text-ink-500 hover:text-ink-300'}`}
              >
                {(k === 'red' || k === 'yellow' || k === 'green') && <span className="h-1.5 w-1.5 rounded-full" style={{ background: LIGHT_COLOR[k] }} />}
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3">
            {preview && (
              <QueueItem o={preview} active={selected?.id === preview.id} fresh={false} onClick={() => setParams(preview.id, null)} />
            )}
            {feed.loading && <div className="px-3 py-6 text-center text-[12px] text-ink-500">连接中…</div>}
            {!feed.loading && filtered.length === 0 && !preview && (
              <div className="flex flex-col items-center gap-3 px-4 py-14 text-center">
                <div className="relative grid h-14 w-14 place-items-center">
                  <span className="absolute inset-0 animate-ping rounded-full border border-glow-cyan/20 [animation-duration:2.8s]" />
                  <span className="absolute inset-2 rounded-full border border-glow-azure/25" />
                  <span className="h-2 w-2 rounded-full bg-glow-cyan shadow-[0_0_10px_#5eead4]" />
                </div>
                <p className="text-[12.5px] text-ink-300">{orders.length ? '当前筛选下无工单' : '暂无工单'}</p>
                <p className="text-[11px] leading-relaxed text-ink-500">{orders.length ? '切换筛选查看其它工单' : '飞书群进件或手动发起核价后将实时出现在这里'}</p>
              </div>
            )}
            <AnimatePresence initial={false}>
              {filtered.map((o) => (
                <QueueItem key={o.id} o={o} active={selected?.id === o.id} fresh={feed.freshIds.has(o.id)} onClick={() => setParams(o.id, null)} />
              ))}
            </AnimatePresence>
          </div>
        </aside>

        {/* 画布 + HUD */}
        <div className="flex min-h-0 flex-col gap-4">
          <div className="trace-canvas-wrap relative min-h-0 flex-1 overflow-hidden rounded-[18px]">
            <FlowCanvas order={selected} selected={selectedNode} onSelect={(k) => setParams(selected?.id ?? urlOrderId, k)} replayToken={replayToken} drawerOpen={!!(selected && selectedNode)} />

            {/* 当前工单标签 */}
            {selected && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-2 font-mono text-[10.5px] text-ink-700">
                <span>{selected.id}</span>
                {preview?.id === selected.id && <span className="chip bg-state-warn/10 text-state-warn">未落库预览</span>}
                <span>· 点击节点查看依据</span>
              </div>
            )}

            {/* 待机态 */}
            {standby && (
              <div className="pointer-events-none absolute inset-x-0 bottom-10 z-10 flex justify-center">
                <div className="pointer-events-auto flex items-center gap-4 rounded-2xl border border-glow-azure/15 bg-space-900/70 px-5 py-3 backdrop-blur">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-glow-cyan opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-glow-cyan" />
                  </span>
                  <div className="leading-tight">
                    <div className="text-[13px] text-ink-100">{notFound ? `未找到工单 ${urlOrderId}` : feed.error ? '后端未连接' : '待机 · 等待首条报修进件'}</div>
                    <div className="text-[11px] text-ink-500">{notFound ? '可能已超出最近 500 单或不存在' : '流程拓扑已就绪，进件后自动点亮推理链路'}</div>
                  </div>
                  <button className="btn btn-ghost h-8 text-[12px]" onClick={() => setIntakeOpen(true)}>
                    发起核价
                  </button>
                </div>
              </div>
            )}

            {/* 新进提示 */}
            <AnimatePresence>
              {banner && (
                <motion.div
                  key={banner.seq}
                  initial={{ opacity: 0, y: -24, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -16, scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                  className="absolute left-1/2 top-16 z-30 -translate-x-1/2"
                >
                  <div className="trace-arrival flex items-center gap-4 rounded-2xl px-5 py-3">
                    <span className="relative grid h-9 w-9 place-items-center rounded-xl bg-glow-cyan/15 text-glow-cyan">
                      <span className="absolute inset-0 animate-ping rounded-xl bg-glow-cyan/20" />
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 5h16v11H8l-4 4z" /></svg>
                    </span>
                    <div className="leading-tight">
                      <div className="text-[13.5px] font-medium text-ink-100">飞书群新进 {banner.orders.length} 条工单</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-ink-500">
                        {banner.orders.slice(0, 3).map((o) => (
                          <span key={o.id} className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: LIGHT_COLOR[o.traffic_light] }} />
                            <span className="font-mono text-ink-300">{o.vehicle_id ?? '未锁定'}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      className="btn btn-primary h-8 px-3 text-[12px]"
                      onClick={() => {
                        setPreview(null)
                        setParams(banner.orders[0].id, null)
                        setBanner(null)
                      }}
                    >
                      查看留痕
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {selected && selectedNode && (
                <NodeDetail key={selectedNode} order={selected} step={selectedNode} onClose={() => setParams(selected.id, null)} onApproved={onApproved} />
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence mode="wait">
            {selected && (
              <motion.div key={selected.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.35 }}>
                <OrderHud order={selected} onApproved={onApproved} preview={preview?.id === selected.id} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <IntakeDialog open={intakeOpen} onClose={() => setIntakeOpen(false)} onDone={onIntakeDone} />
      <ToastStack items={toasts} />
    </div>
    </TechModeProvider>
  )
}
