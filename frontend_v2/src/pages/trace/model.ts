/**
 * 留痕图模型：把一条真实工单（agent_trace + lines + lifecycle_warnings）确定性地映射为节点流。
 * 原则：所有结论、耗时均取自后端字段；后端没有的耗时一律不显示，绝不估算。
 */
import type { AgentTraceStep, LifecycleWarning, OrderLine, RepairOrder, TrafficLight } from '../../api/types'

export type StepKey =
  | 'intake'
  | 'lock'
  | 'catalog'
  | 'cross'
  | 'web'
  | 'final'
  | 'redline'
  | 'lifecycle'
  | 'verdict'
  | 'persist'

/** ok=通过 warn=黄 bad=红 skip=未触发 idle=待机 */
export type NodeState = 'ok' | 'warn' | 'bad' | 'skip' | 'idle'

export type StepCore = {
  key: StepKey
  title: string
  en: string
  /** 这一步查了什么（业务输入，一行） */
  input: string
  /** 得出的结论（一行） */
  headline: string
  /** 结论依据（可选，极短） */
  sub?: string
  state: NodeState
  /** 本步命中的业务预警（已按严重度排序） */
  alerts?: BizAlert[]
  /** 本步是「可自动放行」的正常结论 */
  pass?: boolean
  /** 按配件行的状态点阵（价格检查节点用） */
  dots?: NodeState[]
  standby?: boolean
  /** 技术详情（仅「显示技术详情」打开时展示） */
  tech: { fn: string | null; timing: string | null; extra?: string }
}

/** 业务预警：取自后端 lifecycle_warnings，仅做中文短标签映射，不新增任何判断 */
export type BizAlert = { level: TrafficLight; code: string; label: string; message: string }

export type StepNodeData = StepCore & {
  /** 回放：尚未到达 / 当前 / 已完成 */
  phase: 'pending' | 'active' | 'done'
  selected?: boolean
}

export interface StepDef {
  key: StepKey
  title: string
  en: string
  col: number
  row: number // -1 上 / 0 中 / 1 下
}

/** 拓扑：进件 → 锁车 → 本车合同 → {跨供应商, 全网} → GLM 输出 → {红线, 寿命} → 判定 → 落库 */
export const STEPS: StepDef[] = [
  { key: 'intake', title: '收到报修', en: 'INTAKE', col: 0, row: 0 },
  { key: 'lock', title: '确认车辆', en: 'FIND VEHICLE', col: 1, row: 0 },
  { key: 'catalog', title: '对照合同价', en: 'OWN CONTRACT', col: 2, row: 0 },
  { key: 'cross', title: '其他供应商比价', en: 'CROSS SUPPLIER', col: 3, row: -1 },
  { key: 'web', title: '市场行情比价', en: 'WEB PRICE', col: 3, row: 1 },
  { key: 'final', title: '整理核价单', en: 'GLM OUTPUT', col: 4, row: 0 },
  { key: 'redline', title: '价格合规检查', en: 'GUARDRAIL', col: 5, row: -1 },
  { key: 'lifecycle', title: '车况与费用检查', en: 'LIFECYCLE', col: 5, row: 1 },
  { key: 'verdict', title: '综合判定', en: 'VERDICT', col: 6, row: 0 },
  { key: 'persist', title: '审批结果', en: 'PERSIST', col: 7, row: 0 },
]

export const EDGES: [StepKey, StepKey][] = [
  ['intake', 'lock'],
  ['lock', 'catalog'],
  ['catalog', 'cross'],
  ['catalog', 'web'],
  ['catalog', 'final'],
  ['cross', 'final'],
  ['web', 'final'],
  ['final', 'redline'],
  ['final', 'lifecycle'],
  ['redline', 'verdict'],
  ['lifecycle', 'verdict'],
  ['verdict', 'persist'],
]

/** 回放顺序（同列并行节点同一拍点亮） */
export const REPLAY_ORDER: StepKey[][] = [
  ['intake'],
  ['lock'],
  ['catalog'],
  ['cross', 'web'],
  ['final'],
  ['redline', 'lifecycle'],
  ['verdict'],
  ['persist'],
]

