import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { api } from '../../api/client'
import type { CatalogAuditLog, CatalogItem, CatalogItemDetailResponse, CatalogItemUpdateRequest } from '../../api/types'
import { IconClose } from '../../components/ui/Icons'
import { useApi } from '../../hooks/useApi'
import { fmtFen } from '../../lib/format'
import { ISSUE_META, WING_LABEL, catKeyOf, peerDiff, wingOf, type CatalogIndex, type Wing } from './graph/model'

export type DrawerMode =
  | { kind: 'item'; itemId: number }
  | { kind: 'create'; wing: Wing; category?: string; supplier?: string }

interface Props {
  mode: DrawerMode
  index: CatalogIndex
  onClose: () => void
  onSaved: (item: CatalogItem, created: boolean) => void
  onLocate: (itemId: number) => void
  onError: (msg: string) => void
}

const UNIT_CHIPS = ['个', '条', '只', '套', '副', '块', '根', '对', '桶', '升', '米', '次']

const FIELD_LABEL: Record<string, string> = {
  supplier: '签约方',
  contract_no: '合同号',
  page_no: '页码',
  vehicle_category: '车型大类',
  part_name: '零件名称',
  spec: '规格型号',
  brand: '品牌',
  unit: '单位',
  unit_price_fen: '单价',
  quality_flag: '数据状态',
  in_scope: '主责分工',
}

const FLAG_WORD: Record<string, string> = { ok: '完整', unit_missing: '缺单位', ocr_price_anomaly: '价格存疑' }

function fmtFieldValue(k: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '空'
  if (k === 'unit_price_fen') return fmtFen(Number(v))
  if (k === 'quality_flag') return FLAG_WORD[String(v)] ?? String(v)
  if (k === 'in_scope') return v ? '主责' : '参考'
  return String(v)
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

function Field({ label, required, hint, children }: { label: string; required?: boolean; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1 text-[11.5px] text-ink-300">
        {label}
        {required && <span className="text-state-critical">*</span>}
        {hint && <span className="ml-auto text-[10.5px] text-ink-500">{hint}</span>}
      </span>
      {children}
    </label>
  )
}

interface FormState {
  part_name: string
  spec: string
  brand: string
  unit: string
  price: string
  category: string
  supplier: string
  priceVerified: boolean
  note: string
}

const fenToInput = (fen: number | null) => (fen === null || fen === undefined ? '' : (fen / 100).toFixed(2).replace(/\.00$/, ''))

function formFromItem(it: CatalogItem | null): FormState {
  return {
    part_name: it?.part_name ?? '',
    spec: it?.spec ?? '',
    brand: it?.brand ?? '',
    unit: it?.unit ?? '',
    price: fenToInput(it?.unit_price_fen ?? null),
    category: it?.vehicle_category ?? '',
    supplier: it?.supplier ?? '',
    priceVerified: false,
    note: '',
  }
}

function parsePrice(s: string): number | null | 'invalid' {
  const t = s.trim().replace(/[¥￥,元]/g, '')
  if (!t) return null
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) return 'invalid'
  return Math.round(n * 100) / 100
}

function AuditRow({ log }: { log: CatalogAuditLog }) {
  const changes =
    log.action === 'create'
      ? []
      : Object.keys(log.after).filter((k) => JSON.stringify(log.after[k]) !== JSON.stringify(log.before?.[k]))
  return (
    <div className="rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-ink-100">{log.action === 'create' ? '人工新增' : '人工修订'}</span>
        <span className="font-mono text-ink-500">{log.created_at.replace('T', ' ').slice(0, 16)}</span>
      </div>
      {changes.length > 0 && (
        <div className="mt-1.5 space-y-0.5 text-[11.5px]">
          {changes.map((k) => (
            <div key={k} className="flex items-baseline gap-2">
              <span className="w-14 shrink-0 text-ink-500">{FIELD_LABEL[k] ?? k}</span>
              <span className="min-w-0 truncate text-ink-500 line-through decoration-ink-700">{fmtFieldValue(k, log.before?.[k])}</span>
              <span className="text-ink-700">→</span>
              <span className="min-w-0 truncate text-ink-100">{fmtFieldValue(k, log.after[k])}</span>
            </div>
          ))}
        </div>
      )}
      {log.note && <div className="mt-1 text-[11px] text-ink-500">{log.note}</div>}
    </div>
  )
}

