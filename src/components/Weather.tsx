import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Droplets, Navigation, Wind } from 'lucide-react'
import WeatherArt from './WeatherArt'
import type { Activity } from '../lib/types'
import { Card, Ring } from './ui'

/** Open-Meteo: sin API key. */
const API = 'https://api.open-meteo.com/v1/forecast'
const FALLBACK: [number, number] = [-32.07, -60.46]
const CACHE_MIN = 20

export interface Hour {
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
  return { score: s, ...labelOf(s), issues }
}

function labelOf(s: number) {
  const [label, color] = s >= 80 ? ['Ideal', '#e6dfcf'] : s >= 60 ? ['Buena', '#3fc8a8'] : s >= 40 ? ['Regular', '#ffb547'] : ['Mejor no', '#ff5d4a']
  return { label, color }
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

export async function fetchHours(lat: number, lon: number): Promise<Hour[]> {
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
/** pronóstico por hora donde salís siempre (cacheado 20 min) */
export function useForecast(activities: Activity[]) {
  const [lat, lon] = useMemo(() => homeOf(activities), [activities])
  const [hours, setHours] = useState<Hour[] | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    fetchHours(lat, lon).then((h) => alive && setHours(h)).catch(() => alive && setErr(true))
    return () => { alive = false }
  }, [lat, lon])
  return { hours, err }
}

/** hora actual y mejor ventana de hoy/mañana */
export function forecastNow(hours: Hour[]) {
  const idx = Math.max(0, hours.findIndex((h) => h.time === nowKey()))
  return { idx, now: hours[idx], win: bestWindow(hours, idx) }
}

