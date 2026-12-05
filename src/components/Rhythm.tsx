import { useMemo } from 'react'
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar } from 'recharts'
import { TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { useStore } from '../lib/store'
import { ridesOnly } from '../lib/metrics'
import { isoDate, km, parseISODate, shortDate, today } from '../lib/format'
import { Card, ChartTip, CountUp, SectionTitle, cx } from './ui'

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Km acumulados del mes + evolución de ritmo/pulso: pensado para salir libre y sumar km */
export default function MonthAndRhythm() {
  const { state } = useStore()
  const rides = useMemo(() => ridesOnly(state.activities), [state.activities])
  const t = today()
  const d = parseISODate(t)
  const monthName = d.toLocaleString('es-AR', { month: 'long' })
  const prevMonthName = new Date(d.getFullYear(), d.getMonth() - 1, 1).toLocaleString('es-AR', { month: 'long' })

  const cumul = useMemo(() => {
    const y = d.getFullYear(), m = d.getMonth()
    const byDay = (yy: number, mm: number) => {
      const map = new Map<number, number>()
      for (const a of rides) {
        const ad = new Date(a.start)
        if (ad.getFullYear() === yy && ad.getMonth() === mm) map.set(ad.getDate(), (map.get(ad.getDate()) ?? 0) + a.distanceKm)
      }
      return map
    }
    const cur = byDay(y, m)
    const pd = new Date(y, m - 1, 1)
    const prev = byDay(pd.getFullYear(), pd.getMonth())
    const days = new Date(y, m + 1, 0).getDate()
    let c = 0, p = 0
    const out: { day: number; actual?: number; anterior: number }[] = []
    for (let i = 1; i <= days; i++) {
      p += prev.get(i) ?? 0
      if (i <= d.getDate()) c += cur.get(i) ?? 0
      out.push({ day: i, actual: i <= d.getDate() ? +c.toFixed(1) : undefined, anterior: +p.toFixed(1) })
    }
    return { out, total: c, prevSameDay: out[d.getDate() - 1]?.anterior ?? 0, prevTotal: p }
  }, [rides, d.getFullYear(), d.getMonth(), d.getDate()])

  const rhythm = useMemo(() => {
    const list = rides.filter((a) => a.distanceKm >= 3 && a.movingSec > 0 && a.avgSpeed > 0).slice(0, 20).reverse()
    const data = list.map((a) => ({
      date: isoDate(a.start),
      label: shortDate(isoDate(a.start)),
      vel: +a.avgSpeed.toFixed(1),
      fc: a.avgHr,
      km: +a.distanceKm.toFixed(1),
    }))
    const last5 = list.slice(-5), prev5 = list.slice(-10, -5)
    const eff = (xs: typeof list) => avg(xs.filter((a) => a.avgHr).map((a) => (a.avgSpeed / a.avgHr!) * 100))
    return {
      data,
      vel: avg(last5.map((a) => a.avgSpeed)),
      velDelta: prev5.length ? avg(last5.map((a) => a.avgSpeed)) - avg(prev5.map((a) => a.avgSpeed)) : null,
      fc: avg(last5.filter((a) => a.avgHr).map((a) => a.avgHr!)),
      eff: eff(last5),
      effDelta: prev5.some((a) => a.avgHr) && last5.some((a) => a.avgHr) ? eff(last5) - eff(prev5) : null,
    }
  }, [rides])

  const diff = cumul.total - cumul.prevSameDay

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card className="p-5" delay={0.08}>
        <SectionTitle>Km acumulados · {monthName}</SectionTitle>
        <div className="mb-3 flex items-end gap-5">
          <div className="font-display text-4xl font-semibold leading-none"><CountUp value={cumul.total} decimals={1} /><span className="ml-1 text-base font-normal text-mute">km</span></div>
          {cumul.prevSameDay > 0 && (
            <div className={cx('pb-1 text-xs tnum', diff >= 0 ? 'text-volt-ink' : 'text-mute')}>
              {diff >= 0 ? '+' : ''}{km(diff)} km vs {prevMonthName} a esta altura
            </div>
          )}
        </div>
        <div className="h-[150px]">
          <ResponsiveContainer>
            <AreaChart data={cumul.out} margin={{ left: -24, right: 4, top: 4 }}>
              <defs>
                <linearGradient id="cum" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e6dfcf" stopOpacity={0.35} /><stop offset="1" stopColor="#e6dfcf" stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} interval={4} />
              <YAxis tickLine={false} axisLine={false} />
              <Tooltip content={<ChartTip labelFmt={(v: number) => `Día ${v}`} fmt={(v: number) => `${km(v)} km`} />} />
              <Area dataKey="anterior" name={prevMonthName} stroke="rgb(255 255 255 / 0.25)" strokeDasharray="4 4" fill="transparent" strokeWidth={1.5} />
              <Area dataKey="actual" name={monthName} stroke="#e6dfcf" strokeWidth={2.2} fill="url(#cum)" connectNulls={false} animationDuration={1000} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="p-5" delay={0.12}>
        <SectionTitle right={<span className="text-[11px] text-dim">últimas {rhythm.data.length} salidas</span>}>Tus ritmos</SectionTitle>
        {rhythm.data.length > 1 ? (
          <>
            <div className="mb-3 grid grid-cols-3 gap-3">
              <Metric label="Vel. media" value={rhythm.vel} unit="km/h" delta={rhythm.velDelta} />
              <Metric label="FC media" value={rhythm.fc} unit="ppm" />
              <Metric label="Eficiencia" value={rhythm.eff} unit="km/h c/100 ppm" delta={rhythm.effDelta} decimals={2} />
            </div>
            <div className="h-[132px]">
              <ResponsiveContainer>
                <ComposedChart data={rhythm.data} margin={{ left: -24, right: -18, top: 4 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis yAxisId="v" tickLine={false} axisLine={false} domain={['dataMin - 2', 'dataMax + 2']} tickFormatter={(v: number) => String(Math.round(v))} />
                  <YAxis yAxisId="h" orientation="right" tickLine={false} axisLine={false} domain={['dataMin - 8', 'dataMax + 8']} tickFormatter={(v: number) => String(Math.round(v))} />
                  <YAxis yAxisId="k" hide domain={[0, (m: number) => m * 3]} />
                  <Tooltip content={<ChartTip fmt={(v: number, k: string) => (k === 'vel' ? `${km(v)} km/h` : k === 'fc' ? `${v} ppm` : `${km(v)} km`)} />} />
                  <Bar yAxisId="k" dataKey="km" name="Distancia" fill="rgb(255 255 255 / 0.07)" barSize={10} radius={3} />
                  <Line yAxisId="v" dataKey="vel" name="Velocidad" stroke="#e6dfcf" strokeWidth={2} dot={{ r: 2.5, strokeWidth: 0, fill: '#e6dfcf' }} animationDuration={900} />
                  <Line yAxisId="h" dataKey="fc" name="Pulso" stroke="#ff5d4a" strokeWidth={1.5} dot={false} connectNulls animationDuration={900} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-[11px] text-dim">Comparando tus últimas 5 salidas con las 5 anteriores. Si con el mismo pulso vas más rápido (sube la eficiencia), estás ganando base.</p>
          </>
        ) : <p className="py-12 text-center text-sm text-mute">Con un par de salidas ves cómo evolucionan tu velocidad y tu pulso.</p>}
      </Card>
    </div>
  )
}

function Metric({ label, value, unit, delta, decimals = 1 }: { label: string; value: number; unit: string; delta?: number | null; decimals?: number }) {
  const Icon = delta == null || Math.abs(delta) < 0.05 ? Minus : delta > 0 ? TrendingUp : TrendingDown
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">{label}</div>
      <div className="font-display text-xl font-semibold tnum">{value ? km(value, decimals) : '—'}</div>
      <div className="flex items-center gap-1 text-[10px] text-mute">
        {delta != null && <Icon size={11} className={delta > 0.05 ? 'text-volt-ink' : delta < -0.05 ? 'text-hr' : ''} />}
        <span className="truncate">{delta != null ? `${delta > 0 ? '+' : ''}${km(delta, decimals)} · ` : ''}{unit}</span>
      </div>
    </div>
  )
}