export function ItemDrawer({ mode, index, onClose, onSaved, onLocate, onError }: Props) {
  const isCreate = mode.kind === 'create'
  const base = mode.kind === 'item' ? index.itemById.get(mode.itemId) ?? null : null

  const detail = useApi<CatalogItemDetailResponse | null>(
    (signal) => (mode.kind === 'item' ? api.getCatalogItem(mode.itemId, signal) : Promise.resolve(null)),
    [mode.kind === 'item' ? mode.itemId : -1],
  )
  const item: CatalogItem | null = detail.data?.item ?? base

  const [wing, setWing] = useState<Wing>(mode.kind === 'create' ? mode.wing : base ? wingOf(base) : 'nonmotor')
  const initial: FormState = useMemo(() => {
    if (mode.kind === 'item') return formFromItem(base)
    const catKey = mode.category ? catKeyOf(mode.wing, mode.category) : null
    const cg = catKey ? index.catByKey.get(catKey) : undefined
    return {
      part_name: '',
      spec: '',
      brand: '',
      unit: '',
      price: '',
      category: mode.category ?? '',
      supplier: mode.wing === 'motor' ? index.motorSupplier : mode.supplier ?? cg?.primarySupplier ?? index.nonmotorSuppliers[0] ?? '',
      priceVerified: false,
      note: '',
    }
    // 以抽屉 key 区分不同条目，初值只需在挂载时计算一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [form, setForm] = useState<FormState>(initial)
  const [saving, setSaving] = useState(false)
  // 本地索引中暂无该条（例如刚切换数据库）时，待详情接口返回后再填充表单
  const filledRef = useRef(Boolean(base) || isCreate)
  useEffect(() => {
    if (filledRef.current || !detail.data?.item) return
    filledRef.current = true
    setForm(formFromItem(detail.data.item))
    setWing(wingOf(detail.data.item))
  }, [detail.data])
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }))

  const categories = useMemo(() => index.wings[wing].categories.map((c) => c.category), [index, wing])
  const price = parsePrice(form.price)
  const priceInvalid = price === 'invalid'

  // 改动检测（只提交真正变化的字段）
  const changes: CatalogItemUpdateRequest = useMemo(() => {
    if (!item || isCreate) return {}
    const out: CatalogItemUpdateRequest = {}
    if (form.part_name.trim() !== item.part_name) out.part_name = form.part_name.trim()
    if (form.spec.trim() !== (item.spec ?? '')) out.spec = form.spec.trim()
    if (form.brand.trim() !== (item.brand ?? '')) out.brand = form.brand.trim()
    if (form.unit.trim() !== (item.unit ?? '')) out.unit = form.unit.trim()
    if (form.category.trim() !== (item.vehicle_category ?? '')) out.vehicle_category = form.category.trim()
    if (item.source_type === 'nonmotor' && form.supplier !== item.supplier) out.supplier = form.supplier
    if (!priceInvalid) {
      const fen = price === null ? null : Math.round(price * 100)
      if (fen !== item.unit_price_fen) out.unit_price_yuan = price
    }
    return out
  }, [form, item, isCreate, price, priceInvalid])
  const dirty = Object.keys(changes).length > 0 || form.priceVerified

  const isAnomaly = item?.quality_flag === 'ocr_price_anomaly'
  const flagMeta = item && item.quality_flag !== 'ok' ? ISSUE_META[item.quality_flag] : null
  const peer = item ? peerDiff(index, item) : null
  const allPeers = item ? index.peers.get(item.id) ?? [] : []

  const createInvalid =
    isCreate && (!form.part_name.trim() || !form.category.trim() || priceInvalid || price === null || (wing === 'nonmotor' && !form.supplier))

  const submit = async () => {
    if (saving) return
    if (priceInvalid) {
      onError('单价格式不正确，请输入数字（单位：元）')
      return
    }
    setSaving(true)
    try {
      if (isCreate) {
        const res = await api.createCatalogItem({
          source_type: wing,
          supplier: wing === 'nonmotor' ? form.supplier : undefined,
          vehicle_category: form.category.trim(),
          part_name: form.part_name.trim(),
          spec: form.spec.trim(),
          brand: form.brand.trim(),
          unit: form.unit.trim(),
          unit_price_yuan: price,
          price_verified: form.priceVerified,
          note: form.note.trim() || undefined,
        })
        onSaved(res.item, true)
      } else if (item) {
        const res = await api.updateCatalogItem(item.id, {
          ...changes,
          price_verified: form.priceVerified,
          note: form.note.trim() || undefined,
        })
        onSaved(res.item, false)
        setForm(formFromItem(res.item))
        detail.reload()
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const headColor = flagMeta?.color ?? (isCreate ? '#5eead4' : '#22c55e')
  const title = isCreate ? '新增零件' : item?.part_name ?? '合同零件'
  const subtitle = isCreate
    ? `挂到「${WING_LABEL[wing]}${form.category ? ` · ${form.category}` : ''}${wing === 'nonmotor' && form.supplier ? ` · ${form.supplier}` : ''}」`
    : item
      ? `${WING_LABEL[wingOf(item)]} · ${item.vehicle_category ?? '—'}${item.source_type === 'nonmotor' ? ` · ${item.supplier}` : ''}`
      : ''

  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="glass-strong absolute bottom-3 right-3 top-3 z-30 flex w-[400px] flex-col overflow-hidden !bg-[linear-gradient(160deg,rgba(14,28,58,0.99),rgba(6,13,30,0.99))]"
    >
      <header className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4" style={{ boxShadow: `inset 0 -1px 0 ${headColor}22` }}>
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: headColor, boxShadow: `0 0 10px ${headColor}` }} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[15px] font-semibold text-ink-100">{title}</div>
          <div className="mt-0.5 truncate text-[11px] text-ink-500">{subtitle}</div>
        </div>
        {!isCreate && item && (
          <div className="shrink-0 text-right">
            <div className="font-mono text-[15px] font-semibold text-glow-cyan">{item.unit_price_fen === null ? '未定价' : fmtFen(item.unit_price_fen)}</div>
            <div className="text-[10.5px] text-ink-500">{item.unit ? `每${item.unit}` : '未注单位'}</div>
          </div>
        )}
        <button onClick={onClose} className="ml-1 rounded-lg p-1.5 text-ink-500 hover:bg-white/5 hover:text-ink-100" title="关闭">
          <IconClose size={15} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {flagMeta && (
          <div className="mx-5 mt-4 rounded-xl px-3.5 py-2.5 text-[12px] leading-relaxed" style={{ color: flagMeta.color, background: `${flagMeta.color}12`, boxShadow: `inset 3px 0 0 ${flagMeta.color}` }}>
            <div className="font-semibold">{flagMeta.label} · 需要人工补录</div>
            <div className="mt-0.5 text-ink-300">{flagMeta.hint}</div>
          </div>
        )}

        <Section title={isCreate ? '零件信息' : '修改价目'} right={!isCreate && dirty ? <span className="text-[10.5px] text-state-warn">有未保存的修改</span> : undefined}>
          <div className="space-y-3">
            {isCreate && (
              <div className="flex rounded-xl border border-white/[0.08] bg-space-950/60 p-0.5 text-[12px]">
                {(['motor', 'nonmotor'] as Wing[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => {
                      setWing(w)
                      setForm((f) => ({
                        ...f,
                        category: '',
                        supplier: w === 'motor' ? index.motorSupplier : index.nonmotorSuppliers[0] ?? '',
                      }))
                    }}
                    className={`flex-1 rounded-lg px-2.5 py-1.5 transition-colors ${wing === w ? 'bg-glow-azure/25 font-medium text-ink-100' : 'text-ink-500 hover:text-ink-300'}`}
                  >
                    {WING_LABEL[w]}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-[1fr_118px] gap-2.5">
              <Field label="单价（元）" required={isCreate} hint={item?.unit_price_fen !== undefined && !isCreate ? `原 ${fmtFen(item?.unit_price_fen ?? null)}` : undefined}>
                <input
                  inputMode="decimal"
                  value={form.price}
                  onChange={(e) => set('price', e.target.value)}
                  placeholder="例如 85.00"
                  className={`field w-full font-mono text-[14px] ${priceInvalid ? '!border-state-critical/60' : ''}`}
                />
              </Field>
              <Field label="单位">
                <input value={form.unit} onChange={(e) => set('unit', e.target.value)} placeholder="个 / 条" className="field w-full text-[13px]" maxLength={12} />
              </Field>
            </div>
            <div className="-mt-1 flex flex-wrap gap-1">
              {UNIT_CHIPS.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => set('unit', u)}
                  className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${form.unit === u ? 'bg-glow-cyan/15 text-glow-cyan ring-1 ring-glow-cyan/30' : 'bg-white/[0.04] text-ink-500 hover:text-ink-100'}`}
                >
                  {u}
                </button>
              ))}
            </div>

            {(isAnomaly || isCreate) && (
              <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-[11.5px] text-ink-300">
                <input type="checkbox" checked={form.priceVerified} onChange={(e) => set('priceVerified', e.target.checked)} className="mt-0.5 accent-[#5eead4]" />
                <span>
                  已核对合同原件，价格无误
                  <span className="block text-[10.5px] text-ink-500">勾选后即使单价偏高也按有效合同价参与核价</span>
                </span>
              </label>
            )}

            <Field label="零件名称" required>
              <input value={form.part_name} onChange={(e) => set('part_name', e.target.value)} className="field w-full text-[13px]" maxLength={80} />
            </Field>
            <Field label="规格型号" hint="如轮胎型号、电瓶规格">
              <input value={form.spec} onChange={(e) => set('spec', e.target.value)} placeholder="例如 300-12 / 48V20A" className="field w-full font-mono text-[12.5px]" maxLength={120} />
            </Field>
            <Field label="品牌">
              <input value={form.brand} onChange={(e) => set('brand', e.target.value)} className="field w-full text-[13px]" maxLength={60} />
            </Field>
            <div className={`grid gap-2.5 ${wing === 'nonmotor' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <Field label="车型大类" required>
                <select value={form.category} onChange={(e) => set('category', e.target.value)} className="field w-full text-[12.5px]">
                  <option value="">请选择</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  {form.category && !categories.includes(form.category) && <option value={form.category}>{form.category}</option>}
                </select>
              </Field>
              {wing === 'nonmotor' && (
                <Field label="签约供应商" required>
                  <select value={form.supplier} onChange={(e) => set('supplier', e.target.value)} className="field w-full text-[12.5px]">
                    {index.nonmotorSuppliers.map((s) => (
                      <option key={s} value={s}>
                        {s}
                        {form.category && index.catByKey.get(catKeyOf('nonmotor', form.category))?.primarySupplier === s ? '（主责）' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <Field label="修改说明" hint="选填，记入修改记录">
              <input value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="例如：按合同第 12 页补录单位" className="field w-full text-[12.5px]" maxLength={200} />
            </Field>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={saving || (isCreate ? Boolean(createInvalid) : !dirty) || priceInvalid}
                onClick={() => void submit()}
                className="btn btn-primary h-9 flex-1 text-[13px]"
              >
                {saving ? '正在保存…' : isCreate ? '新增并定位' : '保存修改'}
              </button>
              {!isCreate && dirty && item && (
                <button type="button" disabled={saving} onClick={() => setForm(formFromItem(item))} className="btn btn-ghost h-9 px-3 text-[12px]">
                  撤销
                </button>
              )}
            </div>
            <p className="text-[10.5px] leading-relaxed text-ink-500">保存后立即生效：后续核价按新单价比对，已完成的核价单保留当时的价格快照。</p>
          </div>
        </Section>

        {!isCreate && item && allPeers.length > 0 && (
          <Section title="同零件跨供应商报价">
            <div className="space-y-1.5">
              {allPeers.map((p) => {
                const diff = item.unit_price_fen ? Math.round(((item.unit_price_fen - p.priceFen) / p.priceFen) * 1000) / 10 : null
                return (
                  <button
                    key={p.itemId}
                    type="button"
                    onClick={() => onLocate(p.itemId)}
                    className="flex w-full items-center gap-2 rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2 text-left text-[12px] transition-colors hover:border-glow-cyan/30"
                  >
                    <span className="text-ink-100">{p.supplier}</span>
                    <span className="font-mono text-ink-300">{fmtFen(p.priceFen)}</span>
                    {diff !== null && (
                      <span className="ml-auto text-[11px]" style={{ color: diff > 0 ? '#fb7a3c' : diff < 0 ? '#22c55e' : '#b4c6e4' }}>
                        本条{diff > 0 ? `高 ${diff}%` : diff < 0 ? `低 ${Math.abs(diff)}%` : '持平'}
                      </span>
                    )}
                    <span className="text-ink-500">→</span>
                  </button>
                )
              })}
              {peer && <p className="text-[10.5px] text-ink-500">同车型大类、同名同规格的签约报价，点击可定位对照</p>}
            </div>
          </Section>
        )}

        {!isCreate && item && (
          <Section title="价格出处">
            <KV k="目录来源" v={WING_LABEL[wingOf(item)]} />
            <KV k="签约方" v={item.supplier} />
            <KV k="合同 / 清单编号" v={item.contract_no || '—'} mono />
            {item.page_no !== null && <KV k="合同页码" v={`第 ${item.page_no} 页`} />}
            {item.source_row !== null && <KV k="原表行号" v={`第 ${item.source_row} 行`} />}
            {item.ocr_conf !== null && item.ocr_conf < 1 && <KV k="识别可信度" v={`${Math.round(item.ocr_conf * 100)}%`} />}
            {item.source_type === 'nonmotor' && <KV k="分工" v={item.in_scope ? '主责供应商 · 直接用于核价' : '非主责 · 仅作比价参考'} />}
            {item.updated_at && <KV k="最近更新" v={item.updated_at.replace('T', ' ').slice(0, 16)} />}
          </Section>
        )}

        {!isCreate && item && (
          <Section title="核价引用记录" right={<span className="font-mono text-[11px] text-ink-500">{item.ref_count ?? 0} 次</span>}>
            {detail.loading ? (
              <p className="text-[12px] text-ink-500">读取中…</p>
            ) : detail.data?.references.length ? (
              <div className="space-y-1.5">
                {detail.data.references.map((r, i) => (
                  <Link
                    key={`${r.order_id}-${i}`}
                    to={`/trace?order_id=${encodeURIComponent(r.order_id)}&node=catalog`}
                    className="flex items-center gap-2 rounded-lg border border-white/[0.05] bg-space-950/40 px-3 py-2 text-[12px] transition-colors hover:border-glow-cyan/30"
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: r.traffic_light === 'red' ? '#f43f5e' : r.traffic_light === 'yellow' ? '#f5b301' : '#22c55e' }}
                    />
                    <span className="font-mono text-ink-100">{r.vehicle_id ?? '未确认车辆'}</span>
                    <span className="text-ink-500">{r.created_at.slice(0, 10)}</span>
                    <span className="ml-auto font-mono text-ink-300">报 {fmtFen(r.declared_unit_fen)}</span>
                    {(r.overprice_fen ?? 0) > 0 && <span className="font-mono text-state-critical">超 {fmtFen(r.overprice_fen)}</span>}
                    <span className="text-ink-500">→</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-ink-500">暂无核价单引用该价目</p>
            )}
          </Section>
        )}

        {!isCreate && detail.data && detail.data.audit_logs.length > 0 && (
          <Section title="修改记录">
            <div className="space-y-1.5">
              {detail.data.audit_logs.map((l) => (
                <AuditRow key={l.id} log={l} />
              ))}
            </div>
          </Section>
        )}

        {!isCreate && !item && (
          <div className="px-5 py-10 text-center text-[12.5px] text-ink-500">
            {detail.loading ? '正在读取零件…' : detail.error ? detail.error.message : '未找到该零件'}
          </div>
        )}
      </div>
    </motion.aside>
  )
}
