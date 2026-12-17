import { useEffect, useRef } from 'react'
import { animate, useInView } from 'framer-motion'

interface Props {
  value: number
  decimals?: number
  duration?: number
  className?: string
  prefix?: string
}

const fmtCache = new Map<number, Intl.NumberFormat>()
function fmt(n: number, decimals: number) {
  let f = fmtCache.get(decimals)
  if (!f) {
    f = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    fmtCache.set(decimals, f)
  }
  return f.format(n)
}

/** 数字滚动递增：进入视口后从上次值缓动到目标值（直接写 DOM，避免逐帧重渲染） */
export function CountUp({ value, decimals = 0, duration = 1.6, className, prefix = '' }: Props) {
  const ref = useRef<HTMLSpanElement>(null)
  const from = useRef(0)
  // 不使用负 margin：负 margin 会让贴近视口边缘/容器内的数字永远不触发而停在 0
  const inView = useInView(ref, { once: true, amount: 0 })

  useEffect(() => {
    if (!inView || !ref.current) return
    const node = ref.current
    const controls = animate(from.current, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        from.current = v
        node.textContent = prefix + fmt(v, decimals)
      },
    })
    return () => controls.stop()
  }, [value, inView, decimals, duration, prefix])

  return (
    <span ref={ref} className={className} style={{ fontVariantNumeric: 'tabular-nums' }}>
      {prefix}
      {fmt(0, decimals)}
    </span>
  )
}
