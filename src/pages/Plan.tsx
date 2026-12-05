import { useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { BookOpen, Check, CircleDashed, Dumbbell, FileSpreadsheet, Moon, Pencil, Plus, Trash2, X, AlertTriangle, EyeOff } from 'lucide-react'
import type { Plan, PlanDay } from '../lib/types'
import { useStore } from '../lib/store'
import { importPlanFile, planRange, planWeeks, rules, WEEK_TYPE_COLOR } from '../lib/plan'
import { kmByDay, ridesOnly } from '../lib/metrics'
import { addDays, dow, km, shortDate, today, uid, weekStart } from '../lib/format'
import { Bar, Button, Card, Chip, Field, Modal, PageHeader, SectionTitle, cx } from '../components/ui'

const COLORS = ['#e6dfcf', '#5cc8ff', '#ffb547', '#a78bfa', '#ff5d4a', '#4ee0b0']

export default function PlanPage() {
  const { state, update, toast } = useStore()
  const { plans } = state
  const t = today()
  const current = plans.find((p) => { const r = planRange(p); return r.start <= t && r.end >= t })
  const upcoming = [...plans].sort((a, b) => planRange(a).start.localeCompare(planRange(b).start)).find((p) => planRange(p).end >= t)
  const [sel, setSel] = useState<string>(current?.id ?? upcoming?.id ?? plans[0]?.id ?? '')
  const [editing, setEditing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [del, setDel] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const plan = plans.find((p) => p.id === sel) ?? plans[0]
  const real = useMemo(() => kmByDay(ridesOnly(state.activities)), [state.activities])

  const setPlan = (fn: (p: Plan) => Plan) => update((s) => ({ ...s, plans: s.plans.map((p) => (p.id === plan.id ? fn(p) : p)) }))
  const setDay = (date: string, patch: Partial<PlanDay>) => setPlan((p) => ({ ...p, days: p.days.map((d) => (d.date === date ? { ...d, ...patch } : d)) }))

  async function onImport(f: File) {
    try {
      const p = await importPlanFile(f)
      p.color = COLORS[plans.length % COLORS.length]
      update((s) => ({ ...s, plans: [...s.plans, p] }))
      setSel(p.id)
      toast(`Plan «${p.name}» importado: ${p.days.length} días`)
    } catch (e) { toast((e as Error).message, 'err') }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Tu guía de entrenamiento"
        title="Planes"
        right={<>
          <Button onClick={() => fileRef.current?.click()}><FileSpreadsheet size={16} /> Importar Excel</Button>
          <Button variant="primary" onClick={() => setCreating(true)}><Plus size={16} /> Nuevo plan</Button>
          <input ref={fileRef} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onImport(f); e.target.value = '' }} />
        </>}
      />

      {/* Plan tabs */}
      <div className="mb-5 flex gap-2 overflow-x-auto pb-1">
        {plans.map((p) => {
          const r = planRange(p)
          const on = p.id === plan?.id
          const toggle = () => update((s) => ({ ...s, plans: s.plans.map((x) => (x.id === p.id ? { ...x, active: !x.active } : x)) }))
          return (
            <div key={p.id} className={cx('relative flex min-w-[250px] items-start gap-3 rounded-2xl border px-4 py-3 transition', on ? 'border-line-2 bg-panel-2' : 'border-line bg-panel/60 hover:border-line-2')}>
              {on && <motion.span layoutId="plan-tab" className="absolute inset-x-4 -bottom-px h-[2px] rounded-full" style={{ background: p.color }} />}
              <button onClick={() => { setSel(p.id); setEditing(false) }} className={cx('flex flex-1 flex-col items-start gap-1 text-left', !p.active && 'opacity-50')}>
                <span className="flex items-center gap-2 text-sm font-medium"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
                <span className="text-xs text-mute">{r.start ? `${shortDate(r.start)} → ${shortDate(r.end)}` : 'Sin días'}{p.active && r.start && r.start <= t && r.end >= t && <span className="ml-2 text-volt-ink">● en curso</span>}{!p.active && ' · desactivado'}</span>
              </button>
              <Switch on={p.active} onChange={toggle} label={p.active ? 'Desactivar plan' : 'Activar plan'} />
            </div>
          )
        })}
      </div>

      {plan ? (
        <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
          <div className="grid gap-4">
            <Card className="flex flex-wrap items-center gap-3 p-4">
              {editing ? (
                <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
                  <input className="field" value={plan.name} onChange={(e) => setPlan((p) => ({ ...p, name: e.target.value }))} />
                  <input className="field" placeholder="Descripción / objetivo" value={plan.description ?? ''} onChange={(e) => setPlan((p) => ({ ...p, description: e.target.value }))} />
                </div>
              ) : <p className="flex-1 text-sm text-mute">{plan.description || 'Sin descripción.'}</p>}
              <div className="flex gap-2">
                <Button variant={editing ? 'primary' : 'ghost'} onClick={() => setEditing((e) => !e)}>{editing ? <><Check size={15} /> Listo</> : <><Pencil size={15} /> Editar</>}</Button>
                {editing && <Button variant="danger" onClick={() => setDel(true)}><Trash2 size={15} /></Button>}
              </div>
            </Card>

            {!plan.active && (
              <Card className="flex items-center gap-3 border-dashed p-4 text-sm text-mute">
                <EyeOff size={16} />
                <span className="flex-1">Plan desactivado: queda como guía, pero no cuenta en el inicio ni en el calendario. Tus salidas suman igual.</span>
                <Button variant="soft" onClick={() => setPlan((p) => ({ ...p, active: true }))}>Activar</Button>
              </Card>
            )}
            {planWeeks(plan).map((w, wi) => {
              const realKm = w.days.reduce((a, d) => a + (real.get(d.date) ?? 0), 0)
              const pct = w.km ? realKm / w.km : 0
              const isNow = t >= w.start && t <= w.end
              const past = w.end < t
              const typeColor = WEEK_TYPE_COLOR[w.meta?.type ?? ''] ?? '#8b948f'
              return (
                <Card key={w.start} delay={Math.min(wi * 0.04, 0.4)} className={cx('overflow-hidden', isNow && 'ring-1 ring-volt/40')}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-4">
                    <div className="font-display text-lg font-semibold">Semana {w.index}</div>
                    {editing ? (
                      <div className="flex gap-2">
                        <select className="field !w-32 !py-1" value={w.meta?.type ?? ''} onChange={(e) => setPlan((p) => ({ ...p, weekMeta: { ...p.weekMeta, [w.start]: { ...p.weekMeta[w.start], type: e.target.value } } }))}>
                          <option value="">Tipo…</option>{Object.keys(WEEK_TYPE_COLOR).map((k) => <option key={k}>{k}</option>)}
                        </select>
                        <input className="field !w-64 !py-1" placeholder="Foco de la semana" value={w.meta?.focus ?? ''} onChange={(e) => setPlan((p) => ({ ...p, weekMeta: { ...p.weekMeta, [w.start]: { type: p.weekMeta[w.start]?.type ?? '', focus: e.target.value } } }))} />
                      </div>
                    ) : (
                      <>
                        {w.meta?.type && <Chip color={typeColor}>{w.meta.type}</Chip>}
                        {isNow && <Chip color="#e6dfcf">Esta semana</Chip>}
                        <span className="text-xs text-mute">{shortDate(w.start)} – {shortDate(w.end)}{w.meta?.focus ? ` · ${w.meta.focus}` : ''}</span>
                      </>
                    )}
                    <div className="ml-auto flex items-center gap-3">
                      <span className="text-sm tnum"><b className="font-semibold">{km(realKm)}</b><span className="text-mute"> / {w.km} km</span></span>
                      <div className="w-24"><Bar pct={pct} color={pct >= 0.8 ? '#e6dfcf' : past ? '#ff9a3d' : '#7d786c'} /></div>
                    </div>
                  </div>
                  {past && w.km > 0 && pct < 0.8 && (
                    <div className="flex items-center gap-2 bg-amber/[0.06] px-5 py-2 text-xs text-amber"><AlertTriangle size={14} /> Hiciste {Math.round(pct * 100)}%: la guía dice repetir esta semana antes de subir.</div>
                  )}
                  <div className="divide-y divide-line">
                    {w.days.map((d) => <DayRow key={d.date} d={d} realKm={real.get(d.date) ?? 0} editing={editing} onChange={(patch) => setDay(d.date, patch)} onDelete={() => setPlan((p) => ({ ...p, days: p.days.filter((x) => x.date !== d.date) }))} />)}
                  </div>
                  {editing && w.days.length < 7 && (
                    <button onClick={() => {
                      const used = new Set(w.days.map((d) => d.date))
                      const free = Array.from({ length: 7 }, (_, i) => addDays(w.start, i)).find((d) => !used.has(d))
                      if (free) setPlan((p) => ({ ...p, days: [...p.days, { date: free, ride: 'Zona 2', km: 20 }] }))
                    }} className="flex w-full items-center gap-2 px-5 py-3 text-xs text-mute hover:bg-white/[0.02] hover:text-ink"><Plus size={14} /> Agregar día</button>
                  )}
                </Card>
              )
            })}
            {editing && (
              <Button onClick={() => {
                const last = planWeeks(plan).at(-1)
                const start = last ? addDays(last.start, 7) : weekStart(t)
                setPlan((p) => ({ ...p, days: [...p.days, ...Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), ride: 'Descanso', km: 0 }))] }))
              }}><Plus size={15} /> Agregar semana</Button>
            )}
          </div>

          <aside className="grid content-start gap-4 xl:sticky xl:top-10">
            <Card className="p-5">
              <SectionTitle right={<BookOpen size={15} className="text-mute" />}>Reglas de la guía</SectionTitle>
              <div className="grid gap-4">
                {rules.map(([k, v]) => (
                  <div key={k}>
                    <div className={cx('text-sm font-medium', k === 'Frenar' ? 'text-hr' : 'text-ink')}>{k}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-mute">{v}</p>
                  </div>
                ))}
              </div>
            </Card>
            <Card className="p-5 text-xs leading-relaxed text-mute">
              <div className="mb-1.5 text-sm font-medium text-ink">¿Cómo se completa?</div>
              El plan es la guía: los km reales se llenan solos con las salidas que importás o cargás a mano en esa fecha. Tocá el ícono de pesa para marcar el gym hecho.
              Para importar otro plan desde Excel, la hoja necesita columnas <b className="text-ink">Fecha</b> y <b className="text-ink">Km plan</b> (opcionales: Bici/Salida y Gym), como tu planilla actual.
            </Card>
          </aside>
        </div>
      ) : (
        <Card className="p-10 text-center text-mute">No hay planes. Creá uno o importá tu Excel.</Card>
      )}

      <NewPlanModal open={creating} onClose={() => setCreating(false)} onCreate={(p) => { update((s) => ({ ...s, plans: [...s.plans, p] })); setSel(p.id); setEditing(true) }} color={COLORS[plans.length % COLORS.length]} />
      <Modal open={del} onClose={() => setDel(false)} title="¿Eliminar este plan?">
        <p className="mb-5 text-sm text-mute">Se borra «{plan?.name}». Tus salidas no se tocan.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setDel(false)}>Cancelar</Button>
          <Button variant="danger" onClick={() => { update((s) => ({ ...s, plans: s.plans.filter((p) => p.id !== plan.id) })); setDel(false); setEditing(false); setSel(plans.find((p) => p.id !== plan.id)?.id ?? '') }}>Eliminar</Button>
        </div>
      </Modal>
    </div>
  )
}

