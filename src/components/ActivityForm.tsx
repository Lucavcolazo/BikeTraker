import { useMemo, useState } from 'react'
import { Watch } from 'lucide-react'
import type { Activity } from '../lib/types'
import { useStore } from '../lib/store'
import { isoDate, km as fkm } from '../lib/format'
import { ZONE_COLORS } from '../lib/metrics'
import { autoName } from '../lib/parse'
import { Button, Field, Modal, cx } from './ui'

const SPORTS = ['Ciclismo', 'Rodillo', 'MTB', 'Gravel', 'E-bike']

type F = Record<string, string>

const toF = (a?: Activity): F => {
  const d = a ? new Date(a.start) : new Date()
  const sec = a?.movingSec ?? 0
  return {
    name: a?.name ?? '',
    sport: a?.sport ?? 'Ciclismo',
    date: isoDate(d),
    time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
    h: sec ? String(Math.floor(sec / 3600)) : '',
    m: sec ? String(Math.floor((sec % 3600) / 60)) : '',
    s: sec ? String(Math.round(sec % 60)) : '',
    dist: a?.distanceKm ? String(+a.distanceKm.toFixed(2)) : '',
    elev: a?.elevGain ? String(a.elevGain) : '',
    activeKcal: a?.activeKcal ? String(a.activeKcal) : '',
    kcal: a?.calories ? String(a.calories) : '',
    avgHr: a?.avgHr ? String(a.avgHr) : '',
    maxHr: a?.maxHr ? String(a.maxHr) : '',
    maxSpeed: a?.maxSpeed ? String(+a.maxSpeed.toFixed(1)) : '',
    avgCad: a?.avgCad ? String(a.avgCad) : '',
    avgPow: a?.avgPow ? String(a.avgPow) : '',
    z0: a?.zoneMin?.[0] ? String(a.zoneMin[0]) : '',
    z1: a?.zoneMin?.[1] ? String(a.zoneMin[1]) : '',
    z2: a?.zoneMin?.[2] ? String(a.zoneMin[2]) : '',
    z3: a?.zoneMin?.[3] ? String(a.zoneMin[3]) : '',
    z4: a?.zoneMin?.[4] ? String(a.zoneMin[4]) : '',
    feel: a?.feel ? String(a.feel) : '',
    temp: a?.tempC !== undefined ? String(a.tempC) : '',
    bikeId: a?.bikeId ?? '',
    notes: a?.notes ?? '',
  }
}

const n = (v: string) => {
  const x = parseFloat(v.replace(',', '.'))
  return Number.isFinite(x) ? x : undefined
}

