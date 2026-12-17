import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { api } from '../../api/client'
import type { PanoramaResponse, RepairOrder, VehicleLifecycleResponse } from '../../api/types'
import { ToastStack, type ToastMsg } from '../../components/ui/Toast'
import { useApi } from '../../hooks/useApi'
import { HistoryPanels } from './HistoryPanels'
import { LifecycleCards } from './LifecycleCards'
import { assembliesOfOrder, computeAssemblyHeat, flattenPanoramaVehicles } from './model'
import type { AssemblyName } from './three/classify'
import { VehicleStage3D } from './VehicleStage3D'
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

  const [selectedAssembly, setSelectedAssembly] = useState<AssemblyName | null>(null)
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  const toast = useCallback((tone: ToastMsg['tone'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, tone, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const handleSelectVehicle = useCallback(
    (vehicleId: string) => {
      setSelectedAssembly(null)
      setSelectedOrderId(null)
      setSp({ vehicle_id: vehicleId }, { replace: false })
    },
    [setSp],
  )

  const data = lifecycleState.data
  const assemblyHeat = useMemo(() => (data ? computeAssemblyHeat(data) : null), [data])

  const orderHighlightAssemblies = useMemo(() => {
    if (!data || !selectedOrderId) return []
    const order = data.repair_timeline.find((o) => o.id === selectedOrderId)
    return order ? assembliesOfOrder(order) : []
  }, [data, selectedOrderId])

  const handleSelectAssembly = useCallback((asm: AssemblyName | null) => {
    setSelectedOrderId(null)
    setSelectedAssembly(asm)
  }, [])

  const handleSelectOrder = useCallback((ro: RepairOrder) => {
    setSelectedAssembly(null)
    setSelectedOrderId((prev) => (prev === ro.id ? null : ro.id))
  }, [])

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

      {!activeVehicleId && panoramaState.loading ? (
        <div className="glass grid min-h-[420px] place-items-center text-[13px] text-ink-300">
          正在加载全车队车辆清单…
        </div>
      ) : lifecycleState.error && !data ? (
        <div className="glass grid min-h-[420px] place-items-center gap-3 p-10 text-center">
          <p className="text-[15px] text-state-critical">{lifecycleState.error.message}</p>
          <button type="button" onClick={() => lifecycleState.reload()} className="btn btn-ghost">
            重试加载
          </button>
        </div>
      ) : !data || !assemblyHeat ? (
        <div className="glass grid min-h-[420px] place-items-center text-[13px] text-ink-300">
          正在读取单车 3D 与全生命周期数据…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-12 gap-5">
            <div className="col-span-12 flex flex-col xl:col-span-7">
              <VehicleStage3D
                vehicleId={data.vehicle.vehicle_id}
                vehicleType={data.vehicle.vehicle_type}
                model3dKey={data.vehicle.model_3d_key}
                isMotor={Boolean(data.vehicle.is_motor)}
                assemblyHeat={assemblyHeat}
                selectedAssembly={selectedAssembly}
                orderHighlightAssemblies={orderHighlightAssemblies}
                onSelectAssembly={handleSelectAssembly}
              />
            </div>

            <div className="col-span-12 xl:col-span-5">
              <LifecycleCards
                data={data}
                onUpdated={(msg) => {
                  toast('success', msg)
                  lifecycleState.reload()
                  panoramaState.reload()
                }}
                onError={(msg) => toast('error', msg)}
              />
            </div>
          </div>

          <HistoryPanels
            data={data}
            selectedAssembly={selectedAssembly}
            selectedOrderId={selectedOrderId}
            onSelectAssembly={handleSelectAssembly}
            onSelectOrder={handleSelectOrder}
          />
        </>
      )}

      <ToastStack items={toasts} />
    </div>
  )
}