/** 红线类告警（价格/合同/身份），其余归为寿命审计 */
const REDLINE_CODES = new Set(['OVERPRICE', 'NON_CONTRACT_LINE', 'TOTAL_MISMATCH', 'EXTERNAL_SHOP', 'PROJECT_MISMATCH', 'VEHICLE_UNRESOLVED'])

export function isRedlineWarning(w: LifecycleWarning): boolean {
  return REDLINE_CODES.has(w.code)
}

/** 后端告警码 → 业务主管看得懂的中文短标签（阈值从后端原文中解析，不写死） */
const WARNING_LABEL_STATIC: Record<string, string> = {
  OVERPRICE: '超合同价',
  NON_CONTRACT_LINE: '含合同外配件',
  TOTAL_MISMATCH: '报价合计对不上',
  EXTERNAL_SHOP: '非指定维修点',
  PROJECT_MISMATCH: '项目归属不符',
  VEHICLE_UNRESOLVED: '车辆未能确认',
  SCRAPPED_VEHICLE: '报废车报修·拦截',
  FULLY_DEPRECIATED: '已满折旧仍报修',
  DEPRECIATION_NEAR_END: '折旧即将到期',
  REPAIR_VALUE_RED: '维修费占原值过高',
  REPAIR_VALUE_WARN: '维修费占原值偏高',
  REPEAT_PART_REPAIR: '同部位短期复修',
  INSPECTION_DUE: '年检临期',
  INSURANCE_DUE: '保险临期',
  PLANNED_SCRAP_DUE: '临近计划报废',
}
/** 兼容旧引用 */
export const WARNING_LABEL = WARNING_LABEL_STATIC

export function warningLabel(w: LifecycleWarning): string {
  const m = w.message ?? ''
  if (w.code === 'REPAIR_VALUE_RED' || w.code === 'REPAIR_VALUE_WARN') {
    const pct = m.match(/超(?:红线|预警线)\s*(\d+(?:\.\d+)?)%/)?.[1]
    if (pct) return `维修费超原值 ${pct}%`
  }
  if (w.code === 'REPEAT_PART_REPAIR') {
    const days = m.match(/近\s*(\d+)\s*天/)?.[1]
    if (days) return `${days} 天内同部位复修`
  }
  return WARNING_LABEL_STATIC[w.code] ?? '业务预警'
}

const LEVEL_RANK: Record<string, number> = { red: 0, yellow: 1, green: 2 }

export function bizAlerts(ws: LifecycleWarning[]): BizAlert[] {
  return ws
    .map((w) => ({ level: w.level, code: w.code, label: warningLabel(w), message: w.message }))
    .sort((x, y) => (LEVEL_RANK[x.level] ?? 3) - (LEVEL_RANK[y.level] ?? 3))
}

export const MATCH_SOURCE_LABEL: Record<string, string> = {
  contract_catalog: '合同价',
  cross_supplier: '其他供应商价',
  web_search: '市场参考价',
  anomaly_blocked: '价目存疑·已拦截',
  unmatched: '未找到价格',
}

/** 工单整体结论（业务口径） */
export type Verdict = { tone: NodeState; title: string; desc: string; pass: boolean }

export function orderVerdict(order: RepairOrder): Verdict {
  const ws = order.lifecycle_warnings ?? []
  const red = ws.filter((w) => w.level === 'red').length
  const n = ws.length
  if (order.traffic_light === 'red')
    return { tone: 'bad', title: '建议拦截', desc: n ? `${n} 项预警，其中 ${red} 项严重` : '红灯，需人工处理', pass: false }
  if (order.traffic_light === 'yellow')
    return { tone: 'warn', title: '需人工复核', desc: n ? `${n} 项预警待确认` : '黄灯，需人工确认', pass: false }
  // 绿灯：后端规则为「绿灯且金额不超过自动放行额度」才 auto_approved
  if (order.approval_status === 'auto_approved' || order.approval_status === 'approved')
    return { tone: 'ok', title: '可自动放行', desc: '价格合规、车况正常', pass: true }
  return { tone: 'ok', title: '无异常', desc: '金额超出自动放行额度，需审批', pass: false }
}