export default function ActivityForm({ open, onClose, activity }: { open: boolean; onClose: () => void; activity?: Activity }) {
  const { state, update, addManual, toast } = useStore()
  const [f, setF] = useState<F>(() => toF(activity))
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))
  const imported = activity && activity.source !== 'manual'

  const sec = (n(f.h) ?? 0) * 3600 + (n(f.m) ?? 0) * 60 + (n(f.s) ?? 0)
  const dist = n(f.dist) ?? 0
  const avgSpeed = sec > 0 ? dist / (sec / 3600) : 0
  const zoneTotal = useMemo(() => [0, 1, 2, 3, 4].reduce((a, z) => a + (n(f[`z${z}`]) ?? 0), 0), [f])

  function save() {
    if (!imported && (!sec || !f.date)) { toast('Completá al menos fecha y duración', 'err'); return }
    const start = new Date(`${f.date}T${f.time || '18:00'}:00`)
    const zoneMin = [0, 1, 2, 3, 4].map((z) => n(f[`z${z}`]) ?? 0)
    const common = {
      name: f.name.trim() || autoName(start.getTime()),
      sport: f.sport,
      feel: n(f.feel),
      notes: f.notes.trim() || undefined,
      bikeId: f.bikeId || undefined,
      calories: n(f.kcal),
      activeKcal: n(f.activeKcal),
      tempC: n(f.temp),
      zoneMin: zoneMin.some((x) => x > 0) ? zoneMin : undefined,
    }
    if (imported) {
      update((s) => ({ ...s, activities: s.activities.map((a) => (a.id === activity.id ? { ...a, ...common, zoneMin: a.hrSec ? undefined : common.zoneMin } : a)) }))
      toast('Salida actualizada')
    } else {
      const data = {
        ...common,
        start: start.toISOString(),
        distanceKm: dist,
        movingSec: sec,
        elapsedSec: sec,
        elevGain: n(f.elev) ?? 0,
        avgHr: n(f.avgHr),
        maxHr: n(f.maxHr),
        avgSpeed,
        maxSpeed: n(f.maxSpeed),
        avgCad: n(f.avgCad),
        avgPow: n(f.avgPow),
      }
      if (activity) {
        update((s) => ({ ...s, activities: s.activities.map((a) => (a.id === activity.id ? { ...a, ...data } : a)).sort((x, y) => y.start.localeCompare(x.start)) }))
        toast('Salida actualizada')
      } else addManual(data)
    }
    onClose()
  }

  const numInput = (k: string, ph = '', step = 'any') => <input className="field tnum" inputMode="decimal" type="number" step={step} min={0} placeholder={ph} value={f[k]} onChange={set(k)} />

  return (
    <Modal open={open} onClose={onClose} title={activity ? 'Editar salida' : 'Cargar salida a mano'} wide>
      {!activity && (
        <div className="mb-5 flex items-start gap-3 rounded-xl bg-white/[0.03] p-3 text-xs text-mute">
          <Watch size={16} className="mt-0.5 shrink-0 text-volt-ink" />
          Copiá los datos del resumen del entrenamiento en la app Fitness del iPhone (o del Watch). Lo único obligatorio es fecha y duración; el resto suma para los gráficos.
        </div>
      )}
      <div className="grid gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
          <Field label="Nombre"><input className="field" placeholder="Salida de la tarde" value={f.name} onChange={set('name')} /></Field>
          <Field label="Tipo"><select className="field" value={f.sport} onChange={set('sport')}>{SPORTS.map((s) => <option key={s}>{s}</option>)}</select></Field>
        </div>

        {!imported && (
          <>
            <Group title="Cuándo y cuánto">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Fecha"><input className="field" type="date" value={f.date} onChange={set('date')} /></Field>
                <Field label="Hora de inicio"><input className="field" type="time" value={f.time} onChange={set('time')} /></Field>
                <Field label="Distancia (km)">{numInput('dist', '25,4')}</Field>
                <Field label="Desnivel (m)">{numInput('elev', '120', '1')}</Field>
              </div>
              <Field label="Tiempo de entrenamiento">
                <div className="grid grid-cols-3 gap-2">
                  <Suffix s="h">{numInput('h', '1', '1')}</Suffix>
                  <Suffix s="min">{numInput('m', '05', '1')}</Suffix>
                  <Suffix s="s">{numInput('s', '00', '1')}</Suffix>
                </div>
              </Field>
              {avgSpeed > 0 && <div className="text-xs text-mute">Velocidad media: <span className="font-medium text-ink tnum">{fkm(avgSpeed)} km/h</span></div>}
            </Group>

            <Group title="Corazón y rendimiento">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="FC media (ppm)">{numInput('avgHr', '138', '1')}</Field>
                <Field label="FC máxima (ppm)">{numInput('maxHr', '171', '1')}</Field>
                <Field label="Vel. máxima (km/h)">{numInput('maxSpeed', '42')}</Field>
                <Field label="Cadencia media (rpm)">{numInput('avgCad', '82', '1')}</Field>
                <Field label="Potencia media (W)">{numInput('avgPow', '—', '1')}</Field>
                <Field label="Kcal activas">{numInput('activeKcal', '540', '1')}</Field>
                <Field label="Kcal totales">{numInput('kcal', '620', '1')}</Field>
                <Field label="Temperatura (°C)">{numInput('temp', '29')}</Field>
              </div>
            </Group>
          </>
        )}

        {!(imported && activity?.hrSec) && (
          <Group title="Tiempo en zonas de FC (minutos)" hint="En la app Fitness: entrenamiento → Frecuencia cardíaca → Zonas">
            <div className="grid grid-cols-5 gap-2">
              {[0, 1, 2, 3, 4].map((z) => (
                <label key={z} className="flex flex-col gap-1.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium" style={{ color: ZONE_COLORS[z] }}>
                    <span className="h-2 w-2 rounded-full" style={{ background: ZONE_COLORS[z] }} />Z{z + 1}
                  </span>
                  {numInput(`z${z}`, '0')}
                </label>
              ))}
            </div>
            {zoneTotal > 0 && (
              <div className="flex h-2 overflow-hidden rounded-full">
                {[0, 1, 2, 3, 4].map((z) => <div key={z} style={{ width: `${((n(f[`z${z}`]) ?? 0) / zoneTotal) * 100}%`, background: ZONE_COLORS[z] }} />)}
              </div>
            )}
          </Group>
        )}

        <Group title="Cómo te sentiste">
          <Field label={`Esfuerzo ${f.feel ? `· ${f.feel}/10` : ''}`} hint="Como el «Esfuerzo» del Apple Watch: 1 fácil, 10 al límite">
            <div className="flex gap-1">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
                <button key={v} type="button" onClick={() => setF((x) => ({ ...x, feel: x.feel === String(v) ? '' : String(v) }))}
                  className={cx('h-9 flex-1 rounded-lg text-xs font-medium tnum transition', +f.feel >= v ? 'text-black' : 'bg-white/[0.04] text-mute hover:bg-white/[0.08]')}
                  style={+f.feel >= v ? { background: v <= 3 ? '#5cc8ff' : v <= 6 ? '#e6dfcf' : v <= 8 ? '#ffb547' : '#ff5d4a', color: '#000' } : undefined}>{v}</button>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
            <Field label="Bici">
              <select className="field" value={f.bikeId} onChange={set('bikeId')}>
                <option value="">{state.bikes[0]?.name ?? 'Principal'}</option>
                {state.bikes.slice(1).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Notas"><input className="field" placeholder="Viento en contra a la vuelta…" value={f.notes} onChange={set('notes')} /></Field>
          </div>
        </Group>

        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={save}>{activity ? 'Guardar cambios' : 'Agregar salida'}</Button>
        </div>
      </div>
    </Modal>
  )
}

function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-3 rounded-xl border border-line p-4">
      <legend className="px-1 text-xs font-medium uppercase tracking-[0.08em] text-mute">{title}</legend>
      {hint && <p className="-mt-1 text-[11px] text-dim">{hint}</p>}
      {children}
    </fieldset>
  )
}

function Suffix({ s, children }: { s: string; children: React.ReactNode }) {
  return (
    <div className="relative">
      {children}
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-dim">{s}</span>
    </div>
  )
}
