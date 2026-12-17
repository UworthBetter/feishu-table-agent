import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import type { AgentTraceStep, OrderLine, RepairOrder } from '../../api/types'
import { fmtFen } from '../../lib/format'
import { IconClose } from '../../components/ui/Icons'
import {
  MATCH_SOURCE_LABEL,
  STATE_COLOR,
  STEPS,
  approvalLabel,
  bizAlerts,
  buildStepData,
  fmtMs,
  isRedlineWarning,
  lineState,
  stepsOf,
  type StepKey,
} from './model'
import { StepIcon } from './StepIcon'
import { CatalogTraceLink, JumpLinks } from './JumpLinks'
import { ApprovePanel } from './ApprovePanel'
import { AlertList, VerdictBanner } from './Alerts'
import { useTechMode } from './techMode'

const QUALITY_LABEL: Record<string, string> = { unit_missing: '合同未注单位', ocr_price_anomaly: '合同价目识别存疑' }

/* ---------------- 原子组件 ---------------- */
function Section({ title, children, right, tech }: { title: string; children: ReactNode; right?: ReactNode; tech?: boolean }) {
  return (
    <section className={`border-t border-white/[0.05] px-5 py-4 first:border-t-0 ${tech ? 'bg-space-950/40' : ''}`}>
      <div className="mb-2.5 flex items-center justify-between">
        <h4 className={`flex items-center gap-2 text-[11px] font-medium tracking-[0.16em] ${tech ? 'font-mono text-glow-cyan/80' : 'text-ink-500'}`}>
          {tech && <span className="rounded bg-glow-cyan/10 px-1.5 py-px text-[9.5px] tracking-normal">技术</span>}
          {title}
        </h4>
        {right}
      </div>
      {children}
    </section>
  )
}

function KV({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[12.5px]">
      <span className="shrink-0 text-ink-500">{k}</span>
      <span className={`min-w-0 break-all text-right text-ink-100 ${mono ? 'font-mono text-[12px]' : ''}`}>{v ?? '—'}</span>
    </div>
  )
}

export function JsonFold({ label = '原始 JSON', value }: { label?: string; value: unknown }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 text-[11px] text-ink-500 transition-colors hover:text-glow-cyan">
        <svg width="10" height="10" viewBox="0 0 10 10" className={`transition-transform ${open ? 'rotate-90' : ''}`}>
          <path d="M3 1.5L7 5L3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        {label}
      </button>
      {open && (
        <pre className="mt-2 max-h-64 overflow-auto rounded-lg border border-white/[0.05] bg-space-950/70 p-3 font-mono text-[10.5px] leading-relaxed text-ink-300">
          {JSON.stringify(value, null, 2)}
        </pre>
      )}
    </div>
  )
}

function ToolCalls({ steps }: { steps: AgentTraceStep[] }) {
  if (!steps.length) return <p className="text-[12px] text-ink-500">本单智能体未调用该工具</p>
  return (
    <div className="space-y-2.5">
      {steps.map((s, i) => (
        <div key={i} className="rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono text-glow-cyan">
              R{s.round} · {s.tool}
            </span>
            <span className="font-mono text-ink-500">
              {s.llm_ms !== undefined && `LLM ${fmtMs(s.llm_ms)} · `}
              {fmtMs(s.duration_ms) ?? '—'}
            </span>
          </div>
          <div className="mt-1.5 space-y-0.5">
            {Object.entries(s.args ?? {}).map(([k, v]) => (
              <KV key={k} k={k} v={typeof v === 'string' ? v : JSON.stringify(v)} mono />
            ))}
            <KV k="返回" v={`${s.status ?? '—'} · ${s.result_count ?? 0} 条`} mono />
          </div>
          <JsonFold label="原始入参 / 出参" value={s} />
        </div>
      ))}
    </div>
  )
}

