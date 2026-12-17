import type { ReactNode } from 'react'

interface Props {
  index: number
  title: string
  en: string
  description?: ReactNode
  right?: ReactNode
}

export function PageHeader({ index, title, en, description, right }: Props) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-1.5 flex items-center gap-2 text-[11px] uppercase tracking-[0.3em] text-glow-cyan/80">
          <span className="font-mono">Page 0{index}</span>
          <span className="h-px w-8 bg-gradient-to-r from-glow-cyan/60 to-transparent" />
          <span>{en}</span>
        </div>
        <h1 className="text-[28px] font-semibold leading-tight tracking-wide text-gradient">{title}</h1>
        {description && <p className="mt-1.5 text-[13px] text-ink-500">{description}</p>}
      </div>
      {right}
    </div>
  )
}
