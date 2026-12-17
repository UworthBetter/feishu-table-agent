import { AnimatePresence, motion } from 'framer-motion'
import { IconAlert, IconCheck } from './Icons'

export interface ToastMsg {
  id: number
  tone: 'success' | 'error' | 'info'
  text: string
}

export function ToastStack({ items }: { items: ToastMsg[] }) {
  return (
    <div className="pointer-events-none fixed bottom-6 right-6 z-[60] flex flex-col items-end gap-2">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="glass-strong pointer-events-auto flex max-w-[420px] items-start gap-3 px-4 py-3 text-[13px]"
          >
            <span className={`mt-0.5 ${t.tone === 'error' ? 'text-state-critical' : t.tone === 'success' ? 'text-state-good' : 'text-glow-cyan'}`}>
              {t.tone === 'error' ? <IconAlert size={16} /> : <IconCheck size={16} />}
            </span>
            <span className="text-ink-100">{t.text}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
