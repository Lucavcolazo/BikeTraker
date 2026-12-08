import { useMemo } from 'react'
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, Bar } from 'recharts'
import { TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { useStore } from '../lib/store'
import { ridesOnly } from '../lib/metrics'
import { isoDate, km, shortDate } from '../lib/format'
import { Card, ChartTip, SectionTitle } from './ui'

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** Evolución de velocidad y pulso de las últimas salidas */
export default function RhythmCard() {
  const { state } = useStore()
  const rides = useMemo(() => ridesOnly(state.activities), [state.activities])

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
    const hrs = (xs: typeof list) => xs.filter((a) => a.avgHr).map((a) => a.avgHr!)
    return {
      data,
      vel: avg(last5.map((a) => a.avgSpeed)),
      velDelta: prev5.length ? avg(last5.map((a) => a.avgSpeed)) - avg(prev5.map((a) => a.avgSpeed)) : null,
      fc: avg(hrs(last5)),
      fcDelta: hrs(prev5).length && hrs(last5).length ? avg(hrs(last5)) - avg(hrs(prev5)) : null,
    }
  }, [rides])

  return (
    <Card className="p-5" delay={0.12}>
      <SectionTitle right={<span className="text-[11px] text-dim">{rhythm.data.length === 1 ? 'última salida' : `últimas ${rhythm.data.length} salidas`}</span>}>Tus ritmos</SectionTitle>
      {rhythm.data.length > 1 ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3">
            <Metric label="Vel. media" value={rhythm.vel} unit="km/h · últimas 5" delta={rhythm.velDelta} />
            <Metric label="FC media" value={rhythm.fc} unit="ppm · últimas 5" delta={rhythm.fcDelta} decimals={0} invert />
          </div>
          <div className="h-[200px]">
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
          <div className="mt-2 flex gap-4 text-[11px] text-mute">
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded" style={{ background: '#e6dfcf' }} />Velocidad</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-hr" />Pulso</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-[2px] bg-white/10" />Km</span>
          </div>
        </>
      ) : <p className="py-12 text-center text-sm text-mute">Sin salidas todavía.</p>}
    </Card>
  )
}

function Metric({ label, value, unit, delta, decimals = 1, invert }: { label: string; value: number; unit: string; delta?: number | null; decimals?: number; invert?: boolean }) {
  const good = delta != null && (invert ? delta < -0.05 : delta > 0.05), bad = delta != null && (invert ? delta > 0.05 : delta < -0.05)
  const Icon = delta == null || Math.abs(delta) < 0.05 ? Minus : delta > 0 ? TrendingUp : TrendingDown
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">{label}</div>
      <div className="font-display text-xl font-semibold tnum">{value ? km(value, decimals) : '—'}</div>
      <div className="flex items-center gap-1 text-[10px] text-mute">
        {delta != null && <Icon size={11} className={good ? 'text-volt-ink' : bad ? 'text-hr' : ''} />}
        <span className="truncate">{delta != null ? `${delta > 0 ? '+' : ''}${km(delta, decimals)} · ` : ''}{unit}</span>
      </div>
    </div>
  )
}

