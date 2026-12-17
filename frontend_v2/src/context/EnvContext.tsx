import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { DbMode, EnvStatusResponse } from '../api/types'
import { EnvContext } from './envStore'

export function EnvProvider({ children }: { children: ReactNode }) {
  const [env, setEnv] = useState<EnvStatusResponse | null>(null)
  const [switching, setSwitching] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [envEpoch, setEnvEpoch] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const location = useLocation()
  const navigate = useNavigate()

  const refreshEnv = useCallback(async () => {
    try {
      const res = await api.getEnv()
      setEnv(res)
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    const ctrl = new AbortController()
    api
      .getEnv(ctrl.signal)
      .then((res) => {
        setEnv(res)
        setError(null)
      })
      .catch((e) => {
        if ((e as Error)?.name !== 'AbortError') setError((e as Error).message)
      })
    return () => ctrl.abort()
  }, [])

  const clearStaleParams = useCallback(() => {
    if (!location.search) return
    const sp = new URLSearchParams(location.search)
    let changed = false
    for (const k of ['order_id', 'org_id', 'step']) {
      if (sp.has(k)) {
        sp.delete(k)
        changed = true
      }
    }
    if (changed) {
      const s = sp.toString()
      navigate(`${location.pathname}${s ? `?${s}` : ''}`, { replace: true })
    }
  }, [location.pathname, location.search, navigate])

  const switchMode = useCallback(
    async (mode: DbMode) => {
      if (switching || resetting) return
      setSwitching(true)
      setError(null)
      try {
        const res = await api.switchEnv(mode)
        setEnv(res)
        clearStaleParams()
        setEnvEpoch((n) => n + 1)
      } catch (e) {
        setError((e as Error).message)
      } finally {
        setSwitching(false)
      }
    },
    [switching, resetting, clearStaleParams],
  )

  const resetDemo = useCallback(async () => {
    if (switching || resetting) return
    setResetting(true)
    setError(null)
    try {
      const res = await api.resetDemoEnv()
      setEnv(res)
      clearStaleParams()
      setEnvEpoch((n) => n + 1)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setResetting(false)
    }
  }, [switching, resetting, clearStaleParams])

  return (
    <EnvContext.Provider value={{ env, switching, resetting, envEpoch, error, refreshEnv, switchMode, resetDemo }}>
      {children}
    </EnvContext.Provider>
  )
}
