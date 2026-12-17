import { useEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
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
  const date = now.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
  const time = now.toLocaleTimeString('zh-CN', { hour12: false })

  return (
    <header className="relative z-40 shrink-0 border-b border-white/[0.04] bg-space-900/55 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1920px] items-center gap-6 px-6 2xl:px-10">
        {/* Brand */}
        <div className="flex shrink-0 items-center gap-3">
          <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-glow-cyan/25 to-glow-azure/20 ring-1 ring-glow-cyan/30">
            <span className="absolute inset-0 animate-breathe rounded-xl shadow-[0_0_24px_rgba(94,234,212,0.35)]" />
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 17l5-10 4 6 3-4 6 8" />
            </svg>
          </div>
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-wide text-gradient">永联车队智能管理平台</div>
            <div className="text-[10px] uppercase tracking-[0.28em] text-ink-500">Fleet Intelligence · V2</div>
          </div>
        </div>

        {/* Nav */}
        <nav className="mx-auto flex min-w-0 items-center gap-1 overflow-x-auto rounded-2xl border border-white/[0.05] bg-space-850/60 p-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname.startsWith(item.path)
            const Icon = item.icon
            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={`relative flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] transition-colors duration-300 ${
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

        {/* Clock */}
        <div className="hidden shrink-0 items-center gap-3 text-right xl:flex">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-state-good opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-state-good" />
          </span>
          <div className="leading-tight">
            <div className="font-mono text-[15px] text-ink-100 tabular-nums">{time}</div>
            <div className="text-[10px] text-ink-500">{date}</div>
          </div>
        </div>
      </div>
    </header>
  )
}
