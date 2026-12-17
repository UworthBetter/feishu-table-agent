import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

interface Props {
  title?: ReactNode
  subtitle?: ReactNode
  extra?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  delay?: number
}

export const cardVariants = {
  hidden: { opacity: 0, y: 18, filter: 'blur(6px)' },
  show: (delay: number = 0) => ({
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.7, delay, ease: [0.16, 1, 0.3, 1] as const },
  }),
}

export function GlassCard({ title, subtitle, extra, children, className = '', bodyClassName = '', delay = 0 }: Props) {
  return (
    <motion.section
      variants={cardVariants}
      initial="hidden"
      animate="show"
      custom={delay}
      className={`glass glass-hover flex flex-col ${className}`}
    >
      {(title || extra) && (
        <header className="flex items-start justify-between gap-4 px-5 pt-4 pb-2">
          <div className="min-w-0">
            {title && <h3 className="section-title">{title}</h3>}
            {subtitle && <p className="mt-1 pl-[13px] text-xs text-ink-500">{subtitle}</p>}
          </div>
          {extra && <div className="flex shrink-0 items-center gap-2">{extra}</div>}
        </header>
      )}
      <div className={`min-h-0 grow ${bodyClassName}`}>{children}</div>
    </motion.section>
  )
}
