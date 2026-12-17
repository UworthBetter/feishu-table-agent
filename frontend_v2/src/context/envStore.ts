import { createContext, useContext } from 'react'
import type { DbMode, EnvStatusResponse } from '../api/types'

export interface EnvContextValue {
  env: EnvStatusResponse | null
  switching: boolean
  resetting: boolean
  envEpoch: number
  error: string | null
  refreshEnv: () => Promise<void>
  switchMode: (mode: DbMode) => Promise<void>
  resetDemo: () => Promise<void>
}

export const EnvContext = createContext<EnvContextValue>({
  env: null,
  switching: false,
  resetting: false,
  envEpoch: 0,
  error: null,
  refreshEnv: async () => {},
  switchMode: async () => {},
  resetDemo: async () => {},
})

export function useEnv(): EnvContextValue {
  return useContext(EnvContext)
}
