import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSun, Droplets, Moon, Navigation, Sun, Thermometer, Wind } from 'lucide-react'
import type { Activity } from '../lib/types'
import { Card, Ring, cx } from './ui'

/** Open-Meteo: sin API key. */
const API = 'https://api.open-meteo.com/v1/forecast'
const FALLBACK: [number, number] = [-32.07, -60.46]
const CACHE_MIN = 20

interface Hour {
  time: string
  temp: number
  feels: number
  rainProb: number
  rain: number
  code: number
  wind: number
  gust: number
  dir: number
  uv: number
  day: boolean
}

// --------------------------------------------------------------- puntaje para salir
interface Verdict { score: number; label: string; color: string; issues: string[] }

export function rideScore(h: Hour): Verdict {
  let s = 100
  const issues: string[] = []
  const t = h.feels
  if (t < 14) { s -= (14 - t) * 4; issues.push(`Frío ${Math.round(t)}°`) }
  else if (t > 27) { s -= (t - 27) * (t > 33 ? 7 : 4); issues.push(`Calor ${Math.round(t)}°`) }
  if (h.gust > 22) { s -= h.gust <= 35 ? (h.gust - 22) * 1.4 : 18 + (h.gust - 35) * 2.6; issues.push(`Ráfagas ${Math.round(h.gust)} km/h`) }
  else if (h.wind > 20) { s -= (h.wind - 20) * 1.5; issues.push(`Viento ${Math.round(h.wind)} km/h`) }
  if (h.rainProb > 25) { s -= (h.rainProb - 25) * 0.7; if (h.rain < 0.2) issues.push(`Lluvia ${h.rainProb}%`) }
  if (h.rain >= 0.2) { s -= h.rain >= 1 ? 50 : 30; issues.push(h.rain >= 1 ? 'Llueve' : 'Llovizna') }
  if (h.code >= 95) { s = Math.min(s, 5); issues.unshift('Tormenta') }
  if (h.day && h.uv >= 8) { s -= h.uv >= 10 ? 14 : 8; issues.push(`UV ${Math.round(h.uv)}`) }
  if (!h.day) { s = Math.min(s - 5, 55); issues.push('De noche') }
  s = Math.max(0, Math.min(100, Math.round(s)))
  const [label, color] = s >= 80 ? ['Ideal', '#e6dfcf'] : s >= 60 ? ['Buena', '#3fc8a8'] : s >= 40 ? ['Regular', '#ffb547'] : ['Mejor no', '#ff5d4a']
  return { score: s, label, color, issues }
}

function icon(code: number, day: boolean, size = 18) {
  if (code >= 95) return <CloudLightning size={size} />
  if (code >= 80 || (code >= 61 && code <= 67)) return <CloudRain size={size} />
  if (code >= 51 && code <= 57) return <CloudDrizzle size={size} />
  if (code === 45 || code === 48) return <CloudFog size={size} />
  if (code === 3) return <Cloud size={size} />
  if (code === 1 || code === 2) return day ? <CloudSun size={size} /> : <Moon size={size} />
  return day ? <Sun size={size} /> : <Moon size={size} />
}
const DESC: Record<number, string> = { 0: 'Despejado', 1: 'Mayormente despejado', 2: 'Parcialmente nublado', 3: 'Nublado', 45: 'Niebla', 48: 'Niebla', 51: 'Llovizna', 53: 'Llovizna', 55: 'Llovizna', 61: 'Lluvia débil', 63: 'Lluvia', 65: 'Lluvia fuerte', 80: 'Chaparrones', 81: 'Chaparrones', 82: 'Chaparrones fuertes', 95: 'Tormenta', 96: 'Tormenta con granizo', 99: 'Tormenta con granizo' }
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']

// --------------------------------------------------------------- datos
/** dónde arrancan normalmente las salidas (mediana), redondeado a ~1 km */
export function homeOf(acts: Activity[]): [number, number] {
  const starts = acts.slice(0, 30).map((a) => a.poly[0]).filter(Boolean)
  if (starts.length < 3) return FALLBACK
  const med = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]
  return [+med(starts.map((p) => p[0])).toFixed(2), +med(starts.map((p) => p[1])).toFixed(2)]
}

async function fetchHours(lat: number, lon: number): Promise<Hour[]> {
  const ck = `wx:${lat},${lon}`
  try {
    const c = JSON.parse(sessionStorage.getItem(ck) ?? 'null')
    if (c && Date.now() - c.at < CACHE_MIN * 60000) return c.hours
  } catch { /* sin cache */ }
  const vars = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,is_day'
  const url = `${API}?latitude=${lat}&longitude=${lon}&hourly=${vars}&timezone=auto&forecast_days=2&wind_speed_unit=kmh`
  const r = await fetch(url)
  if (!r.ok) throw new Error('clima no disponible')
  const j = await r.json()
  const H = j.hourly
  const hours: Hour[] = H.time.map((time: string, i: number) => ({
    time, temp: H.temperature_2m[i], feels: H.apparent_temperature[i], rainProb: H.precipitation_probability[i] ?? 0,
    rain: H.precipitation[i] ?? 0, code: H.weather_code[i], wind: H.wind_speed_10m[i], gust: H.wind_gusts_10m[i],
    dir: H.wind_direction_10m[i], uv: H.uv_index[i] ?? 0, day: H.is_day[i] === 1,
  }))
  sessionStorage.setItem(ck, JSON.stringify({ at: Date.now(), hours }))
  return hours
}

