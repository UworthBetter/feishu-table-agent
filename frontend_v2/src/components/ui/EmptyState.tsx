import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

interface Props {
  title: string
  description?: ReactNode
  icon?: ReactNode
  compact?: boolean
}

/** 优雅空态：真实数据为空时展示，绝不以假数填充 */
export function EmptyState({ title, description, icon, compact }: Props) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      className={`flex h-full w-full flex-col items-center justify-center text-center ${compact ? 'gap-2 py-6' : 'gap-3 py-10'}`}
    >
      <div className="relative grid place-items-center">
        <span className="absolute h-16 w-16 animate-breathe rounded-full bg-glow-azure/10 blur-xl" />
        <span className="absolute h-14 w-14 rounded-full border border-dashed border-glow-cyan/25 [animation:spin_18s_linear_infinite]" />
        <div className="relative grid h-11 w-11 place-items-center rounded-full border border-glow-cyan/20 bg-space-800/70 text-glow-cyan">
          {icon ?? (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3 3v18h18" strokeLinecap="round" />
              <path d="M7 15l3-3 3 2 5-6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 3" />
            </svg>
          )}
        </div>
      </div>
      <div className={compact ? 'mt-1' : 'mt-2'}>
        <p className="text-sm font-medium text-ink-300">{title}</p>
        {description && <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-ink-500">{description}</p>}
      </div>
    </motion.div>
  )
}