export function lineState(l: OrderLine): NodeState {
  if (l.match_source === 'anomaly_blocked') return 'bad'
  if ((l.overprice_fen ?? 0) > 0) return 'bad'
  if (l.match_source === 'contract_catalog') return 'ok'
  return 'warn'
}

function lightState(level: TrafficLight | string | undefined): NodeState {
  return level === 'red' ? 'bad' : level === 'yellow' ? 'warn' : 'ok'
}

function worst(states: NodeState[]): NodeState {
  if (states.includes('bad')) return 'bad'
  if (states.includes('warn')) return 'warn'
  return 'ok'
}

export function fmtMs(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return null
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  return `${ms.toFixed(ms < 10 ? 1 : 0)}ms`
}

function timingOf(steps: AgentTraceStep[]): string | null {
  if (!steps.length) return null
  const tool = steps.reduce((s, x) => s + (x.duration_ms ?? 0), 0)
  // 同一轮 LLM 只计一次
  const llmByRound = new Map<number, number>()
  for (const s of steps) if (typeof s.llm_ms === 'number') llmByRound.set(s.round, s.llm_ms)
  const llm = [...llmByRound.values()].reduce((a, b) => a + b, 0)
  const parts = []
  if (llm) parts.push(`LLM ${fmtMs(llm)}`)
  parts.push(`工具 ${fmtMs(tool)}`)
  return parts.join(' · ')
}

function techOf(steps: AgentTraceStep[], fn: string): StepCore['tech'] {
  const last = steps.at(-1)
  return {
    fn,
    timing: timingOf(steps),
    extra: last ? `${last.status ?? '—'} · ${last.result_count ?? 0} 条 · ${steps.length} 次调用` : '未调用',
  }
}

export function stepsOf(order: RepairOrder, tool: string): AgentTraceStep[] {
  return (order.agent_trace ?? []).filter((s) => s.tool === tool)
}

export function priceSummary(order: RepairOrder) {
  const lines = order.lines ?? []
  const sum = (pred: (l: OrderLine) => boolean) => {
    const xs = lines.filter((l) => pred(l) && l.catalog_subtotal_fen !== null && l.catalog_subtotal_fen !== undefined)
    return xs.length ? xs.reduce((s, l) => s + (l.catalog_subtotal_fen ?? 0), 0) : null
  }
  const declared = order.computed_total_fen ?? order.declared_total_fen ?? null
  return {
    declared,
    contract: sum((l) => l.match_source === 'contract_catalog'),
    reference: sum((l) => l.match_source === 'cross_supplier' || l.match_source === 'web_search'),
    catalogTotal: order.catalog_total_fen ?? null,
    overprice: order.overprice_fen ?? null,
  }
}

const APPROVAL_LABEL: Record<string, string> = {
  auto_approved: '自动放行',
  pending: '待人工审批',
  approved: '已放行',
  rejected: '已驳回',
}
export function approvalLabel(s: string | null | undefined): string {
  return (s && APPROVAL_LABEL[s]) || s || '—'
}

const LIGHT_LABEL: Record<string, string> = { red: '红灯', yellow: '黄灯', green: '绿灯' }

