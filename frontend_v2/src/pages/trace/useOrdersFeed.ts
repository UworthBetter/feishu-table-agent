import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import type { OrdersResponse, RepairOrder } from '../../api/types'

export const POLL_MS = 8000
const LIMIT = 500

export interface OrdersFeed {
  data: OrdersResponse | null
  error: Error | null
  loading: boolean
  lastSync: Date | null
  /** 最近一次轮询新进的工单 id */
  freshIds: Set<string>
  /** 新进事件（用于弹出提示），每次新进生成一个递增 id */
  arrival: { seq: number; orders: RepairOrder[] } | null
  refresh: () => Promise<OrdersResponse | null>
  /** 本地就地替换一条工单（审批返回） */
  patchOrder: (o: RepairOrder) => void
}

/**
 * 静默轮询 GET /api/v2/orders：不闪屏、不打断操作；对比已知 id 集合感知飞书群新进工单。
 * 页签不可见时暂停轮询，回到前台立即补拉一次。
 */
export function useOrdersFeed(): OrdersFeed {
  const [data, setData] = useState<OrdersResponse | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [lastSync, setLastSync] = useState<Date | null>(null)
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set())
  const [arrival, setArrival] = useState<OrdersFeed['arrival']>(null)
  const known = useRef<Set<string> | null>(null)
  const seq = useRef(0)
  const inflight = useRef(false)

  const refresh = useCallback(async () => {
    if (inflight.current) return null
    inflight.current = true
    try {
      const res = await api.listOrders({ limit: LIMIT })
      const ids = new Set(res.orders.map((o) => o.id))
      if (known.current) {
        const fresh = res.orders.filter((o) => !known.current!.has(o.id))
        if (fresh.length) {
          seq.current += 1
          setArrival({ seq: seq.current, orders: fresh })
          setFreshIds(new Set(fresh.map((o) => o.id)))
        }
      }
      known.current = ids
      setData(res)
      setError(null)
      setLastSync(new Date())
      return res
    } catch (e) {
      setError(e as Error)
      return null
    } finally {
      inflight.current = false
    }
  }, [])

  useEffect(() => {
    void refresh()
    let id: ReturnType<typeof setInterval> | null = setInterval(() => void refresh(), POLL_MS)
    const onVis = () => {
      if (document.hidden) {
        if (id) clearInterval(id)
        id = null
      } else if (!id) {
        void refresh()
        id = setInterval(() => void refresh(), POLL_MS)
      }
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      if (id) clearInterval(id)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [refresh])

  const patchOrder = useCallback((o: RepairOrder) => {
    setData((d) => {
      if (!d) return d
      const prev = d.orders.find((x) => x.id === o.id)
      const counts = { ...d.counts_by_approval }
      if (prev && prev.approval_status !== o.approval_status) {
        counts[prev.approval_status] = Math.max(0, (counts[prev.approval_status] ?? 1) - 1)
        counts[o.approval_status] = (counts[o.approval_status] ?? 0) + 1
      }
      return { ...d, counts_by_approval: counts, orders: d.orders.map((x) => (x.id === o.id ? o : x)) }
    })
  }, [])

  return { data, error, loading: data === null && error === null, lastSync, freshIds, arrival, refresh, patchOrder }
}
