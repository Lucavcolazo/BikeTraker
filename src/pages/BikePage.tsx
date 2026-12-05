import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { BarChart, Bar as RBar, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from 'recharts'
import { MapPin, Pencil, Plus, RotateCcw, Trash2, Wrench, Settings2 } from 'lucide-react'
import type { Bike, Component } from '../lib/types'
import { useStore } from '../lib/store'
import { isRide, bikeOdometer, componentWear, totals, wearColor } from '../lib/metrics'
import { isoDate, km, num, shortDate, today, uid, monthLong, longDate } from '../lib/format'
import { Button, Card, ChartTip, Chip, CountUp, Field, Modal, PageHeader, Ring, SectionTitle, cx } from '../components/ui'
import BikePhoto from '../components/BikePhoto'

const CATS = ['Transmisión', 'Ruedas', 'Frenos', 'Suspensión', 'Mantenimiento', 'Cockpit', 'Otro']

export default function BikePage() {
  const { state, update, toast } = useStore()
  const [bikeId, setBikeId] = useState<string | undefined>(state.bikes[0]?.id)
  const bike = state.bikes.find((b) => b.id === bikeId) ?? state.bikes[0]
  const defaultId = state.bikes[0]?.id
  const acts = useMemo(() => state.activities.filter((a) => isRide(a) && (a.bikeId ?? defaultId) === bike?.id), [state.activities, bike?.id, defaultId])
  const odo = bike ? bikeOdometer(bike, state.activities, defaultId) : 0
  const comps = state.components.filter((c) => c.bikeId === bike?.id)
  const services = state.services.filter((s) => s.bikeId === bike?.id).sort((a, b) => b.date.localeCompare(a.date))
  const t = totals(acts)
  const [editBike, setEditBike] = useState<Bike | null>(null)
  const [editComp, setEditComp] = useState<Component | null>(null)
  const [placing, setPlacing] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [svc, setSvc] = useState(false)

  const monthly = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of acts) { const k = isoDate(a.start).slice(0, 7); m.set(k, (m.get(k) ?? 0) + a.distanceKm) }
    return [...m.entries()].sort().slice(-8).map(([k, v]) => ({ k, label: monthLong(+k.slice(5) - 1).slice(0, 3), km: +v.toFixed(1) }))
  }, [acts])

  if (!bike) return null

  const reset = (c: Component) => {
    update((s) => ({
      ...s,
      components: s.components.map((x) => (x.id === c.id ? { ...x, installedKm: Math.round(odo), installedDate: today() } : x)),
      services: [...s.services, { id: uid(), bikeId: bike.id, date: today(), title: `${c.name}: cambio / service`, notes: `A los ${km(odo - c.installedKm, 0)} km de uso` }],
    }))
    toast(`${c.name} reiniciado a 0 km`)
  }

  return (
    <div>
      <PageHeader
        eyebrow={bike.kind || 'Bici'}
        title={bike.name}
        right={<>
          {state.bikes.length > 1 && (
            <select className="field !w-auto" value={bike.id} onChange={(e) => setBikeId(e.target.value)}>{state.bikes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          )}
          <Button onClick={() => setEditBike(bike)}><Settings2 size={15} /> Datos de la bici</Button>
          <Button onClick={() => setEditBike({ id: uid(), name: '', model: '', kind: '', initialKm: 0, color: '#5cc8ff' })}><Plus size={15} /> Otra bici</Button>
        </>}
      />

      <div className="grid gap-3 xl:grid-cols-[1.5fr_1fr]">
        <Card className="p-3">
          <BikePhoto bikeId={bike.id} fallback={bike.photo} odo={odo} components={comps} placing={placing} selected={selected} onSelect={setSelected}
            onPlaced={(id, pin) => { update((s) => ({ ...s, components: s.components.map((c) => (c.id === id ? { ...c, pin } : c)) })); setPlacing(null); setSelected(id) }} />
          {bike.model && <div className="px-2 pb-1 pt-3 text-sm text-mute">{bike.model}{bike.weightKg ? ` · ${bike.weightKg} kg` : ''} · tocá los puntos para ver el desgaste</div>}
        </Card>

        <div className="grid content-start gap-3">
          <Card className="p-6" delay={0.05}>
            <div className="text-[11px] font-medium uppercase tracking-[0.1em] text-mute">Odómetro</div>
            <div className="mt-1 flex items-baseline gap-2">
              <CountUp value={odo} decimals={0} className="font-display text-6xl font-semibold leading-none tracking-tight" />
              <span className="text-lg text-mute">km</span>
            </div>
            {bike.initialKm > 0 && <div className="mt-1 text-xs text-dim">incluye {num(bike.initialKm)} km previos a la app</div>}
          </Card>
          <div className="grid grid-cols-2 gap-3">
            <MiniStat l="Salidas" v={t.rides} delay={0.1} />
            <MiniStat l="Horas arriba" v={t.sec / 3600} d={1} delay={0.12} />
            <MiniStat l="Vel. media" v={t.sec ? t.km / (t.sec / 3600) : 0} d={1} u="km/h" delay={0.14} />
            <MiniStat l="Desnivel" v={t.elev} u="m" delay={0.16} />
          </div>
          <Card className="p-5" delay={0.2}>
            <SectionTitle>Km por mes</SectionTitle>
            <div className="h-[120px]">
              {monthly.length ? (
                <ResponsiveContainer>
                  <BarChart data={monthly} margin={{ left: -24, right: 0 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} />
                    <YAxis tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTip fmt={(v: number) => `${km(v)} km`} />} />
                    <RBar dataKey="km" name="Km" fill={bike.color} radius={[5, 5, 2, 2]} barSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              ) : <p className="pt-8 text-center text-xs text-mute">Sin salidas con esta bici todavía.</p>}
            </div>
          </Card>
        </div>
      </div>

      {bike.specs?.length ? (
        <Card className="mt-3 p-5" delay={0.25}>
          <SectionTitle right={<button onClick={() => setEditBike(bike)} className="text-xs text-volt-ink">Editar</button>}>Ficha técnica</SectionTitle>
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {bike.specs.map(([k, v], i) => (
              <motion.div key={k + i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.3 + i * 0.03 }} className="flex items-baseline justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-xs uppercase tracking-[0.08em] text-dim">{k}</dt>
                <dd className="text-right text-sm">{v}</dd>
              </motion.div>
            ))}
          </dl>
        </Card>
      ) : null}

      <SectionTitle className="mt-8" right={<Button variant="soft" onClick={() => setEditComp({ id: uid(), bikeId: bike.id, name: '', category: 'Transmisión', installedKm: Math.round(odo), installedDate: today(), lifeKm: 3000 })}><Plus size={15} /> Componente</Button>}>
        <span className="font-display text-xl font-semibold text-ink">Componentes</span>
      </SectionTitle>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {comps.map((c, i) => {
          const w = componentWear(c, odo)
          const col = wearColor(w.pct)
          return (
            <Card key={c.id} delay={i * 0.04} className={cx('p-5 transition', selected === c.id && 'ring-1 ring-volt/50')}>
              <div className="flex items-start gap-4">
                <Ring pct={w.pct} size={76} stroke={7} color={col}>
                  <span className="font-display text-base font-semibold tnum">{Math.round(w.pct * 100)}<span className="text-[10px] text-mute">%</span></span>
                </Ring>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium">{c.name}</div>
                      <Chip className="mt-1">{c.category}</Chip>
                    </div>
                    <div className="flex gap-0.5">
                      <IconBtn title={c.pin ? 'Mover en la foto' : 'Ubicar en la foto'} onClick={() => { setPlacing(c.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }} active={!!c.pin}><MapPin size={14} /></IconBtn>
                      <IconBtn title="Editar" onClick={() => setEditComp(c)}><Pencil size={14} /></IconBtn>
                    </div>
                  </div>
                  <div className="mt-3 text-xs text-mute tnum">
                    <span className="text-ink">{km(w.used, 0)}</span> / {km(c.lifeKm, 0)} km · desde {shortDate(c.installedDate)}
                  </div>
                  <div className="mt-0.5 text-xs tnum" style={{ color: col }}>{w.left > 0 ? `Quedan ${km(w.left, 0)} km` : `Pasado por ${km(-w.left, 0)} km`}</div>
                </div>
              </div>
              <button onClick={() => reset(c)} className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line py-1.5 text-xs text-mute transition hover:border-line-2 hover:text-ink">
                <RotateCcw size={12} /> {c.category === 'Mantenimiento' ? 'Lo hice hoy' : 'Lo cambié hoy'}
              </button>
            </Card>
          )
        })}
      </div>

      <SectionTitle className="mt-8" right={<Button variant="soft" onClick={() => setSvc(true)}><Plus size={15} /> Registrar</Button>}>
        <span className="font-display text-xl font-semibold text-ink">Historial de taller</span>
      </SectionTitle>
      <Card className="p-5">
        {services.length ? (
          <ol className="relative grid gap-5 border-l border-line pl-5">
            {services.map((s) => (
              <li key={s.id} className="relative">
                <span className="absolute -left-[25px] top-1 grid h-[9px] w-[9px] rounded-full bg-volt ring-4 ring-bg" />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div className="text-sm font-medium">{s.title}</div>
                  <div className="flex items-center gap-3 text-xs text-mute">
                    {s.cost ? <span className="tnum">${num(s.cost)}</span> : null}
                    <span>{longDate(s.date)}</span>
                    <button className="text-dim hover:text-hr" onClick={() => update((st) => ({ ...st, services: st.services.filter((x) => x.id !== s.id) }))}><Trash2 size={13} /></button>
                  </div>
                </div>
                {s.notes && <p className="mt-0.5 text-xs text-mute">{s.notes}</p>}
              </li>
            ))}
          </ol>
        ) : <p className="flex items-center justify-center gap-2 py-6 text-sm text-mute"><Wrench size={15} /> Cuando cambies algo o lo lleves al taller, queda registrado acá.</p>}
      </Card>

      <BikeModal bike={editBike} onClose={() => setEditBike(null)} onSave={(b) => {
        update((s) => ({ ...s, bikes: s.bikes.some((x) => x.id === b.id) ? s.bikes.map((x) => (x.id === b.id ? b : x)) : [...s.bikes, b] }))
        setBikeId(b.id); setEditBike(null)
      }} onDelete={state.bikes.length > 1 ? (id) => { update((s) => ({ ...s, bikes: s.bikes.filter((b) => b.id !== id), components: s.components.filter((c) => c.bikeId !== id) })); setBikeId(state.bikes.find((b) => b.id !== id)?.id); setEditBike(null) } : undefined} />
      <CompModal comp={editComp} odo={odo} onClose={() => setEditComp(null)}
        onSave={(c) => { update((s) => ({ ...s, components: s.components.some((x) => x.id === c.id) ? s.components.map((x) => (x.id === c.id ? c : x)) : [...s.components, c] })); setEditComp(null) }}
        onDelete={(id) => { update((s) => ({ ...s, components: s.components.filter((c) => c.id !== id) })); setEditComp(null) }} />
      <ServiceModal open={svc} onClose={() => setSvc(false)} onSave={(title, date, notes, cost) => { update((s) => ({ ...s, services: [...s.services, { id: uid(), bikeId: bike.id, title, date, notes, cost }] })); setSvc(false) }} />
    </div>
  )
}

