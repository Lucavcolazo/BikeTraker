import { useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Area, AreaChart, Bar as RBar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity as ActIcon, Flame, Gauge, HeartPulse, Mountain, Pencil, Timer, TrendingDown, TrendingUp } from 'lucide-react'
import type { Activity, Profile } from '../lib/types'
import { useStore } from '../lib/store'
import { activityZones, formLabel, loadSeries, ridesOnly, trimp, zoneBounds, ZONE_COLORS, ZONE_NAMES } from '../lib/metrics'
import { plural, addDays, dur, isoDate, km, shortDate, today, weekStart } from '../lib/format'
import { Card, ChartTip, Field, PageHeader, SectionTitle, Stat, cx } from '../components/ui'

interface Week {
  start: string
  end: string
  rides: number
  km: number
  sec: number
  elev: number
  avgHr?: number
  avgSpeed: number
  longest: number
  load: number
  zones: number[]
  /** forma (TSB) y fitness (CTL) al cierre de la semana */
  tsb: number
  ctl: number
}

function buildWeeks(acts: Activity[], profile: Profile, n: number): Week[] {
  const rides = ridesOnly(acts)
  const series = loadSeries(acts, profile, 400)
  const byDate = new Map(series.map((p) => [p.date, p]))
  const cur = weekStart(today())
  const out: Week[] = []
  for (let i = n - 1; i >= 0; i--) {
    const start = addDays(cur, -7 * i)
    const end = addDays(start, 6)
    const inWeek = (a: Activity) => { const d = isoDate(a.start); return d >= start && d <= end }
    const ws = rides.filter(inWeek)
    const sec = ws.reduce((s, a) => s + a.movingSec, 0)
    const hrW = ws.filter((a) => a.avgHr)
    const hrSec = hrW.reduce((s, a) => s + a.movingSec, 0)
    const zones = [0, 0, 0, 0, 0]
    ws.forEach((a) => activityZones(a, profile).forEach((z, k) => (zones[k] += z)))
    const last = byDate.get(end > today() ? today() : end)
    const kmW = ws.reduce((s, a) => s + a.distanceKm, 0)
    out.push({
      start, end, rides: ws.length, km: kmW, sec,
      elev: ws.reduce((s, a) => s + a.elevGain, 0),
      avgHr: hrSec ? Math.round(hrW.reduce((s, a) => s + a.avgHr! * a.movingSec, 0) / hrSec) : undefined,
      avgSpeed: sec ? kmW / (sec / 3600) : 0,
      longest: Math.max(0, ...ws.map((a) => a.distanceKm)),
      load: Math.round(acts.filter(inWeek).reduce((s, a) => s + trimp(a, profile), 0)),
      zones, tsb: last?.tsb ?? 0, ctl: last?.ctl ?? 0,
    })
  }
  return out
}

type Group = { w: Week; prev?: Week; current: boolean } | { gap: number; from: string; to: string }
/** semanas de la más nueva a la más vieja; las vacías seguidas (salvo la actual) se juntan en una fila */
function groupWeeks(ws: Week[]): Group[] {
  const out: Group[] = []
  ws.forEach((w, i) => {
    if (i === 0 || w.rides) return out.push({ w, prev: ws[i + 1], current: i === 0 })
    const g = out.at(-1)
    if (g && 'gap' in g) { g.gap++; g.from = w.start }
    else out.push({ gap: 1, from: w.start, to: w.end })
  })
  return out
}

const weekLabel = (w: Week) => `${shortDate(w.start)} – ${shortDate(w.end)}`
const FEEL = ['Muerto', 'Pesado', 'Normal', 'Bien', 'Volando']