/** 构建一条工单的 10 个节点数据 */
export function buildStepData(order: RepairOrder): Record<StepKey, StepCore> {
  const base = (k: StepKey) => {
    const d = STEPS.find((s) => s.key === k)!
    return { key: k, title: d.title, en: d.en }
  }
  const lines = order.lines ?? []
  const warnings = order.lifecycle_warnings ?? []
  const allContract = lines.length > 0 && lines.every((l) => l.match_source === 'contract_catalog')
  const trace = order.agent_trace ?? []

  // 收到报修
  const intake: StepCore = {
    ...base('intake'),
    input: '飞书群报修原文',
    headline: lines.length ? `${lines.length} 项配件` : '报修原文',
    sub: order.reported_project || order.symptom || undefined,
    state: 'ok',
    tech: { fn: 'raw_text', timing: order.created_at ? order.created_at.slice(11, 19) : null, extra: `${order.raw_text?.length ?? 0} 字` },
  }

  // 确认车辆
  const lockSteps = stepsOf(order, 'find_vehicle')
  const lockStatus = lockSteps.at(-1)?.status
  const lockAlerts = bizAlerts(warnings.filter((w) => w.code === 'VEHICLE_UNRESOLVED' || w.code === 'PROJECT_MISMATCH'))
  const lock: StepCore = {
    ...base('lock'),
    input: '按报修描述查车辆台账',
    headline: order.vehicle_id ?? (lockStatus === 'ambiguous' ? '多车重号待确认' : '未能确认'),
    sub: order.org_name_snapshot?.split('/').at(-1) || undefined,
    state: order.vehicle_id ? (lockAlerts.length ? 'warn' : 'ok') : 'bad',
    alerts: lockAlerts,
    tech: techOf(lockSteps, 'find_vehicle'),
  }

  // 对照合同价
  const catSteps = stepsOf(order, 'get_vehicle_catalog')
  const contractHits = lines.filter((l) => l.match_source === 'contract_catalog').length
  const catalog: StepCore = {
    ...base('catalog'),
    input: '查本车合同价目表',
    headline: catSteps.length ? `${contractHits}/${lines.length} 项有合同价` : '未查询',
    sub: catSteps.length ? (allContract ? '全部按合同价核定' : `${lines.length - contractHits} 项不在合同内`) : undefined,
    state: !catSteps.length ? 'skip' : allContract ? 'ok' : 'warn',
    tech: techOf(catSteps, 'get_vehicle_catalog'),
  }

  // 其他供应商 / 市场行情
  const branch = (k: 'cross' | 'web', tool: string, src: string, input: string): StepCore => {
    const st = stepsOf(order, tool)
    const hits = lines.filter((l) => l.match_source === src).length
    return {
      ...base(k),
      input,
      headline: st.length ? (hits ? `${hits} 项采用参考价` : '未找到更优参考') : '无需比价',
      sub: st.length ? undefined : allContract ? '配件均有合同价' : '本单未查询',
      state: st.length ? (hits ? 'warn' : 'ok') : 'skip',
      tech: techOf(st, tool),
    }
  }
  const cross = branch('cross', 'search_other_suppliers', 'cross_supplier', '查其他供应商合同价')
  const web = branch('web', 'web_price_search', 'web_search', '查市场公开报价')

  // 整理核价单
  const finalSteps = stepsOf(order, '__final_response__')
  const parseErr = stepsOf(order, '__parse_error__')
  const rounds = new Set(trace.filter((s) => !s.tool.startsWith('__human')).map((s) => s.round)).size
  const final: StepCore = {
    ...base('final'),
    input: '汇总原文与比价结果',
    headline: parseErr.length ? '识别失败' : finalSteps.length ? `核价单 ${lines.length} 项` : '未生成核价单',
    sub: order.symptom || undefined,
    state: parseErr.length ? 'bad' : finalSteps.length ? 'ok' : 'warn',
    tech: { fn: '__final_response__', timing: finalSteps.length ? `LLM ${fmtMs(finalSteps.at(-1)?.duration_ms)}` : null, extra: `${lines.length} 行 JSON · ${rounds} 轮推理` },
  }

  // 价格合规检查
  const redW = warnings.filter(isRedlineWarning)
  const redAlerts = bizAlerts(redW)
  const dots = lines.map(lineState)
  const redState = worst([...dots, ...redW.map((w) => lightState(w.level))])
  const over = order.overprice_fen ?? 0
  const redline: StepCore = {
    ...base('redline'),
    input: '报价 vs 合同价 · 维修点',
    headline: redAlerts.length ? `${redAlerts.length} 项预警` : '价格全部合规',
    sub: over > 0 ? `超价 ¥${(over / 100).toFixed(2)}` : redAlerts.length ? undefined : '未发现超价',
    state: lines.length || redW.length ? redState : 'ok',
    alerts: redAlerts,
    dots,
    tech: { fn: 'verify_and_persist_repair_order', timing: '规则计算 · 无耗时记录', extra: `${lines.length} 行逐项校验` },
  }

  // 车况与费用检查
  const lifeW = warnings.filter((w) => !isRedlineWarning(w))
  const lifeAlerts = bizAlerts(lifeW)
  const lifecycle: StepCore = {
    ...base('lifecycle'),
    input: '折旧 · 报废 · 维修费占比 · 复修',
    headline: lifeAlerts.length ? `${lifeAlerts.length} 项预警` : '车况正常',
    sub: lifeAlerts.length ? undefined : '未发现异常',
    state: lifeW.length ? worst(lifeW.map((w) => lightState(w.level))) : 'ok',
    alerts: lifeAlerts,
    tech: { fn: '_vehicle_lifecycle_summary', timing: '规则计算 · 无耗时记录', extra: `${lifeW.length} 条 lifecycle_warnings` },
  }

  const v = orderVerdict(order)
  const verdict: StepCore = {
    ...base('verdict'),
    input: '汇总全部检查结果',
    headline: v.title,
    sub: `${LIGHT_LABEL[order.traffic_light] ?? order.traffic_light} · ${v.desc}`,
    state: lightState(order.traffic_light),
    pass: v.pass,
    tech: { fn: 'verify_and_persist_repair_order', timing: null, extra: `${order.traffic_light} · ${warnings.length} warnings` },
  }

  const human = stepsOf(order, '__human_approval__').at(-1)
  const reviewer = human ? String((human.args as { reviewer?: string })?.reviewer || '') : ''
  const persist: StepCore = {
    ...base('persist'),
    input: '审批与留痕',
    headline: approvalLabel(order.approval_status),
    sub: human ? `审批人：${reviewer || '未署名'}` : order.approval_status === 'auto_approved' ? '系统按规则放行' : order.approval_status === 'pending' ? '等待主管审批' : undefined,
    state: order.approval_status === 'rejected' ? 'bad' : order.approval_status === 'pending' ? 'warn' : 'ok',
    pass: order.approval_status === 'auto_approved',
    tech: { fn: human ? '__human_approval__' : 'approval_status', timing: human?.timestamp ? String(human.timestamp).slice(11, 19) : null, extra: `${order.approval_status} · ${order.id}` },
  }

  return { intake, lock, catalog, cross, web, final, redline, lifecycle, verdict, persist }
}

