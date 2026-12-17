import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { api } from '../../api/client'
import type { ChangeAction, ChatMessage, PendingDraft } from '../../api/types'
import { IconClose } from '../../components/ui/Icons'
import { ACTION_LABEL, type IndexedPanorama, type QuickActionContext } from './model'

interface Props {
  index: IndexedPanorama
  initialContext: QuickActionContext | null
  activeDraft: PendingDraft | null
  committing: boolean
  onPreviewDraft: (draft: PendingDraft) => void
  onCommitDraft: (draftId: string) => void
  onCancelDraft: () => void
  onFocusDraft: () => void
  onClose: () => void
}

const STUDIO_ACTIONS: { key: ChangeAction; label: string }[] = [
  { key: 'transfer_vehicle', label: '调拨车辆' },
  { key: 'rename_org', label: '项目改名 / 调板块' },
  { key: 'create_org', label: '新增项目' },
  { key: 'merge_org', label: '合并项目' },
  { key: 'dissolve_org', label: '解散项目' },
  { key: 'buy_vehicle', label: '新购车辆' },
  { key: 'scrap_vehicle', label: '车辆报废' },
]

function DraftCard({
  draft,
  committing,
  onCommit,
  onCancel,
  onFocus,
}: {
  draft: PendingDraft
  committing: boolean
  onCommit: () => void
  onCancel: () => void
  onFocus: () => void
}) {
  const p = draft.preview
  return (
    <div className="rounded-xl border border-glow-cyan/40 bg-glow-cyan/[0.06] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="chip bg-glow-cyan/20 text-glow-cyan">{ACTION_LABEL[draft.action] ?? draft.action}</span>
        <span className="text-[11px] text-state-warn">待管理员确认</span>
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-ink-100">{p.impact_summary}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onFocus} className="btn btn-ghost h-8 px-2.5 text-[11.5px]">
          在节点图查看影响
        </button>
        <button
          type="button"
          disabled={committing}
          onClick={onCommit}
          className="btn btn-primary h-8 flex-1 text-[12px]"
        >
          {committing ? '提交中…' : '确认并正式落库'}
        </button>
        <button
          type="button"
          disabled={committing}
          onClick={onCancel}
          className="btn btn-ghost h-8 px-2.5 text-[11.5px]"
        >
          取消
        </button>
      </div>
    </div>
  )
}

