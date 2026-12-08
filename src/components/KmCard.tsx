import { useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useStore } from '../lib/store'
import { ridesOnly, weeklyKm } from '../lib/metrics'
import { addDays, km, shortDate, today, weekStart } from '../lib/format'
import { Card, ChartTip, CountUp, Segmented, cx } from './ui'

type View = 'semana' | 'mes' | 'año'
const BONE = '#e6dfcf'
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function Delta({ v, label }: { v: number; label: string }) {
  return (
    <div className={cx('text-xs tnum', v >= 0 ? 'text-volt-ink' : 'text-mute')}>
      {v >= 0 ? '+' : ''}{km(v)} km <span className="text-dim">vs {label}</span>
    </div>
  )
}

/** Km en una sola tarjeta: semana / mes / año, siempre contra el mismo momento del año pasado */
export default function KmCard() {
  const { state } = useStore()
  const [view, setView] = useState<View>(() => (localStorage.getItem('biketraker-km-view') as View) || 'mes')
  const pick = (v: View) => { setView(v); localStorage.setItem('biketraker-km-view', v) }
  const rides = useMemo(() => ridesOnly(state.activities), [state.activities])
  const t = today()
  const now = new Date()
  const Y = now.getFullYear(), M = now.getMonth(), D = now.getDate()

  // km por día (clave yyyy-m-d sin padding, para comparar fácil)
  const byDay = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of rides) {
      const d = new Date(a.start)
      const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      m.set(k, (m.get(k) ?? 0) + a.distanceKm)
    }
    return m
  }, [rides])
  const dayKm = (y: number, m: number, d: number) => byDay.get(`${y}-${m}-${d}`) ?? 0

  const weeks = useMemo(() => {
    const real = weeklyKm(rides)
    const wk = weekStart(t)
    const out = []
    for (let i = 15; i >= 0; i--) {
      const w = addDays(wk, -7 * i)
      out.push({ w, label: shortDate(w), km: +(real.get(w) ?? 0).toFixed(1), current: i === 0 })
    }
    const prev = out.slice(0, -1).filter((x) => x.km > 0)
    const avg = prev.length ? prev.slice(-4).reduce((a, b) => a + b.km, 0) / Math.min(4, prev.length) : 0
    // misma semana del año pasado (lunes a hoy)
    const lyStart = new Date(Y - 1, M, D)
    const back = (now.getDay() + 6) % 7
    let ly = 0
    for (let i = 0; i <= back; i++) { const d = new Date(lyStart); d.setDate(d.getDate() - i); ly += dayKm(d.getFullYear(), d.getMonth(), d.getDate()) }
    return { out, cur: out[out.length - 1].km, avg, ly }
  }, [rides, t, byDay])

  const month = useMemo(() => {
    const days = new Date(Y, M + 1, 0).getDate()
    const pm = new Date(Y, M - 1, 1)
    let c = 0, p = 0, l = 0
    const out: { day: number; actual?: number; anterior: number; pasado: number }[] = []
    for (let i = 1; i <= days; i++) {
      p += dayKm(pm.getFullYear(), pm.getMonth(), i)
      l += dayKm(Y - 1, M, i)
      if (i <= D) c += dayKm(Y, M, i)
      out.push({ day: i, actual: i <= D ? +c.toFixed(1) : undefined, anterior: +p.toFixed(1), pasado: +l.toFixed(1) })
    }
    const at = out[D - 1]
    return { out, total: c, prev: at.anterior, ly: at.pasado, prevName: MON[pm.getMonth()] }
  }, [byDay, Y, M, D])

  const year = useMemo(() => {
    // acumulado por semana del año, actual vs año pasado
    let c = 0, l = 0
    const out: { label: string; actual?: number; pasado: number }[] = []
    const start = new Date(Y, 0, 1)
    const todayIdx = Math.floor((now.getTime() - start.getTime()) / 864e5)
    let lyAtToday = 0
    for (let i = 0; i < 365; i++) {
      const d = new Date(Y, 0, 1 + i)
      const dl = new Date(Y - 1, d.getMonth(), d.getDate())
      if (i <= todayIdx) c += dayKm(Y, d.getMonth(), d.getDate())
      l += dayKm(Y - 1, dl.getMonth(), dl.getDate())
      if (i === todayIdx) lyAtToday = l
      if (i % 7 === 0 || i === todayIdx) out.push({ label: `${d.getDate()} ${MON[d.getMonth()]}`, actual: i <= todayIdx ? +c.toFixed(1) : undefined, pasado: +l.toFixed(1) })
    }
    return { out, total: c, ly: lyAtToday, lyTotal: l }
  }, [byDay, Y])

  const big = view === 'semana' ? weeks.cur : view === 'mes' ? month.total : year.total
  const sub = view === 'semana' ? 'esta semana' : view === 'mes' ? `en ${new Date(Y, M, 1).toLocaleString('es-AR', { month: 'long' })}` : `en ${Y}`

  return (
    <Card className="p-5" delay={0.08}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-mute">Kilómetros</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-4xl font-semibold leading-none tnum"><CountUp value={big} decimals={view === 'año' ? 0 : 1} /></span>
            <span className="text-sm text-mute">km {sub}</span>
          </div>
        </div>
        <Segmented value={view} onChange={pick} options={[{ value: 'semana', label: 'Semana' }, { value: 'mes', label: 'Mes' }, { value: 'año', label: 'Año' }]} />
      </div>

      <div className="mb-3 flex min-h-[18px] flex-wrap gap-x-5 gap-y-1">
        {view === 'semana' && <>
          {weeks.avg > 0 && <Delta v={weeks.cur - weeks.avg} label="tu promedio" />}
          {weeks.ly > 0 && <Delta v={weeks.cur - weeks.ly} label="hace un año" />}
        </>}
        {view === 'mes' && <>
          {month.prev > 0 && <Delta v={month.total - month.prev} label={`${month.prevName} a esta altura`} />}
          {month.ly > 0 && <Delta v={month.total - month.ly} label={`${MON[M]} ${Y - 1}`} />}
        </>}
        {view === 'año' && year.ly > 0 && <Delta v={year.total - year.ly} label={`${Y - 1} a esta altura`} />}
      </div>

      <div className="h-[200px]">
        <ResponsiveContainer>
          {view === 'semana' ? (
            <BarChart data={weeks.out} margin={{ left: -22, right: 4, top: 4 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} />
              <YAxis tickLine={false} axisLine={false} />
              <Tooltip content={<ChartTip labelFmt={(v: string) => `Semana del ${v}`} fmt={(v: number) => `${km(v)} km`} />} cursor={{ fill: 'rgb(255 255 255 / 0.03)' }} />
              <Bar dataKey="km" name="Km" barSize={18} radius={[5, 5, 2, 2]} animationDuration={700}>
                {weeks.out.map((d) => <Cell key={d.w} fill={d.current ? BONE : 'rgb(230 223 207 / 0.5)'} />)}
              </Bar>
            </BarChart>
          ) : (
            <AreaChart data={view === 'mes' ? month.out : year.out} margin={{ left: -22, right: 4, top: 4 }}>
              <defs>
                <linearGradient id="kmcum" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={BONE} stopOpacity={0.35} /><stop offset="1" stopColor={BONE} stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey={view === 'mes' ? 'day' : 'label'} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={18} />
              <YAxis tickLine={false} axisLine={false} />
              <Tooltip content={<ChartTip labelFmt={(v: string | number) => (view === 'mes' ? `Día ${v}` : String(v))} fmt={(v: number) => `${km(v)} km`} />} />
              {view === 'mes' && <Area dataKey="anterior" name={month.prevName} stroke="rgb(255 255 255 / 0.22)" strokeDasharray="4 4" fill="transparent" strokeWidth={1.4} animationDuration={700} />}
              <Area dataKey="pasado" name={view === 'mes' ? `${MON[M]} ${Y - 1}` : String(Y - 1)} stroke="#5cc8ff" strokeOpacity={0.55} strokeDasharray="1 4" strokeLinecap="round" fill="transparent" strokeWidth={1.8} animationDuration={700} />
              <Area dataKey="actual" name={view === 'mes' ? 'Este mes' : String(Y)} stroke={BONE} strokeWidth={2.2} fill="url(#kmcum)" connectNulls={false} animationDuration={900} />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
      {view !== 'semana' && (
        <div className="mt-2 flex gap-4 text-[11px] text-mute">
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-bone" style={{ background: BONE }} />{view === 'mes' ? 'Este mes' : Y}</span>
          {view === 'mes' && <span className="flex items-center gap-1.5"><span className="h-0 w-3 border-t border-dashed border-white/30" />{month.prevName}</span>}
          <span className="flex items-center gap-1.5"><span className="h-0 w-3 border-t-2 border-dotted border-sky/60" />{view === 'mes' ? `${MON[M]} ${Y - 1}` : Y - 1}</span>
        </div>
      )}
    </Card>
  )
}
