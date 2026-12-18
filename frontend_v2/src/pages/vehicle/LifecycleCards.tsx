import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '../../api/client'
import type { PendingDraft, VehicleLifecycleResponse } from '../../api/types'
import { GlassCard } from '../../components/ui/GlassCard'
import { IconClose } from '../../components/ui/Icons'
import { fmtDate, fmtFen, fmtYuan } from '../../lib/format'
import { buildComplianceCards, type ComplianceCardItem } from './model'

interface Props {
  data: VehicleLifecycleResponse
  onUpdated: (msg: string) => void
  onError: (msg: string) => void
}

function KV({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[12.5px]">
      <span className="shrink-0 text-ink-500">{k}</span>
      <span className={`min-w-0 break-all text-right text-ink-100 ${mono ? 'font-mono text-[12px]' : ''}`}>{v ?? '—'}</span>
    </div>
  )
}

const TONE_STYLE: Record<ComplianceCardItem['tone'], { border: string; bg: string; badge: string }> = {
  good: { border: 'rgba(34,197,94,0.28)', bg: 'rgba(34,197,94,0.08)', badge: '#22c55e' },
  yellow: { border: 'rgba(245,179,1,0.35)', bg: 'rgba(245,179,1,0.1)', badge: '#f5b301' },
  red: { border: 'rgba(244,63,94,0.4)', bg: 'rgba(244,63,94,0.12)', badge: '#f43f5e' },
  missing: { border: 'rgba(120,170,255,0.14)', bg: 'rgba(8,18,39,0.55)', badge: '#7b8fb3' },
  scrapped: { border: 'rgba(120,170,255,0.14)', bg: 'rgba(15,23,42,0.65)', badge: '#7b8fb3' },
}

const PRIO_COLOR: Record<string, string> = {
  high: '#f43f5e',
  medium: '#f5b301',
  low: '#22c55e',
}

