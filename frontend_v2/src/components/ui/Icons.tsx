import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }
const base = (size = 16): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
})

export const IconDashboard = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>
)
export const IconFactory = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M3 21V10l6 4V10l6 4V6l6-3v18H3z" /><path d="M7 17h2M12 17h2M17 17h1" /></svg>
)
export const IconGlobe = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>
)
export const IconCube = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 2l9 5v10l-9 5-9-5V7l9-5z" /><path d="M3 7l9 5 9-5M12 12v10" /></svg>
)
export const IconBook = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5v-17z" /><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M9 7h7M9 11h5" /></svg>
)
export const IconSearch = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
)
export const IconDownload = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 3v12M7 10l5 5 5-5M4 20h16" /></svg>
)
export const IconUpload = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 21V9M7 14l5-5 5 5M4 4h16" /></svg>
)
export const IconRefresh = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
)
export const IconClose = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M6 6l12 12M18 6L6 18" /></svg>
)
export const IconChevron = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M9 6l6 6-6 6" /></svg>
)
export const IconSort = ({ size, dir, ...p }: P & { dir?: 'asc' | 'desc' | null }) => (
  <svg {...base(size ?? 12)} {...p}>
    <path d="M8 10l4-4 4 4" opacity={dir === 'asc' ? 1 : 0.3} />
    <path d="M8 14l4 4 4-4" opacity={dir === 'desc' ? 1 : 0.3} />
  </svg>
)
export const IconShield = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></svg>
)
export const IconClipboard = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3" /></svg>
)
export const IconRecycle = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M4 7h11l-3-3M20 17H9l3 3" /><path d="M4 7v4M20 17v-4" /></svg>
)
export const IconAlert = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M12 3l10 18H2L12 3z" /><path d="M12 10v4M12 17.5v.5" /></svg>
)
export const IconCheck = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M5 12l5 5 9-10" /></svg>
)
export const IconFilter = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}><path d="M3 5h18l-7 8v6l-4 2v-8L3 5z" /></svg>
)
