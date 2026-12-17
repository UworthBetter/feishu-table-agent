import { useMemo, useState } from 'react'
import { api } from '../../api/client'
import type { RulesResponse } from '../../api/types'
import { EmptyState } from '../../components/ui/EmptyState'
import { GlassCard } from '../../components/ui/GlassCard'
import { fmtDate } from '../../lib/format'
import {
  RULE_DEFS,
  RULE_GROUPS,
  displayNumberToRaw,
  formatRuleValue,
  rawToDisplayNumber,
  ruleLabel,
} from './model'

interface Props {
  rulesData: RulesResponse
  supplierOptions: string[]
  onSaved: (next: RulesResponse, summary: string) => void
  onError: (msg: string) => void
}

function buildInitialNumbers(rulesMap: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const def of RULE_DEFS) {
    if (def.displayMode === 'routing') continue
    out[def.key] = String(rawToDisplayNumber(def, rulesMap[def.key]))
  }
  return out
}

function buildInitialRouting(rulesMap: Record<string, unknown>): Record<string, string> {
  const raw = rulesMap.supplier_routing
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...(raw as Record<string, string>) }
  }
  return {}
}

export function RulesPanel({ rulesData, supplierOptions, onSaved, onError }: Props) {
  const [numInputs, setNumInputs] = useState<Record<string, string>>(() =>
    buildInitialNumbers(rulesData.rules_map),
  )
  const [routing, setRouting] = useState<Record<string, string>>(() =>
    buildInitialRouting(rulesData.rules_map),
  )
  const [note, setNote] = useState('管理员调整管控规则')
  const [saving, setSaving] = useState(false)

  const origRouting = useMemo(() => buildInitialRouting(rulesData.rules_map), [rulesData.rules_map])

  const pendingUpdates = useMemo(() => {
    const updates: { key: string; label: string; beforeText: string; afterText: string; value: unknown }[] = []

    for (const def of RULE_DEFS) {
      if (def.displayMode === 'routing') continue
      const rawBefore = rulesData.rules_map[def.key]
      const parsed = Number(numInputs[def.key])
      if (!Number.isFinite(parsed)) continue
      const rawAfter = displayNumberToRaw(def, parsed)
      if (rawAfter !== Number(rawBefore)) {
        updates.push({
          key: def.key,
          label: def.label,
          beforeText: formatRuleValue(def.key, rawBefore),
          afterText: formatRuleValue(def.key, rawAfter),
          value: rawAfter,
        })
      }
    }

    const routingChanged = Object.keys(origRouting).some((k) => (routing[k] ?? '').trim() !== (origRouting[k] ?? '').trim())
    if (routingChanged) {
      updates.push({
        key: 'supplier_routing',
        label: ruleLabel('supplier_routing'),
        beforeText: formatRuleValue('supplier_routing', origRouting),
        afterText: formatRuleValue('supplier_routing', routing),
        value: routing,
      })
    }

    return updates
  }, [numInputs, routing, rulesData.rules_map, origRouting])

  const handleReset = () => {
    setNumInputs(buildInitialNumbers(rulesData.rules_map))
    setRouting(buildInitialRouting(rulesData.rules_map))
  }

  const handleSave = async () => {
    if (!pendingUpdates.length || saving) return

    // 基础业务合法性校验
    for (const def of RULE_DEFS) {
      if (def.displayMode === 'routing') continue
      const val = Number(numInputs[def.key])
      if (!Number.isFinite(val)) {
        onError(`「${def.label}」请输入有效数字`)
        return
      }
      if (def.displayMode === 'percent' && (val <= 0 || val > def.max)) {
        onError(`「${def.label}」须在 1% 至 ${def.max}% 之间`)
        return
      }
      if ((def.displayMode === 'days' || def.displayMode === 'yuan') && val < 0) {
        onError(`「${def.label}」不能为负数`)
        return
      }
    }

    const depWarn = Number(numInputs.depreciation_warn_ratio)
    const depRetire = Number(numInputs.depreciation_retire_ratio)
    if (depRetire < depWarn) {
      onError('「满折旧换车提示线」不能低于「折旧临期预警线」')
      return
    }
    const rtvWarn = Number(numInputs.repair_to_value_warn_ratio)
    const rtvRed = Number(numInputs.repair_to_value_red_ratio)
    if (rtvRed < rtvWarn) {
      onError('「近12月维修占原值劝换红线」不能低于「预警线」')
      return
    }

    for (const [cat, sup] of Object.entries(routing)) {
      if (!sup.trim()) {
        onError(`车型大类「${cat}」的默认维修方不能为空`)
        return
      }
    }

    setSaving(true)
    try {
      const res = await api.updateRules({
        updates: pendingUpdates.map((u) => ({ key: u.key, value: u.value })),
        note: note.trim() || '管理员调整管控规则',
      })
      onSaved(res, `已更新 ${res.applied.length} 项管控规则并记录审计留痕`)
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存规则失败')
    } finally {
      setSaving(false)
    }
  }

  const nonmotorSuppliers = useMemo(() => {
    const set = new Set<string>(['雪雪', '杨燕'])
    for (const s of supplierOptions) {
      if (s && s !== '机动车招标目录') set.add(s)
    }
    for (const s of Object.values(routing)) {
      if (s) set.add(s)
    }
    return [...set]
  }, [supplierOptions, routing])

  return (
    <div className="grid grid-cols-12 gap-5">
      {/* 左侧 8 列：可调阈值与供应商分工 */}
      <div className="col-span-12 flex flex-col gap-5 xl:col-span-8">
        {pendingUpdates.length > 0 && (
          <div className="glass-strong sticky top-3 z-20 flex flex-wrap items-center gap-3 border-glow-cyan/40 px-5 py-3.5 shadow-[0_18px_40px_-15px_rgba(94,234,212,0.35)]">
            <span className="chip bg-glow-cyan/20 text-glow-cyan">待保存 {pendingUpdates.length} 项变更</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="填写调整原因（写入审计记录）"
              className="field h-8 min-w-[200px] flex-1 text-[12px]"
            />
            <button type="button" disabled={saving} onClick={handleReset} className="btn btn-ghost h-8 px-3 text-[12px]">
              还原修改
            </button>
            <button type="button" disabled={saving} onClick={handleSave} className="btn btn-primary h-8 px-4 text-[12px]">
              {saving ? '正在保存…' : '保存并立即生效'}
            </button>
          </div>
        )}

        {RULE_GROUPS.map((groupName) => {
          const defs = RULE_DEFS.filter((d) => d.group === groupName)
          return (
            <GlassCard key={groupName} title={groupName} bodyClassName="grid grid-cols-1 gap-3 px-5 pb-5 pt-2 md:grid-cols-2">
              {defs.map((def) => {
                const rawBefore = rulesData.rules_map[def.key]
                const changed = pendingUpdates.some((u) => u.key === def.key)
                return (
                  <div
                    key={def.key}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      changed
                        ? 'border-glow-cyan/45 bg-glow-cyan/[0.06]'
                        : 'border-white/[0.06] bg-space-950/45'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-ink-100">{def.label}</span>
                      {changed && (
                        <span className="font-mono text-[11px] text-glow-cyan">
                          原 {formatRuleValue(def.key, rawBefore)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-ink-500">{def.help}</p>
                    <div className="mt-3 flex items-center gap-2">
                      <input
                        type="number"
                        min={def.min}
                        max={def.max}
                        step={def.step}
                        value={numInputs[def.key] ?? ''}
                        onChange={(e) => setNumInputs((prev) => ({ ...prev, [def.key]: e.target.value }))}
                        className="field h-9 w-36 font-mono text-[14px] font-semibold"
                      />
                      <span className="text-[12.5px] text-ink-300">{def.unit}</span>
                    </div>
                  </div>
                )
              })}
            </GlassCard>
          )
        })}

        {/* 定点维修供应商分工 */}
        <GlassCard
          title="定点维修供应商分工"
          subtitle="非机动车及摩托车按车型大类自动匹配默认合同供应商，保存后同步更新在册车辆归口"
          bodyClassName="px-5 pb-5 pt-2"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(routing).map(([cat, sup]) => {
              const changed = (origRouting[cat] ?? '') !== sup
              return (
                <div
                  key={cat}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                    changed ? 'border-glow-cyan/45 bg-glow-cyan/[0.06]' : 'border-white/[0.06] bg-space-950/45'
                  }`}
                >
                  <span className="text-[13px] font-medium text-ink-100">{cat}</span>
                  <select
                    value={sup}
                    onChange={(e) => setRouting((prev) => ({ ...prev, [cat]: e.target.value }))}
                    className="field h-8 w-28 px-2 text-[12px]"
                  >
                    {nonmotorSuppliers.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              )
            })}
          </div>
        </GlassCard>
      </div>

      {/* 右侧 4 列：规则变更审计日志 */}
      <div className="col-span-12 xl:col-span-4">
        <GlassCard
          title="规则变更审计日志"
          subtitle={`最近 ${rulesData.audit_logs.length} 条真实变更留痕`}
          bodyClassName="px-5 pb-5 pt-2"
        >
          {rulesData.audit_logs.length === 0 ? (
            <EmptyState
              compact
              title="暂无规则修改记录"
              description="当前全部 10 条管控规则均保持初始默认阈值；修改任意规则并保存后，将在此永久留痕。"
            />
          ) : (
            <div className="max-h-[760px] space-y-2.5 overflow-y-auto pr-1">
              {rulesData.audit_logs.map((log) => (
                <div key={log.id} className="rounded-xl border border-white/[0.05] bg-space-950/50 p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-glow-cyan">{ruleLabel(log.rule_key)}</span>
                    <span className="font-mono text-[10.5px] text-ink-500">{fmtDate(log.created_at)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span className="rounded bg-white/[0.05] px-2 py-0.5 text-ink-300">
                      {formatRuleValue(log.rule_key, log.old_value)}
                    </span>
                    <span className="text-ink-500">→</span>
                    <span className="rounded bg-glow-cyan/15 px-2 py-0.5 font-medium text-glow-cyan">
                      {formatRuleValue(log.rule_key, log.new_value)}
                    </span>
                  </div>
                  {log.note && <p className="mt-1.5 text-[11px] text-ink-500">{log.note}</p>}
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  )
}
