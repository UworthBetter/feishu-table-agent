import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { api } from '../../api/client'
import type { RepairOrder, VehicleLifecycleResponse } from '../../api/types'
import { IconClose, IconCube, IconFactory, IconGlobe } from '../../components/ui/Icons'
import { fmtDate, fmtFen } from '../../lib/format'
import {
  HEALTH_COLOR,
  LIGHT_LABEL,
  ORG_STATUS_LABEL,
  type IndexedPanorama,
  type QuickActionContext,
  type Selection,
} from './model'

interface Props {
  index: IndexedPanorama
  selection: Selection
  urlSnapshotRef: { orgId: string; vehicleId: string } | null
  onClose: () => void
  onFocusOrg: (orgId: string) => void
  onFocusVehicle: (vehicleId: string, snapshotOrgId?: string | null) => void
  onFocusOrder: (orderId: string) => void
  onQuickSearchPlate: (plate: string) => void
  onTriggerAction: (ctx: QuickActionContext) => void
}

function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="border-t border-white/[0.05] px-5 py-4 first:border-t-0">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-medium tracking-[0.16em] text-ink-500">{title}</h4>
        {right}
      </div>
      {children}
    </section>
  )
}

function KV({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[12.5px]">
      <span className="shrink-0 text-ink-500">{k}</span>
      <span className={`min-w-0 break-all text-right text-ink-100 ${mono ? 'font-mono text-[12px]' : ''}`}>{v ?? '—'}</span>
    </div>
  )
}

const EVENT_LABEL: Record<string, string> = {
  transfer_vehicle: '车辆调拨',
  buy_vehicle: '购置入库',
  scrap_vehicle: '车辆报废',
  update_vehicle: '档案更新',
  merge_org: '项目合并',
  dissolve_org: '项目解散',
  rename_org: '项目更名',
  create_org: '新增项目',
  excel_import: '台账批量导入',
}

function OrderSnapshotCard({
  order,
  currentOrgName,
  currentOrgId,
  onFocusOrg,
  onFocusOrder,
}: {
  order: RepairOrder
  currentOrgName: string
  currentOrgId: string
  onFocusOrg: (orgId: string) => void
  onFocusOrder: (orderId: string) => void
}) {
  const c = HEALTH_COLOR[order.traffic_light] ?? '#338ced'
  const amount = order.computed_total_fen ?? order.declared_total_fen ?? order.catalog_total_fen
  const snapId = order.org_id_snapshot
  const mismatch = Boolean(snapId && snapId !== currentOrgId)
  return (
    <div className="rounded-xl border border-white/[0.06] bg-space-950/50 p-3">
      <div className="flex items-center gap-2">
        <span className="h-2 w-2 rounded-full" style={{ background: c }} />
        <span className="font-mono text-[12px] font-semibold text-ink-100">{fmtDate(order.created_at)}</span>
        {mismatch && (
          <span className="rounded bg-state-serious/15 px-1.5 py-0.5 text-[10px] text-state-serious">跨项目调拨前记录</span>
        )}
        <span className="ml-auto font-mono text-[12px] text-glow-cyan">
          {amount === null ? '未报价' : fmtFen(amount)}
        </span>
      </div>
      <div className="mt-1 text-[12.5px] text-ink-100">{order.symptom || '常规维修报修'}</div>

      <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border border-white/[0.04] bg-space-900/60 p-2 text-[11px]">
        <div>
          <div className="text-ink-500">报修当时归属快照</div>
          {snapId ? (
            <button
              type="button"
              onClick={() => onFocusOrg(snapId)}
              className="mt-0.5 text-left font-medium text-glow-cyan hover:underline"
            >
              {order.org_name_snapshot || '原归属项目'}
            </button>
          ) : (
            <div className="mt-0.5 text-ink-300">{order.org_name_snapshot || '未记录'}</div>
          )}
        </div>
        <div>
          <div className="text-ink-500">车辆当前归属</div>
          <div className="mt-0.5 font-medium text-ink-100">{currentOrgName}</div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
        <button type="button" onClick={() => onFocusOrder(order.id)} className="text-ink-300 hover:text-glow-cyan">
          在画布选中本单
        </button>
        <Link to={`/trace?order_id=${encodeURIComponent(order.id)}`} className="font-medium text-glow-cyan hover:underline">
          查看智能体核价留痕 →
        </Link>
      </div>
    </div>
  )
}