export function ChangeStudio({
  index,
  initialContext,
  activeDraft,
  committing,
  onPreviewDraft,
  onCommitDraft,
  onCancelDraft,
  onFocusDraft,
  onClose,
}: Props) {
  const activeOrgs = useMemo(() => index.allOrgs.filter((o) => o.status === 'active'), [index.allOrgs])
  const activeVehicles = useMemo(() => index.allVehicles.filter((v) => v.status === 'active'), [index.allVehicles])
  const deptNames = useMemo(() => [...new Set(index.allDepts.map((d) => d.dept))], [index.allDepts])
  const divNames = useMemo(() => [...new Set(index.divisions.map((d) => d.division))], [index.divisions])

  const [tab, setTab] = useState<'form' | 'chat'>('form')
  const [action, setAction] = useState<ChangeAction>(initialContext?.action ?? 'transfer_vehicle')
  const [splitStepInfo, setSplitStepInfo] = useState<string | null>(
    initialContext?.splitMode ? '项目拆分共两步：第 1 步先新增拆分后的目标项目，落库后第 2 步将指定车辆调拨过去。' : null,
  )

  // 表单字段
  const [vehicleId, setVehicleId] = useState(initialContext?.vehicleId ?? activeVehicles[0]?.vehicle_id ?? '')
  const [orgId, setOrgId] = useState(initialContext?.orgId ?? activeOrgs[0]?.org_id ?? '')
  const [targetOrgId, setTargetOrgId] = useState(activeOrgs[1]?.org_id ?? activeOrgs[0]?.org_id ?? '')
  const [division, setDivision] = useState(divNames[0] ?? '社区服务事业部')
  const [dept, setDept] = useState(deptNames[0] ?? '市容板块')
  const [projectName, setProjectName] = useState('')
  const [aliases, setAliases] = useState('')
  const [newVehicleId, setNewVehicleId] = useState('')
  const [newVehicleType, setNewVehicleType] = useState('电动三轮清运车')
  const [perVehicleSplit, setPerVehicleSplit] = useState(false)
  const [perVehicleMap, setPerVehicleMap] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // 对话字段
  const [chatInput, setChatInput] = useState('')
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([])
  const [chatBusy, setChatBusy] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)

  useEffect(() => {
    if (!initialContext) return
    setTab('form')
    setAction(initialContext.action)
    if (initialContext.vehicleId) setVehicleId(initialContext.vehicleId)
    if (initialContext.orgId) setOrgId(initialContext.orgId)
    setSplitStepInfo(
      initialContext.splitMode ? '项目拆分共两步：第 1 步先新增拆分后的目标项目，落库后第 2 步将指定车辆调拨过去。' : null,
    )
    setFormError(null)
  }, [initialContext])

  const selectedSourceOrg = index.orgById.get(orgId)
  const dissolveActiveVehicles = useMemo(
    () => (selectedSourceOrg ? selectedSourceOrg.vehicles.filter((v) => v.status === 'active') : []),
    [selectedSourceOrg],
  )

  const samplePrompts = useMemo(() => {
    const v0 = activeVehicles[0]?.vehicle_id
    const o0 = activeOrgs[0]?.project_name
    const o1 = activeOrgs[1]?.project_name
    const list: string[] = []
    if (v0 && o1) list.push(`把 ${v0} 调拨到 ${o1}，先预览影响。`)
    if (o0) list.push(`在市容板块下新增项目「永联南区环卫」，先预览。`)
    if (v0) list.push(`查询 ${v0} 当前归属与近期维修情况。`)
    return list
  }, [activeVehicles, activeOrgs])

  const handleGeneratePreview = async () => {
    setFormError(null)
    let params: Record<string, unknown> = {}
    if (action === 'transfer_vehicle') {
      if (!vehicleId || !targetOrgId) {
        setFormError('请选择要调拨的车辆和目标项目')
        return
      }
      params = { vehicle_id: vehicleId, to_org_id: targetOrgId, note }
    } else if (action === 'rename_org') {
      if (!orgId || !projectName.trim()) {
        setFormError('请选择原项目并填写新名称')
        return
      }
      params = { org_id: orgId, new_project_name: projectName.trim(), new_dept: dept, note }
    } else if (action === 'create_org') {
      if (!dept.trim() || !projectName.trim()) {
        setFormError('请填写所属板块和新项目名称')
        return
      }
      params = { division, dept: dept.trim(), project_name: projectName.trim(), aliases, note }
    } else if (action === 'merge_org') {
      if (!orgId || !targetOrgId || orgId === targetOrgId) {
        setFormError('请选择不同的源项目和承接目标项目')
        return
      }
      params = { source_org_id: orgId, target_org_id: targetOrgId, note }
    } else if (action === 'dissolve_org') {
      if (!orgId) {
        setFormError('请选择要解散的项目')
        return
      }
      if (perVehicleSplit) {
        const map: Record<string, string> = {}
        for (const v of dissolveActiveVehicles) {
          map[v.vehicle_id] = perVehicleMap[v.vehicle_id] || targetOrgId
        }
        params = { org_id: orgId, transfer_to_org_id: targetOrgId, vehicle_transfers: map, note }
      } else {
        params = { org_id: orgId, transfer_to_org_id: targetOrgId, note }
      }
    } else if (action === 'buy_vehicle') {
      if (!newVehicleId.trim() || !newVehicleType.trim() || !orgId) {
        setFormError('请填写新车编号/车牌、车型和归属项目')
        return
      }
      params = {
        id: newVehicleId.trim(),
        vehicle_type: newVehicleType.trim(),
        org_id: orgId,
        note,
      }
    } else if (action === 'scrap_vehicle') {
      if (!vehicleId) {
        setFormError('请选择要报废归档的车辆')
        return
      }
      params = { vehicle_id: vehicleId, reason: note || '车辆报废归档' }
    }

    setPreviewBusy(true)
    try {
      const res = await api.previewChange({ action, params })
      onPreviewDraft(res.draft)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '生成预演失败')
    } finally {
      setPreviewBusy(false)
    }
  }

  const handleSendChat = async (textOverride?: string) => {
    const msg = (textOverride ?? chatInput).trim()
    if (!msg || chatBusy) return
    setChatError(null)
    const nextHistory: ChatMessage[] = [...chatHistory, { role: 'user', content: msg }]
    setChatHistory(nextHistory)
    if (!textOverride) setChatInput('')
    setChatBusy(true)
    try {
      const res = await api.agentChat({ message: msg, history: chatHistory, allow_web_search: false })
      setChatHistory([...nextHistory, { role: 'assistant', content: res.reply }])
      if (res.pending_drafts.length > 0) {
        onPreviewDraft(res.pending_drafts[0])
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : '智能助手暂时不可用，请改用上方「快捷调整」')
    } finally {
      setChatBusy(false)
    }
  }

  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 24 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="glass-strong absolute bottom-3 right-3 top-3 z-30 flex w-[420px] flex-col overflow-hidden !bg-[linear-gradient(160deg,rgba(14,28,58,0.99),rgba(6,13,30,0.99))]"
    >
      <header className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
        <div>
          <h3 className="text-[15px] font-semibold text-ink-100">组织与车辆调整</h3>
          <p className="mt-0.5 text-[11px] text-ink-500">先在节点图上高亮预演影响，确认后再写入台账</p>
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

      {/* 模式切换 */}
      <div className="flex gap-1.5 border-b border-white/[0.05] px-5 py-2.5">
        <button
          type="button"
          onClick={() => setTab('form')}
          className={`flex-1 rounded-xl py-1.5 text-[12.5px] font-medium transition-colors ${
            tab === 'form' ? 'bg-glow-azure/25 text-ink-100 ring-1 ring-glow-cyan/30' : 'text-ink-500 hover:text-ink-300'
          }`}
        >
          快捷表单调整
        </button>
        <button
          type="button"
          onClick={() => setTab('chat')}
          className={`flex-1 rounded-xl py-1.5 text-[12.5px] font-medium transition-colors ${
            tab === 'chat' ? 'bg-glow-azure/25 text-ink-100 ring-1 ring-glow-cyan/30' : 'text-ink-500 hover:text-ink-300'
          }`}
        >
          自然语言指令
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {activeDraft && (
          <DraftCard
            draft={activeDraft}
            committing={committing}
            onCommit={() => onCommitDraft(activeDraft.draft_id)}
            onCancel={onCancelDraft}
            onFocus={onFocusDraft}
          />
        )}

        {tab === 'form' ? (
          <div className="space-y-3">
            {splitStepInfo && (
              <div className="rounded-xl border border-glow-azure/30 bg-glow-azure/10 px-3 py-2 text-[11.5px] leading-relaxed text-ink-100">
                {splitStepInfo}
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[11px] text-ink-500">选择调整类型</label>
              <div className="grid grid-cols-2 gap-1.5">
                {STUDIO_ACTIONS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setAction(item.key)
                      setSplitStepInfo(null)
                      setFormError(null)
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors ${
                      action === item.key
                        ? 'bg-glow-cyan/15 font-medium text-glow-cyan ring-1 ring-glow-cyan/35'
                        : 'bg-white/[0.03] text-ink-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setAction('create_org')
                    setSplitStepInfo('项目拆分共两步：第 1 步先新增拆分后的新项目，落库后第 2 步再调拨车辆（或解散原项目分车转出）。')
                    setFormError(null)
                  }}
                  className="rounded-lg bg-white/[0.03] px-2.5 py-1.5 text-left text-[12px] text-ink-300 hover:bg-white/[0.06]"
                >
                  拆分项目（两步引导）
                </button>
              </div>
            </div>

            {(action === 'transfer_vehicle' || action === 'scrap_vehicle') && (
              <div>
                <label className="mb-1 block text-[11px] text-ink-500">选择在用车辆</label>
                <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="field w-full">
                  {activeVehicles.map((v) => (
                    <option key={v.vehicle_id} value={v.vehicle_id}>
                      {v.vehicle_id}（{v.projectName} · {v.vehicle_type}）
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(action === 'rename_org' || action === 'merge_org' || action === 'dissolve_org' || action === 'buy_vehicle') && (
              <div>
                <label className="mb-1 block text-[11px] text-ink-500">
                  {action === 'buy_vehicle' ? '新车归属项目' : action === 'merge_org' ? '被合并的源项目' : '目标项目'}
                </label>
                <select value={orgId} onChange={(e) => setOrgId(e.target.value)} className="field w-full">
                  {activeOrgs.map((o) => (
                    <option key={o.org_id} value={o.org_id}>
                      {o.dept} / {o.project_name}（{o.vehicle_count} 辆）
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(action === 'transfer_vehicle' || action === 'merge_org' || action === 'dissolve_org') && (
              <div>
                <label className="mb-1 block text-[11px] text-ink-500">
                  {action === 'dissolve_org' ? '默认接收车辆的目标项目' : '目标项目'}
                </label>
                <select value={targetOrgId} onChange={(e) => setTargetOrgId(e.target.value)} className="field w-full">
                  {activeOrgs
                    .filter((o) => action === 'transfer_vehicle' || o.org_id !== orgId)
                    .map((o) => (
                      <option key={o.org_id} value={o.org_id}>
                        {o.dept} / {o.project_name}（{o.vehicle_count} 辆）
                      </option>
                    ))}
                </select>
              </div>
            )}

            {action === 'dissolve_org' && dissolveActiveVehicles.length > 0 && (
              <div className="rounded-xl border border-white/[0.06] bg-space-950/50 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-[12px] text-ink-100">
                  <input
                    type="checkbox"
                    checked={perVehicleSplit}
                    onChange={(e) => setPerVehicleSplit(e.target.checked)}
                    className="accent-glow-cyan"
                  />
                  按车辆分别指定接收项目（共 {dissolveActiveVehicles.length} 辆在用车）
                </label>
                {perVehicleSplit && (
                  <div className="mt-2.5 max-h-44 space-y-2 overflow-y-auto pr-1">
                    {dissolveActiveVehicles.map((v) => (
                      <div key={v.vehicle_id} className="flex items-center gap-2 text-[11.5px]">
                        <span className="w-24 shrink-0 truncate font-mono text-ink-100">{v.vehicle_id}</span>
                        <select
                          value={perVehicleMap[v.vehicle_id] || targetOrgId}
                          onChange={(e) => setPerVehicleMap({ ...perVehicleMap, [v.vehicle_id]: e.target.value })}
                          className="field h-7 flex-1 px-2 text-[11px]"
                        >
                          {activeOrgs
                            .filter((o) => o.org_id !== orgId)
                            .map((o) => (
                              <option key={o.org_id} value={o.org_id}>
                                {o.project_name}
                              </option>
                            ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {action === 'create_org' && (
              <div>
                <label className="mb-1 block text-[11px] text-ink-500">所属事业部</label>
                <select value={division} onChange={(e) => setDivision(e.target.value)} className="field w-full">
                  {divNames.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(action === 'create_org' || action === 'rename_org') && (
              <>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">所属业务板块</label>
                  <input
                    type="text"
                    value={dept}
                    onChange={(e) => setDept(e.target.value)}
                    list="pano-dept-list"
                    className="field w-full"
                    placeholder="如 市容板块"
                  />
                  <datalist id="pano-dept-list">
                    {deptNames.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">
                    {action === 'rename_org' ? '新项目名称' : '新项目名称'}
                  </label>
                  <input
                    type="text"
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    className="field w-full"
                    placeholder="请输入项目名称"
                  />
                </div>
              </>
            )}

            {action === 'create_org' && (
              <div>
                <label className="mb-1 block text-[11px] text-ink-500">别名 / 曾用名（选填，逗号分隔）</label>
                <input
                  type="text"
                  value={aliases}
                  onChange={(e) => setAliases(e.target.value)}
                  className="field w-full"
                  placeholder="例如 环卫片区"
                />
              </div>
            )}

            {action === 'buy_vehicle' && (
              <>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">贴码编号或车牌号</label>
                  <input
                    type="text"
                    value={newVehicleId}
                    onChange={(e) => setNewVehicleId(e.target.value)}
                    className="field w-full"
                    placeholder="如 浅蓝88 或 苏E12345"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-ink-500">车辆类型</label>
                  <input
                    type="text"
                    value={newVehicleType}
                    onChange={(e) => setNewVehicleType(e.target.value)}
                    className="field w-full"
                    placeholder="如 电动三轮清运车"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-[11px] text-ink-500">调整说明 / 依据（选填）</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="field w-full"
                placeholder="记录调整原因，写入变更台账"
              />
            </div>

            {formError && <p className="text-[12px] text-state-critical">{formError}</p>}

            <button
              type="button"
              disabled={previewBusy}
              onClick={handleGeneratePreview}
              className="btn btn-primary w-full"
            >
              {previewBusy ? '正在生成影响预演…' : '在节点图预演影响'}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {samplePrompts.map((sp, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSendChat(sp)}
                  className="rounded-lg border border-glow-azure/25 bg-glow-azure/10 px-2.5 py-1 text-left text-[11px] text-ink-300 hover:border-glow-cyan/45 hover:text-ink-100"
                >
                  {sp}
                </button>
              ))}
            </div>

            <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl border border-white/[0.05] bg-space-950/50 p-3">
              {chatHistory.length === 0 ? (
                <p className="text-[12px] leading-relaxed text-ink-500">
                  可直接用自然语言下达调整需求（如调拨车辆、合并或解散项目、新增项目），系统会先生成画布预演草稿，不会直接改动正式台账。
                </p>
              ) : (
                chatHistory.map((m, i) => (
                  <div
                    key={i}
                    className={`rounded-xl px-3 py-2 text-[12px] leading-relaxed ${
                      m.role === 'user'
                        ? 'ml-6 bg-glow-azure/20 text-ink-100'
                        : 'mr-4 border border-white/[0.05] bg-space-900/80 text-ink-300'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.content}</div>
                  </div>
                ))
              )}
              {chatBusy && <p className="text-[11.5px] text-glow-cyan">智能助手分析与预演中…</p>}
            </div>

            {chatError && <p className="text-[12px] text-state-critical">{chatError}</p>}

            <div className="flex gap-2">
              <textarea
                rows={2}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSendChat()
                  }
                }}
                placeholder="输入组织或车辆调整指令，回车发送…"
                className="field h-auto flex-1 py-2 text-[12.5px]"
              />
              <button
                type="button"
                disabled={chatBusy || !chatInput.trim()}
                onClick={() => void handleSendChat()}
                className="btn btn-primary h-auto px-4"
              >
                发送
              </button>
            </div>
          </div>
        )}
      </div>
    </motion.aside>
  )
}
