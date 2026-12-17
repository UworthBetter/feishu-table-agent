import { useMemo, useState } from 'react'
import { IconClose, IconSearch } from '../../components/ui/Icons'
import {
  DEFAULT_FILTER,
  HEALTH_COLOR,
  ORG_STATUS_LABEL,
  isFilterActive,
  searchCandidates,
  type HealthFilter,
  type IndexedPanorama,
  type MotorFilter,
  type PanoramaFilter,
  type SearchCandidate,
  type Selection,
} from './model'

interface Props {
  index: IndexedPanorama
  filter: PanoramaFilter
  onChangeFilter: (next: PanoramaFilter) => void
  matchedCount: { vehicles: number; orgs: number }
  selection: Selection | null
  onPickCandidate: (cand: SearchCandidate) => void
  onPickOrg: (orgId: string) => void
  onPickDept: (deptKey: string) => void
  onCollapse?: () => void
  autoFocusSearch?: boolean
  className?: string
}

const HEALTH_PILLS: { key: HealthFilter; label: string; dot?: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'red', label: '红灯', dot: HEALTH_COLOR.red },
  { key: 'yellow', label: '黄灯', dot: HEALTH_COLOR.yellow },
  { key: 'green', label: '绿灯', dot: HEALTH_COLOR.green },
  { key: 'scrapped', label: '报废' },
  { key: 'has_orders', label: '有维修' },
]

