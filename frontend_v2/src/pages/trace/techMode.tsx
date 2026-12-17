import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

const KEY = 'fv2.trace.techMode'
const Ctx = createContext<{ tech: boolean; setTech: (v: boolean) => void }>({ tech: false, setTech: () => {} })

/** 「显示技术详情」开关：默认关闭，记忆在本机 */
export function TechModeProvider({ children }: { children: ReactNode }) {
  const [tech, setTech] = useState(() => localStorage.getItem(KEY) === '1')
  useEffect(() => localStorage.setItem(KEY, tech ? '1' : '0'), [tech])
  return <Ctx.Provider value={{ tech, setTech }}>{children}</Ctx.Provider>
}

export const useTechMode = () => useContext(Ctx)

export function TechToggle() {
  const { tech, setTech } = useTechMode()
  return (
    <button
      role="switch"
      aria-checked={tech}
      onClick={() => setTech(!tech)}
      className={`flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-[12px] transition-colors ${tech ? 'border-glow-cyan/40 bg-glow-cyan/[0.08] text-ink-100' : 'border-white/[0.08] bg-white/[0.02] text-ink-500 hover:text-ink-300'}`}
      title="打开后显示函数名、耗时、原始入参出参与 JSON"
    >
      显示技术详情
      <span className={`relative h-[18px] w-8 rounded-full transition-colors ${tech ? 'bg-glow-cyan/70' : 'bg-white/[0.12]'}`}>
        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-all ${tech ? 'left-[16px]' : 'left-[2px]'}`} />
      </span>
    </button>
  )
}
