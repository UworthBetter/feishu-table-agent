import type { QualityFlag } from '../../api/types'

export const QUALITY_META: Record<QualityFlag, { label: string; color: string; bg: string }> = {
  ok: { label: '完整可用', color: '#22c55e', bg: 'rgba(34,197,94,0.14)' },
  unit_missing: { label: '合同未注单位', color: '#f5b301', bg: 'rgba(245,179,1,0.14)' },
  ocr_price_anomaly: { label: '识别价存疑·已拦截', color: '#f43f5e', bg: 'rgba(244,63,94,0.16)' },
}

export const SOURCE_TYPE_LABEL: Record<'motor' | 'nonmotor', string> = {
  motor: '机动车招标目录',
  nonmotor: '非机动车签约合同',
}

export type RuleGroup = '审批与复修管控' | '折旧与维修经济性红线' | '合规到期提前提醒' | '定点维修供应商分工'
export type RuleDisplayMode = 'percent' | 'yuan' | 'days' | 'routing'

export interface RuleDef {
  key: string
  group: RuleGroup
  label: string
  unit: string
  displayMode: RuleDisplayMode
  help: string
  min: number
  max: number
  step: number
}

export const RULE_DEFS: RuleDef[] = [
  {
    key: 'green_auto_approve_max_fen',
    group: '审批与复修管控',
    label: '绿灯免审金额上限',
    unit: '元',
    displayMode: 'yuan',
    help: '价格与车况均为绿灯且整单金额不超过该上限时，系统自动放行',
    min: 0,
    max: 100000,
    step: 10,
  },
  {
    key: 'repeat_part_days',
    group: '审批与复修管控',
    label: '同部位复修预警窗口',
    unit: '天',
    displayMode: 'days',
    help: '同一车辆在规定天数内再次更换同一部位配件时，标黄提醒复修核查',
    min: 0,
    max: 730,
    step: 5,
  },
  {
    key: 'depreciation_warn_ratio',
    group: '折旧与维修经济性红线',
    label: '折旧临期预警线',
    unit: '%',
    displayMode: 'percent',
    help: '车辆累计折旧比例达到该阈值时触发折旧临期提醒',
    min: 1,
    max: 100,
    step: 1,
  },
  {
    key: 'depreciation_retire_ratio',
    group: '折旧与维修经济性红线',
    label: '满折旧换车提示线',
    unit: '%',
    displayMode: 'percent',
    help: '车辆累计折旧达到该比例后，维修前提示评估残值与更新换车',
    min: 1,
    max: 200,
    step: 1,
  },
  {
    key: 'repair_to_value_warn_ratio',
    group: '折旧与维修经济性红线',
    label: '近12月维修占原值预警线',
    unit: '%',
    displayMode: 'percent',
    help: '单车近 12 个月累计维修支出占资产原值比例达到该值时黄灯提醒',
    min: 1,
    max: 200,
    step: 1,
  },
  {
    key: 'repair_to_value_red_ratio',
    group: '折旧与维修经济性红线',
    label: '近12月维修占原值劝换红线',
    unit: '%',
    displayMode: 'percent',
    help: '单车近 12 个月累计维修支出占原值比例超红线时触发高风险拦截建议',
    min: 1,
    max: 300,
    step: 1,
  },
  {
    key: 'inspection_remind_days',
    group: '合规到期提前提醒',
    label: '车辆年检提前提醒',
    unit: '天',
    displayMode: 'days',
    help: '距离年检到期日不足该天数时在看板与单车页发出提醒',
    min: 0,
    max: 365,
    step: 5,
  },
  {
    key: 'insurance_remind_days',
    group: '合规到期提前提醒',
    label: '车辆保险提前提醒',
    unit: '天',
    displayMode: 'days',
    help: '距离商业险/交强险到期不足该天数时提前预警续保',
    min: 0,
    max: 365,
    step: 5,
  },
  {
    key: 'scrap_remind_days',
    group: '合规到期提前提醒',
    label: '计划报废提前提醒',
    unit: '天',
    displayMode: 'days',
    help: '距离计划报废日期不足该天数时提前纳入更新处置计划',
    min: 0,
    max: 365,
    step: 5,
  },
  {
    key: 'supplier_routing',
    group: '定点维修供应商分工',
    label: '非机动车及摩托车默认维修方分工',
    unit: '',
    displayMode: 'routing',
    help: '按车型大类指定默认合同签约维修方，修改后同步刷新车辆归口',
    min: 0,
    max: 0,
    step: 0,
  },
]

const DEF_MAP = new Map(RULE_DEFS.map((d) => [d.key, d]))

export function ruleLabel(key: string): string {
  return DEF_MAP.get(key)?.label ?? key
}

export function rawToDisplayNumber(def: RuleDef, val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val ?? 0)
  if (!Number.isFinite(num)) return 0
  if (def.displayMode === 'percent') return Math.round(num * 10000) / 100
  if (def.displayMode === 'yuan') return Math.round(num) / 100
  return Math.round(num)
}

export function displayNumberToRaw(def: RuleDef, displayVal: number): number {
  if (def.displayMode === 'percent') return Math.round(displayVal * 100) / 10000
  if (def.displayMode === 'yuan') return Math.round(displayVal * 100)
  return Math.round(displayVal)
}

export function formatRuleValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return '未设置'
  const def = DEF_MAP.get(key)
  if (def?.displayMode === 'percent') {
    const pct = Math.round(Number(value) * 10000) / 100
    return `${pct}%`
  }
  if (def?.displayMode === 'yuan') {
    const yuan = Number(value) / 100
    return `¥${yuan.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  }
  if (def?.displayMode === 'days') {
    return `${Math.round(Number(value))} 天`
  }
  if (key === 'supplier_routing' && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value as Record<string, string>)
    if (!entries.length) return '空配置'
    return entries.map(([k, v]) => `${k}→${v}`).join(' · ')
  }
  return String(value)
}

export const RULE_GROUPS: RuleGroup[] = [
  '审批与复修管控',
  '折旧与维修经济性红线',
  '合规到期提前提醒',
]
