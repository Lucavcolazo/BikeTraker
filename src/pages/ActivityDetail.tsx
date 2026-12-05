import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from 'recharts'
import { ArrowLeft, Pencil, Trash2, Target } from 'lucide-react'
import type { TrackPoint } from '../lib/types'
import { useStore } from '../lib/store'
import { plannedByDate } from '../lib/plan'
import { activityZones, downsample, trimp, ZONE_COLORS, ZONE_NAMES, zoneBounds } from '../lib/metrics'
import { dur, isoDate, km, longDate, timeOf } from '../lib/format'
import { Bar, Button, Card, ChartTip, Chip, Modal, SectionTitle, Segmented } from '../components/ui'
import { RouteMap, legendGradient, type ColorBy } from '../components/maps'
import ActivityForm from '../components/ActivityForm'
import { go } from '../App'

export default function ActivityDetail({ id }: { id: string }) {
  const { state, getTrack, deleteActivity } = useStore()
  const a = state.activities.find((x) => x.id === id)
  const [pts, setPts] = useState<TrackPoint[] | null>(null)
  const [colorBy, setColorBy] = useState<ColorBy>('speed')
  const [hover, setHover] = useState<number | null>(null)
  const [edit, setEdit] = useState(false)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => { if (a?.hasTrack) getTrack(a.id).then((t) => setPts(t ?? [])) }, [a?.id, a?.hasTrack, getTrack])

  const series = useMemo(() => {
    if (!pts?.length) return []
    const idx = downsample(pts.map((_, i) => i), 700)
    return idx.map((i) => ({ i, km: +((pts[i].d ?? 0) / 1000).toFixed(2), ele: pts[i].ele, spd: pts[i].spd !== undefined ? +(pts[i].spd! * 3.6).toFixed(1) : undefined, hr: pts[i].hr, cad: pts[i].cad }))
  }, [pts])

  const splits = useMemo(() => {
    if (!pts?.length || !a) return []
    const step = a.distanceKm > 40 ? 10 : 5
    const out: { from: number; to: number; sec: number; spd: number; hr?: number; elev: number }[] = []
    let startI = 0
    let next = step * 1000
    for (let i = 1; i < pts.length; i++) {
      if ((pts[i].d ?? 0) >= next || i === pts.length - 1) {
        const seg = pts.slice(startI, i + 1)
        let moving = 0, hrS = 0, hrT = 0, gain = 0
        for (let j = 1; j < seg.length; j++) {
          const dt = ((seg[j].t ?? 0) - (seg[j - 1].t ?? 0)) / 1000
          const dd = (seg[j].d ?? 0) - (seg[j - 1].d ?? 0)
          if (dt > 0 && dt < 60 && dd / dt > 0.8) moving += dt
          if (seg[j].hr && dt > 0 && dt < 60) { hrS += seg[j].hr! * dt; hrT += dt }
          const de = (seg[j].ele ?? 0) - (seg[j - 1].ele ?? 0)
          if (de > 0) gain += de
        }
        const dist = ((seg.at(-1)!.d ?? 0) - (seg[0].d ?? 0)) / 1000
        if (dist > 0.3) out.push({ from: (seg[0].d ?? 0) / 1000, to: (seg.at(-1)!.d ?? 0) / 1000, sec: moving, spd: moving ? dist / (moving / 3600) : 0, hr: hrT ? Math.round(hrS / hrT) : undefined, elev: Math.round(gain) })
        startI = i
        next += step * 1000
      }
    }
    return out
  }, [pts, a])

  if (!a) return <div className="py-20 text-center text-mute">No encontré esa salida. <a href="#/salidas" className="text-volt-ink">Volver</a></div>

  const day = isoDate(a.start)
  const plan = plannedByDate(state.plans).get(day)
  const zones = activityZones(a, state.profile)
  const zt = zones.reduce((x, y) => x + y, 0)
  const bounds = zoneBounds(state.profile)
  const hasEle = series.some((s) => s.ele !== undefined)
  const hasHr = series.some((s) => s.hr)
  const maxSplit = Math.max(1, ...splits.map((s) => s.spd))
  const onMove = (e: any) => setHover(e?.activePayload?.[0]?.payload?.i ?? null)

  const stats: [string, string, string?][] = [
    ['Distancia', km(a.distanceKm, 2), 'km'],
    ['Tiempo en mov.', dur(a.movingSec)],
    ['Vel. media', km(a.avgSpeed), 'km/h'],
    ['Vel. máx', a.maxSpeed ? km(a.maxSpeed) : '—', a.maxSpeed ? 'km/h' : undefined],
    ['Desnivel', String(a.elevGain), 'm'],
    ['FC media', a.avgHr ? String(a.avgHr) : '—', a.avgHr ? 'ppm' : undefined],
    ['FC máx', a.maxHr ? String(a.maxHr) : '—', a.maxHr ? 'ppm' : undefined],
    ['Cadencia', a.avgCad ? String(a.avgCad) : '—', a.avgCad ? 'rpm' : undefined],
    ['Kcal', a.activeKcal ?? a.calories ? String(a.activeKcal ?? a.calories) : '—', a.activeKcal ? 'activas' : undefined],
    ['Carga', String(Math.round(trimp(a, state.profile))), 'TRIMP'],
    ...(a.avgPow ? [['Potencia', String(a.avgPow), 'W'] as [string, string, string]] : []),
    ...(a.tempC !== undefined ? [['Temp.', String(a.tempC), '°C'] as [string, string, string]] : []),
  ]

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button onClick={() => go('salidas')} className="mb-3 inline-flex items-center gap-1.5 text-sm text-mute hover:text-ink"><ArrowLeft size={15} /> Salidas</button>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-volt-ink">{longDate(day)} · {timeOf(a.start)}</div>
          <h1 className="font-display text-3xl font-semibold md:text-[40px] md:leading-[1.05]">{a.name}</h1>
          <div className="mt-2 flex flex-wrap gap-2">
            <Chip>{a.sport}</Chip>
            <Chip>{a.source === 'manual' ? 'Carga manual' : `Archivo .${a.source}`}</Chip>
            {a.feel && <Chip color={a.feel <= 3 ? '#5cc8ff' : a.feel <= 6 ? '#e6dfcf' : a.feel <= 8 ? '#ffb547' : '#ff5d4a'}>Esfuerzo {a.feel}/10</Chip>}
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setEdit(true)}><Pencil size={15} /> Editar</Button>
          <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 size={15} /></Button>
        </div>
      </div>

      {plan && (
        <Card className="flex flex-wrap items-center gap-4 p-4">
          <Target size={18} className="text-volt-ink" />
          <div className="flex-1 text-sm"><span className="text-mute">Plan del día ({plan.planName}):</span> {plan.ride} · <span className="tnum">{plan.km} km</span></div>
          <div className="w-40"><Bar pct={plan.km ? a.distanceKm / plan.km : 1} /></div>
          <span className="text-sm tnum">{plan.km ? Math.round((a.distanceKm / plan.km) * 100) : 100}%</span>
        </Card>
      )}

      <div className="grid gap-3 xl:grid-cols-[1fr_340px]">
        {a.hasTrack && a.poly.length > 1 ? (
          <Card className="relative h-[420px] overflow-hidden md:h-[520px]">
            {pts ? <RouteMap points={pts} colorBy={colorBy} hoverIdx={hover} /> : <div className="h-full animate-pulse bg-panel-2" />}
            <div className="absolute left-3 top-3 z-[500]">
              <Segmented value={colorBy} onChange={setColorBy} options={[{ value: 'speed', label: 'Velocidad' }, ...(a.avgHr ? [{ value: 'hr' as ColorBy, label: 'Pulso' }] : []), { value: 'ele', label: 'Altura' }, { value: 'plain', label: 'Liso' }]} />
            </div>
            {colorBy !== 'plain' && (
              <div className="absolute bottom-6 left-3 z-[500] rounded-lg bg-bg/80 px-3 py-2 text-[10px] text-mute backdrop-blur">
                <div className="mb-1 h-1.5 w-32 rounded-full" style={{ background: legendGradient() }} />
                <div className="flex justify-between"><span>bajo</span><span>alto</span></div>
              </div>
            )}
          </Card>
        ) : (
          <Card className="grid place-items-center p-10 text-center text-sm text-mute">Esta salida no tiene recorrido GPS. Si la tenés en Strava, exportá el GPX y volvé a importarla para ver el mapa.</Card>
        )}

        <Card className="grid grid-cols-2 content-start gap-x-4 gap-y-5 p-5">
          {stats.map(([l, v, u]) => (
            <div key={l}>
              <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">{l}</div>
              <div className="font-display text-xl font-semibold tnum">{v}{u && <span className="ml-1 text-xs font-normal text-mute">{u}</span>}</div>
            </div>
          ))}
          {a.notes && <p className="col-span-2 border-t border-line pt-4 text-sm text-mute">“{a.notes}”</p>}
        </Card>
      </div>

      {series.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {hasEle && (
            <ChartCard title="Altimetría" className="lg:col-span-2">
              <AreaChart data={series} onMouseMove={onMove} onMouseLeave={() => setHover(null)} margin={{ left: -16, right: 6, top: 6 }}>
                <defs><linearGradient id="eleG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e6dfcf" stopOpacity={0.35} /><stop offset="1" stopColor="#e6dfcf" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="km" type="number" domain={['dataMin', 'dataMax']} tickLine={false} axisLine={false} tickCount={8} tickFormatter={(v: number) => `${Math.round(v)} km`} />
                <YAxis tickLine={false} axisLine={false} domain={['dataMin - 5', 'dataMax + 5']} tickFormatter={(v: number) => `${Math.round(v)} m`} />
                <Tooltip content={<ChartTip labelFmt={(v: number) => `${km(v)} km`} />} />
                <Area dataKey="ele" name="Altura (m)" stroke="#e6dfcf" strokeWidth={2} fill="url(#eleG)" isAnimationActive animationDuration={900} />
              </AreaChart>
            </ChartCard>
          )}
          <ChartCard title="Velocidad">
            <LineChart data={series} onMouseMove={onMove} onMouseLeave={() => setHover(null)} margin={{ left: -16, right: 6, top: 6 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="km" type="number" domain={['dataMin', 'dataMax']} tickLine={false} axisLine={false} tickCount={6} tickFormatter={(v: number) => String(Math.round(v))} />
              <YAxis tickLine={false} axisLine={false} />
              <Tooltip content={<ChartTip labelFmt={(v: number) => `${km(v)} km`} />} />
              <Line dataKey="spd" name="km/h" stroke="#5cc8ff" dot={false} strokeWidth={1.5} animationDuration={900} />
            </LineChart>
          </ChartCard>
          {hasHr && (
            <ChartCard title="Frecuencia cardíaca">
              <LineChart data={series} onMouseMove={onMove} onMouseLeave={() => setHover(null)} margin={{ left: -16, right: 6, top: 6 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="km" type="number" domain={['dataMin', 'dataMax']} tickLine={false} axisLine={false} tickCount={6} tickFormatter={(v: number) => String(Math.round(v))} />
                <YAxis tickLine={false} axisLine={false} domain={['dataMin - 5', 'dataMax + 5']} tickFormatter={(v: number) => String(Math.round(v))} />
                <Tooltip content={<ChartTip labelFmt={(v: number) => `${km(v)} km`} />} />
                <Line dataKey="hr" name="ppm" stroke="#ff5d4a" dot={false} strokeWidth={1.5} animationDuration={900} />
              </LineChart>
            </ChartCard>
          )}
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle>Tiempo en zonas</SectionTitle>
          {zt > 0 ? (
            <div className="grid gap-3">
              {zones.map((s, z) => (
                <div key={z} className="grid grid-cols-[130px_1fr_70px] items-center gap-3 text-xs">
                  <div><div style={{ color: ZONE_COLORS[z] }}>{ZONE_NAMES[z]}</div><div className="text-dim tnum">{bounds[z]}–{bounds[z + 1]} ppm</div></div>
                  <Bar pct={s / zt} color={ZONE_COLORS[z]} delay={0.1 + z * 0.06} className="h-2.5" />
                  <div className="text-right tnum">{dur(s, true)} <span className="text-dim">{Math.round((s / zt) * 100)}%</span></div>
                </div>
              ))}
            </div>
          ) : <p className="py-6 text-center text-sm text-mute">Sin datos de pulso. Podés cargar los minutos por zona desde Editar.</p>}
        </Card>

        {splits.length > 1 && (
          <Card className="p-5">
            <SectionTitle>Parciales</SectionTitle>
            <div className="grid gap-1.5 text-xs">
              <div className="grid grid-cols-[70px_1fr_60px_50px_50px] gap-3 pb-1 text-dim"><span>Tramo</span><span>Velocidad</span><span className="text-right">Tiempo</span><span className="text-right">FC</span><span className="text-right">↑ m</span></div>
              {splits.map((s, i) => (
                <div key={i} className="grid grid-cols-[70px_1fr_60px_50px_50px] items-center gap-3 tnum">
                  <span className="text-mute">{Math.round(s.from)}–{Math.round(s.to)} km</span>
                  <div className="flex items-center gap-2"><Bar pct={s.spd / maxSplit} color="#5cc8ff" delay={0.05 * i} className="h-2" /><span className="w-10 shrink-0">{km(s.spd)}</span></div>
                  <span className="text-right">{dur(s.sec, true)}</span>
                  <span className="text-right">{s.hr ?? '—'}</span>
                  <span className="text-right">{s.elev}</span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {edit && <ActivityForm open={edit} onClose={() => setEdit(false)} activity={a} />}
      <Modal open={confirm} onClose={() => setConfirm(false)} title="¿Eliminar esta salida?">
        <p className="mb-5 text-sm text-mute">Se borra «{a.name}» y su recorrido de este navegador. Si tenés un backup, ahí sigue.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirm(false)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { await deleteActivity(a.id); go('salidas') }}>Eliminar</Button>
        </div>
      </Modal>
    </div>
  )
}

function ChartCard({ title, children, className }: { title: string; children: React.ReactElement; className?: string }) {
  return (
    <Card className={`p-5 ${className ?? ''}`}>
      <SectionTitle>{title}</SectionTitle>
      <div className="h-[180px]"><ResponsiveContainer>{children}</ResponsiveContainer></div>
    </Card>
  )
}