function MiniStat({ l, v, d = 0, u, delay }: { l: string; v: number; d?: number; u?: string; delay?: number }) {
  return (
    <Card className="p-4" delay={delay}>
      <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">{l}</div>
      <div className="mt-1 font-display text-2xl font-semibold"><CountUp value={v} decimals={d} />{u && <span className="ml-1 text-xs font-normal text-mute">{u}</span>}</div>
    </Card>
  )
}

function IconBtn({ children, onClick, title, active }: { children: React.ReactNode; onClick: () => void; title: string; active?: boolean }) {
  return <button title={title} onClick={onClick} className={cx('grid h-7 w-7 place-items-center rounded-lg transition hover:bg-white/[0.06]', active ? 'text-volt-ink' : 'text-dim hover:text-ink')}>{children}</button>
}

function BikeModal({ bike, onClose, onSave, onDelete }: { bike: Bike | null; onClose: () => void; onSave: (b: Bike) => void; onDelete?: (id: string) => void }) {
  const [b, setB] = useState<Bike | null>(bike)
  const specsText = (x: Bike | null) => (x?.specs ?? []).map(([k, v]) => `${k}: ${v}`).join('\n')
  const [text, setText] = useState(specsText(bike))
  if (bike && b?.id !== bike.id) { setB(bike); setText(specsText(bike)) }
  if (!b) return <Modal open={false} onClose={onClose} title="">{null}</Modal>
  return (
    <Modal open={!!bike} onClose={onClose} title="Datos de la bici">
      <div className="grid gap-3">
        <Field label="Nombre"><input className="field" placeholder="La negra" value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
        <Field label="Marca y modelo"><input className="field" placeholder="Specialized Allez 2022" value={b.model} onChange={(e) => setB({ ...b, model: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo"><input className="field" placeholder="Ruta, MTB, gravel…" value={b.kind} onChange={(e) => setB({ ...b, kind: e.target.value })} /></Field>
          <Field label="Peso (kg)"><input className="field" type="number" step="0.1" value={b.weightKg ?? ''} onChange={(e) => setB({ ...b, weightKg: +e.target.value || undefined })} /></Field>
        </div>
        <Field label="Km previos" hint="Lo que ya tenía la bici antes de usar esta app"><input className="field" type="number" value={b.initialKm} onChange={(e) => setB({ ...b, initialKm: +e.target.value || 0 })} /></Field>
        <Field label="Ficha técnica" hint="Una línea por parte: «Frenos: Shimano MT200»">
          <textarea className="field min-h-[140px] font-mono !text-xs" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <Field label="Color en gráficos"><input type="color" className="h-9 w-16 rounded-lg border border-line bg-transparent" value={b.color} onChange={(e) => setB({ ...b, color: e.target.value })} /></Field>
        <div className="mt-2 flex justify-between gap-2">
          {onDelete ? <Button variant="danger" onClick={() => onDelete(b.id)}><Trash2 size={15} /></Button> : <span />}
          <div className="flex gap-2"><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => onSave({ ...b, name: b.name.trim() || 'Mi bici', specs: text.split('\n').map((l) => { const i = l.indexOf(':'); return (i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l.trim(), '']) as [string, string] }).filter(([k]) => k) })}>Guardar</Button></div>
        </div>
      </div>
    </Modal>
  )
}

function CompModal({ comp, odo, onClose, onSave, onDelete }: { comp: Component | null; odo: number; onClose: () => void; onSave: (c: Component) => void; onDelete: (id: string) => void }) {
  const [c, setC] = useState<Component | null>(comp)
  if (comp && c?.id !== comp.id) setC(comp)
  if (!c) return <Modal open={false} onClose={onClose} title="">{null}</Modal>
  const usedNow = Math.round(odo - c.installedKm)
  return (
    <Modal open={!!comp} onClose={onClose} title={c.name || 'Nuevo componente'}>
      <div className="grid gap-3">
        <Field label="Nombre"><input className="field" placeholder="Cadena KMC X11" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Categoría"><select className="field" value={c.category} onChange={(e) => setC({ ...c, category: e.target.value })}>{CATS.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Vida útil (km)"><input className="field" type="number" value={c.lifeKm} onChange={(e) => setC({ ...c, lifeKm: +e.target.value || 0 })} /></Field>
        </div>
        <Field label="Km de uso actuales" hint="Si ya venía usado, poné cuántos km tiene"><input className="field" type="number" value={usedNow} onChange={(e) => setC({ ...c, installedKm: Math.round(odo - (+e.target.value || 0)) })} /></Field>
        <Field label="Instalado el"><input className="field" type="date" value={c.installedDate} onChange={(e) => setC({ ...c, installedDate: e.target.value })} /></Field>
        <Field label="Notas"><input className="field" value={c.notes ?? ''} onChange={(e) => setC({ ...c, notes: e.target.value })} /></Field>
        <div className="mt-2 flex justify-between gap-2">
          <Button variant="danger" onClick={() => onDelete(c.id)}><Trash2 size={15} /></Button>
          <div className="flex gap-2"><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => onSave({ ...c, name: c.name.trim() || 'Componente' })}>Guardar</Button></div>
        </div>
      </div>
    </Modal>
  )
}

function ServiceModal({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (title: string, date: string, notes?: string, cost?: number) => void }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState(today())
  const [notes, setNotes] = useState('')
  const [cost, setCost] = useState('')
  return (
    <Modal open={open} onClose={onClose} title="Registrar en el taller">
      <div className="grid gap-3">
        <Field label="Qué se hizo"><input className="field" placeholder="Centrado de ruedas" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha"><input className="field" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Costo ($)"><input className="field" type="number" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        </div>
        <Field label="Notas"><input className="field" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="mt-2 flex justify-end gap-2"><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => { if (title.trim()) { onSave(title.trim(), date, notes || undefined, +cost || undefined); setTitle(''); setNotes(''); setCost('') } }}>Guardar</Button></div>
      </div>
    </Modal>
  )
}