function LineCard({ l, showMeta = true, tech }: { l: OrderLine; showMeta?: boolean; tech?: boolean }) {
  const st = lineState(l)
  const c = STATE_COLOR[st]
  const m = l.catalog_meta
  const declared = (l.declared_subtotal_fen as number | null | undefined) ?? null
  return (
    <div className="rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2.5">
      <div className="flex items-center gap-2">
        <span className="h-1.5 w-3 rounded-full" style={{ background: c, boxShadow: `0 0 6px ${c}` }} />
        <span className="truncate text-[13px] font-medium text-ink-100">
          {l.raw_part_name}
          {l.raw_spec ? <span className="ml-1.5 text-ink-500">{l.raw_spec}</span> : null}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-ink-500">×{l.quantity ?? '—'}</span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div>
          <div className="text-[9.5px] text-ink-700">维修点报价</div>
          <div className="font-mono text-[12px] text-ink-100">{fmtFen(declared)}</div>
        </div>
        <div>
          <div className="text-[9.5px] text-ink-700">{MATCH_SOURCE_LABEL[l.match_source ?? ''] ?? '参考'}</div>
          <div className="font-mono text-[12px] text-ink-100">{fmtFen(l.catalog_subtotal_fen)}</div>
        </div>
        <div>
          <div className="text-[9.5px] text-ink-700">超出合同</div>
          <div className="font-mono text-[12px]" style={{ color: (l.overprice_fen ?? 0) > 0 ? STATE_COLOR.bad : '#b4c6e4' }}>
            {fmtFen(l.overprice_fen)}
          </div>
        </div>
      </div>
      {showMeta && m && (
        <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px]">
          <span className="chip bg-glow-azure/10 text-ink-300">{m.supplier}</span>
          {m.contract_no && <span className="chip bg-glow-azure/10 font-mono text-ink-300">合同 {m.contract_no}</span>}
          {m.page_no !== undefined && m.page_no !== null && <span className="chip bg-glow-cyan/10 text-glow-cyan">合同第 {m.page_no} 页</span>}
          {m.part_name && (
            <span className="chip bg-white/[0.04] text-ink-500">
              {m.part_name} {m.spec} {m.brand}
            </span>
          )}
          {m.quality_flag && m.quality_flag !== 'ok' && (
            <span className="chip bg-state-warn/10 text-state-warn" title={tech ? `quality_flag=${m.quality_flag}` : undefined}>
              {QUALITY_LABEL[m.quality_flag] ?? m.quality_flag}
            </span>
          )}
        </div>
      )}
      {l.note ? <p className="mt-2 text-[11px] leading-relaxed text-ink-500">{String(l.note)}</p> : null}
      {(l.catalog_item_id || CATALOG_SOURCES.has(l.match_source ?? '')) && (
        <div className="mt-2 flex justify-end">
          <CatalogTraceLink
            itemId={l.catalog_item_id}
            query={[l.raw_part_name, l.raw_spec].filter(Boolean).join(' ')}
            blocked={l.match_source === 'anomaly_blocked' || m?.quality_flag === 'ocr_price_anomaly'}
          />
        </div>
      )}
    </div>
  )
}

/** 价格依据来自合同 / 招标价目库的明细来源（市场联网比价不在价目库内） */
const CATALOG_SOURCES = new Set(['contract_catalog', 'cross_supplier', 'anomaly_blocked'])

/* ---------------- 主体 ---------------- */
interface Props {
  order: RepairOrder
  step: StepKey
  onClose: () => void
  onApproved: (o: RepairOrder) => void
}

/** 「这一步查了什么」 */
function Asked({ children }: { children: ReactNode }) {
  return (
    <Section title="这一步查了什么">
      <div className="text-[13px] leading-relaxed text-ink-100">{children}</div>
    </Section>
  )
}

/** 「得出了什么结论」：结论条 + 依据 */
function Concluded({ tone, text, children }: { tone: string; text: ReactNode; children?: ReactNode }) {
  return (
    <Section title="得出的结论与依据">
      <div className="mb-3 rounded-lg px-3 py-2.5 text-[14px] font-semibold" style={{ color: tone, background: `${tone}12`, boxShadow: `inset 3px 0 0 ${tone}` }}>
        {text}
      </div>
      {children}
    </Section>
  )
}

