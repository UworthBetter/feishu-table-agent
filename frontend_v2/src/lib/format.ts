/** 展示格式化：null/undefined 一律显示为占位符，绝不伪造为 0 */
export const DASH = '—'

const intFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })
const moneyFmt = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function fenToYuan(fen: number | null | undefined): number | null {
  return fen === null || fen === undefined ? null : fen / 100
}

export function fmtInt(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? DASH : intFmt.format(n)
}

export function fmtYuan(y: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (y === null || y === undefined || Number.isNaN(y)) return DASH
  if (opts.compact && Math.abs(y) >= 10_000) return `¥${(y / 10_000).toFixed(2)}万`
  return `¥${moneyFmt.format(y)}`
}

export function fmtFen(fen: number | null | undefined, opts: { compact?: boolean } = {}): string {
  return fmtYuan(fenToYuan(fen), opts)
}

/** 大额金额拆分为数值 + 单位，供 KPI 大字展示 */
export function splitMoney(y: number): { value: number; unit: string; decimals: number } {
  const abs = Math.abs(y)
  if (abs >= 100_000_000) return { value: y / 100_000_000, unit: '亿元', decimals: 2 }
  if (abs >= 10_000) return { value: y / 10_000, unit: '万元', decimals: 2 }
  return { value: y, unit: '元', decimals: 2 }
}

export function fmtDate(d: string | null | undefined): string {
  return d ? d.slice(0, 10) : DASH
}

export function fmtDaysLeft(days: number): string {
  if (days < 0) return `逾期 ${intFmt.format(-days)} 天`
  if (days === 0) return '今日到期'
  return `剩 ${intFmt.format(days)} 天`
}

export function pct(part: number, total: number): string {
  if (!total) return DASH
  return `${((part / total) * 100).toFixed(1)}%`
}
