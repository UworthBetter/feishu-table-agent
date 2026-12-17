export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-xl bg-space-700/40 ${className}`}>
      <div className="absolute inset-0 animate-scan bg-gradient-to-r from-transparent via-glow-azure/10 to-transparent" />
    </div>
  )
}
