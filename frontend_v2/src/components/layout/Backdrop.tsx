/** 深空背景：径向星云 + 缓慢漂移的网格 + 底部地平线辉光（纯 CSS，零运行时开销） */
export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-space-900">
      <div className="absolute inset-0 bg-[radial-gradient(1200px_700px_at_12%_-10%,rgba(51,140,237,0.22),transparent_60%),radial-gradient(900px_600px_at_95%_10%,rgba(94,234,212,0.10),transparent_60%),radial-gradient(1000px_700px_at_50%_120%,rgba(152,135,239,0.12),transparent_60%)]" />
      <div
        className="absolute inset-0 animate-drift opacity-[0.35] [mask-image:radial-gradient(ellipse_at_50%_30%,black_20%,transparent_75%)]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(120,170,255,0.07) 1px, transparent 1px), linear-gradient(90deg, rgba(120,170,255,0.07) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div className="absolute inset-x-0 bottom-0 h-[40vh] bg-gradient-to-t from-space-950 to-transparent" />
      <div className="absolute left-1/2 top-0 h-px w-[70vw] -translate-x-1/2 bg-gradient-to-r from-transparent via-glow-cyan/40 to-transparent" />
    </div>
  )
}
