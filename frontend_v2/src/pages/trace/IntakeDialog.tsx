import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '../../api/client'
import type { IntakeResponse } from '../../api/types'
import { IconClose } from '../../components/ui/Icons'
import { REPAIR_SAMPLES } from './samples'

interface Props {
  open: boolean
  onClose: () => void
  onDone: (res: IntakeResponse, saved: boolean, rawText: string) => void
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex items-center gap-2.5 text-left">
      <span className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-glow-cyan/70' : 'bg-white/10'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      <span className="leading-tight">
        <span className="block text-[12.5px] text-ink-100">{label}</span>
        <span className="block text-[10.5px] text-ink-500">{hint}</span>
      </span>
    </button>
  )
}

/** 粘贴报修原文 → POST /api/v2/orders/intake 真实核价 */
export function IntakeDialog({ open, onClose, onDone }: Props) {
  const [text, setText] = useState('')
  const [web, setWeb] = useState(false)
  const [save, setSave] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const t0 = useRef(0)

  useEffect(() => {
    if (!busy) return
    t0.current = performance.now()
    const id = setInterval(() => setElapsed(performance.now() - t0.current), 100)
    return () => clearInterval(id)
  }, [busy])

  async function submit() {
    if (!text.trim()) return
    setBusy(true)
    setErr(null)
    setElapsed(0)
    try {
      const res = await api.intakeOrder({ raw_text: text, save, allow_web_search: web })
      onDone(res, save, text)
      setText('')
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-center bg-space-950/70 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => !busy && onClose()}>
          <motion.div
            className="glass-strong w-[680px] overflow-hidden"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="flex items-center justify-between border-b border-white/[0.06] px-6 py-4">
              <div>
                <h3 className="section-title">发起真实核价</h3>
                <p className="mt-1 pl-[13px] text-[11.5px] text-ink-500">GLM 工具调用 + Python 确定性校验 · 与飞书群进件同一条链路</p>
              </div>
              <button className="rounded-lg p-1.5 text-ink-500 hover:bg-white/5 hover:text-ink-100" onClick={onClose} disabled={busy}>
                <IconClose size={16} />
              </button>
            </header>
            <div className="space-y-4 px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-ink-500">真实样例</span>
                {REPAIR_SAMPLES.map((s) => (
                  <button key={s.label} onClick={() => setText(s.text)} title={s.source} className="chip h-7 border border-glow-azure/20 bg-glow-azure/[0.07] px-3 text-ink-300 transition-colors hover:border-glow-cyan/40 hover:text-glow-cyan">
                    {s.label}
                  </button>
                ))}
              </div>
              <textarea
                className="field h-40 w-full resize-none py-3 leading-relaxed"
                placeholder="粘贴微信/飞书群报修原文，例如：某项目 XX 号三轮车换后轮胎 120 元…"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={busy}
              />
              <div className="flex items-center gap-8">
                <Toggle on={web} onChange={setWeb} label="联网比价" hint="合同外配件允许智谱联网检索" />
                <Toggle on={save} onChange={setSave} label="落库" hint="关闭则仅预览不写 repair_orders" />
              </div>
              {err && (
                <div className="rounded-xl border border-state-critical/30 bg-state-critical/[0.07] px-4 py-3 text-[12.5px] text-state-critical">
                  核价失败：{err}
                </div>
              )}
            </div>
            <footer className="flex items-center justify-between border-t border-white/[0.06] px-6 py-4">
              <div className="font-mono text-[11px] text-ink-500">
                {busy ? (
                  <span className="flex items-center gap-2 text-glow-cyan">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-glow-cyan" />
                    智能体推理中 · {(elapsed / 1000).toFixed(1)}s
                  </span>
                ) : (
                  `${text.length} 字`
                )}
              </div>
              <div className="flex gap-2">
                <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
                  取消
                </button>
                <button className="btn btn-primary" onClick={submit} disabled={busy || !text.trim()}>
                  {busy ? '核价中…' : '开始核价'}
                </button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