function DayRow({ d, realKm, editing, onChange, onDelete }: { d: PlanDay; realKm: number; editing: boolean; onChange: (p: Partial<PlanDay>) => void; onDelete: () => void }) {
  const { state, update } = useStore()
  const t = today()
  const gymDone = !!state.gymDone[d.date]
  const rest = d.km === 0
  const status = realKm > 0 ? (d.km && realKm < d.km * 0.8 ? 'partial' : 'done') : rest ? 'rest' : d.date < t ? 'missed' : d.date === t ? 'today' : 'todo'
  const icon = {
    done: <span className="grid h-6 w-6 place-items-center rounded-full bg-volt text-black"><Check size={14} strokeWidth={3} /></span>,
    partial: <span className="grid h-6 w-6 place-items-center rounded-full bg-amber/20 text-amber"><Check size={14} strokeWidth={3} /></span>,
    rest: <span className="grid h-6 w-6 place-items-center rounded-full bg-white/[0.04] text-dim"><Moon size={12} /></span>,
    missed: <span className="grid h-6 w-6 place-items-center rounded-full bg-hr/10 text-hr"><X size={13} /></span>,
    today: <span className="grid h-6 w-6 place-items-center rounded-full ring-2 ring-volt"><span className="h-2 w-2 animate-pulse rounded-full bg-volt" /></span>,
    todo: <span className="grid h-6 w-6 place-items-center text-dim"><CircleDashed size={18} /></span>,
  }[status]

  if (editing) {
    return (
      <div className="grid grid-cols-[64px_1fr_80px_140px_32px] items-center gap-2 px-5 py-2 text-sm">
        <span className="text-xs text-mute">{dow(d.date)} {shortDate(d.date)}</span>
        <input className="field !py-1.5" value={d.ride} onChange={(e) => onChange({ ride: e.target.value })} />
        <input className="field !py-1.5 tnum" type="number" min={0} value={d.km} onChange={(e) => onChange({ km: +e.target.value || 0 })} />
        <input className="field !py-1.5" placeholder="Gym" value={d.gym ?? ''} onChange={(e) => onChange({ gym: e.target.value || undefined })} />
        <button onClick={onDelete} className="text-dim hover:text-hr"><Trash2 size={14} /></button>
      </div>
    )
  }
  return (
    <div className={cx('grid grid-cols-[28px_70px_1fr_auto] items-center gap-3 px-5 py-2.5 text-sm sm:grid-cols-[28px_84px_1fr_auto_110px]', d.date === t && 'bg-volt/[0.04]')}>
      {icon}
      <span className={cx('text-xs', d.date === t ? 'text-volt-ink' : 'text-mute')}>{dow(d.date)} {shortDate(d.date)}</span>
      <span className={cx('truncate', rest && 'text-mute')}>{d.ride}</span>
      {d.gym ? (
        <button onClick={() => update((s) => ({ ...s, gymDone: { ...s.gymDone, [d.date]: !gymDone } }))}
          className={cx('hidden items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] transition sm:flex', gymDone ? 'bg-violet/20 text-violet' : 'bg-white/[0.04] text-mute hover:text-ink')}>
          <Dumbbell size={12} /> {d.gym}{gymDone && <Check size={11} />}
        </button>
      ) : <span className="hidden sm:block" />}
      <span className="text-right tnum">
        {realKm > 0 ? <><b className="font-semibold">{km(realKm)}</b><span className="text-mute">{d.km ? ` / ${d.km}` : ''} km</span></> : d.km ? <span className="text-mute">{d.km} km</span> : <span className="text-dim">—</span>}
      </span>
    </div>
  )
}

