/**
 * 节点图视口适配：在「扣除浮层（左侧目录 / 右侧抽屉 / 顶部工具条 / 底部确认栏）后的可视区域」内
 * 居中放置目标包围盒。纯几何计算，不依赖节点实测尺寸，抽屉开合、回放缩放时更稳定。
 */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null
  let x1 = Infinity
  let y1 = Infinity
  let x2 = -Infinity
  let y2 = -Infinity
  for (const b of boxes) {
    x1 = Math.min(x1, b.x)
    y1 = Math.min(y1, b.y)
    x2 = Math.max(x2, b.x + b.width)
    y2 = Math.max(y2, b.y + b.height)
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }
}

export function viewportForBox(
  box: Box,
  size: { width: number; height: number },
  insets: Insets,
  opts: { minZoom: number; maxZoom: number; pad?: number },
): { x: number; y: number; zoom: number } {
  const pad = opts.pad ?? 40
  const availW = Math.max(120, size.width - insets.left - insets.right)
  const availH = Math.max(120, size.height - insets.top - insets.bottom)
  const zx = (availW - pad * 2) / Math.max(1, box.width)
  const zy = (availH - pad * 2) / Math.max(1, box.height)
  const zoom = Math.min(opts.maxZoom, Math.max(opts.minZoom, Math.min(zx, zy)))
  const x = insets.left + (availW - box.width * zoom) / 2 - box.x * zoom
  const y = insets.top + (availH - box.height * zoom) / 2 - box.y * zoom
  return { x, y, zoom }
}