export function FilterSidebar({
  index,
  filter,
  onChangeFilter,
  matchedCount,
  selection,
  onPickCandidate,
  onPickOrg,
  onPickDept,
  onCollapse,
  autoFocusSearch,
  className = '',
}: Props) {
  const [focused, setFocused] = useState(false)
  const candGroup = useMemo(() => searchCandidates(index, filter.q), [index, filter.q])
  const showDropdown = focused && filter.q.trim().length > 0 && candGroup.candidates.length > 0
  const filtering = isFilterActive(filter)

  const selectedOrgId = selection?.kind === 'org' ? selection.orgId : null
  const selectedDeptKey = selection?.kind === 'dept' ? selection.deptKey : null

  return (
    <aside className={`glass-strong flex min-h-0 flex-col overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
        <h3 className="section-title">检索与目录</h3>
        <div className="flex items-center gap-2">
          {filtering && (
            <button
              type="button"
              onClick={() => onChangeFilter(DEFAULT_FILTER)}
              className="text-[11px] text-glow-cyan hover:underline"
            >
              重置
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="收起目录，把空间留给节点图"
              className="grid h-7 w-7 place-items-center rounded-lg text-ink-500 transition-colors hover:bg-white/[0.06] hover:text-ink-100"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M15 6l-6 6 6 6" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* 关键词检索 + 裸号重号候选消歧 */}
      <div className="relative px-3 pb-2.5">
        <div className="relative">
          <IconSearch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input
            type="text"
            value={filter.q}
            autoFocus={autoFocusSearch}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 180)}
            onChange={(e) => onChangeFilter({ ...filter, q: e.target.value })}
            placeholder="搜车牌 / 贴码 / 裸号 / 项目 / 别名"
            className="field w-full pl-8 pr-8 text-[12.5px]"
          />
          {filter.q && (
            <button
              type="button"
              onClick={() => onChangeFilter({ ...filter, q: '' })}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-500 hover:text-ink-100"
              title="清空"
            >
              <IconClose size={13} />
            </button>
          )}
        </div>

        {showDropdown && (
          <div className="glass-strong absolute left-3 right-3 top-[42px] z-30 max-h-72 overflow-y-auto p-1.5 shadow-2xl">
            {candGroup.isBareNumberCollision && (
              <div className="mb-1.5 rounded-lg border border-state-warn/35 bg-state-warn/10 px-2.5 py-1.5 text-[11px] leading-snug text-state-warn">
                「{candGroup.bareNumber} 号」存在多辆不同颜色贴码车辆，请核对项目与车型后点选：
              </div>
            )}
            {candGroup.candidates.map((c) => (
              <button
                key={`${c.kind}:${c.id}`}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onPickCandidate(c)
                  setFocused(false)
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-glow-azure/15"
              >
                {c.kind === 'vehicle' && c.healthLight ? (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: HEALTH_COLOR[c.healthLight] }}
                  />
                ) : (
                  <span className="rounded bg-glow-azure/20 px-1 py-0.5 text-[9.5px] text-glow-cyan">项目</span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-[12px] font-semibold text-ink-100">{c.title}</div>
                  <div className="truncate text-[10.5px] text-ink-500">{c.subtitle}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 健康状态过滤 */}
      <div className="grid grid-cols-3 gap-1 px-3 pb-2.5">
        {HEALTH_PILLS.map((p) => {
          const active = filter.health === p.key
          return (
            <button
              key={p.key}
              type="button"
              onClick={() => onChangeFilter({ ...filter, health: p.key })}
              className={`flex h-7 items-center justify-center gap-1 rounded-lg text-[11px] transition-colors ${
                active ? 'bg-glow-azure/20 text-ink-100 ring-1 ring-glow-cyan/30' : 'bg-white/[0.02] text-ink-500 hover:text-ink-300'
              }`}
            >
              {p.dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.dot }} />}
              {p.label}
            </button>
          )
        })}
      </div>

      {/* 板块 / 性质 / 车型筛选 */}
      <div className="space-y-1.5 border-b border-white/[0.05] px-3 pb-3">
        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={filter.deptKey}
            onChange={(e) => onChangeFilter({ ...filter, deptKey: e.target.value, orgId: '' })}
            className="field h-8 px-2 text-[11.5px]"
          >
            <option value="">全部板块</option>
            {index.allDepts.map((d) => (
              <option key={d.deptKey} value={d.deptKey}>
                {d.dept} ({d.vehicle_count})
              </option>
            ))}
          </select>
          <select
            value={filter.motorType}
            onChange={(e) => onChangeFilter({ ...filter, motorType: e.target.value as MotorFilter })}
            className="field h-8 px-2 text-[11.5px]"
          >
            <option value="all">全部车辆性质</option>
            <option value="motor">仅机动车</option>
            <option value="nonmotor">仅非机动车</option>
          </select>
        </div>
        <select
          value={filter.category}
          onChange={(e) => onChangeFilter({ ...filter, category: e.target.value })}
          className="field h-8 w-full px-2 text-[11.5px]"
        >
          <option value="">全部合同车型大类</option>
          {index.allCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        {filtering && (
          <div className="flex items-center justify-between pt-0.5 text-[11px] text-ink-500">
            <span>
              命中 <strong className="font-mono text-glow-cyan">{matchedCount.vehicles}</strong> 辆车 ·{' '}
              <strong className="font-mono text-ink-100">{matchedCount.orgs}</strong> 个项目
            </span>
          </div>
        )}
      </div>

      {/* 组织快捷树 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {index.divisions.map((div) => (
          <div key={div.division} className="mb-2.5">
            <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-medium tracking-wider text-ink-500">
              <span className="truncate">{div.division}</span>
              <span className="font-mono">{div.vehicle_count}</span>
            </div>
            <div className="space-y-1">
              {div.departments.map((dept) => {
                const dk = `${div.division}::${dept.dept}`
                const deptActive = selectedDeptKey === dk
                return (
                  <div key={dk} className="rounded-xl bg-white/[0.015] p-1">
                    <button
                      type="button"
                      onClick={() => onPickDept(dk)}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12px] font-medium transition-colors ${
                        deptActive ? 'bg-glow-azure/20 text-glow-cyan' : 'text-ink-300 hover:bg-white/[0.04] hover:text-ink-100'
                      }`}
                    >
                      <span className="truncate">{dept.dept}</span>
                      <span className="font-mono text-[11px] text-ink-500">{dept.vehicle_count}</span>
                    </button>
                    <div className="mt-0.5 space-y-0.5 pl-2">
                      {dept.projects.map((p) => {
                        const active = selectedOrgId === p.org_id
                        const red = p.health_counts.red ?? 0
                        const yellow = p.health_counts.yellow ?? 0
                        return (
                          <button
                            key={p.org_id}
                            type="button"
                            onClick={() => onPickOrg(p.org_id)}
                            className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11.5px] transition-colors ${
                              active
                                ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/25'
                                : 'text-ink-500 hover:bg-white/[0.04] hover:text-ink-300'
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{
                                background:
                                  p.status !== 'active'
                                    ? '#4a5d80'
                                    : red > 0
                                      ? HEALTH_COLOR.red
                                      : yellow > 0
                                        ? HEALTH_COLOR.yellow
                                        : HEALTH_COLOR.green,
                              }}
                            />
                            <span className="min-w-0 flex-1 truncate">{p.project_name}</span>
                            {p.status !== 'active' && (
                              <span className="shrink-0 text-[9.5px] text-ink-700">
                                {ORG_STATUS_LABEL[p.status] ?? p.status}
                              </span>
                            )}
                            <span className="shrink-0 font-mono text-[10.5px] text-ink-500">{p.vehicle_count}</span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </aside>
  )
}