export function InspectorDrawer({
  index,
  selection,
  urlSnapshotRef,
  onClose,
  onFocusOrg,
  onFocusVehicle,
  onFocusOrder,
  onQuickSearchPlate,
  onTriggerAction,
}: Props) {
  const vehicleIdForLifecycle =
    selection.kind === 'vehicle'
      ? selection.vehicleId
      : selection.kind === 'order'
        ? index.orderById.get(selection.orderId)?.vehicle_id ?? null
        : null

  const [lifecycle, setLifecycle] = useState<VehicleLifecycleResponse | null>(null)
  const [lifeLoading, setLifeLoading] = useState(false)

  useEffect(() => {
    if (!vehicleIdForLifecycle) {
      setLifecycle(null)
      return
    }
    const ctrl = new AbortController()
    setLifeLoading(true)
    api
      .getVehicleLifecycle(vehicleIdForLifecycle, ctrl.signal)
      .then((d) => {
        if (!ctrl.signal.aborted) setLifecycle(d)
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setLifecycle(null)
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLifeLoading(false)
      })
    return () => ctrl.abort()
  }, [vehicleIdForLifecycle])

  let headerTitle = '节点详情'
  let headerSub = ''
  let headerColor = '#5eead4'
  let body: ReactNode = null

  if (selection.kind === 'root') {
    headerTitle = '永联全车队总览'
    headerSub = `${index.summary.total_orgs} 个组织节点 · ${index.summary.total_vehicles} 辆车`
    body = (
      <>
        <Section title="车队规模与健康分布">
          <KV k="组织节点总数" v={`${index.summary.total_orgs} 个`} />
          <KV k="车辆总规模" v={`${index.summary.total_vehicles} 辆`} />
          <KV k="正常车辆（绿灯）" v={`${index.summary.health_counts.green ?? 0} 辆`} />
          <KV k="需关注车辆（黄灯）" v={`${index.summary.health_counts.yellow ?? 0} 辆`} />
          <KV k="异常/报废车辆（红灯）" v={`${index.summary.health_counts.red ?? 0} 辆`} />
        </Section>
        <Section title="快速管理操作">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onTriggerAction({ action: 'create_org' })}
              className="btn btn-primary h-8 px-3 text-[12px]"
            >
              新增项目组织
            </button>
            <button
              type="button"
              onClick={() => onTriggerAction({ action: 'buy_vehicle' })}
              className="btn btn-ghost h-8 px-3 text-[12px]"
            >
              新购车辆入库
            </button>
          </div>
        </Section>
      </>
    )
  } else if (selection.kind === 'division') {
    const div = index.divisions.find((d) => d.division === selection.division)
    headerTitle = selection.division
    headerSub = div ? `${div.departments.length} 个业务板块 · ${div.vehicle_count} 辆车` : '事业部'
    body = div ? (
      <>
        <Section title="事业部概况">
          <KV k="下辖板块数" v={`${div.departments.length} 个`} />
          <KV k="管辖车辆" v={`${div.vehicle_count} 辆`} />
          <KV k="绿 / 黄 / 红" v={`${div.health_counts.green ?? 0} / ${div.health_counts.yellow ?? 0} / ${div.health_counts.red ?? 0}`} />
        </Section>
        <Section title="下辖业务板块">
          <div className="space-y-1.5">
            {div.departments.map((dept) => (
              <div key={dept.dept} className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-space-950/40 px-3 py-2 text-[12.5px]">
                <span className="font-medium text-ink-100">{dept.dept}</span>
                <span className="font-mono text-[11.5px] text-ink-300">
                  {dept.projects.length} 项目 · {dept.vehicle_count} 车
                </span>
              </div>
            ))}
          </div>
        </Section>
      </>
    ) : null
  } else if (selection.kind === 'dept') {
    const dept = index.deptByKey.get(selection.deptKey)
    headerTitle = dept?.dept ?? selection.deptKey
    headerSub = dept ? `${dept.division} · ${dept.projects.length} 个项目` : '业务板块'
    body = dept ? (
      <>
        <Section title="板块汇总">
          <KV k="所属事业部" v={dept.division} />
          <KV k="下辖项目数" v={`${dept.projects.length} 个`} />
          <KV k="管辖车辆" v={`${dept.vehicle_count} 辆`} />
          <KV k="绿 / 黄 / 红" v={`${dept.health_counts.green ?? 0} / ${dept.health_counts.yellow ?? 0} / ${dept.health_counts.red ?? 0}`} />
        </Section>
        <Section
          title="下辖项目部"
          right={
            <button
              type="button"
              onClick={() => onTriggerAction({ action: 'create_org' })}
              className="text-[11px] text-glow-cyan hover:underline"
            >
              + 新增项目
            </button>
          }
        >
          <div className="space-y-1.5">
            {dept.projects.map((p) => (
              <button
                key={p.org_id}
                type="button"
                onClick={() => onFocusOrg(p.org_id)}
                className="flex w-full items-center justify-between rounded-xl border border-white/[0.05] bg-space-950/40 px-3 py-2 text-left text-[12.5px] hover:border-glow-cyan/35"
              >
                <span className="truncate font-medium text-ink-100">{p.project_name}</span>
                <span className="font-mono text-[11px] text-ink-300">{p.vehicle_count} 辆</span>
              </button>
            ))}
          </div>
        </Section>
      </>
    ) : null
  } else if (selection.kind === 'org') {
    const org = index.orgById.get(selection.orgId)
    const orgOrders = org ? index.ordersByOrgSnapshot.get(org.org_id) ?? [] : []
    const mergedTarget = org?.merged_into_id ? index.orgById.get(org.merged_into_id) : null
    headerTitle = org?.project_name ?? '项目部'
    headerSub = org ? `${org.division} · ${org.dept}` : ''
    headerColor = (org?.health_counts.red ?? 0) > 0 ? HEALTH_COLOR.red : (org?.health_counts.yellow ?? 0) > 0 ? HEALTH_COLOR.yellow : '#22c55e'
    body = org ? (
      <>
        <Section title="组织档案">
          <KV k="所属路径" v={`${org.division} / ${org.dept}`} />
          <KV k="组织状态" v={ORG_STATUS_LABEL[org.status] ?? org.status} />
          {mergedTarget && (
            <KV
              k="合并承接方"
              v={
                <button type="button" onClick={() => onFocusOrg(mergedTarget.org_id)} className="text-glow-cyan hover:underline">
                  {mergedTarget.project_name}
                </button>
              }
            />
          )}
          <KV k="曾用名 / 别名" v={org.aliases.length ? org.aliases.join('、') : '无'} />
          <KV k="在册车辆" v={`${org.vehicle_count} 辆（红 ${org.health_counts.red ?? 0} · 黄 ${org.health_counts.yellow ?? 0} · 绿 ${org.health_counts.green ?? 0}）`} />
        </Section>

        {org.status === 'active' && (
          <Section title="组织与车辆调整（先预演再落库）">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'rename_org', orgId: org.org_id })}
                className="btn btn-ghost h-8 text-[11.5px]"
              >
                改名 / 调板块
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'merge_org', orgId: org.org_id })}
                className="btn btn-ghost h-8 text-[11.5px]"
              >
                合并到其他项目
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'dissolve_org', orgId: org.org_id })}
                className="btn btn-ghost h-8 text-[11.5px]"
              >
                解散并转出车辆
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'create_org', orgId: org.org_id, splitMode: true })}
                className="btn btn-ghost h-8 text-[11.5px]"
              >
                拆分出新项目
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'buy_vehicle', orgId: org.org_id })}
                className="btn btn-primary col-span-2 h-8 text-[11.5px]"
              >
                为本项目新购入库车辆
              </button>
            </div>
          </Section>
        )}

        <Section title={`名下车辆列表（${org.vehicles.length}）`}>
          {org.vehicles.length === 0 ? (
            <p className="text-[12px] text-ink-500">本项目当前名下暂无车辆</p>
          ) : (
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
              {org.vehicles.map((v) => (
                <button
                  key={v.vehicle_id}
                  type="button"
                  onClick={() => onFocusVehicle(v.vehicle_id)}
                  className="flex w-full items-center gap-2 rounded-xl border border-white/[0.05] bg-space-950/45 px-3 py-2 text-left transition-colors hover:border-glow-cyan/35"
                >
                  <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: HEALTH_COLOR[v.health_light] }} />
                  <span className="font-mono text-[12.5px] font-semibold text-ink-100">{v.vehicle_id}</span>
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-500">{v.vehicle_type}</span>
                  {v.order_count > 0 && <span className="font-mono text-[10.5px] text-glow-cyan">{v.order_count}单</span>}
                </button>
              ))}
            </div>
          )}
        </Section>

        <Section title={`归属本项目快照的维修记录（${orgOrders.length}）`}>
          {orgOrders.length === 0 ? (
            <p className="text-[12px] text-ink-500">暂无归属本项目的维修记录</p>
          ) : (
            <div className="space-y-2">
              {orgOrders.slice(0, 10).map((ro) => (
                <div key={ro.id} className="rounded-xl border border-white/[0.05] bg-space-950/45 p-2.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => ro.vehicle_id && onFocusVehicle(ro.vehicle_id, ro.org_id_snapshot)}
                      className="font-mono font-semibold text-glow-cyan hover:underline"
                    >
                      {ro.vehicle_id || '未锁车'}
                    </button>
                    <span className="font-mono text-[11px] text-ink-500">{fmtDate(ro.created_at)}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11.5px] text-ink-300">
                    <span className="truncate">{ro.symptom || '常规维修'}</span>
                    <Link to={`/trace?order_id=${encodeURIComponent(ro.id)}`} className="shrink-0 text-glow-cyan hover:underline">
                      留痕 →
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      </>
    ) : null
  } else if (selection.kind === 'vehicle') {
    const v = index.vehicleById.get(selection.vehicleId)
    const vOrders = v ? index.ordersByVehicle.get(v.vehicle_id) ?? [] : []
    const snapFromUrl =
      urlSnapshotRef && urlSnapshotRef.vehicleId === selection.vehicleId && urlSnapshotRef.orgId !== v?.orgId
        ? index.orgById.get(urlSnapshotRef.orgId)
        : null
    const snapFromOrders = vOrders.find((o) => o.org_id_snapshot && o.org_id_snapshot !== v?.orgId)
    const ratioPct = v?.depreciation_ratio != null ? Math.min(100, Math.round(v.depreciation_ratio * 100)) : null

    headerTitle = v?.vehicle_id ?? selection.vehicleId
    headerSub = v ? `${v.vehicle_type || '未标注车型'} · ${LIGHT_LABEL[v.health_light]}` : '车辆档案'
    headerColor = v ? HEALTH_COLOR[v.health_light] : '#5eead4'

    body = v ? (
      <>
        {/* 归属对照卡片 */}
        <Section title="组织归属与历史快照对照">
          <div className="rounded-xl border border-glow-cyan/20 bg-glow-cyan/[0.04] p-3">
            <div className="text-[11px] text-ink-500">当前所属组织</div>
            <button
              type="button"
              onClick={() => onFocusOrg(v.orgId)}
              className="mt-0.5 text-left text-[13.5px] font-semibold text-ink-100 hover:text-glow-cyan"
            >
              {v.division} / {v.dept} / {v.projectName}
            </button>
          </div>

          {(snapFromUrl || snapFromOrders) && (
            <div className="mt-2.5 rounded-xl border border-state-serious/35 bg-state-serious/10 p-3">
              <div className="flex items-center justify-between text-[11px] text-state-serious">
                <span>发现报修当时归属快照与当前不同</span>
                <span>历史不串账</span>
              </div>
              <div className="mt-1.5 text-[12.5px] font-medium text-ink-100">
                报修当时归属：
                {snapFromUrl ? (
                  <button
                    type="button"
                    onClick={() => onFocusOrg(snapFromUrl.org_id)}
                    className="ml-1 text-glow-cyan hover:underline"
                  >
                    {snapFromUrl.dept}/{snapFromUrl.project_name}
                  </button>
                ) : (
                  <span className="ml-1 text-glow-cyan">{snapFromOrders?.org_name_snapshot}</span>
                )}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-300">
                该车后续调拨不影响历史维修费用归属，历史单据仍固定统计在原报修项目名下。
              </p>
            </div>
          )}
        </Section>

        <Section title="单车核心档案">
          <KV k="贴码 / 编号" v={v.sticker_code || v.vehicle_id} mono />
          <KV k="车牌号" v={v.plate || '无牌（非机动车）'} mono />
          <KV k="车辆类型" v={v.vehicle_type} />
          <KV k="合同大类" v={v.contract_category || '未归类'} />
          <KV k="定点维修方" v={v.assigned_supplier || '未指派'} />
          <KV k="车辆状态" v={v.status === 'scrapped' ? '已报废停用' : '在用'} />
          <KV k="折旧状态" v={v.depreciation_status} />
          {ratioPct !== null && (
            <div className="pt-1.5">
              <div className="mb-1 flex justify-between text-[11px] text-ink-500">
                <span>折旧进度</span>
                <span className="font-mono text-ink-300">{ratioPct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${ratioPct}%`,
                    background: ratioPct >= 100 ? HEALTH_COLOR.yellow : '#5eead4',
                  }}
                />
              </div>
            </div>
          )}
          <KV k="计划报废日期" v={fmtDate(v.planned_scrap_date)} mono />
        </Section>

        {v.health_reasons.length > 0 && (
          <Section title="健康异常与提醒原因">
            <ul className="space-y-1.5">
              {v.health_reasons.map((r, i) => (
                <li
                  key={i}
                  className="rounded-lg border px-3 py-2 text-[12px]"
                  style={{
                    borderColor: `${headerColor}44`,
                    background: `${headerColor}12`,
                    color: '#e8f1ff',
                  }}
                >
                  {r}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {v.status === 'active' && (
          <Section title="车辆资产变动">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'transfer_vehicle', vehicleId: v.vehicle_id, orgId: v.orgId })}
                className="btn btn-primary h-8 flex-1 text-[12px]"
              >
                调拨到其他项目
              </button>
              <button
                type="button"
                onClick={() => onTriggerAction({ action: 'scrap_vehicle', vehicleId: v.vehicle_id, orgId: v.orgId })}
                className="btn btn-ghost h-8 flex-1 text-[12px] text-state-critical"
              >
                登记报废
              </button>
            </div>
          </Section>
        )}

        <Section title="组织调拨与资产变更轨迹">
          {lifeLoading ? (
            <p className="text-[12px] text-ink-500">读取变动轨迹中…</p>
          ) : !lifecycle?.asset_events?.length ? (
            <p className="text-[12px] text-ink-500">暂无组织调拨或资产变更记录</p>
          ) : (
            <div className="space-y-2">
              {lifecycle.asset_events.map((ev, i) => {
                const et = String(ev.event_type ?? '')
                const fromName = String(ev.from_org_name ?? '')
                const toName = String(ev.to_org_name ?? '')
                return (
                  <div key={i} className="rounded-lg border border-white/[0.05] bg-space-950/45 px-3 py-2 text-[11.5px]">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-glow-cyan">{EVENT_LABEL[et] ?? et}</span>
                      <span className="font-mono text-ink-500">{fmtDate(String(ev.created_at ?? ''))}</span>
                    </div>
                    {(fromName || toName) && (
                      <div className="mt-1 text-ink-300">
                        {fromName || '初始'} → {toName || '归档'}
                      </div>
                    )}
                    {ev.note ? <div className="mt-0.5 text-ink-500">{String(ev.note)}</div> : null}
                  </div>
                )
              })}
            </div>
          )}
        </Section>

        <Section title={`历史维修记录（${vOrders.length}）`}>
          {vOrders.length === 0 ? (
            <p className="text-[12px] text-ink-500">该车暂无维修核价记录</p>
          ) : (
            <div className="space-y-2">
              {vOrders.map((ro) => (
                <OrderSnapshotCard
                  key={ro.id}
                  order={ro}
                  currentOrgName={`${v.dept}/${v.projectName}`}
                  currentOrgId={v.orgId}
                  onFocusOrg={onFocusOrg}
                  onFocusOrder={onFocusOrder}
                />
              ))}
            </div>
          )}
        </Section>

        <Section title="跨页联动">
          <div className="flex gap-2">
            <Link
              to={`/vehicle?vehicle_id=${encodeURIComponent(v.vehicle_id)}`}
              className="btn btn-primary h-9 flex-1 text-[12px]"
            >
              <IconCube size={14} />
              单车 3D 生命周期 →
            </Link>
            {vOrders[0] && (
              <Link
                to={`/trace?order_id=${encodeURIComponent(vOrders[0].id)}`}
                className="btn btn-ghost h-9 flex-1 text-[12px]"
              >
                <IconFactory size={14} />
                最新维修留痕 →
              </Link>
            )}
          </div>
        </Section>
      </>
    ) : null
  } else if (selection.kind === 'order') {
    const ro = index.orderById.get(selection.orderId)
    const v = ro?.vehicle_id ? index.vehicleById.get(ro.vehicle_id) : undefined
    const amount = ro ? ro.computed_total_fen ?? ro.declared_total_fen ?? ro.catalog_total_fen : null
    headerTitle = ro ? `维修单 ${ro.id}` : '维修单详情'
    headerSub = ro ? `${fmtDate(ro.created_at)} · ${LIGHT_LABEL[ro.traffic_light]}` : ''
    headerColor = ro ? HEALTH_COLOR[ro.traffic_light] : '#5eead4'

    body = ro ? (
      <>
        <Section title="归属对照（报修当时 vs 当前）">
          <div className="grid grid-cols-1 gap-2">
            <div className="rounded-xl border border-state-serious/30 bg-state-serious/10 p-3">
              <div className="text-[10.5px] text-state-serious">报修当时归属快照（费用统计口径）</div>
              {ro.org_id_snapshot ? (
                <button
                  type="button"
                  onClick={() => onFocusOrg(ro.org_id_snapshot!)}
                  className="mt-0.5 text-left text-[13px] font-semibold text-ink-100 hover:text-glow-cyan"
                >
                  {ro.org_name_snapshot || '原归属项目'}
                </button>
              ) : (
                <div className="mt-0.5 text-[13px] text-ink-300">{ro.org_name_snapshot || '未记录'}</div>
              )}
            </div>
            <div className="rounded-xl border border-glow-cyan/20 bg-glow-cyan/[0.04] p-3">
              <div className="text-[10.5px] text-ink-500">车辆当前所属组织</div>
              {v ? (
                <button
                  type="button"
                  onClick={() => onFocusOrg(v.orgId)}
                  className="mt-0.5 text-left text-[13px] font-semibold text-ink-100 hover:text-glow-cyan"
                >
                  {v.dept} / {v.projectName}
                </button>
              ) : (
                <div className="mt-0.5 text-[13px] text-ink-300">未匹配车辆</div>
              )}
            </div>
          </div>
        </Section>

        <Section title="维修单摘要">
          <KV k="报修车辆" v={ro.vehicle_id || '未锁定'} mono />
          <KV k="报修项目描述" v={ro.reported_project || '—'} />
          <KV k="承修门店" v={ro.reported_shop || '—'} />
          <KV k="故障简述" v={ro.symptom || '—'} />
          <KV k="核定金额" v={amount === null ? '未报价' : fmtFen(amount)} mono />
          <KV k="合同基准金额" v={fmtFen(ro.catalog_total_fen)} mono />
        </Section>

        <Section title="报修原文">
          <p className="whitespace-pre-wrap rounded-lg border border-white/[0.05] bg-space-950/50 p-3 text-[12.5px] leading-relaxed text-ink-100">
            {ro.raw_text}
          </p>
        </Section>

        <Section title="跨页联动">
          <div className="flex gap-2">
            <Link to={`/trace?order_id=${encodeURIComponent(ro.id)}`} className="btn btn-primary h-9 flex-1 text-[12px]">
              <IconFactory size={14} />
              查看核价节点留痕 →
            </Link>
            {ro.vehicle_id && (
              <Link
                to={`/vehicle?vehicle_id=${encodeURIComponent(ro.vehicle_id)}`}
                className="btn btn-ghost h-9 flex-1 text-[12px]"
              >
                <IconCube size={14} />
                单车 3D 页 →
              </Link>
            )}
          </div>
        </Section>
      </>
    ) : null
  } else if (selection.kind === 'reconciliation') {
    const rec = index.reconciliation
    const s = rec.summary ?? {}
    headerTitle = '三表对账与台账差异摘要'
    headerSub = '保险表 · 财务资产表 · 非机动车序号表交叉核对'
    headerColor = '#f5b301'
    body = (
      <>
        <Section title="总账核对摘要">
          <KV k="机动车统一口径总数" v={`${s.motor_total_unified ?? 0} 辆`} />
          <KV k="非机动车展开总数" v={`${s.nonmotor_exploded_total ?? 0} 辆`} />
          <KV k="合并建档车辆总数" v={`${s.unified_total_vehicles ?? 0} 辆`} />
          <KV k="财务表已满折旧" v={`${s.t1_fully_depreciated ?? 0} 项`} />
          <KV k="裸编号跨色重号" v={`${s.bare_number_collision_count ?? 0} 个编号`} />
          <KV k="无车牌机动车" v={`${s.motor_unplated ?? 0} 辆`} />
        </Section>

        <Section title={`财务表与序号表数量差异（${rec.asset_qty_discrepancies.length}）`}>
          {rec.asset_qty_discrepancies.length === 0 ? (
            <p className="text-[12px] text-ink-500">无数量差异</p>
          ) : (
            <div className="space-y-1.5">
              {rec.asset_qty_discrepancies.map((d) => (
                <div
                  key={d.asset_code}
                  className="flex items-center justify-between rounded-lg border border-state-warn/25 bg-state-warn/10 px-3 py-2 text-[12px]"
                >
                  <div>
                    <div className="font-mono font-semibold text-ink-100">{d.asset_code}</div>
                    <div className="text-[11px] text-ink-300">{d.t1_name}</div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-state-warn">
                    财务 {d.t1_qty} vs 序号 {d.t2_qty}（差 {d.diff}）
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title={`仅在保险表存在的车牌（${rec.motor_only_in_insurance.length}）`}>
          <div className="flex flex-wrap gap-1.5">
            {rec.motor_only_in_insurance.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onQuickSearchPlate(p)}
                className="rounded-lg border border-glow-azure/25 bg-glow-azure/10 px-2.5 py-1 font-mono text-[11.5px] text-ink-100 hover:border-glow-cyan"
              >
                {p}
              </button>
            ))}
          </div>
        </Section>

        <Section title={`仅在财务表存在的车牌（${rec.motor_only_in_finance.length}）`}>
          <div className="flex flex-wrap gap-1.5">
            {rec.motor_only_in_finance.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onQuickSearchPlate(p)}
                className="rounded-lg border border-state-warn/25 bg-state-warn/10 px-2.5 py-1 font-mono text-[11.5px] text-ink-100 hover:border-glow-cyan"
              >
                {p}
              </button>
            ))}
          </div>
        </Section>
      </>
    )
  }

  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="glass-strong absolute bottom-3 right-3 top-3 z-20 flex w-[400px] flex-col overflow-hidden !bg-[linear-gradient(160deg,rgba(14,28,58,0.985),rgba(6,13,30,0.99))]"
    >
      <header
        className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4"
        style={{ boxShadow: `inset 0 -1px 0 ${headerColor}22` }}
      >
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
          style={{ color: headerColor, background: `${headerColor}1a`, boxShadow: `inset 0 0 0 1px ${headerColor}40` }}
        >
          <IconGlobe size={17} />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[15px] font-semibold text-ink-100">{headerTitle}</div>
          <div className="truncate text-[11px] text-ink-500">{headerSub}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-ink-500 hover:bg-white/5 hover:text-ink-100"
          title="关闭"
        >
          <IconClose size={15} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
    </motion.aside>
  )
}
