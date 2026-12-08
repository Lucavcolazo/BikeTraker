import { useMemo } from 'react'
import { motion } from 'motion/react'
import { Bar as RBar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, AreaChart, ReferenceLine } from 'recharts'
import { ArrowUpRight, Clock, Flame, Mountain, Route, Upload, Zap, Wrench, CalendarClock } from 'lucide-react'
import { useStore } from '../lib/store'
import { plannedByDate, plannedWeekKm } from '../lib/plan'
import { ridesOnly, actsInRange, activityZones, bikeOdometer, componentWear, formLabel, kmByDay, loadSeries, recovery, totals, weeklyKm, wearColor, weekStreak, ZONE_COLORS, ZONE_NAMES } from '../lib/metrics'
import { addDays, dur, isoDate, km, longDate, parseISODate, relDays, shortDate, today, weekStart, dow, timeOf } from '../lib/format'
import { Bar, Card, ChartTip, Chip, CountUp, Empty, Ring, SectionTitle, Stat, cx } from '../components/ui'
import { RouteSketch } from '../components/maps'
import { go } from '../App'
import MonthAndRhythm from '../components/Rhythm'
import WeatherCard from '../components/Weather'

export default function Overview() {
  const { state } = useStore()
  const { profile, plans } = state
  const all_ = state.activities
  const acts = useMemo(() => ridesOnly(all_), [all_])
  const t = today()
  const wk = weekStart(t)
  const planned = useMemo(() => plannedByDate(plans), [plans])
  const planWeek = useMemo(() => plannedWeekKm(plans), [plans])
  const realWeek = useMemo(() => weeklyKm(acts), [acts])

  const week = totals(actsInRange(acts, wk, addDays(wk, 6)))
  const lastWeek = totals(actsInRange(acts, addDays(wk, -7), addDays(wk, -1)))
  const monthStart = t.slice(0, 8) + '01'
  const month = totals(actsInRange(acts, monthStart, t))
  const all = totals(acts)
  const weekPlan = planWeek.get(wk) ?? 0

  const load = useMemo(() => loadSeries(all_, profile, 60), [all_, profile])
  const form = load.at(-1)

  const avg4 = useMemo(() => {
    const ws = [1, 2, 3, 4].map((i) => realWeek.get(addDays(wk, -7 * i)) ?? 0)
    return ws.reduce((a, b) => a + b, 0) / 4
  }, [realWeek, wk])
  const monthName = parseISODate(t).toLocaleString('es-AR', { month: 'long' })

  const chart = useMemo(() => {
    const weeks = new Set<string>([...planWeek.keys(), ...realWeek.keys()])
    const sorted = [...weeks].sort()
    if (!sorted.length) return []
    const out = []
    for (let w = sorted[0]; w <= sorted[sorted.length - 1]; w = addDays(w, 7))
      out.push({ w, label: shortDate(w), plan: planWeek.get(w) ?? 0, real: +(realWeek.get(w) ?? 0).toFixed(1), current: w === wk })
    return out
  }, [planWeek, realWeek, wk])

  const zones = useMemo(() => {
    const z = [0, 0, 0, 0, 0]
    for (const a of actsInRange(all_, addDays(t, -27), t)) activityZones(a, profile).forEach((s, i) => (z[i] += s))
    const total = z.reduce((a, b) => a + b, 0)
    return { data: z.map((s, i) => ({ name: ZONE_NAMES[i], value: Math.round(s / 60), color: ZONE_COLORS[i] })), total }
  }, [acts, profile, t])

  const last = acts[0]
  const bike = state.bikes[0]
  const odo = bike ? bikeOdometer(bike, acts, bike.id) : 0
  const worn = state.components
    .filter((c) => c.bikeId === bike?.id)
    .map((c) => ({ c, ...componentWear(c, odo) }))
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 4)

  const hour = new Date().getHours()
  const hello = hour < 12 ? 'Buen día' : hour < 20 ? 'Buenas tardes' : 'Buenas noches'

  return (
    <div className="grid gap-5">
      {/* Hero */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-volt-ink">{longDate(t)}</div>
          <h1 className="font-display text-3xl font-semibold md:text-[44px] md:leading-[1.05]">
            {hello}{profile.name ? `, ${profile.name}` : ''}.
          </h1>
          <p className="mt-2 max-w-xl text-mute">
            {month.rides ? (
              <>En {monthName} llevás <span className="text-ink tnum">{km(month.km)} km</span> en {month.rides} {month.rides === 1 ? 'salida' : 'salidas'}{acts[0] ? <> · la última fue {relDays(isoDate(acts[0].start))}</> : null}.</>
            ) : acts.length ? `Todavía no saliste en ${monthName}. A sumar km.` : 'Importá tus salidas para empezar.'}
          </p>
        </div>
        {!acts.length && (
          <a href="#/salidas" className="inline-flex items-center gap-2 rounded-xl bg-volt px-4 py-2.5 text-sm font-semibold text-black">
            <Upload size={16} /> Cargar mi primera salida
          </a>
        )}
      </div>

      <WeatherCard activities={acts} />

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Card className="col-span-2 flex items-center gap-5 p-5 md:col-span-3 xl:col-span-2">
          <Ring pct={weekPlan ? week.km / weekPlan : avg4 ? week.km / avg4 : week.km ? 1 : 0} size={112} stroke={9}>
            <div>
              {weekPlan || avg4 ? <>
                <div className="font-display text-2xl font-semibold leading-none"><CountUp value={Math.round((week.km / (weekPlan || avg4)) * 100)} />%</div>
                <div className="mt-1 text-[10px] uppercase leading-tight tracking-wider text-mute">{weekPlan ? 'del plan' : <>de tu<br />promedio</>}</div>
              </> : <div className="text-[10px] uppercase leading-tight tracking-wider text-mute">semana<br />libre</div>}
            </div>
          </Ring>
          <div className="flex-1">
            <Stat label="Km esta semana" value={week.km} decimals={1} unit={weekPlan ? `/ ${weekPlan} km` : 'km'}
              sub={!weekPlan && avg4 ? `Tu promedio: ${km(avg4, 0)} km por semana` : lastWeek.km ? `${week.km >= lastWeek.km ? '+' : ''}${km(week.km - lastWeek.km)} km vs semana pasada` : `${week.rides} salidas`} icon={<Route size={13} />} />
            <div className="mt-3 flex gap-4 text-xs text-mute">
              <span><span className="text-ink tnum">{week.rides}</span> salidas</span>
              <span><span className="text-ink tnum">{dur(week.sec, true)}</span> en movimiento</span>
            </div>
          </div>
        </Card>
        <StreakCard />
        <Card className="p-5" delay={0.1}><Stat label="Desnivel semana" value={week.elev} unit="m" sub={`Total: ${km(all.elev, 0)} m`} icon={<Mountain size={13} />} /></Card>
        <RecoveryCard form={form} />
      </div>

      <MonthAndRhythm />

      {/* Weekly chart + last ride */}
      <div className="grid gap-3 xl:grid-cols-[1fr_380px]">
        <Card className="p-5" delay={0.1}>
          <SectionTitle right={<div className="flex items-center gap-3 text-xs text-mute"><Legend c="rgb(255 255 255 / 0.12)" l="Plan" /><Legend c="#e6dfcf" l="Real" /></div>}>Kilómetros por semana</SectionTitle>
          <div className="h-[260px]">
            <ResponsiveContainer>
              <ComposedChart data={chart} barGap={-22} margin={{ left: -18, right: 4, top: 6 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={10} />
                <YAxis tickLine={false} axisLine={false} />
                <Tooltip content={<ChartTip fmt={(v: number) => `${km(v)} km`} />} cursor={{ fill: 'rgb(255 255 255 / 0.03)' }} />
                <RBar dataKey="plan" name="Plan" barSize={22} radius={[6, 6, 2, 2]} fill="rgb(255 255 255 / 0.08)" isAnimationActive animationDuration={700} />
                <RBar dataKey="real" name="Real" barSize={22} radius={[6, 6, 2, 2]} animationDuration={900}>
                  {chart.map((d) => <Cell key={d.w} fill={!d.real ? 'transparent' : !d.plan || d.real >= d.plan * 0.8 ? '#e6dfcf' : '#7d786c'} />)}
                </RBar>
                {chart.some((d) => d.current) && <ReferenceLine x={chart.find((d) => d.current)?.label} stroke="#e6dfcf" strokeDasharray="3 4" strokeOpacity={0.5} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="flex flex-col overflow-hidden" delay={0.15} onClick={last ? () => go(`salidas/${last.id}`) : undefined}>
          {last ? (
            <>
              <div className="relative h-44 bg-[radial-gradient(circle_at_50%_40%,rgb(230_223_207/0.08),transparent_70%)]">
                {last.poly.length > 1 ? <RouteSketch poly={last.poly} className="h-full w-full p-4" /> : <div className="grid h-full place-items-center text-dim"><Route size={40} /></div>}
                <div className="absolute left-4 top-4"><Chip color="#e6dfcf">Última salida</Chip></div>
                <ArrowUpRight size={18} className="absolute right-4 top-4 text-mute" />
              </div>
              <div className="flex flex-1 flex-col gap-3 p-5 pt-3">
                <div>
                  <div className="font-display text-lg font-semibold">{last.name}</div>
                  <div className="text-xs text-mute">{relDays(isoDate(last.start))} · {dow(isoDate(last.start))} {shortDate(isoDate(last.start))} · {timeOf(last.start)}</div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Mini l="Distancia" v={`${km(last.distanceKm)}`} u="km" />
                  <Mini l="Tiempo" v={dur(last.movingSec, true)} />
                  <Mini l="Velocidad" v={km(last.avgSpeed)} u="km/h" />
                  <Mini l="FC media" v={last.avgHr ? String(last.avgHr) : '—'} u={last.avgHr ? 'ppm' : ''} />
                  <Mini l="Desnivel" v={String(last.elevGain)} u="m" />
                  <Mini l="Kcal" v={last.activeKcal ?? last.calories ? String(last.activeKcal ?? last.calories) : '—'} />
                </div>
              </div>
            </>
          ) : (
            <Empty icon={<Route size={22} />} title="Todavía no hay salidas" text="Importá un archivo de Strava o del Apple Watch, o cargala a mano." action={<a href="#/salidas" className="text-sm text-volt-ink">Ir a Salidas →</a>} />
          )}
        </Card>
      </div>

      {/* Calendar + zones + load */}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-[1.3fr_1fr_1fr]">
        <Card className="p-5" delay={0.2}><SectionTitle right={<a href="#/plan" className="text-xs text-volt-ink">Ver plan →</a>}>Temporada</SectionTitle><SeasonGrid /></Card>

        <Card className="p-5" delay={0.25}>
          <SectionTitle>Zonas de FC · últimos 28 días</SectionTitle>
          {zones.total > 0 ? (
            <div className="flex items-center gap-5">
              <div className="relative h-[150px] w-[150px] shrink-0">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={zones.data} dataKey="value" innerRadius={50} outerRadius={70} paddingAngle={2} stroke="none" startAngle={90} endAngle={-270} animationDuration={900}>
                      {zones.data.map((d) => <Cell key={d.name} fill={d.color} />)}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 grid place-items-center text-center">
                  <div><div className="font-display text-xl font-semibold tnum">{Math.round(((zones.data[1].value + zones.data[0].value) / (zones.total / 60)) * 100)}%</div><div className="text-[10px] text-mute">Z1–Z2</div></div>
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-2">
                {zones.data.map((d) => (
                  <div key={d.name} className="flex items-center gap-2 text-xs">
                    <span className="h-2 w-2 rounded-full" style={{ background: d.color }} />
                    <span className="text-mute">{d.name}</span>
                    <span className="ml-auto tnum">{dur(d.value * 60, true)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : <p className="py-10 text-center text-sm text-mute">Sin datos de pulso.</p>}
        </Card>

        <Card className="p-5 lg:col-span-2 xl:col-span-1" delay={0.3}>
          <SectionTitle right={<a href="#/fisico" className="text-xs text-volt-ink">Detalle →</a>}>Fitness y fatiga</SectionTitle>
          {load.length > 1 ? (
            <div className="h-[150px]">
              <ResponsiveContainer>
                <AreaChart data={load} margin={{ left: -28, right: 0, top: 4 }}>
                  <defs>
                    <linearGradient id="ctlG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5cc8ff" stopOpacity={0.35} /><stop offset="1" stopColor="#5cc8ff" stopOpacity={0} /></linearGradient>
                  </defs>
                  <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={false} minTickGap={40} />
                  <YAxis tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTip labelFmt={shortDate} />} />
                  <Area dataKey="ctl" name="Fitness" stroke="#5cc8ff" strokeWidth={2} fill="url(#ctlG)" />
                  <Area dataKey="atl" name="Fatiga" stroke="#ff5d4a" strokeWidth={1.5} fill="transparent" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="py-10 text-center text-sm text-mute">Sin salidas todavía.</p>}
        </Card>
      </div>

      {/* Bike + totals */}
      <div className="grid gap-3 md:grid-cols-[1fr_1.4fr]">
        <Card className="p-5" delay={0.3} onClick={() => go('bici')}>
          <SectionTitle right={<Wrench size={15} className="text-mute" />}>{bike?.name ?? 'Bici'} · <span className="tnum text-ink">{km(odo, 0)} km</span></SectionTitle>
          <div className="grid gap-3.5">
            {worn.map(({ c, pct, left }, i) => (
              <div key={c.id}>
                <div className="mb-1.5 flex justify-between text-xs"><span>{c.name}</span><span className="text-mute tnum">{left > 0 ? `${km(left, 0)} km restantes` : 'Cambiar'}</span></div>
                <Bar pct={pct} color={wearColor(pct)} delay={0.2 + i * 0.08} />
              </div>
            ))}
          </div>
        </Card>
        <Card className="grid grid-cols-2 gap-5 p-5 sm:grid-cols-4" delay={0.35}>
          <Stat label="Km totales" value={all.km} decimals={0} unit="km" icon={<Route size={13} />} />
          <Stat label="Horas" value={all.sec / 3600} decimals={1} unit="h" icon={<Clock size={13} />} />
          <Stat label="Salidas" value={all.rides} icon={<Flame size={13} />} />
          <Stat label="Más larga" value={all.longest} decimals={1} unit="km" icon={<Mountain size={13} />} />
        </Card>
      </div>
    </div>
  )
}

function Legend({ c, l }: { c: string; l: string }) {
  return <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: c }} />{l}</span>
}

function Mini({ l, v, u }: { l: string; v: string; u?: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-dim">{l}</div>
      <div className="font-display text-[15px] font-semibold tnum">{v}{u && <span className="ml-0.5 text-[11px] font-normal text-mute">{u}</span>}</div>
    </div>
  )
}

/** Calendario de temporada: columnas = semanas, filas = días */
export function SeasonGrid() {
  const { state } = useStore()
  const planned = useMemo(() => plannedByDate(state.plans), [state.plans])
  const real = useMemo(() => kmByDay(ridesOnly(state.activities)), [state.activities])
  const t = today()
  const dates = [...planned.keys()].sort()
  const first = weekStart(dates[0] && dates[0] < t ? dates[0] : addDays(t, -21))
  const lastD = dates.at(-1) && dates.at(-1)! > t ? dates.at(-1)! : addDays(t, 21)
  const weeks: string[] = []
  for (let w = first; w <= lastD; w = addDays(w, 7)) weeks.push(w)
  const max = Math.max(40, ...real.values())
  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-1">
        <div className="mr-1 grid grid-rows-7 gap-[3px] text-[9px] leading-[14px] text-dim">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => <span key={i}>{d}</span>)}</div>
        {weeks.map((w, wi) => (
          <div key={w} className="grid grid-rows-7 gap-[3px]">
            {Array.from({ length: 7 }, (_, i) => {
              const d = addDays(w, i)
              const r = real.get(d) ?? 0
              const p = planned.get(d)
              const isToday = d === t
              return (
                <div key={d}
                  title={`${shortDate(d)}${p?.km ? ` · plan ${p.km} km` : ''}${r ? ` · hiciste ${km(r)} km` : ''}`}
                  className={cx('h-[14px] w-[14px] rounded-[4px] transition-transform hover:scale-125', isToday && 'ring-1 ring-white')}
                  style={{
                    background: r ? `color-mix(in srgb, #e6dfcf ${30 + (r / max) * 70}%, #1b1a17)` : p?.km ? 'rgb(255 255 255 / 0.03)' : 'rgb(255 255 255 / 0.045)',
                    boxShadow: p?.km && !r ? `inset 0 0 0 1px ${d < t ? 'rgb(255 93 74 / 0.45)' : 'rgb(255 255 255 / 0.22)'}` : undefined,
                    animation: `fadeIn .4s ${wi * 0.025}s both`,
                  }} />
              )
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-mute">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-volt" />Pedaleado</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-inset ring-white/25" />Planificado</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] ring-1 ring-inset ring-hr/50" />Pendiente</span>
      </div>
    </div>
  )
}

function StreakCard() {
  const { state } = useStore()
  const st = useMemo(() => weekStreak(state.activities, 10), [state.activities])
  return (
    <Card className="p-5" delay={0.05}>
      <Stat label="Racha" value={st.current} unit={st.current === 1 ? 'semana' : 'semanas'} icon={<Flame size={13} />}
        sub={st.atRisk ? <span className="text-amber">Falta salir esta semana</span> : st.best > st.current ? `Récord: ${st.best}` : st.current ? 'Tu récord' : 'Sin racha'} />
      <div className="mt-3 flex gap-1" aria-hidden>
        {st.weeks.map((w, i) => (
          <motion.span key={w.start} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.2 + i * 0.03 }}
            title={w.start} className={cx('h-2.5 flex-1 rounded-[3px]', w.rode ? 'bg-volt' : w.current ? 'border border-dashed border-volt/50' : 'bg-white/[0.06]')} />
        ))}
      </div>
    </Card>
  )
}

function RecoveryCard({ form }: { form?: { tsb: number } }) {
  const { state } = useStore()
  const r = useMemo(() => recovery(state.activities, state.profile), [state.activities, state.profile])
  const ready = r.hoursToReady
  const when = (() => {
    if (!ready) return 'Listo para darle'
    const t = new Date(Date.now() + ready * 36e5)
    const sameDay = t.toDateString() === new Date().toDateString()
    const tomorrow = t.toDateString() === new Date(Date.now() + 864e5).toDateString()
    if (ready <= 3) return `Al 90 % en ~${ready} h`
    return `Al 90 %: ${sameDay ? 'hoy' : tomorrow ? 'mañana' : dow(isoDate(t.toISOString())).toLowerCase()} ${String(t.getHours()).padStart(2, '0')}:00`
  })()
  return (
    <Card className="col-span-2 p-5 md:col-span-1" delay={0.15}>
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-mute"><Zap size={13} /> Recuperación</div>
      <div className="mt-2 flex items-center gap-3">
        <Ring pct={r.pct / 100} size={58} stroke={5} color={r.color}>
          <div className="font-display text-base font-semibold leading-none tnum">{r.pct}<span className="text-[10px] text-mute">%</span></div>
        </Ring>
        <div className="min-w-0">
          <div className="truncate font-display text-[15px] font-semibold leading-tight" style={{ color: r.color }}>{r.label}</div>
          <div className="mt-0.5 text-[11px] leading-snug text-mute">{when}</div>
        </div>
      </div>
      {form && <div className={cx('mt-2 text-[11px]', formLabel(form.tsb).tone)}>Forma {Math.round(form.tsb)} · {formLabel(form.tsb).label}</div>}
    </Card>
  )
}