export default function BodyPage() {
  const { state, update } = useStore()
  const { profile } = state
  const [editing, setEditing] = useState(!profile.weightKg && !profile.birthYear)
  const weeks = useMemo(() => buildWeeks(state.activities, profile, 12), [state.activities, profile])
  const now = weeks.at(-1)!
  const prev4 = weeks.slice(-5, -1)
  const avg4 = prev4.reduce((s, w) => s + w.km, 0) / (prev4.length || 1)
  const avgLoad4 = prev4.reduce((s, w) => s + w.load, 0) / (prev4.length || 1)
  const form = formLabel(now.tsb)
  const feel = state.weekFeel ?? {}
  const setFeel = (wk: string, v?: number) =>
    update((s) => {
      const next = { ...(s.weekFeel ?? {}) }
      if (v) next[wk] = v
      else delete next[wk]
      return { ...s, weekFeel: next }
    })
  const hasRides = weeks.some((w) => w.rides)

  return (
    <div className="grid gap-5">
      <PageHeader title="Estado físico" />

      {/* esta semana */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-5"><Stat label="Km esta semana" value={now.km} decimals={1} unit="km" icon={<ActIcon size={13} />}
          sub={avg4 ? <Delta v={now.km} base={avg4} suffix="vs tu promedio" /> : plural(now.rides, 'salida')} /></Card>
        <Card className="p-5" delay={0.05}><Stat label="Tiempo en bici" value={now.sec / 3600} decimals={1} unit="h" icon={<Timer size={13} />}
          sub={`${now.rides} ${now.rides === 1 ? 'salida' : 'salidas'}${now.longest ? ` · la más larga ${km(now.longest)} km` : ''}`} /></Card>
        <Card className="p-5" delay={0.1}><Stat label="Carga" value={now.load} icon={<Flame size={13} />}
          sub={avgLoad4 ? <Delta v={now.load} base={avgLoad4} suffix="vs promedio" /> : 'según tu pulso'} /></Card>
        <Card className="p-5" delay={0.15}><Stat label="Forma" value={now.tsb} icon={<Gauge size={13} />}
          sub={<span className={form.tone}>{hasRides ? form.label : 'Sin salidas'}</span>} /></Card>
      </div>

      {/* semana a semana */}
      <Card className="p-5">
        <SectionTitle right={<div className="flex items-center gap-3 text-[11px] text-mute"><Legend c="rgb(230 223 207 / 0.55)" l="Km" /><Legend c="#5cc8ff" l="Fitness" line /></div>}>Últimas 12 semanas</SectionTitle>
        {hasRides ? (
          <div className="h-[240px]">
            <ResponsiveContainer>
              <ComposedChart data={weeks.map((w) => ({ ...w, label: shortDate(w.start), km: +w.km.toFixed(1) }))} margin={{ left: -18, right: 4, top: 6 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
                <YAxis yAxisId="km" tickLine={false} axisLine={false} />
                <YAxis yAxisId="ctl" orientation="right" hide />
                <Tooltip content={<ChartTip labelFmt={(l: string) => `Semana del ${l}`} />} cursor={{ fill: 'rgb(255 255 255 / 0.03)' }} />
                <RBar yAxisId="km" dataKey="km" name="Km" fill="rgb(230 223 207 / 0.55)" radius={[6, 6, 2, 2]} maxBarSize={34} />
                <Line yAxisId="ctl" dataKey="ctl" name="Fitness" stroke="#5cc8ff" strokeWidth={2} dot={{ r: 2.5, fill: '#5cc8ff', strokeWidth: 0 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="py-16 text-center text-sm text-mute">Sin salidas todavía.</p>}
      </Card>

      <LoadAndZones />

      {/* resumen por semana */}
      <div>
        <SectionTitle right={<span className="text-xs text-dim">¿Cómo te sentiste?</span>}>Semana por semana</SectionTitle>
        <div className="grid gap-2">
          {groupWeeks([...weeks].reverse()).map((g, i) =>
            'gap' in g ? (
              <motion.div key={g.from} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.04 }}
                className="flex items-center gap-3 rounded-2xl border border-dashed border-line px-5 py-2.5 text-sm text-dim">
                <span className="h-px flex-1 bg-line" />
                {g.gap === 1 ? 'Semana' : `${g.gap} semanas`} sin salidas · {shortDate(g.from)} – {shortDate(g.to)}
                <span className="h-px flex-1 bg-line" />
              </motion.div>
            ) : (
              <WeekRow key={g.w.start} w={g.w} prev={g.prev} current={g.current} feel={feel[g.w.start]} onFeel={(v) => setFeel(g.w.start, v)} delay={i * 0.04} />
            ),
          )}
        </div>
      </div>

      {/* datos fijos */}
      <div className="grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <Card className="p-5">
          <SectionTitle right={!editing && <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 text-xs text-mute transition hover:text-ink"><Pencil size={12} /> Editar</button>}>Tus datos</SectionTitle>
          {editing ? <ProfileForm onDone={() => setEditing(false)} /> : <ProfileView p={profile} />}
        </Card>
        <Zones p={profile} />
      </div>
    </div>
  )
}

function Delta({ v, base, suffix }: { v: number; base: number; suffix: string }) {
  const pct = Math.round(((v - base) / base) * 100)
  const up = pct >= 0
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cx('inline-flex items-center gap-0.5 tnum', up ? 'text-volt-ink' : 'text-amber')}>{up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{up ? '+' : ''}{pct}%</span>
      <span>{suffix}</span>
    </span>
  )
}

function Legend({ c, l, line }: { c: string; l: string; line?: boolean }) {
  return <span className="flex items-center gap-1.5"><span className={line ? 'h-0.5 w-3 rounded' : 'h-2.5 w-2.5 rounded-sm'} style={{ background: c }} />{l}</span>
}

function WeekRow({ w, prev, current, feel, onFeel, delay }: { w: Week; prev?: Week; current: boolean; feel?: number; onFeel: (v?: number) => void; delay: number }) {
  const zt = w.zones.reduce((a, b) => a + b, 0)
  const f = formLabel(w.tsb)
  const diff = prev && prev.km ? Math.round(((w.km - prev.km) / prev.km) * 100) : undefined
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35 }}
      className={cx('grid items-center gap-x-5 gap-y-3 rounded-2xl border px-5 py-4 md:grid-cols-[140px_1fr_auto]', current ? 'border-volt/25 bg-volt/[0.03]' : 'border-line bg-panel')}>
      <div>
        <div className="text-[11px] uppercase tracking-wider text-dim">{current ? 'Esta semana' : 'Semana'}</div>
        <div className="font-medium">{weekLabel(w)}</div>
        {w.rides > 0 && <div className={cx('mt-0.5 text-xs', f.tone)}>{f.label}</div>}
      </div>

      {w.rides ? (
        <div className="grid gap-2.5">
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
            <span>
              <b className="font-display text-xl font-semibold tnum">{km(w.km)}</b> <span className="text-mute">km</span>
              {diff !== undefined && <span className={cx('ml-1.5 text-xs tnum', diff >= 0 ? 'text-volt-ink' : 'text-amber')}>{diff >= 0 ? '+' : ''}{diff}%</span>}
            </span>
            <M icon={<Timer size={12} />} v={dur(w.sec, true)} />
            <M v={`${w.rides} ${w.rides === 1 ? 'salida' : 'salidas'}`} />
            <M icon={<Mountain size={12} />} v={`${Math.round(w.elev)} m`} />
            <M v={`${km(w.avgSpeed)} km/h`} />
            {w.avgHr && <M icon={<HeartPulse size={12} />} v={`${w.avgHr} ppm`} />}
            <M icon={<Flame size={12} />} v={`carga ${w.load}`} />
          </div>
          {zt > 0 && (
            <div className="flex h-1.5 overflow-hidden rounded-full bg-white/[0.04]" title={w.zones.map((z, k) => `${ZONE_NAMES[k]}: ${Math.round(z / 60)} min`).join('\n')}>
              {w.zones.map((z, k) => z > 0 && <motion.div key={k} initial={{ width: 0 }} animate={{ width: `${(z / zt) * 100}%` }} transition={{ delay: delay + 0.15, duration: 0.6 }} style={{ background: ZONE_COLORS[k] }} />)}
            </div>
          )}
        </div>
      ) : <div className="text-sm text-dim">Sin salidas</div>}

      <div className={cx('flex flex-wrap gap-1', !w.rides && !current && 'invisible')} role="group" aria-label="Cómo te sentiste">
        {FEEL.map((l, k) => (
          <button key={l} onClick={() => onFeel(feel === k + 1 ? undefined : k + 1)} aria-pressed={feel === k + 1}
            className={cx('h-7 rounded-md px-2 text-[11px] transition', feel === k + 1 ? 'bg-volt font-medium text-black' : 'bg-white/[0.04] text-dim hover:bg-white/[0.08] hover:text-mute')}>{l}</button>
        ))}
      </div>
    </motion.div>
  )
}

function M({ icon, v }: { icon?: React.ReactNode; v: string }) {
  return <span className="inline-flex items-center gap-1 text-mute tnum">{icon}{v}</span>
}

function ProfileView({ p }: { p: Profile }) {
  const age = p.birthYear ? new Date().getFullYear() - p.birthYear : undefined
  const bmi = p.weightKg && p.heightCm ? p.weightKg / (p.heightCm / 100) ** 2 : undefined
  const items: [string, string, string?][] = [
    ['Peso', p.weightKg ? `${km(p.weightKg)} kg` : '—', p.weightGoal ? `objetivo ${km(p.weightGoal)} kg` : bmi ? `IMC ${km(bmi)}` : undefined],
    ['Altura', p.heightCm ? `${p.heightCm} cm` : '—'],
    ['Edad', age ? `${age} años` : '—'],
    ['VO₂ máx', p.vo2max ? km(p.vo2max) : '—', p.vo2max ? 'ml/kg/min' : undefined],
    ['FC máxima', `${p.hrMax} ppm`],
    ['FC en reposo', `${p.hrRest} ppm`],
  ]
  return (
    <div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map(([l, v, s]) => (
          <div key={l} className="rounded-xl bg-white/[0.03] px-3 py-2.5">
            <div className="text-[10px] uppercase tracking-wider text-dim">{l}</div>
            <div className="font-display text-lg font-semibold tnum">{v}</div>
            {s && <div className="text-[11px] text-mute">{s}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function ProfileForm({ onDone }: { onDone: () => void }) {
  const { state, update, toast } = useStore()
  const [p, setP] = useState<Profile>(state.profile)
  const nv = (v: string) => (v === '' ? undefined : +v.replace(',', '.'))
  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, [k]: nv(e.target.value) })
  const est = p.birthYear ? 208 - Math.round(0.7 * (new Date().getFullYear() - p.birthYear)) : undefined
  const canCancel = !!(state.profile.weightKg || state.profile.birthYear)
  return (
    <form className="grid gap-3" onSubmit={(e) => {
      e.preventDefault()
      update((s) => ({ ...s, profile: { ...p, hrMax: p.hrMax || 190, hrRest: p.hrRest || 60 } }))
      toast('Datos guardados')
      onDone()
    }}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Peso (kg)"><input className="field" type="number" step="0.1" value={p.weightKg ?? ''} onChange={set('weightKg')} /></Field>
        <Field label="Altura (cm)"><input className="field" type="number" value={p.heightCm ?? ''} onChange={set('heightCm')} /></Field>
        <Field label="Año de nacimiento"><input className="field" type="number" value={p.birthYear ?? ''} onChange={set('birthYear')} /></Field>
        <Field label="VO₂ máx"><input className="field" type="number" step="0.1" value={p.vo2max ?? ''} onChange={set('vo2max')} /></Field>
        <Field label="FC máxima" hint={est ? `Por edad: ~${est}` : undefined}><input className="field" type="number" value={p.hrMax ?? ''} onChange={set('hrMax')} /></Field>
        <Field label="FC en reposo"><input className="field" type="number" value={p.hrRest ?? ''} onChange={set('hrRest')} /></Field>
        <Field label="Peso objetivo (kg)"><input className="field" type="number" step="0.5" value={p.weightGoal ?? ''} onChange={set('weightGoal')} /></Field>
      </div>
      <div className="flex justify-end gap-2">
        {canCancel && <button type="button" onClick={onDone} className="rounded-xl px-4 py-2 text-sm text-mute hover:text-ink">Cancelar</button>}
        <button type="submit" className="rounded-xl bg-volt px-4 py-2 text-sm font-medium text-black transition hover:bg-[#f4efe4]">Guardar</button>
      </div>
    </form>
  )
}

function Zones({ p }: { p: Profile }) {
  const bounds = zoneBounds(p)
  return (
    <Card className="p-5">
      <SectionTitle>Tus zonas de pulso</SectionTitle>
      <div className="grid gap-2">
        {ZONE_NAMES.map((n, z) => (
          <div key={n} className="flex items-center gap-3 rounded-xl bg-white/[0.02] px-3 py-2.5">
            <span className="h-8 w-1.5 rounded-full" style={{ background: ZONE_COLORS[z] }} />
            <div className="flex-1">
              <div className="text-sm font-medium">{n}</div>
              <div className="text-xs text-mute">{['Rodaje de recuperación', 'Donde vive el plan: podés hablar', 'Ritmo sostenido, cuesta hablar', 'Intervalos fuertes', 'Sprints, pocos minutos'][z]}</div>
            </div>
            <div className="font-display text-lg font-semibold tnum">{bounds[z]}–{bounds[z + 1]}</div>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** fitness/fatiga de los últimos 60 días y zonas de pulso de las últimas 4 semanas */
function LoadAndZones() {
  const { state } = useStore()
  const { profile } = state
  const t = today()
  const load = useMemo(() => loadSeries(state.activities, profile, 60), [state.activities, profile])
  const zones = useMemo(() => {
    const z = [0, 0, 0, 0, 0]
    for (const a of ridesOnly(state.activities).filter((a) => isoDate(a.start) >= addDays(t, -27))) activityZones(a, profile).forEach((v, i) => (z[i] += v))
    const total = z.reduce((a, b) => a + b, 0)
    return { data: z.map((v, i) => ({ name: ZONE_NAMES[i], value: Math.round(v / 60), color: ZONE_COLORS[i] })), total }
  }, [state.activities, profile, t])
  return (
    <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
      <Card className="p-5">
        <SectionTitle right={<div className="flex items-center gap-3 text-[11px] text-mute"><Legend c="#5cc8ff" l="Fitness" line /><Legend c="#ff5d4a" l="Fatiga" line /></div>}>Fitness y fatiga · 60 días</SectionTitle>
        {load.length > 1 ? (
          <div className="h-[180px]">
            <ResponsiveContainer>
              <AreaChart data={load} margin={{ left: -28, right: 0, top: 4 }}>
                <defs><linearGradient id="ctlG2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5cc8ff" stopOpacity={0.35} /><stop offset="1" stopColor="#5cc8ff" stopOpacity={0} /></linearGradient></defs>
                <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={false} minTickGap={40} />
                <YAxis tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTip labelFmt={shortDate} />} />
                <Area dataKey="ctl" name="Fitness" stroke="#5cc8ff" strokeWidth={2} fill="url(#ctlG2)" />
                <Area dataKey="atl" name="Fatiga" stroke="#ff5d4a" strokeWidth={1.5} fill="transparent" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="py-10 text-center text-sm text-mute">Sin salidas todavía.</p>}
      </Card>
      <Card className="p-5">
        <SectionTitle>Zonas de pulso · 4 semanas</SectionTitle>
        {zones.total > 0 ? (
          <div className="grid gap-2.5">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-white/[0.04]">
              {zones.data.map((d) => d.value > 0 && <motion.div key={d.name} initial={{ width: 0 }} animate={{ width: `${(d.value * 60 / zones.total) * 100}%` }} transition={{ duration: 0.7 }} style={{ background: d.color }} />)}
            </div>
            {zones.data.map((d) => (
              <div key={d.name} className="flex items-center gap-2 text-xs">
                <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                <span className="text-mute">{d.name}</span>
                <span className="ml-auto tnum">{dur(d.value * 60, true)}</span>
                <span className="w-9 text-right text-dim tnum">{Math.round((d.value * 60 / zones.total) * 100)}%</span>
              </div>
            ))}
          </div>
        ) : <p className="py-10 text-center text-sm text-mute">Sin datos de pulso.</p>}
      </Card>
    </div>
  )
}
