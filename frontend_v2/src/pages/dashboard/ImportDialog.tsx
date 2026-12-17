import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '../../api/client'
import type { ExcelImportResponse } from '../../api/types'
import { IconAlert, IconCheck, IconClose, IconRefresh, IconUpload } from '../../components/ui/Icons'

const SUMMARY_LABELS: Record<string, string> = {
  vehicles_add: '新增车辆',
  vehicles_update: '更新车辆',
  orgs_add: '新增组织',
  orgs_update: '更新组织',
  catalog_add: '新增价目',
  catalog_update: '更新价目',
  rules_update: '更新规则',
}
const FORMAT_LABELS: Record<string, string> = { standard_16col: '标准 16 列明细表', full: '全量 6-Sheet 台账' }

type Stage = 'pick' | 'previewing' | 'preview' | 'committing' | 'done'

interface Props {
  open: boolean
  onClose: () => void
  onCommitted: (res: ExcelImportResponse) => void
}

export function ImportDialog({ open, onClose, onCommitted }: Props) {
  const [file, setFile] = useState<File | null>(null)
  const [format, setFormat] = useState<'auto' | 'standard_16col' | 'full'>('auto')
  const [stage, setStage] = useState<Stage>('pick')
  const [preview, setPreview] = useState<ExcelImportResponse | null>(null)
  const [result, setResult] = useState<ExcelImportResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drag, setDrag] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const reset = () => {
    setFile(null)
    setStage('pick')
    setPreview(null)
    setResult(null)
    setError(null)
  }
  const close = () => {
    if (stage === 'previewing' || stage === 'committing') return
    reset()
    onClose()
  }

  const runPreview = async (f: File) => {
    setFile(f)
    setError(null)
    setStage('previewing')
    try {
      const res = await api.importExcel(f, { format, dry_run: true })
      setPreview(res)
      setStage('preview')
    } catch (e) {
      setError((e as Error).message)
      setStage('pick')
    }
  }

  const commit = async () => {
    if (!file || !preview) return
    setStage('committing')
    setError(null)
    try {
      const res = await api.importExcel(file, { format: preview.format, dry_run: false, note: `看板导入：${file.name}` })
      setResult(res)
      setStage('done')
      onCommitted(res)
    } catch (e) {
      setError((e as Error).message)
      setStage('preview')
    }
  }

  const summary = (result ?? preview)?.summary ?? {}
  const warnings = (result ?? preview)?.warnings ?? []
  const totalChanges = Object.values(summary).reduce((s, v) => s + (v || 0), 0)

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center bg-space-950/70 p-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && close()}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
            className="glass-strong w-full max-w-[560px] p-6"
          >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h3 className="section-title">导入 Excel</h3>
                <p className="mt-1 pl-[13px] text-xs text-ink-500">先预览差异（dry-run），确认后再事务写入数据库</p>
              </div>
              <button type="button" onClick={close} className="grid h-8 w-8 place-items-center rounded-lg text-ink-500 hover:bg-white/5 hover:text-ink-100" aria-label="关闭">
                <IconClose size={16} />
              </button>
            </div>

            {(stage === 'pick' || stage === 'previewing') && (
              <>
                <div className="mb-3 flex items-center gap-2 text-[12px] text-ink-500">
                  识别格式
                  {(['auto', 'standard_16col', 'full'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setFormat(f)}
                      className={`rounded-lg px-2.5 py-1 transition-colors ${format === f ? 'bg-glow-azure/20 text-ink-100 ring-1 ring-glow-cyan/25' : 'hover:text-ink-300'}`}
                    >
                      {f === 'auto' ? '自动识别' : FORMAT_LABELS[f]}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={stage === 'previewing'}
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setDrag(true)
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault()
                    setDrag(false)
                    const f = e.dataTransfer.files?.[0]
                    if (f) void runPreview(f)
                  }}
                  className={`flex h-44 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed transition-all ${
                    drag ? 'border-glow-cyan/70 bg-glow-cyan/[0.06]' : 'border-glow-azure/25 bg-space-850/40 hover:border-glow-cyan/45'
                  }`}
                >
                  {stage === 'previewing' ? (
                    <>
                      <IconRefresh size={24} className="animate-spin text-glow-cyan" />
                      <span className="text-sm text-ink-300">正在解析 {file?.name} …</span>
                    </>
                  ) : (
                    <>
                      <span className="grid h-12 w-12 place-items-center rounded-full bg-glow-azure/10 text-glow-cyan ring-1 ring-glow-cyan/25">
                        <IconUpload size={22} />
                      </span>
                      <span className="text-sm text-ink-300">点击选择或拖拽 .xlsx 文件到此处</span>
                      <span className="text-[11px] text-ink-500">支持本系统导出的 16 列标准表 / 全量台账</span>
                    </>
                  )}
                </button>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void runPreview(f)
                  }}
                />
              </>
            )}

            {(stage === 'preview' || stage === 'committing' || stage === 'done') && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl bg-space-850/60 px-4 py-3 text-[13px]">
                  <span className="truncate text-ink-100">{file?.name}</span>
                  <span className="chip bg-glow-azure/15 text-glow-cyan">{FORMAT_LABELS[(result ?? preview)!.format] ?? (result ?? preview)!.format}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {Object.entries(summary).map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-white/[0.04] bg-space-850/40 px-3 py-2.5">
                      <div className="text-[11px] text-ink-500">{SUMMARY_LABELS[k] ?? k}</div>
                      <div className={`text-xl font-semibold tabular-nums ${v ? 'text-glow-cyan' : 'text-ink-500'}`}>{v}</div>
                    </div>
                  ))}
                </div>
                {warnings.length > 0 && (
                  <div className="max-h-36 overflow-y-auto rounded-xl border border-state-warn/20 bg-state-warn/[0.05] px-3 py-2 text-[12px] text-[#ffd76a]">
                    {warnings.map((w, i) => (
                      <div key={i} className="flex gap-2 py-0.5">
                        <IconAlert size={13} className="mt-0.5 shrink-0" /> {w}
                      </div>
                    ))}
                  </div>
                )}
                {stage === 'done' && (
                  <div className="flex items-center gap-2 rounded-xl bg-state-good/10 px-4 py-3 text-[13px] text-[#7ee2a0]">
                    <IconCheck size={16} /> 已事务写入数据库并记录审计日志，看板已刷新
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  {stage !== 'done' ? (
                    <>
                      <button type="button" className="btn btn-ghost" onClick={reset} disabled={stage === 'committing'}>
                        重新选择
                      </button>
                      <button type="button" className="btn btn-primary" onClick={commit} disabled={stage === 'committing' || totalChanges === 0}>
                        {stage === 'committing' && <IconRefresh size={15} className="animate-spin" />}
                        {totalChanges === 0 ? '无差异，无需导入' : `确认导入 ${totalChanges} 项变更`}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={close}>
                      完成
                    </button>
                  )}
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-state-critical/25 bg-state-critical/[0.07] px-3 py-2.5 text-[12px] text-[#ff8aa0]">
                <IconAlert size={14} className="mt-0.5 shrink-0" /> {error}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
