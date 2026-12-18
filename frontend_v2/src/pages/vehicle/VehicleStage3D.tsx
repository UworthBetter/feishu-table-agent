import { fmtFen } from '../../lib/format'
import { useCallback, useEffect, useRef, useState } from 'react'
import { mountScene, type Selection, type View } from './three/scene'
import { resolve3DModel } from './three/modelRegistry'
import { labelOf } from './catalog'

type Props = Omit<Selection, 'playback'> & {
  vehicleId: string
  modelKey: string
  onView: (mode: View) => void
  page: number
  pages: number
  onPage: (to: number) => void
}

export function VehicleStage3D(props: Props) {
  const { vehicleId, modelKey, view, onView, parts, pages, page, onPage, slot, highlights, active } = props
  const scene = useRef<ReturnType<typeof mountScene> | null>(null)
  const slider = useRef<HTMLInputElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const playback = useCallback((progress: number, playing: boolean) => {
    if (slider.current) slider.current.value = String(progress)
    if (play.current) {
      const title = playing ? '暂停' : progress === 1 ? '合拢' : progress === 0 ? '展开' : '继续'
      play.current.textContent = title
      play.current.setAttribute('aria-label', title)
    }
  }, [])
  const [failed, setFailed] = useState(false)
  const split = view === '清单拆解'
  const model = resolve3DModel(modelKey)
  const selected = props.catalog.find((p) => p.name === active)
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  const mount = useCallback(
    (host: HTMLDivElement | null) => {
      if (modelKey === 'unknown' || !host) return
      try {
        scene.current = mountScene(host, modelKey, vehicleId, resolve3DModel(modelKey).archetypeLabel)
        setFailed(false)
      } catch (err) {
        console.error(err)
        setFailed(true)
      }
      return () => {
        scene.current?.destroy()
        scene.current = null
      }
    },
    [modelKey, vehicleId],
  )
  useEffect(() => {
    scene.current?.update({ ...props, playback })
  }, [props, playback])

  const hint = split
    ? props.assemblyView
      ? active || '按清单标注 · 点选部件查看明细'
      : '分解视图 · ' + (active || highlights.map(labelOf).join('、') || '按总成定位示意')
    : view === '报修热度'
      ? '按工单条数着色　橙色 1 条 · 红色 2 条及以上'
      : [slot ? slot + '轮' : '', highlights.map(labelOf).join('、'), active].filter(Boolean).join(' · ') ||
        model.archetypeLabel + ' · 车型示意'
  return (
    <section className={'vh-stage' + (split ? ' vh-split' : '')}>
      <div className="vh-canvas" ref={mount} />
      {failed || modelKey === 'unknown' ? (
        <p className="vh-fallback">
          {failed ? '当前浏览器无法渲染 WebGL，可在左侧查看配件清单' : '车型待确认，暂不显示模型'}
        </p>
      ) : (
        <>
          <div className="vh-controls">
            {(['整车', '透视', '清单拆解', '报修热度'] as View[]).map((n) => (
              <button
                key={n}
                disabled={n === '清单拆解' && !parts.length}
                aria-pressed={view === n}
                onClick={() => (n === '清单拆解' && split ? scene.current?.toggle() : onView(n))}
              >
                {n === '清单拆解' && props.assemblyView ? '爆炸拆解' : n}
              </button>
            ))}
          </div>
          <div className="vh-hint">{hint}</div>
          {fullscreen && (
            <div className="vh-caption">
              <b>{vehicleId}</b>
              <small>{model.archetypeLabel} · 车型示意</small>
            </div>
          )}
          {fullscreen && selected && (
            <aside className="vh-spec" key={selected.name}>
              <div>
                <strong>{selected.name}</strong>
                <small>清单候选 · 在装待核</small>
              </div>
              {selected.rows.map((r) => (
                <div key={r.id}>
                  <span>{r.spec || '规格待核'}</span>
                  <b>{fmtFen(r.unit_price_fen)}</b>
                  <small>
                    {r.supplier} · 第 {r.source_row} 行
                    {r.raw_flags.includes('low_ocr_conf') ? ' · 识别待核' : ''}
                  </small>
                </div>
              ))}
            </aside>
          )}
          {split && (
            <div className="vh-spread">
              {pages > 1 && (
                <button aria-label="上一组配件" disabled={!page} onClick={() => onPage(page - 1)}>
                  ‹
                </button>
              )}
              {pages > 1 && (
                <span>
                  {page + 1} / {pages}
                </span>
              )}
              <button className="vh-play" ref={play} onClick={() => scene.current?.toggle()}>
                暂停
              </button>
              <input
                aria-label="拆解间距"
                type="range"
                min="0"
                max="1"
                step=".01"
                ref={slider}
                defaultValue={0}
                onChange={(e) => scene.current?.seek(Number(e.target.value))}
              />
              {pages > 1 && (
                <button aria-label="下一组配件" disabled={page + 1 === pages} onClick={() => onPage(page + 1)}>
                  ›
                </button>
              )}
            </div>
          )}
          <div className="vh-tools">
            <button aria-label="缩小" onClick={() => scene.current?.zoom(1.16)}>
              −
            </button>
            <button aria-label="放大" onClick={() => scene.current?.zoom(0.85)}>
              ＋
            </button>
            <button
              onClick={() => {
                scene.current?.home()
                if (split) scene.current?.seek(1)
              }}
            >
              复位
            </button>
            <button
              onClick={(e) => {
                if (document.fullscreenElement) void document.exitFullscreen()
                else void e.currentTarget.closest('section')?.requestFullscreen?.()
              }}
            >
              {fullscreen ? '退出全屏' : '全屏'}
            </button>
          </div>
          {!split && <small className="vh-tip">拖动旋转　·　滚轮缩放　·　点选车身查配件</small>}
        </>
      )}
    </section>
  )
}
