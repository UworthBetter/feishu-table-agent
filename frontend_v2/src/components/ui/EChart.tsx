import { useEffect, useRef } from 'react'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import { DataZoomComponent, GridComponent, LegendComponent, PolarComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { LegacyGridContainLabel } from 'echarts/features'
import type { EChartsCoreOption } from 'echarts/core'

echarts.use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, PolarComponent, CanvasRenderer, LegacyGridContainLabel])

interface Props {
  /** 宽松类型：option 由各卡片以字面量构造，内部转为 EChartsCoreOption */
  option: object
  className?: string
  onClick?: (params: { name: string; data: unknown; seriesName?: string }) => void
}

/** 轻量 ECharts 包装：按需引入、ResizeObserver 自适应、增量 setOption 保留过渡动画 */
export function EChart({ option, className, onClick }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const clickRef = useRef(onClick)
  clickRef.current = onClick

  useEffect(() => {
    if (!el.current) return
    const c = echarts.init(el.current, undefined, { renderer: 'canvas' })
    chart.current = c
    c.on('click', (p) => clickRef.current?.(p as never))
    const ro = new ResizeObserver(() => c.resize({ animation: { duration: 300 } }))
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      c.dispose()
      chart.current = null
    }
  }, [])

  useEffect(() => {
    chart.current?.setOption(option as EChartsCoreOption, { notMerge: false, replaceMerge: ['series', 'xAxis', 'yAxis', 'dataZoom'] })
  }, [option])

  return <div ref={el} className={className ?? 'h-full w-full'} />
}
