import type { StepKey } from './model'

/** 每个节点的线性图标（24 栅格，描边继承 currentColor） */
const PATHS: Record<StepKey, string> = {
  intake: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
  lock: 'M5 16l1.5-5h11L19 16M4 16h16v3H4zM7.5 19v1.5M16.5 19v1.5M8 11l1.5-3.5h5L16 11',
  catalog: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h3',
  cross: 'M7 7h11l-3-3M17 17H6l3 3M4 12h4M16 12h4',
  web: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18',
  final: 'M8 4c-2 0-2 2-2 4s-2 4-2 4 2 0 2 4 0 4 2 4M16 4c2 0 2 2 2 4s2 4 2 4-2 0-2 4 0 4-2 4',
  redline: 'M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  lifecycle: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.7M4 4v3.5h3.5',
  verdict: 'M9 3h6v18H9zM12 7.5v.01M12 12v.01M12 16.5v.01',
  persist: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
}

export function StepIcon({ k, size = 16 }: { k: StepKey; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[k]} />
    </svg>
  )
}