/** 空库待机拓扑：只展示流程骨架，不含任何数值 */
/** 待机态节点只显示该环节的能力描述（静态文案，非数据） */
const STANDBY_CAPABILITY: Record<StepKey, string> = {
  intake: '群消息原文',
  lock: '车牌 · 贴码',
  catalog: '合同价目',
  cross: '供应商参考价',
  web: '市场报价',
  final: '核价单',
  redline: '价格 · 维修点',
  lifecycle: '折旧 · 报废',
  verdict: '红 · 黄 · 绿',
  persist: '审批 · 留痕',
}

export function buildStandbyData(): Record<StepKey, StepCore> {
  const out = {} as Record<StepKey, StepCore>
  for (const s of STEPS) {
    out[s.key] = { key: s.key, title: s.title, en: s.en, input: '待机', headline: STANDBY_CAPABILITY[s.key], state: 'idle', tech: { fn: null, timing: null }, standby: true }
  }
  return out
}

export const STATE_COLOR: Record<NodeState, string> = {
  ok: '#22c55e',
  warn: '#f5b301',
  bad: '#f43f5e',
  skip: '#4a5d80',
  idle: '#338ced',
}

export const LIGHT_COLOR: Record<string, string> = { green: '#22c55e', yellow: '#f5b301', red: '#f43f5e' }

/** 上海时区当天日期 YYYY-MM-DD */
export function todayShanghai(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
