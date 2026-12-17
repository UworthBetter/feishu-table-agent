import { createContext, useContext } from 'react'

export interface PanoramaCanvasActions {
  toggleDivision: (division: string) => void
  toggleDept: (deptKey: string) => void
  toggleOrg: (orgId: string) => void
  toggleVehicleOrders: (vehicleId: string) => void
  showMoreVehicles: (orgId: string) => void
  showAllVehicles: (orgId: string, total: number) => void
  resetOrgPage: (orgId: string) => void
}

const NOOP = () => {}

export const PanoramaActionsContext = createContext<PanoramaCanvasActions>({
  toggleDivision: NOOP,
  toggleDept: NOOP,
  toggleOrg: NOOP,
  toggleVehicleOrders: NOOP,
  showMoreVehicles: NOOP,
  showAllVehicles: NOOP,
  resetOrgPage: NOOP,
})

export function usePanoramaActions(): PanoramaCanvasActions {
  return useContext(PanoramaActionsContext)
}
