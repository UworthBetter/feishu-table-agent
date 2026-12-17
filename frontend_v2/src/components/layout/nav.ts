import type { ComponentType, SVGProps } from 'react'
import { IconBook, IconCube, IconDashboard, IconFactory, IconGlobe } from '../ui/Icons'

export interface NavItem {
  index: number
  path: string
  label: string
  en: string
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>
}

export const NAV_ITEMS: NavItem[] = [
  { index: 0, path: '/dashboard', label: '经营统计总看板', en: 'Operations', icon: IconDashboard },
  { index: 1, path: '/trace', label: '智能体分析留痕', en: 'Agent Trace', icon: IconFactory },
  { index: 2, path: '/panorama', label: '全车队全景图', en: 'Fleet Panorama', icon: IconGlobe },
  { index: 3, path: '/vehicle', label: '单车 3D 全生命周期', en: 'Vehicle Lifecycle', icon: IconCube },
  { index: 4, path: '/catalog', label: '合同与供应商库', en: 'Contracts', icon: IconBook },
]

/** 跳转单车页并携带 vehicle_id */
export function vehiclePath(vehicleId: string): string {
  return `/vehicle?vehicle_id=${encodeURIComponent(vehicleId)}`
}
