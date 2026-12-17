import { samples } from './three/assembly'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { VehicleLifecycleResponse, RepairOrder } from '../../api/types'
import { fmtFen, fmtYuan } from '../../lib/format'
import { ASSEMBLIES, type AssemblyName } from './three/classify'
import {
  catalog,
  fitsWheel,
  labels,
  labelOf,
  milestones,
  orderParts,
  wheelPosition,
  type Milestone,
  type Part,
} from './catalog'
import { APPROVAL_TEXT, buildComplianceCards } from './model'
import type { View } from './three/scene'
import { VehicleStage3D } from './VehicleStage3D'
import { HistoryPanels } from './HistoryPanels'
import './workspace.css'

const tabs = ['关键节点', '维修工单', '合规计划', '资产变更']
const pageSize = 6
function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="vh-field">
      <small>{name}</small>
      <b>{children || '待补充'}</b>
    </div>
  )
}
function Timeline({
  items,
  active,
  onPick,
  related,
}: {
  items: Milestone[]
  active: string
  onPick: (id: string) => void
  related: Set<string>
}) {
  const [tab, setTab] = useState(0)
  const track = useRef<HTMLDivElement>(null)
  const shown = items.filter((e) => !tab || tabs[tab] === e.type)
  useEffect(() => {
    const el = track.current,
      node = el?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (el) el.scrollLeft = node ? node.offsetLeft + (node.offsetWidth - el.clientWidth) / 2 : 0
  }, [active, tab, items])
  return (
    <section className="vh-card vh-timeline">
      <div className="vh-lifehead">
        <h3>车辆生命周期</h3>
        <div className="vh-tabs">
          {tabs.map((t, i) => (
            <button key={t} aria-pressed={tab === i} onClick={() => setTab(i)}>
              {t}
            </button>
          ))}
        </div>
        <small>按记录时间排列 · 橙色为登记期限</small>
        <button
          className="vh-back"
          onClick={() => {
            setTab(0)
            onPick('now')
          }}
        >
          回到当前
        </button>
      </div>
      <div ref={track} className="vh-track">
        {shown.map((e) => (
          <button
            key={e.id}
            data-kind={e.type}
            aria-pressed={active === e.id}
            title={e.title + ' · ' + e.detail}
            className={related.has(e.id) ? 'related' : ''}
            onClick={() => onPick(e.id)}
          >
            <time>{e.date}</time>
            <span>
              <i />
            </span>
            <b>{e.title}</b>
            <small>{e.detail}</small>
          </button>
        ))}
        {!shown.length && <p className="vh-empty">暂无{tabs[tab]}记录</p>}
      </div>
    </section>
  )
}

