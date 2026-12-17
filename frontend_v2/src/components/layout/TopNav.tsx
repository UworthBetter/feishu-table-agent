import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useEnv } from '../../context/envStore'
import { NAV_ITEMS } from './nav'

function useClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

export function TopNav() {
  const { pathname } = useLocation()
  const now = useClock()
  const { env, switching, resetting, switchMode } = useEnv()
  const date = now.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
  const time = now.toLocaleTimeString('zh-CN', { hour12: false })
  const mode = env?.mode ?? 'prod'
  const locked = Boolean(env?.env_override)
  const switcherTitle = locked
    ? `当前由环境变量指定独立数据库（${env?.active_db ?? ''}），已锁定切换`
    : `正式库：${env?.prod.repair_orders ?? 0} 条报修 / 演示库：${env?.demo.repair_orders ?? 0} 条报修（飞书机器人同步跟随切换）`

  return (
    <header className="relative z-40 shrink-0 border-b border-white/[0.04] bg-space-900/55 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1920px] items-center gap-3 px-4 2xl:gap-6 2xl:px-10">
        {/* Brand */}
        <div className="flex shrink-0 items-center gap-2.5 2xl:gap-3">
          <div className="relative grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-glow-cyan/25 to-glow-azure/20 ring-1 ring-glow-cyan/30 2xl:h-9 2xl:w-9">
            <span className="absolute inset-0 animate-breathe rounded-xl shadow-[0_0_24px_rgba(94,234,212,0.35)]" />
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 17l5-10 4 6 3-4 6 8" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-[14px] font-semibold tracking-wide text-gradient 2xl:text-[15px]">永联车队智能管理平台</div>
            <div className="hidden text-[9.5px] uppercase tracking-[0.24em] text-ink-500 2xl:block 2xl:text-[10px]">Fleet Intelligence · V2</div>
          </div>
        </div>

        {/* Nav */}
        <nav className="mx-auto flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-2xl border border-white/[0.05] bg-space-850/60 p-1 2xl:gap-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname.startsWith(item.path)
            const Icon = item.icon
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] transition-colors duration-300 2xl:gap-2 2xl:px-3.5 2xl:py-2 2xl:text-[13px] ${
                  active ? 'text-ink-100' : 'text-ink-500 hover:text-ink-300'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nav-pill"
                    className="absolute inset-0 rounded-xl bg-gradient-to-b from-glow-azure/25 to-glow-azure/5 ring-1 ring-glow-cyan/25"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  >
                    <span className="absolute inset-x-4 -bottom-px h-px bg-gradient-to-r from-transparent via-glow-cyan to-transparent" />
                  </motion.span>
                )}
                <Icon size={15} className={`relative ${active ? 'text-glow-cyan' : ''}`} />
                <span className="relative font-medium">
                  <span className="mr-1 font-mono text-[10px] opacity-50">0{item.index}</span>
                  {item.label}
                </span>
              </NavLink>
            )
          })}
        </nav>

        {/* Dual-DB Mode Switcher & Clock */}
        <div className="flex shrink-0 items-center gap-4">
          <div
            title={switcherTitle}
            className="flex shrink-0 items-center rounded-xl border border-white/[0.08] bg-space-950/70 p-0.5 text-[11.5px]"
          >
            <button
              type="button"
              disabled={locked || switching || resetting || mode === 'prod'}
              onClick={() => void switchMode('prod')}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 transition-all ${
                mode === 'prod'
                  ? 'bg-state-good/15 font-medium text-ink-100 ring-1 ring-state-good/40'
                  : 'text-ink-500 hover:text-ink-200 disabled:cursor-default'
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: mode === 'prod' ? '#22c55e' : '#4a5d80', boxShadow: mode === 'prod' ? '0 0 6px #22c55e' : undefined }}
              />
              正式库
            </button>
            <button
              type="button"
              disabled={locked || switching || resetting || mode === 'demo'}
              onClick={() => void switchMode('demo')}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 transition-all ${
                mode === 'demo'
                  ? 'bg-state-warn/20 font-medium text-[#ffd76a] ring-1 ring-state-warn/45'
                  : 'text-ink-500 hover:text-ink-200 disabled:cursor-default'
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: mode === 'demo' ? '#f5b301' : '#4a5d80', boxShadow: mode === 'demo' ? '0 0 6px #f5b301' : undefined }}
              />
              演示库
            </button>
          </div>

          <div className="hidden shrink-0 items-center gap-3 text-right 2xl:flex">
            <span className="relative flex h-2 w-2">
              <span
                className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
                style={{ background: mode === 'demo' ? '#f5b301' : '#22c55e' }}
              />
              <span
                className="relative inline-flex h-2 w-2 rounded-full"
                style={{ background: mode === 'demo' ? '#f5b301' : '#22c55e' }}
              />
            </span>
            <div className="leading-tight">
              <div className="font-mono text-[15px] text-ink-100 tabular-nums">{time}</div>
              <div className="text-[10px] text-ink-500">{date}</div>
            </div>
          </div>
        </div>
      </div>
    </header>
  )
}
