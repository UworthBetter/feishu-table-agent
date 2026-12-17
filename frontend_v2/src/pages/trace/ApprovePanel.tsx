import { useState } from 'react'
import { api } from '../../api/client'
import type { RepairOrder } from '../../api/types'
import { approvalLabel } from './model'

const REVIEWER_KEY = 'fv2.reviewer'

/** 就地审批：POST /api/v2/orders/{id}/approve */
export function ApprovePanel({ order, onApproved, compact }: { order: RepairOrder; onApproved: (o: RepairOrder) => void; compact?: boolean }) {
  const [reviewer, setReviewer] = useState(() => localStorage.getItem(REVIEWER_KEY) ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<null | 'approved' | 'rejected'>(null)
  const [err, setErr] = useState<string | null>(null)
  const decided = order.approval_status === 'approved' || order.approval_status === 'rejected'

  async function submit(decision: 'approved' | 'rejected') {
    setBusy(decision)
    setErr(null)
    try {
      localStorage.setItem(REVIEWER_KEY, reviewer)
      const res = await api.approveOrder(order.id, { decision, reviewer, note })
      onApproved(res.order)
      setNote('')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={compact ? 'flex flex-wrap items-center gap-2' : 'space-y-2.5'}>
      <div className={compact ? 'flex min-w-0 flex-1 gap-2' : 'grid grid-cols-2 gap-2'}>
        <input className={`field ${compact ? 'h-9 w-20 shrink-0' : ''}`} placeholder="审批人" value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
        <input className={`field ${compact ? 'h-9 min-w-[100px] flex-1' : ''}`} placeholder="审批意见（选填）" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="flex shrink-0 gap-2">
        <button disabled={!!busy} onClick={() => submit('approved')} className={`btn whitespace-nowrap flex-1 border border-state-good/40 bg-state-good/15 text-state-good hover:bg-state-good/25 ${compact ? 'h-9 px-3' : ''}`}>
          {busy === 'approved' ? '提交中…' : decided ? '改为放行' : '放行'}
        </button>
        <button disabled={!!busy} onClick={() => submit('rejected')} className={`btn whitespace-nowrap flex-1 border border-state-critical/40 bg-state-critical/10 text-state-critical hover:bg-state-critical/20 ${compact ? 'h-9 px-3' : ''}`}>
          {busy === 'rejected' ? '提交中…' : decided ? '改为驳回' : '驳回'}
        </button>
      </div>
      {!compact && <p className="text-[11px] text-ink-500">当前：{approvalLabel(order.approval_status)} · 审批结果将记入本单留痕</p>}
      {err && <p className="text-[11.5px] text-state-critical">{err}</p>}
    </div>
  )
}
