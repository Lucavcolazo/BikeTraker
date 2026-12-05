import { useEffect, useRef, useState, type ReactNode } from 'react'
import { animate, motion, AnimatePresence, useInView } from 'motion/react'
import { X } from 'lucide-react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export function Card({ children, className, delay = 0, onClick }: { children: ReactNode; className?: string; delay?: number; onClick?: () => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: [0.22, 1, 0.36, 1] }}
      onClick={onClick}
      className={cx('rounded-2xl border border-line bg-panel/80 backdrop-blur-sm', onClick && 'cursor-pointer transition-colors hover:border-line-2', className)}
    >
      {children}
    </motion.div>
  )
}

export function CountUp({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const prev = useRef(0)
  useEffect(() => {
    if (!inView || !ref.current) return
    const node = ref.current
    const c = animate(prev.current, value, {
      duration: 1.1,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => { node.textContent = v.toLocaleString('es-AR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) },
    })
    prev.current = value
    return () => c.stop()
  }, [value, decimals, inView])
  return <span ref={ref} className={cx('tnum', className)}>0</span>
}

export function Stat({ label, value, unit, decimals = 0, sub, accent, icon }: { label: string; value: number; unit?: string; decimals?: number; sub?: ReactNode; accent?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-mute">
        {icon}
        {label}
      </div>
      <div className="flex items-baseline gap-1">
        <CountUp value={value} decimals={decimals} className="font-display text-[28px] font-semibold leading-none" />
        {unit && <span className="text-sm text-mute">{unit}</span>}
      </div>
      {sub && <div className="text-xs text-mute" style={accent ? { color: accent } : undefined}>{sub}</div>}
    </div>
  )
}

export function Bar({ pct, color = 'var(--color-volt)', className, delay = 0.1 }: { pct: number; color?: string; className?: string; delay?: number }) {
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]', className)}>
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, Math.max(0, pct * 100))}%` }}
        transition={{ duration: 0.9, delay, ease: [0.22, 1, 0.36, 1] }}
      />
    </div>
  )
}

export function Ring({ pct, size = 120, stroke = 10, color = 'var(--color-volt)', children }: { pct: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / 0.06)" strokeWidth={stroke} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - Math.min(1, Math.max(0, pct))) }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  )
}

export function Button({ children, onClick, variant = 'ghost', className, type = 'button', disabled }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'danger' | 'soft'; className?: string; type?: 'button' | 'submit'; disabled?: boolean }) {
  const v = {
    primary: 'bg-volt text-black hover:bg-[#f4efe4] font-semibold',
    ghost: 'border border-line text-ink hover:bg-white/[0.04] hover:border-line-2',
    soft: 'bg-white/[0.05] text-ink hover:bg-white/[0.08]',
    danger: 'border border-hr/30 text-hr hover:bg-hr/10',
  }[variant]
  return (
    <button type={type} disabled={disabled} onClick={onClick} className={cx('inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm transition active:scale-[0.97] disabled:opacity-40', v, className)}>
      {children}
    </button>
  )
}

export function Chip({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span
      className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium', className)}
      style={{ color: color ? `color-mix(in srgb, ${color} 72%, white)` : 'var(--color-mute)', background: color ? `color-mix(in srgb, ${color} 14%, transparent)` : 'rgb(255 255 255 / 0.05)' }}
    >
      {children}
    </span>
  )
}

export function SectionTitle({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cx('mb-4 flex items-center justify-between gap-3', className)}>
      <h3 className="text-sm font-medium text-mute">{children}</h3>
      {right}
    </div>
  )
}

export function PageHeader({ eyebrow, title, right }: { eyebrow?: string; title: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-volt-ink">{eyebrow}</div>}
        <h1 className="font-display text-3xl font-semibold md:text-[40px] md:leading-[1.05]">{title}</h1>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  )
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-volt/10 text-volt-ink">{icon}</div>
      <div className="font-display text-lg font-semibold">{title}</div>
      {text && <p className="max-w-sm text-sm text-mute">{text}</p>}
      {action}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[2000] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={onClose}>
          <motion.div
            className={cx('max-h-[90dvh] w-full overflow-y-auto rounded-2xl border border-line-2 bg-panel p-6 shadow-2xl', wide ? 'max-w-2xl' : 'max-w-md')}
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">{title}</h2>
              <button onClick={onClose} className="rounded-lg p-1.5 text-mute hover:bg-white/5 hover:text-ink" aria-label="Cerrar">
                <X size={18} />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-mute">{label}</span>
      {children}
      {hint && <span className="text-[11px] text-dim">{hint}</span>}
    </label>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="relative inline-flex rounded-xl border border-line bg-panel-2 p-0.5">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx('relative z-10 rounded-[10px] px-3 py-1.5 text-xs font-medium transition-colors', value === o.value ? 'text-black' : 'text-mute hover:text-ink')}>
          {value === o.value && <motion.span layoutId={`seg-${options.map((x) => x.value).join()}`} className="absolute inset-0 -z-10 rounded-[10px] bg-volt" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function ChartTip({ active, payload, label, fmt, labelFmt }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-line-2 bg-panel-2/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      {label !== undefined && <div className="mb-1 text-mute">{labelFmt ? labelFmt(label) : label}</div>}
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.stroke || p.fill }} />
          <span className="text-mute">{p.name}</span>
          <span className="ml-auto pl-3 font-medium tnum">{fmt ? fmt(p.value, p.dataKey) : p.value}</span>
        </div>
      ))}
    </div>
  )
}

export function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v)
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t) }, [v, ms])
  return d
}
