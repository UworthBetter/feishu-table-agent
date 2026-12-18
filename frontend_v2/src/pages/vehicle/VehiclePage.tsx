import { samples } from './three/assembly'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import type { PanoramaResponse, VehicleLifecycleResponse } from '../../api/types'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi } from '../../hooks/useApi'
import { VehicleWorkspace } from './VehicleWorkspace'
import { LifecycleCards } from './LifecycleCards'
import { flattenPanoramaVehicles } from './model'
import { VehicleSwitcher } from './VehicleSwitcher'

export function VehiclePage() {
  const [sp, setSp] = useSearchParams()
  const params = useParams()
  const paramVehicleId = sp.get('vehicle_id') ?? params.vehicleId ?? null

  // 全车队真实切车清单（388 辆）
  const panoramaState = useApi<PanoramaResponse>((signal) => api.getPanorama({}, signal), [])
  const fleetList = useMemo(() => flattenPanoramaVehicles(panoramaState.data), [panoramaState.data])

  // 默认自动选定首辆有维修记录或首辆真实车辆（避免空白页）
  const defaultVehicleId = useMemo(() => {
    if (!fleetList.length) return null
    const withOrder = fleetList.find((v) => v.orderCount > 0)
    return (withOrder ?? fleetList[0]).vehicleId
  }, [fleetList])

  const activeVehicleId = paramVehicleId || defaultVehicleId

  useEffect(() => {
    if (!paramVehicleId && defaultVehicleId) {
      const next = new URLSearchParams(sp)
      next.set('vehicle_id', defaultVehicleId)
      setSp(next, { replace: true })
    }
  }, [paramVehicleId, defaultVehicleId, setSp, sp])

  const lifecycleState = useApi<VehicleLifecycleResponse>(
    (signal) => {
      if (!activeVehicleId) {
        return new Promise<VehicleLifecycleResponse>(() => {})
      }
      return api.getVehicleLifecycle(activeVehicleId, signal)
    },
    [activeVehicleId],
  )

  const [run, setRun] = useState(0)
  const sample = sp.get('showcase') === '1' && samples.some((s) => s.code === activeVehicleId)
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  const toast = useCallback((tone: ToastMsg['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const handleSelectVehicle = useCallback(
    (vehicleId: string) => {
      setSp({ vehicle_id: vehicleId }, { replace: false })
    },
    [setSp],
  )

  const data = lifecycleState.data?.vehicle.vehicle_id === activeVehicleId ? lifecycleState.data : null
  const error = lifecycleState.error || (!activeVehicleId && panoramaState.error)

  return (
    <div>
      <VehicleSwitcher
        vehicles={fleetList}
        currentVehicleId={activeVehicleId}
        currentOrgId={data?.vehicle.org_id ?? null}
        loading={lifecycleState.loading || lifecycleState.refreshing}
        onSelectVehicle={handleSelectVehicle}
        onRefresh={() => {
          lifecycleState.reload()
          panoramaState.reload()
        }}
      />

      <nav className="vh-samples" aria-label="拆解样例">
        <strong>拆解演示</strong>
        {samples
          .filter((s) => fleetList.some((v) => v.vehicleId === s.code))
          .map((s) => (
            <button
              key={s.code}
              aria-pressed={sample && s.code === activeVehicleId}
              onClick={() => {
                setRun((n) => n + 1)
                setSp({ vehicle_id: s.code, showcase: '1' })
              }}
            >
              <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden>
                <path d="M4 2 14 8 4 14Z" />
              </svg>
              {s.name} <span>{s.code}</span>
            </button>
          ))}
      </nav>
      {!activeVehicleId && panoramaState.loading ? (
        <div className="glass grid min-h-[420px] place-items-center text-[13px] text-ink-300">
          正在加载全车队车辆清单…
        </div>
      ) : error && !data ? (
        <div className="glass grid min-h-[420px] place-items-center gap-3 p-10 text-center">
          <p className="text-[15px] text-state-critical">{error.message}</p>
          <button
            type="button"
            onClick={() => (activeVehicleId ? lifecycleState.reload() : panoramaState.reload())}
            className="btn btn-ghost"
          >
            重试加载
          </button>
        </div>
      ) : !activeVehicleId ? (
        <p className="p-8">当前没有可查看的车辆</p>
      ) : !data ? (
        <div className="glass grid min-h-[420px] place-items-center text-[13px] text-ink-300">
          正在读取单车 3D 与全生命周期数据…
        </div>
      ) : (
        <VehicleWorkspace key={data.vehicle.vehicle_id + String(sample) + run} data={data} showcase={sample}>
          <LifecycleCards
            data={data}
            onUpdated={(msg) => {
              toast('success', msg)
              lifecycleState.reload()
              panoramaState.reload()
            }}
            onError={(msg) => toast('error', msg)}
          />
        </VehicleWorkspace>
      )}

      <ToastStack items={toasts} />
    </div>
  )
}