const strArg = (st: AgentTraceStep | undefined, k: string) => {
  const v = st?.args?.[k]
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

export function NodeDetail({ order, step, onClose, onApproved }: Props) {
  const { tech } = useTechMode()
  const def = STEPS.find((s) => s.key === step)!
  const d = buildStepData(order)[step]
  const color = STATE_COLOR[d.state]
  const lines = order.lines ?? []
  const warnings = order.lifecycle_warnings ?? []
  const conclusion = [d.headline, d.sub].filter(Boolean).join(' · ')

  let body: ReactNode = null
  let techBody: ReactNode = null
  switch (step) {
    case 'intake':
      body = (
        <>
          <Asked>
            <p className="whitespace-pre-wrap rounded-lg border border-white/[0.05] bg-space-950/50 p-3 text-[13px] leading-relaxed text-ink-100">{order.raw_text}</p>
          </Asked>
          <Concluded tone={color} text={conclusion}>
            <KV k="报修项目" v={order.reported_project || '—'} />
            <KV k="维修点落款" v={order.reported_shop || '—'} />
            <KV k="故障现象" v={order.symptom || '—'} />
            <KV k="配件" v={lines.length ? lines.map((l) => l.raw_part_name).join('、') : '—'} />
            <KV k="进件时间" v={order.created_at?.replace('T', ' ').slice(0, 19)} />
            <KV k="工单号" v={order.id} mono />
          </Concluded>
        </>
      )
      break
    case 'lock': {
      const st = stepsOf(order, 'find_vehicle').at(-1)
      const hint = [strArg(st, 'project_hint'), strArg(st, 'query')].filter(Boolean).join(' / ')
      const alerts = bizAlerts(warnings.filter((w) => w.code === 'VEHICLE_UNRESOLVED' || w.code === 'PROJECT_MISMATCH'))
      body = (
        <>
          <Asked>{hint ? <>按报修描述「{hint}」在车辆台账中查找对应车辆。</> : '按报修描述在车辆台账中查找对应车辆。'}</Asked>
          <Concluded tone={color} text={order.vehicle_id ? `已确认车辆：${order.vehicle_id}` : '未能唯一确认车辆'}>
            <div className="rounded-xl border border-glow-cyan/15 bg-glow-cyan/[0.04] p-3.5">
              <div className="text-[11px] text-ink-500">报修时所属项目</div>
              <div className="mt-0.5 text-[13px] text-ink-100">{order.org_name_snapshot || '—'}</div>
              {tech && <div className="mt-0.5 font-mono text-[10.5px] text-ink-500">org_id_snapshot = {order.org_id_snapshot ?? 'null'}</div>}
            </div>
            {alerts.length > 0 && <div className="mt-3"><AlertList alerts={alerts} tech={tech} /></div>}
            <JumpLinks vehicleId={order.vehicle_id} orgId={order.org_id_snapshot} className="mt-3" />
          </Concluded>
        </>
      )
      techBody = <ToolCalls steps={stepsOf(order, 'find_vehicle')} />
      break
    }
    case 'catalog': {
      const own = lines.filter((l) => l.match_source === 'contract_catalog')
      const cat = stepsOf(order, 'get_vehicle_catalog').at(-1)
      body = (
        <>
          <Asked>
            调取{order.vehicle_id ? `车辆 ${order.vehicle_id} ` : '本车'}对应的合同价目表{typeof cat?.result_count === 'number' ? `（共 ${cat.result_count} 条价目）` : ''}，逐项查找报修配件的合同单价。
          </Asked>
          <Concluded tone={color} text={conclusion}>
            <div className="space-y-2">{own.length ? own.map((l) => <LineCard key={l.line_no} l={l} tech={tech} />) : <p className="text-[12px] text-ink-500">没有配件在本车合同中找到价格</p>}</div>
          </Concluded>
        </>
      )
      techBody = <ToolCalls steps={stepsOf(order, 'get_vehicle_catalog')} />
      break
    }
    case 'cross':
    case 'web': {
      const src = step === 'cross' ? 'cross_supplier' : 'web_search'
      const tool = step === 'cross' ? 'search_other_suppliers' : 'web_price_search'
      const hit = lines.filter((l) => l.match_source === src)
      const used = stepsOf(order, tool).length > 0
      body = (
        <>
          <Asked>
            {step === 'cross' ? '当配件不在本车合同内时，到其他供应商的合同价目中找参考价。' : '当合同内外都找不到价格时，检索市场公开报价作为参考。'}
          </Asked>
          <Concluded tone={used ? color : '#7b8fb3'} text={used ? conclusion : `本单未启用${d.sub ? ` · ${d.sub}` : ''}`}>
            {used && <div className="space-y-2">{hit.length ? hit.map((l) => <LineCard key={l.line_no} l={l} tech={tech} />) : <p className="text-[12px] text-ink-500">没有配件采用该来源的参考价</p>}</div>}
          </Concluded>
        </>
      )
      techBody = <ToolCalls steps={stepsOf(order, tool)} />
      break
    }
    case 'final':
      body = (
        <>
          <Asked>把报修原文、确认的车辆和各项比价结果汇总，整理成一张标准核价单。</Asked>
          <Concluded tone={color} text={conclusion}>
            <KV k="车辆" v={order.vehicle_id ?? '未确认'} />
            <KV k="配件" v={lines.length ? lines.map((l) => `${l.raw_part_name}${l.raw_spec ? `（${l.raw_spec}）` : ''} ×${l.quantity ?? '—'}`).join('、') : '—'} />
            <KV k="故障现象" v={order.symptom || '—'} />
          </Concluded>
        </>
      )
      techBody = (
        <>
          <div className="space-y-1.5">
            {(order.agent_trace ?? []).map((s, i) => (
              <div key={i} className="flex items-center gap-2 text-[12px]">
                <span className="grid h-5 w-7 place-items-center rounded bg-glow-azure/10 font-mono text-[10px] text-glow-cyan">R{s.round}</span>
                <span className="font-mono text-ink-300">{s.tool}</span>
                <span className="ml-auto font-mono text-[11px] text-ink-500">{fmtMs(s.tool === '__final_response__' ? s.duration_ms : s.llm_ms) ?? '—'}</span>
              </div>
            ))}
          </div>
          <JsonFold label="完整 agent_trace" value={order.agent_trace} />
        </>
      )
      break
    case 'redline': {
      const alerts = bizAlerts(warnings.filter(isRedlineWarning))
      body = (
        <>
          <Asked>逐项比对维修点报价与合同价，检查是否有合同外配件、报价合计是否一致、维修点是否为合同指定。</Asked>
          <Concluded tone={color} text={conclusion}>
            <AlertList alerts={alerts} tech={tech} empty="价格、合同归属、维修点全部合规" />
            <div className="mt-3 space-y-2">{lines.map((l) => <LineCard key={l.line_no} l={l} tech={tech} />)}</div>
          </Concluded>
        </>
      )
      techBody = <JsonFold label="明细行 lines JSON" value={lines} />
      break
    }
    case 'lifecycle': {
      const alerts = bizAlerts(warnings.filter((w) => !isRedlineWarning(w)))
      body = (
        <>
          <Asked>查看这辆车的折旧进度、是否已报废、近 12 个月维修费占原值的比例，以及近期是否同部位重复维修。</Asked>
          <Concluded tone={color} text={conclusion}>
            <AlertList alerts={alerts} tech={tech} empty="折旧、报废、维修费占比、复修均正常" />
            <JumpLinks vehicleId={order.vehicle_id} orgId={order.org_id_snapshot} className="mt-3" />
          </Concluded>
        </>
      )
      techBody = <JsonFold label="lifecycle_warnings JSON" value={warnings.filter((w) => !isRedlineWarning(w))} />
      break
    }
    case 'verdict':
      body = (
        <>
          <Asked>汇总价格合规检查与车况费用检查的全部结果，给出红 / 黄 / 绿判定。</Asked>
          <Section title="得出的结论与依据">
            <VerdictBanner order={order} tech={tech} />
          </Section>
        </>
      )
      techBody = (
        <>
          <KV k="traffic_light" v={order.traffic_light} mono />
          <KV k="approval_status" v={order.approval_status} mono />
          <JsonFold label="lifecycle_warnings JSON" value={warnings} />
        </>
      )
      break
    case 'persist': {
      const humans = stepsOf(order, '__human_approval__')
      body = (
        <>
          <Asked>按判定结果走审批：绿灯小额工单系统自动放行，其余交主管审批，结果全程留痕。</Asked>
          <Concluded tone={color} text={conclusion}>
            {humans.map((h, i) => (
              <div key={i} className="mt-2 rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2">
                <KV k="决定" v={approvalLabel(String(h.status))} />
                <KV k="审批人" v={String((h.args as { reviewer?: string }).reviewer || '—')} />
                <KV k="意见" v={String((h.args as { note?: string }).note || '—')} />
                <KV k="时间" v={String(h.timestamp ?? '—').replace('T', ' ').slice(0, 19)} />
              </div>
            ))}
          </Concluded>
          <Section title="审批前请关注">
            <VerdictBanner order={order} tech={tech} />
          </Section>
          <Section title="就地审批">
            <ApprovePanel order={order} onApproved={onApproved} />
          </Section>
        </>
      )
      techBody = (
        <>
          <KV k="order_id" v={order.id} mono />
          <KV k="approval_status" v={order.approval_status} mono />
          {humans.length > 0 && <ToolCalls steps={humans} />}
        </>
      )
      break
    }
  }

  return (
    <motion.aside
      key={step}
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="glass-strong absolute bottom-3 right-3 top-3 z-20 flex w-[400px] flex-col overflow-hidden !bg-[linear-gradient(160deg,rgba(14,28,58,0.985),rgba(6,13,30,0.99))]"
    >
      <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4" style={{ boxShadow: `inset 0 -1px 0 ${color}22` }}>
        <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ color, background: `${color}1a`, boxShadow: `inset 0 0 0 1px ${color}40` }}>
          <StepIcon k={step} size={17} />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[15px] font-semibold text-ink-100">{def.title}</div>
          <div className="truncate text-[11px] text-ink-500">{tech ? <span className="font-mono text-glow-cyan/80">{d.tech.fn ?? def.en}</span> : `查：${d.input}`}</div>
        </div>
        <div className="ml-auto min-w-0 text-right">
          <div className="truncate text-[14px] font-semibold" style={{ color }}>
            {d.headline}
          </div>
          {tech && <div className="font-mono text-[10px] text-ink-500">{d.tech.timing ?? ''}</div>}
        </div>
        <button onClick={onClose} className="ml-1 rounded-lg p-1.5 text-ink-500 hover:bg-white/5 hover:text-ink-100" title="关闭">
          <IconClose size={15} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {body}
        {tech && techBody && (
          <Section title="技术详情" tech>
            {d.tech.extra && <KV k="摘要" v={d.tech.extra} mono />}
            {techBody}
          </Section>
        )}
      </div>
    </motion.aside>
  )
}
