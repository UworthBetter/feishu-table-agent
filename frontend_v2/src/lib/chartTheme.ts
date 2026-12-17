/**
 * ECharts 深空蓝主题基座。系列色经 dataviz validate_palette.js 校验（dark, surface #0c1a33）：
 * 亮度带 / 色度 / CVD 相邻 ΔE≥11.1 / 常视 ΔE≥19.4 / 对比度≥3:1 全部 PASS。
 */
export const SERIES = {
  azure: '#338ced',
  aqua: '#00a888',
  amber: '#d28e05',
  violet: '#9887ef',
  magenta: '#e24d8b',
} as const

export const NEUTRAL = '#5b6b8c'

export const INK = {
  primary: '#e8f1ff',
  secondary: '#b4c6e4',
  muted: '#7b8fb3',
  grid: 'rgba(120, 170, 255, 0.08)',
  axis: 'rgba(120, 170, 255, 0.18)',
}

export const FONT = "Inter, 'HarmonyOS Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif"

/** 精致悬浮 Tooltip：玻璃底 + 柔光描边 */
export const tooltipBase = {
  backgroundColor: 'rgba(8, 18, 40, 0.92)',
  borderColor: 'rgba(94, 234, 212, 0.28)',
  borderWidth: 1,
  padding: [10, 14],
  textStyle: { color: INK.primary, fontSize: 12, fontFamily: FONT },
  extraCssText:
    'border-radius:12px;backdrop-filter:blur(12px);box-shadow:0 16px 40px -12px rgba(0,0,0,.8),0 0 24px -8px rgba(94,234,212,.35);',
  transitionDuration: 0.25,
  confine: true,
}

export const axisLabel = { color: INK.muted, fontSize: 11, fontFamily: FONT }

export const baseOption = {
  backgroundColor: 'transparent',
  textStyle: { fontFamily: FONT, color: INK.secondary },
  animationDuration: 1400,
  animationEasing: 'cubicOut',
  animationDurationUpdate: 700,
  animationEasingUpdate: 'quinticInOut',
}

/** tooltip 行：色点 + 名称 + 右对齐数值（文本用墨色，色点承载身份） */
export function tipRow(color: string, name: string, value: string): string {
  return `<div style="display:flex;align-items:center;gap:8px;min-width:180px;margin-top:4px">
    <span style="width:8px;height:8px;border-radius:2px;background:${color};box-shadow:0 0 8px ${color}"></span>
    <span style="color:${INK.secondary}">${name}</span>
    <span style="margin-left:auto;font-weight:600;color:${INK.primary};font-variant-numeric:tabular-nums">${value}</span>
  </div>`
}

export function tipTitle(title: string): string {
  return `<div style="font-weight:600;color:${INK.primary};margin-bottom:2px">${title}</div>`
}