export function LifecycleCards({ data, onUpdated, onError }: Props) {
  const v = data.vehicle
  const dep = data.depreciation_progress
  const compliance = buildComplianceCards(data)
  const ratioPct = dep.ratio !== null && dep.ratio !== undefined ? Math.min(100, Math.round(dep.ratio * 100)) : null
  const rtvPct =
    v.repair_to_value_ratio !== null && v.repair_to_value_ratio !== undefined
      ? (v.repair_to_value_ratio * 100).toFixed(1)
      : null

  // 补录合规日期/档案弹窗
  const [editOpen, setEditOpen] = useState(false)
  const [modelText, setModelText] = useState(v.model ?? '')
  const [purchaseDate, setPurchaseDate] = useState(v.purchase_date ?? '')
  const [inspectionDate, setInspectionDate] = useState(v.inspection_due_date ?? '')
  const [insuranceStart, setInsuranceStart] = useState(v.insurance_start_date ?? '')
  const [insuranceDue, setInsuranceDue] = useState(v.insurance_due_date ?? '')
  const [premiumYuan, setPremiumYuan] = useState(
    v.insurance_premium_fen !== null && v.insurance_premium_fen !== undefined ? String(v.insurance_premium_fen / 100) : '',
  )
  const [plannedScrap, setPlannedScrap] = useState(v.planned_scrap_date ?? '')
  const [note, setNote] = useState('单车全生命周期页档案补录')
  const [draft, setDraft] = useState<PendingDraft | null>(null)
  const [busy, setBusy] = useState(false)

  const openEditor = () => {
    setModelText(v.model ?? '')
    setPurchaseDate(v.purchase_date ?? '')
    setInspectionDate(v.inspection_due_date ?? '')
    setInsuranceStart(v.insurance_start_date ?? '')
    setInsuranceDue(v.insurance_due_date ?? '')
    setPremiumYuan(
      v.insurance_premium_fen !== null && v.insurance_premium_fen !== undefined ? String(v.insurance_premium_fen / 100) : '',
    )
    setPlannedScrap(v.planned_scrap_date ?? '')
    setDraft(null)
    setEditOpen(true)
  }

  const handlePreviewUpdate = async () => {
    const params: Record<string, unknown> = { vehicle_id: v.vehicle_id, note }
    if (modelText.trim() !== (v.model ?? '')) params.model = modelText.trim()
    if (purchaseDate !== (v.purchase_date ?? '')) params.purchase_date = purchaseDate || null
    if (inspectionDate !== (v.inspection_due_date ?? '')) params.inspection_due_date = inspectionDate || null
    if (insuranceStart !== (v.insurance_start_date ?? '')) params.insurance_start_date = insuranceStart || null
    if (insuranceDue !== (v.insurance_due_date ?? '')) params.insurance_due_date = insuranceDue || null
    if (plannedScrap !== (v.planned_scrap_date ?? '')) params.planned_scrap_date = plannedScrap || null
    if (premiumYuan.trim() !== '') {
      const num = Number(premiumYuan.trim())
      if (!Number.isFinite(num) || num < 0) {
        onError('保费金额必须为非负数字')
        return
      }
      params.insurance_premium_yuan = num
    }

    setBusy(true)
    try {
      const res = await api.previewChange({ action: 'update_vehicle', params })
      setDraft(res.draft)
    } catch (err) {
      onError(err instanceof Error ? err.message : '生成档案修改预览失败')
    } finally {
      setBusy(false)
    }
  }

  const handleCommitUpdate = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const res = await api.commitChange(draft.draft_id)
      setEditOpen(false)
      setDraft(null)
      onUpdated(res.summary || '车辆档案与合规日期已保存')
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  const orgBreadcrumb = [v.division, v.dept, v.project_name].filter(Boolean).join(' / ') || '未挂接项目'

  return (
    <div className="flex flex-col gap-4">
      {/* 1. 单车档案与当前归属 */}
      <GlassCard
        title="单车档案与当前归属"
        extra={
          <div className="flex items-center gap-2">
            <span
              className={`chip ${
                v.status === 'scrapped' ? 'bg-state-critical/15 text-state-critical' : 'bg-state-good/15 text-state-good'
              }`}
            >
              {v.status === 'scrapped' ? '已报废停用' : '在用'}
            </span>
            <button type="button" onClick={openEditor} className="btn btn-ghost h-7 px-2.5 text-[11px]">
              补录合规日期
            </button>
          </div>
        }
        bodyClassName="px-5 pb-4 pt-1"
      >
        <div className="mb-3 rounded-xl border border-glow-cyan/20 bg-glow-cyan/[0.04] px-3.5 py-2.5">
          <div className="text-[10.5px] text-ink-500">当前所属组织（点击可在节点图查看）</div>
          <Link
            to={v.org_id ? `/panorama?org_id=${encodeURIComponent(v.org_id)}&vehicle_id=${encodeURIComponent(v.vehicle_id)}` : '/panorama'}
            className="mt-0.5 block text-[13.5px] font-semibold text-ink-100 hover:text-glow-cyan"
          >
            {orgBreadcrumb}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          <KV k="贴码 / 编号" v={v.sticker_code || v.vehicle_id} mono />
          <KV k="车牌号" v={v.plate || '无牌（非机动车）'} mono />
          <KV k="车辆类型" v={v.vehicle_type} />
          <KV k="具体型号" v={v.model || '未录入'} />
          <KV k="合同大类" v={v.contract_category || '未归类'} />
          <KV k="定点维修方" v={v.assigned_supplier || '未指派'} />
          <KV k="资产性质" v={v.asset_type || (v.is_motor ? '机动车' : '非机动车')} />
          <KV k="财务资产码" v={v.asset_code || '—'} mono />
        </div>
      </GlassCard>

      {/* 2. 年检 / 保险 / 计划报废合规倒计时 */}
      <GlassCard title="合规与到期倒计时" bodyClassName="px-5 pb-4 pt-1">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {compliance.map((c) => {
            const st = TONE_STYLE[c.tone]
            return (
              <div
                key={c.kind}
                style={{ borderColor: st.border, background: st.bg }}
                className="rounded-xl border p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11.5px] font-medium text-ink-300">{c.label}</span>
                  <span className="h-2 w-2 rounded-full" style={{ background: st.badge }} />
                </div>
                <div className="mt-1.5 text-[15px] font-semibold" style={{ color: st.badge }}>
                  {c.statusText}
                </div>
                <div className="mt-1 font-mono text-[11px] text-ink-300">{c.dueDate ?? '到期日：—'}</div>
                <div className="mt-1 text-[10.5px] leading-snug text-ink-500">{c.detailText}</div>
              </div>
            )
          })}
        </div>
      </GlassCard>

      {/* 3. 折旧进度与寿命预警 */}
      <GlassCard
        title="折旧进度与寿命预警"
        extra={
          <span
            className={`chip ${
              dep.status === '已满折旧' || dep.status === '折旧临期'
                ? 'bg-state-warn/15 text-state-warn'
                : 'bg-glow-azure/15 text-ink-300'
            }`}
          >
            {dep.status}
          </span>
        }
        bodyClassName="px-5 pb-4 pt-1"
      >
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.05] bg-space-950/50 p-3 text-center sm:grid-cols-4">
          <div>
            <div className="text-[10.5px] text-ink-500">单车原值</div>
            <div className="mt-0.5 font-mono text-[13.5px] font-semibold text-ink-100">
              {fmtYuan(dep.unit_original_value)}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-ink-500">当前残值</div>
            <div className="mt-0.5 font-mono text-[13.5px] font-semibold text-ink-300">
              {fmtYuan(dep.residual_value)}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-ink-500">近 12 月报修金额</div>
            <div className="mt-0.5 font-mono text-[13.5px] font-semibold text-glow-cyan">
              {v.recent_12m_repair_fen ? fmtFen(v.recent_12m_repair_fen) : '—'}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] text-ink-500">报修金额占原值</div>
            <div className="mt-0.5 font-mono text-[13.5px] font-semibold text-ink-100">
              {rtvPct !== null && v.recent_12m_repair_fen ? `${rtvPct}%` : '—'}
            </div>
          </div>
        </div>

        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-[11.5px]">
            <span className="text-ink-500">
              已折旧 {dep.depreciated_months ?? '—'} / 预期 {dep.expected_life_months ?? '—'} 个月
              {dep.remaining_months !== null ? `（剩余 ${dep.remaining_months} 个月）` : ''}
            </span>
            <span className="font-mono font-medium text-ink-100">{ratioPct !== null ? `${ratioPct}%` : '—'}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${ratioPct ?? 0}%`,
                background:
                  dep.status === '已满折旧'
                    ? '#f5b301'
                    : dep.status === '折旧临期'
                      ? '#fb7a3c'
                      : 'linear-gradient(90deg, #338ced, #5eead4)',
              }}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[10.5px] text-ink-500">
            <span>启用日期：{fmtDate(dep.start_date)}</span>
            <span>购买日期：{fmtDate(dep.purchase_date)}</span>
          </div>
        </div>

        <div className="mt-3 space-y-1.5">
          {data.maintenance_suggestions.map((sug, i) => {
            const c = PRIO_COLOR[sug.priority] ?? '#5eead4'
            return (
              <div
                key={i}
                style={{ borderColor: `${c}44`, background: `${c}12` }}
                className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] leading-snug text-ink-100"
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} />
                <span>{sug.message}</span>
              </div>
            )
          })}
        </div>
      </GlassCard>

      {/* 补录档案与合规日期弹窗 */}
      <AnimatePresence>
        {editOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 grid place-items-center bg-space-950/75 p-4 backdrop-blur-sm"
            onClick={() => setEditOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong w-full max-w-lg p-6"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
                <div>
                  <h3 className="text-[16px] font-semibold text-ink-100">补录车辆档案与合规日期</h3>
                  <p className="mt-0.5 text-[11.5px] text-ink-500">当前车辆：{v.vehicle_id} · 先预览影响再确认落库</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-lg p-1.5 text-ink-500 hover:bg-white/5 hover:text-ink-100"
                >
                  <IconClose size={16} />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">具体型号</label>
                  <input
                    type="text"
                    value={modelText}
                    onChange={(e) => setModelText(e.target.value)}
                    placeholder="如 金彭/宗申"
                    className="field w-full"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">购买日期</label>
                  <input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">年检到期日</label>
                  <input type="date" value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">计划报废日期</label>
                  <input type="date" value={plannedScrap} onChange={(e) => setPlannedScrap(e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">保险起保日</label>
                  <input type="date" value={insuranceStart} onChange={(e) => setInsuranceStart(e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">保险到期日</label>
                  <input type="date" value={insuranceDue} onChange={(e) => setInsuranceDue(e.target.value)} className="field w-full" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">年保费（元）</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={premiumYuan}
                    onChange={(e) => setPremiumYuan(e.target.value)}
                    placeholder="选填"
                    className="field w-full"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">变更备注</label>
                  <input type="text" value={note} onChange={(e) => setNote(e.target.value)} className="field w-full" />
                </div>
              </div>

              {draft && (
                <div className="mt-4 rounded-xl border border-glow-cyan/35 bg-glow-cyan/10 p-3 text-[12px] text-ink-100">
                  <div className="font-medium text-glow-cyan">变更预览（尚未落库）</div>
                  <p className="mt-1 text-ink-300">{draft.preview.impact_summary}</p>
                </div>
              )}

              <div className="mt-5 flex justify-end gap-2.5">
                <button type="button" onClick={() => setEditOpen(false)} className="btn btn-ghost">
                  取消
                </button>
                {!draft ? (
                  <button type="button" disabled={busy} onClick={handlePreviewUpdate} className="btn btn-primary">
                    {busy ? '生成预览…' : '预览变更'}
                  </button>
                ) : (
                  <button type="button" disabled={busy} onClick={handleCommitUpdate} className="btn btn-primary">
                    {busy ? '正在保存…' : '确认落库'}
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
