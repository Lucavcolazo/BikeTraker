import { useMemo, useState } from 'react'
import { Check, Pencil, Target, Wrench } from 'lucide-react'
import { useStore } from '../lib/store'
import { bikeOdometer, componentWear, ridesOnly, wearColor } from '../lib/metrics'
import { km, today } from '../lib/format'
import { Bar, Card, cx } from './ui'

/** Objetivo anual de km: se pone una vez; barra + proyección al ritmo actual */
export function GoalCard() {
  const { state, update } = useStore()
  const goal = state.profile.yearGoalKm
  const [edit, setEdit] = useState(false)
  const [val, setVal] = useState(String(goal ?? ''))
  const now = new Date()
  const Y = now.getFullYear()
  const done = useMemo(() => ridesOnly(state.activities).filter((a) => new Date(a.start).getFullYear() === Y).reduce((s, a) => s + a.distanceKm, 0), [state.activities, Y])
  const dayOfYear = (now.getTime() - new Date(Y, 0, 1).getTime()) / 864e5 + 1
  const daysInYear = (new Date(Y + 1, 0, 1).getTime() - new Date(Y, 0, 1).getTime()) / 864e5
  const projected = (done / dayOfYear) * daysInYear
  const expected = goal ? (goal * dayOfYear) / daysInYear : 0

  const save = () => {
    const n = Math.round(+val.replace(/\D/g, ''))
    update((s) => ({ ...s, profile: { ...s.profile, yearGoalKm: n > 0 ? n : undefined } }))
    setEdit(false)
  }

  return (
    <Card className="col-span-2 p-5 md:col-span-1" delay={0.08}>
      <div className="mb-2.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-mute">
        <span className="flex items-center gap-1.5"><Target size={13} /> Objetivo {Y}</span>
        {goal && !edit && <button onClick={() => { setVal(String(goal)); setEdit(true) }} aria-label="Cambiar objetivo" className="text-dim transition hover:text-ink"><Pencil size={12} /></button>}
      </div>
      {edit || !goal ? (
        <form onSubmit={(e) => { e.preventDefault(); save() }} className="grid gap-2">
          <div className="text-xs text-mute">¿Cuántos km querés hacer en {Y}?</div>
          <div className="flex gap-2">
            <input autoFocus={edit} inputMode="numeric" value={val} onChange={(e) => setVal(e.target.value)} placeholder="3000"
              className="w-full min-w-0 rounded-lg border border-line-2 bg-white/[0.04] px-2.5 py-1.5 text-sm tnum outline-none focus:border-volt/60" />
            <button type="submit" aria-label="Guardar" className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-volt text-black"><Check size={15} /></button>
          </div>
        </form>
      ) : (
        <>
          <div className="font-display text-[26px] font-semibold leading-none tnum">{km(done, 0)}<span className="ml-1 text-sm font-normal text-mute">/ {km(goal, 0)} km</span></div>
          <div className="relative mt-3">
            <Bar pct={Math.min(1, done / goal)} />
            <span className="absolute -top-1 h-[calc(100%+8px)] w-px bg-white/50" style={{ left: `${Math.min(100, (expected / goal) * 100)}%` }} title="Donde deberías ir hoy" />
          </div>
          <div className="mt-2 text-[11px] leading-snug text-mute">
            {done >= goal ? <span className="text-volt-ink">¡Objetivo cumplido!</span>
              : <>Al ritmo actual llegás a <span className={cx('tnum', projected >= goal ? 'text-volt-ink' : 'text-ink')}>{km(projected, 0)} km</span></>}
          </div>
        </>
      )}
    </Card>
  )
}

/** Componentes al 90 % o más, con botón para marcar el cambio sin ir a Bici */
export function WearBanner() {
  const { state, update, toast } = useStore()
  const defBike = state.bikes[0]?.id
  const items = useMemo(() => state.components.flatMap((c) => {
    const bike = state.bikes.find((b) => b.id === c.bikeId)
    if (!bike || !c.lifeKm) return []
    const odo = bikeOdometer(bike, state.activities, defBike)
    const w = componentWear(c, odo)
    return w.pct >= 0.9 ? [{ c, odo, ...w }] : []
  }).sort((a, b) => b.pct - a.pct), [state.components, state.bikes, state.activities, defBike])

  const [all, setAll] = useState(false)
  if (!items.length) return null
  const replaced = (id: string, odo: number, name: string) => {
    update((s) => ({ ...s, components: s.components.map((c) => (c.id === id ? { ...c, installedKm: Math.round(odo), installedDate: today() } : c)) }))
    toast(`${name}: contador en cero`)
  }
  const shown = all ? items : items.slice(0, 2)
  return (
    <Card className="px-4 py-2">
      {shown.map(({ c, odo, pct, left }, i) => (
        <div key={c.id} className={cx('flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5', i > 0 && 'border-t border-line')}>
          <Wrench size={16} style={{ color: wearColor(pct) }} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{c.name}</div>
            <div className="text-xs text-mute">{left > 0 ? `Le quedan ${km(left, 0)} km` : `Pasado por ${km(-left, 0)} km`}</div>
          </div>
          <button onClick={() => replaced(c.id, odo, c.name)} className="rounded-lg bg-white/[0.07] px-3 py-1.5 text-xs font-medium transition hover:bg-white/[0.12]">Ya lo cambié</button>
        </div>
      ))}
      <div className="flex justify-between border-t border-line py-2 text-xs">
        {items.length > 2 ? <button onClick={() => setAll(!all)} className="text-mute transition hover:text-ink">{all ? 'Ver menos' : `+${items.length - 2} más para revisar`}</button> : <span />}
        <a href="#/bici" className="text-mute transition hover:text-ink">Ir a Bici →</a>
      </div>
    </Card>
  )
}