export default function WeatherCard({ activities }: { activities: Activity[] }) {
  const { hours, err } = useForecast(activities)

  if (err) return null
  if (!hours) return <Card className="h-[188px] animate-pulse p-5"><span /></Card>

  const k = nowKey()
  const idx = Math.max(0, hours.findIndex((h) => h.time === k))
  const now = hours[idx]
  const v = rideScore(now)
  const next = hours.slice(idx, idx + 13)
  const win = bestWindow(hours, idx)
  // de noche no tiene sentido puntuar "ahora": mostramos la mejor hora de mañana
  const tmrw = !now.day && win?.tomorrow ? hours.find((h) => h.time === win.start) : undefined
  const tv = tmrw ? rideScore(tmrw) : null
  const shown = tv ? { ...tv, score: win!.avg, ...labelOf(win!.avg) } : v

  return (
    <Card className="p-5">
      <div className="grid gap-6 lg:grid-cols-[auto_auto_1fr] lg:items-center lg:gap-8">
        <div className="flex items-center gap-4">
          <Ring pct={shown.score / 100} size={92} stroke={7} color={shown.color}>
            <div className="font-display text-2xl font-semibold leading-none tnum">{shown.score}</div>
          </Ring>
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-mute">{tmrw ? `Mañana a las ${+tmrw.time.slice(11, 13)}` : 'Para salir ahora'}</div>
            <div className="font-display text-2xl font-semibold" style={{ color: shown.color }}>{shown.label}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {tmrw && <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[11px] text-mute">{Math.round(tmrw.temp)}° · {DESC[tmrw.code] ?? ''}</span>}
              {shown.issues.slice(0, tmrw ? 2 : 3).map((i) => <span key={i} className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[11px] text-mute">{i}</span>)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 lg:border-l lg:border-line lg:pl-8">
          <WeatherArt code={now.code} day={now.day} size={72} />
          <div className="grid gap-1.5">
            <div className="flex items-baseline gap-2">
              <span className="font-display text-[34px] font-semibold leading-none tnum">{Math.round(now.temp)}°</span>
              <span className="text-sm text-mute">{DESC[now.code] ?? ''}</span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-mute">
              <span>ST <span className="text-ink tnum">{Math.round(now.feels)}°</span></span>
              <span className="inline-flex items-center gap-1"><Wind size={12} /> <span className="text-ink tnum">{Math.round(now.wind)}</span> · ráf. <span className="text-ink tnum">{Math.round(now.gust)}</span> km/h
                <Navigation size={11} className="text-dim" style={{ transform: `rotate(${now.dir + 180}deg)` }} />{COMPASS[Math.round(now.dir / 45) % 8]}</span>
              <span className="inline-flex items-center gap-1"><Droplets size={12} /> <span className="text-ink tnum">{now.rainProb}%</span></span>
              {now.day && <span>UV <span className="text-ink tnum">{Math.round(now.uv)}</span></span>}
            </div>
          </div>
        </div>

        <HoursChart hours={next} win={win && !win.tomorrow ? win : null} label={win ? `${win.tomorrow ? 'mañana ' : ''}${+win.start.slice(11, 13)}–${+win.end.slice(11, 13) + 1} h` : null} />
      </div>
    </Card>
  )
}

/** curva fina de temperatura; cada punto lleva el color de qué tan bueno está para salir */
function HoursChart({ hours, win, label }: { hours: Hour[]; win: { start: string; end: string } | null; label: string | null }) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 420, H = 104, PX = 10, TOP = 22, BOT = 26
  const n = hours.length
  const temps = hours.map((h) => h.temp)
  const lo = Math.min(...temps) - 1, hi = Math.max(...temps) + 1
  const x = (i: number) => PX + (i * (W - PX * 2)) / Math.max(1, n - 1)
  const y = (t: number) => TOP + (1 - (t - lo) / Math.max(1, hi - lo)) * (H - TOP - BOT)
  const pts = hours.map((h, i) => [x(i), y(h.temp)] as const)
  // curva suave (catmull-rom → bezier)
  const d = pts.reduce((acc, p, i) => {
    if (!i) return `M${p[0]},${p[1]}`
    const p0 = pts[i - 2] ?? pts[i - 1], p1 = pts[i - 1], p3 = pts[i + 1] ?? p
    const c1 = [p1[0] + (p[0] - p0[0]) / 6, p1[1] + (p[1] - p0[1]) / 6]
    const c2 = [p[0] - (p3[0] - p1[0]) / 6, p[1] - (p3[1] - p1[1]) / 6]
    return `${acc} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p[0]},${p[1]}`
  }, '')
  const area = `${d} L${x(n - 1)},${H - BOT} L${x(0)},${H - BOT} Z`
  const wi = win ? [hours.findIndex((h) => h.time === win.start), hours.findIndex((h) => h.time === win.end)] : null
  const scores = hours.map(rideScore)
  const hv = hover !== null ? hours[hover] : null

  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-mute">{hv ? <><span className="text-ink">{hover ? `${+hv.time.slice(11, 13)} h` : 'Ahora'}</span> · <span style={{ color: scores[hover!].color }}>{scores[hover!].label}</span> · ráf. {Math.round(hv.gust)} km/h · lluvia {hv.rainProb}%</> : 'Próximas horas'}</span>
        {label && !hv && <span className="text-mute">Mejor <span className="text-ink">{label}</span></span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" onMouseLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="wx-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#e6dfcf" stopOpacity="0.14" />
            <stop offset="1" stopColor="#e6dfcf" stopOpacity="0" />
          </linearGradient>
        </defs>
        {wi && wi[0] >= 0 && wi[1] >= 0 && (
          <rect x={x(wi[0]) - 8} y={TOP - 14} width={x(wi[1]) - x(wi[0]) + 16} height={H - TOP - BOT + 18} rx={8} fill="#e6dfcf" opacity={0.05} />
        )}
        <line x1={PX} x2={W - PX} y1={H - BOT} y2={H - BOT} stroke="rgb(255 255 255 / 0.07)" />
        <motion.path d={area} fill="url(#wx-area)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.3 }} />
        <motion.path d={d} fill="none" stroke="#e6dfcf" strokeOpacity={0.55} strokeWidth={1.5} strokeLinecap="round"
          initial={{ pathLength: 0 } as never} animate={{ pathLength: 1 } as never} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={TOP - 8} y2={H - BOT} stroke="rgb(255 255 255 / 0.15)" strokeDasharray="2 3" />}
        {hours.map((h, i) => {
          const showT = i === 0 || i % 3 === 0 || i === hover
          return (
            <g key={h.time}>
              {showT && <text x={x(i)} y={y(h.temp) - 9} textAnchor="middle" fontSize={11} fill={i === hover || i === 0 ? '#f2f3f5' : '#8d8f98'} className="tnum">{Math.round(h.temp)}°</text>}
              <motion.circle cx={x(i)} cy={y(h.temp)} r={i === hover ? 4.5 : i === 0 ? 4 : 2.6} fill={scores[i].color} stroke="#0c0c0e" strokeWidth={1.5}
                initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.25 + i * 0.04 }} />
              {/* lluvia: marca fina bajo el eje */}
              {h.rainProb > 15 && <rect x={x(i) - 1} y={H - BOT + 3} width={2} height={Math.max(2, h.rainProb / 100 * 6)} rx={1} fill="#5cc8ff" opacity={0.7} />}
              {(i % 2 === 0) && <text x={x(i)} y={H - 4} textAnchor="middle" fontSize={10} fill={i === 0 ? '#f2f3f5' : '#5c5e68'} className="tnum">{i === 0 ? 'ya' : +h.time.slice(11, 13)}</text>}
              <rect x={x(i) - (W - PX * 2) / (n - 1) / 2} y={0} width={(W - PX * 2) / (n - 1)} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
            </g>
          )
        })}
      </svg>
    </div>
  )
}