/** hora local "YYYY-MM-DDTHH:00" (Open-Meteo con timezone=auto usa la hora del lugar) */
const nowKey = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`
}

/** mejor ventana de 2 h con luz en lo que queda de hoy (o mañana si hoy ya no hay) */
function bestWindow(hours: Hour[], from: number) {
  const pick = (list: Hour[]) => {
    let best: { i: number; avg: number } | null = null
    for (let i = 0; i + 1 < list.length; i++) {
      if (!list[i].day || !list[i + 1].day) continue
      const avg = (rideScore(list[i]).score + rideScore(list[i + 1]).score) / 2
      if (!best || avg > best.avg) best = { i, avg }
    }
    return best ? { start: list[best.i].time, end: list[best.i + 1].time, avg: Math.round(best.avg) } : null
  }
  const today = hours[from]?.time.slice(0, 10)
  const rest = hours.slice(from).filter((h) => h.time.slice(0, 10) === today)
  const w = pick(rest)
  if (w) return { ...w, tomorrow: false }
  const tom = hours.filter((h) => h.time.slice(0, 10) > (today ?? ''))
  const w2 = pick(tom.slice(0, 24))
  return w2 ? { ...w2, tomorrow: true } : null
}

// --------------------------------------------------------------- UI
export default function WeatherCard({ activities }: { activities: Activity[] }) {
  const [lat, lon] = useMemo(() => homeOf(activities), [activities])
  const [hours, setHours] = useState<Hour[] | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    fetchHours(lat, lon).then((h) => alive && setHours(h)).catch(() => alive && setErr(true))
    return () => { alive = false }
  }, [lat, lon])

  if (err) return null
  if (!hours) return <Card className="h-[188px] animate-pulse p-5"><span /></Card>

  const k = nowKey()
  const idx = Math.max(0, hours.findIndex((h) => h.time === k))
  const now = hours[idx]
  const v = rideScore(now)
  const next = hours.slice(idx, idx + 12)
  const win = bestWindow(hours, idx)
  const hh = (t: string) => `${+t.slice(11, 13)} h`

  return (
    <Card className="p-5">
      <div className="grid gap-5 lg:grid-cols-[auto_1fr_1.25fr] lg:items-center">
        <div className="flex items-center gap-4">
          <Ring pct={v.score / 100} size={92} stroke={8} color={v.color}>
            <div className="font-display text-2xl font-semibold leading-none tnum">{v.score}</div>
          </Ring>
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-mute">Para salir ahora</div>
            <div className="font-display text-2xl font-semibold" style={{ color: v.color }}>{v.label}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {v.issues.slice(0, 3).map((i) => <span key={i} className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[11px] text-mute">{i}</span>)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 text-sm">
          <div className="col-span-2 flex items-center gap-2 text-mute">{icon(now.code, now.day)} {DESC[now.code] ?? ''}</div>
          <Datum icon={<Thermometer size={13} />} v={`${Math.round(now.temp)}°`} s={`ST ${Math.round(now.feels)}°`} />
          <Datum icon={<Droplets size={13} />} v={`${now.rainProb}%`} s={now.rain ? `${now.rain} mm` : 'lluvia'} />
          <Datum icon={<Wind size={13} />} v={`${Math.round(now.wind)}`} s={`ráf. ${Math.round(now.gust)} km/h`} />
          <Datum icon={<Navigation size={13} style={{ transform: `rotate(${now.dir + 180}deg)` }} />} v={COMPASS[Math.round(now.dir / 45) % 8]} s={now.day ? `UV ${Math.round(now.uv)}` : ''} />
        </div>

        <div>
          <div className="mb-2 flex items-baseline justify-between text-xs">
            <span className="text-mute">Próximas horas</span>
            {win && <span className="text-mute">Mejor: <span className="text-ink">{win.tomorrow ? 'mañana ' : ''}{+win.start.slice(11, 13)}–{+win.end.slice(11, 13) + 1} h</span></span>}
          </div>
          <div className="flex h-[92px] items-end gap-1">
            {next.map((h, i) => {
              const r = rideScore(h)
              const inWin = win && h.time >= win.start && h.time <= win.end
              return (
                <div key={h.time} className="flex flex-1 flex-col items-center gap-1" title={`${hh(h.time)} · ${r.label} · ${Math.round(h.feels)}° · ráf. ${Math.round(h.gust)} km/h · lluvia ${h.rainProb}%`}>
                  <motion.div initial={{ height: 0 }} animate={{ height: `${Math.max(8, r.score) * 0.62}px` }} transition={{ delay: i * 0.03, duration: 0.45, ease: 'easeOut' }}
                    className={cx('w-full rounded-[4px]', inWin && 'ring-1 ring-ink/40')} style={{ background: r.color, opacity: i === 0 ? 1 : 0.75 }} />
                  <span className={cx('text-[10px] tnum', i === 0 ? 'text-ink' : 'text-dim')}>{i === 0 ? 'ya' : +h.time.slice(11, 13)}</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </Card>
  )
}

function Datum({ icon, v, s }: { icon: React.ReactNode; v: string; s: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="translate-y-[1px] text-dim">{icon}</span>
      <span className="font-display text-lg font-semibold tnum">{v}</span>
      <span className="text-xs text-mute">{s}</span>
    </div>
  )
}