function NewPlanModal({ open, onClose, onCreate, color }: { open: boolean; onClose: () => void; onCreate: (p: Plan) => void; color: string }) {
  const [name, setName] = useState('')
  const [start, setStart] = useState(() => weekStart(addDays(today(), 7)))
  const [weeks, setWeeks] = useState(4)
  return (
    <Modal open={open} onClose={onClose} title="Nuevo plan">
      <div className="grid gap-4">
        <Field label="Nombre"><input className="field" placeholder="Marzo · mantenimiento" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Empieza (lunes)"><input className="field" type="date" value={start} onChange={(e) => setStart(weekStart(e.target.value))} /></Field>
          <Field label="Semanas"><input className="field" type="number" min={1} max={30} value={weeks} onChange={(e) => setWeeks(Math.max(1, +e.target.value || 1))} /></Field>
        </div>
        <p className="text-xs text-mute">Se crea vacío (todo descanso) y lo completás día por día en modo edición.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={() => {
            onCreate({ id: uid(), name: name.trim() || 'Nuevo plan', color, active: true, weekMeta: {}, days: Array.from({ length: weeks * 7 }, (_, i) => ({ date: addDays(start, i), ride: 'Descanso', km: 0 })) })
            onClose(); setName('')
          }}>Crear</Button>
        </div>
      </div>
    </Modal>
  )
}


function Switch({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} title={label} onClick={onChange}
      className={cx('relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors', on ? 'bg-volt' : 'bg-white/[0.12]')}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className={cx('absolute top-0.5 h-4 w-4 rounded-full shadow', on ? 'right-0.5 bg-black' : 'left-0.5 bg-white')} />
    </button>
  )
}