export function VehicleWorkspace({
  data,
  children,
  showcase,
}: {
  data: VehicleLifecycleResponse
  children: ReactNode
  showcase: boolean
}) {
  const { vehicle: v, visual } = data
  const [asm, setAsm] = useState<AssemblyName | null>(null)
  const [name, setName] = useState('')
  const [eventId, setEvent] = useState('now')
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<View>('整车')
  const [slot, setSlot] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const top = useRef<HTMLDivElement>(null)
  const parts = useMemo(() => catalog(visual?.rows ?? []), [visual])
  const items = useMemo(() => milestones(data), [data])
  const event = items.find((e) => e.id === eventId)
  const order = event?.order
  const linked = order ? orderParts(order, parts) : []
  const chosen = parts.find((p) => p.name === name)
  const q = query.trim().toLowerCase()
  const matches = parts.filter(
    (part) => !q || part.name.toLowerCase().includes(q) || part.rows.some((r) => r.spec.toLowerCase() === q),
  )
  const category = asm ?? chosen?.assembly
  const scope = mode === '清单拆解' ? asm : category
  const group = matches.filter((p) => (!scope || p.assembly === scope) && fitsWheel(p, slot))
  const geometry = group.filter((p) => p.shape)
  // Start on distinct working parts from the vehicle's own catalog, then retain source order.
  if (!scope && !q) {
    const first = [
      /^反光镜$|^装载机反光镜$/,
      /^(主电机|电机|机油滤芯|装载机机油滤芯)$/,
      /^轮胎$|^前轮外胎$|^载重.*轮胎/,
      /^尾板油缸$|^刹车总成$|^碟刹刹车片$/,
      /^大灯总成$|^LED大灯总成$|^空气滤芯$/,
      /^(电瓶|骆驼电瓶|骆驼电池)$/,
    ]
      .map((rx) => geometry.find((p) => rx.test(p.name)))
      .filter((p) => p !== undefined)
    const rank = (p: Part) => (first.includes(p) ? first.indexOf(p) : first.length)
    geometry.sort((a, b) => rank(a) - rank(b))
  }
  const pages = Math.ceil(geometry.length / pageSize)
  const page = Math.min(index, Math.max(0, pages - 1))
  const shown = geometry.slice(page * pageSize, (page + 1) * pageSize)
  const original = samples.some((s) => s.key === visual?.key) && !scope && !q
  const autoplay = useRef(showcase && original && geometry.length > 0)
  useEffect(() => {
    if (!autoplay.current) return
    const timer = window.setTimeout(() => {
      autoplay.current = false
      setMode('清单拆解')
    }, 680)
    const cancel = () => window.clearTimeout(timer)
    const root = top.current
    root?.addEventListener('pointerdown', cancel, { once: true })
    return () => {
      cancel()
      root?.removeEventListener('pointerdown', cancel)
    }
  }, [])
  const view = mode === '清单拆解' && !geometry.length ? '整车' : mode
  const highlights = category ? [category] : [...new Set(linked.map((p) => p.assembly))]
  const log = useMemo(
    () => data.repair_timeline.map((o) => ({ o, links: orderParts(o, parts) })),
    [data, parts],
  )
  const relevant = log.filter(({ links }) =>
    links.some((p) => (chosen ? p === chosen : p.assembly === category)),
  )
  const heat = Object.fromEntries(
    ASSEMBLIES.map((a) => [
      a,
      log.filter(({ o, links }) => o.approval_status !== 'rejected' && links.some((p) => p.assembly === a))
        .length,
    ]),
  ) as Record<AssemblyName, number>
  const dep = data.depreciation_progress
  const ratio = dep.ratio == null ? null : Math.min(100, Math.round(dep.ratio * 100))
  function focus(a: AssemblyName | null, part?: Part, location?: string) {
    const position = a === ASSEMBLIES[2] ? location || (part ? slot : null) : null
    setEvent('')
    setAsm(a)
    setName(part?.name ?? '')
    setSlot(position)
    if (!a) {
      setMode('整车')
      setQuery('')
      setEvent('now')
    }
    if (!part || !matches.includes(part)) setQuery('')
    const list = (part && matches.includes(part) ? matches : parts).filter(
      (p) => p.assembly === a && p.shape && fitsWheel(p, position),
    )
    setIndex(part ? Math.max(0, Math.floor(list.indexOf(part) / pageSize)) : 0)
    if (mode === '报修热度' || !list.length || (part && !part.shape)) setMode('整车')
  }
  function chooseEvent(id: string) {
    const next = items.find((e) => e.id === id)
    const linkedParts = next?.order ? orderParts(next.order, parts) : []
    setQuery('')
    setIndex(0)
    setEvent(id)
    setMode('整车')
    setSlot(linkedParts.some((p) => p.assembly === ASSEMBLIES[2]) ? wheelPosition(next?.order) : null)
    setName(linkedParts.length === 1 ? linkedParts[0].name : '')
    setAsm(null)
  }
  function setView(next: View) {
    if (next === '整车' && (mode === '整车' || original || showcase)) focus(null)
    else if (next === '清单拆解') {
      if (!geometry.length) return
      setAsm(category ?? null)
      setIndex(chosen?.shape ? Math.max(0, Math.floor(geometry.indexOf(chosen) / pageSize)) : 0)
      if (!chosen?.shape) setName('')
      setMode(next)
    } else setMode(next)
  }
  function fromHistory(o: RepairOrder) {
    chooseEvent('order' + o.id)
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  function search(value: string) {
    setQuery(value)
    setName('')
    setEvent('')
    setAsm(null)
    setSlot(null)
    setIndex(0)
    setMode('整车')
  }
  const overview = !category && !order && (!event || event.id === 'now')
  const splitButton = geometry.length > 0 && view !== '清单拆解' && (!chosen || chosen.shape) && (
    <button className="vh-back vh-wide" onClick={() => setView('清单拆解')}>
      拆解{category ? labelOf(category) : '清单配件'} →
    </button>
  )
  return (
    <>
      <div ref={top} className={'vh-workspace' + (showcase ? ' vh-showcase' : '')}>
        <aside className="vh-left">
          <section className="vh-card">
            <div className="vh-pair">
              <small>车辆编号</small>
              <span className="vh-badge">{v.status === 'scrapped' ? '报废 / 停用' : '在用'}</span>
            </div>
            <h2>{v.sticker_code || v.plate || v.vehicle_id}</h2>
            <b>
              {v.vehicle_type || '车型待补'}
              {visual?.remark ? ' · ' + visual.remark : ''}
            </b>
            <Field name="所属项目">{v.project_name}</Field>
            {v.sticker_code && v.plate && <Field name="车牌">{v.plate}</Field>}
          </section>
          <section className="vh-card vh-tree">
            <div className="vh-pair">
              <h3>部件目录</h3>
              <button className="vh-back" onClick={() => focus(null)}>
                看整车
              </button>
            </div>
            <input
              aria-label="搜索配件"
              placeholder="搜索配件或精确规格"
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {ASSEMBLIES.map((a, i) => {
              const list = matches.filter((p) => p.assembly === a && fitsWheel(p, slot))
              if (!list.length) return null
              return (
                <div key={a}>
                  <button
                    className="vh-group"
                    aria-pressed={highlights.includes(a)}
                    onClick={() => focus(asm === a ? null : a)}
                  >
                    <i>{String(i + 1).padStart(2, '0')}</i>
                    {labels[i]}
                    <small>
                      {list.length}　{category === a ? '−' : '›'}
                    </small>
                  </button>
                  {(q || category === a) &&
                    list.map((p) => (
                      <button
                        title={p.name}
                        className="vh-child"
                        key={p.name}
                        aria-pressed={p === chosen}
                        onClick={() => focus(a, p)}
                      >
                        {p.name}
                        {!p.shape && <small> · 仅清单</small>}
                      </button>
                    ))}
                </div>
              )
            })}
            {!matches.length && (
              <p className="vh-empty">
                {visual?.message || (!visual ? '未取得源表核对结果' : '当前清单未找到匹配项')}
              </p>
            )}
          </section>
        </aside>
        <VehicleStage3D
          vehicleId={v.vehicle_id}
          modelKey={visual?.key ?? v.model_3d_key ?? 'unknown'}
          assemblyView={original}
          active={chosen?.name ?? ''}
          highlights={highlights}
          heat={heat}
          view={view}
          page={page}
          pages={original ? 1 : pages}
          onPage={(to) => {
            setIndex(to)
            setName('')
            setEvent('')
          }}
          slot={slot}
          onView={setView}
          parts={shown}
          catalog={parts}
          onHit={(a, p, location) => {
            if (view === '清单拆解' && p) {
              setName(p.name)
              setEvent('')
              return
            }
            focus(a, p, location)
          }}
        />
        <aside className="vh-right">
          {overview ? (
            <>
              <section className="vh-card">
                <h3>资产与使用情况</h3>
                <small>资产原值</small>
                <h2>{fmtYuan(dep.unit_original_value)}</h2>
                <Field name="启用日期">{v.start_date}</Field>
                <Field name="折旧进度">{ratio == null ? dep.status : ratio + '% · ' + dep.status}</Field>
                {ratio != null && (
                  <div className="vh-meter">
                    <i style={{ width: ratio + '%' }} />
                  </div>
                )}
                <Field name="维修工单">
                  {data.repair_timeline.length ? data.repair_timeline.length + ' 条' : '暂无记录'}
                </Field>
                <Field name="清单配件">
                  {parts.length ? parts.length + ' 种 · ' + (visual?.rows.length ?? 0) + ' 行' : '待核对'}
                </Field>
                {visual?.basis && <p className="vh-note">{visual.basis}</p>}
              </section>
              <section className="vh-card vh-info">
                <h3>合规与提醒</h3>
                {buildComplianceCards(data).map((item) => (
                  <div key={item.kind} className="vh-alert">
                    <b>{item.label}</b>
                    <span data-tone={item.tone}>{item.statusText}</span>
                    <small>{item.dueDate || '日期待补'}</small>
                  </div>
                ))}
                <p className="vh-note">计划报废日期可能按预计寿命推算。实际报废以档案为准。</p>
                <button
                  className="vh-back vh-wide"
                  onClick={() => document.getElementById('vh-files')?.scrollIntoView({ behavior: 'smooth' })}
                >
                  查看与补录档案 ↓
                </button>
              </section>
            </>
          ) : (
            <section className="vh-card vh-info" key={name + eventId + asm}>
              <div className="vh-pair">
                <h3>{order ? '维修工单' : category ? labelOf(category) : '生命周期节点'}</h3>
                <button className="vh-back" onClick={() => focus(null)}>
                  整车概况
                </button>
              </div>
              {event && event.id !== 'now' && (
                <>
                  <small>
                    {event.date} · {event.type}
                  </small>
                  <h4>{event.title}</h4>
                  <p>{event.detail}</p>
                </>
              )}
              {order && (
                <>
                  <Field name="报修时项目">{order.org_name_snapshot}</Field>
                  <Field name="承修单位">{order.reported_shop}</Field>
                  <Field name="申报金额">{fmtFen(order.declared_total_fen ?? order.computed_total_fen)}</Field>
                  {typeof order.approved_amount_fen === 'number' && (
                    <Field name="核准金额">{fmtFen(order.approved_amount_fen)}</Field>
                  )}
                  {!linked.length && (
                    <p className="vh-note">该工单未关联本车型可核对的实物清单行，不推断在装配件。</p>
                  )}
                  {linked.length > 1 &&
                    linked.map((p) => (
                      <button className="vh-row" key={p.name} onClick={() => focus(p.assembly, p)}>
                        {p.name} ›
                      </button>
                    ))}
                </>
              )}
              {category && (
                <>
                  {splitButton}
                  {view === '清单拆解' && (
                    <button className="vh-back vh-wide" onClick={() => setView('整车')}>
                      返回整车
                    </button>
                  )}
                  {chosen ? (
                    <>
                      <h4>{chosen.name}</h4>
                      {category === ASSEMBLIES[2] && (
                        <>
                          <Field name="档案前轮">{visual?.front || '待核实'}</Field>
                          <Field name="档案后轮">{visual?.rear || '待核实'}</Field>
                        </>
                      )}
                      <p className="vh-note">{visual?.basis || '车型清单候选'} · 在装和质保需凭证核实</p>
                      {chosen.rows.map((r) => (
                        <div key={r.id} className="vh-price">
                          <div className="vh-pair">
                            <b>{r.spec || '规格待核'}</b>
                            <strong>{fmtFen(r.unit_price_fen)}</strong>
                          </div>
                          <small>
                            {[r.brand, r.supplier, r.unit ? '单位 ' + r.unit : '单位待核']
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                          <small>
                            {r.preferred ? '定点目录' : '其他供应商'}
                            {r.raw_flags.includes('low_ocr_conf') ? ' · 识别待核' : ''}
                          </small>
                          <small>
                            {visual?.sheet} · 第 {r.source_row} 行
                            {r.page_no ? ' · PDF 第 ' + r.page_no + ' 页' : ''}
                          </small>
                          <small>{r.contract_no}</small>
                        </div>
                      ))}
                      <p className="vh-note">{visual?.workbook}</p>
                    </>
                  ) : (
                    <>
                      <p className="vh-note">
                        {group.length ? '选择配件查看价格、规格和来源' : '当前车型没有该部位的清单配件'}
                      </p>
                      {(view === '清单拆解' ? shown : group).map((p) => (
                        <button className="vh-row" key={p.name} onClick={() => focus(p.assembly, p)}>
                          {p.name}
                          <small>{p.rows.length} 行 ›</small>
                        </button>
                      ))}
                    </>
                  )}
                  {!order && (
                    <>
                      <h4>关联工单</h4>
                      {relevant.map(({ o }) => (
                        <button className="vh-row" key={o.id} onClick={() => chooseEvent('order' + o.id)}>
                          {o.created_at.slice(0, 10)}
                          <small>{APPROVAL_TEXT[o.approval_status]} ›</small>
                        </button>
                      ))}
                      {!relevant.length && <small>暂无精确关联记录</small>}
                    </>
                  )}
                </>
              )}
            </section>
          )}
        </aside>
        <Timeline
          items={items}
          active={eventId}
          onPick={chooseEvent}
          related={new Set(relevant.map(({ o }) => 'order' + o.id))}
        />
      </div>
      <div id="vh-files">{children}</div>
      <HistoryPanels
        data={data}
        selectedAssembly={asm}
        selectedOrderId={order?.id ?? null}
        onSelectAssembly={(a) => {
          focus(a)
          top.current?.scrollIntoView({ behavior: 'smooth' })
        }}
        onSelectOrder={fromHistory}
      />
    </>
  )
}
