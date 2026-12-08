import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Loader2, Navigation, Route, Share2, Trophy, Wind } from 'lucide-react'
import type { Activity } from '../lib/types'
import { useStore } from '../lib/store'
import { records, sameRoute, windSplit } from '../lib/metrics'
import { dur, isoDate, km, longDate, shortDate, timeOf } from '../lib/format'
import { Button, Card, Chip, SectionTitle, cx } from './ui'
import { go } from '../App'

// ------------------------------------------------------------------ récords
export function RecordChips({ a }: { a: Activity }) {
  const { state } = useStore()
  const set = useMemo(() => records(state.activities).setBy.get(a.id) ?? [], [state.activities, a.id])
  return <>{set.map((l) => <Chip key={l} color="#ffcc66" className="ml-1"><Trophy size={11} /> Récord · {l.toLowerCase()}</Chip>)}</>
}

// ------------------------------------------------------------------ misma ruta
export function SameRouteCard({ a }: { a: Activity }) {
  const { state } = useStore()
  const others = useMemo(() => sameRoute(a, state.activities), [a, state.activities])
  if (!others.length) return null
  const all = [...others, a].sort((x, y) => x.start.localeCompare(y.start))
  const fastest = [...all].sort((x, y) => y.avgSpeed - x.avgSpeed)
  const rank = fastest.findIndex((x) => x.id === a.id) + 1
  const best = fastest[0]
  const lo = Math.min(...all.map((x) => x.avgSpeed)), hi = Math.max(...all.map((x) => x.avgSpeed))
  return (
    <Card className="p-5">
      <SectionTitle right={<span className="text-xs text-mute">{all.length} veces</span>}><span className="flex items-center gap-2"><Route size={14} /> Misma ruta</span></SectionTitle>
      <div className="mb-4 flex items-baseline gap-2">
        <span className="font-display text-[34px] font-semibold leading-none tnum">#{rank}</span>
        <span className="text-sm text-mute">de {all.length} por velocidad{best.id === a.id ? ' · tu mejor vez acá' : ` · mejor: ${km(best.avgSpeed)} km/h`}</span>
      </div>
      <div className="flex h-[70px] items-end gap-1.5">
        {all.map((x, i) => {
          const h = hi > lo ? 18 + ((x.avgSpeed - lo) / (hi - lo)) * 52 : 50
          return (
            <button key={x.id} onClick={() => x.id !== a.id && go(`salidas/${x.id}`)} title={`${shortDate(isoDate(x.start))} · ${km(x.avgSpeed)} km/h · ${dur(x.movingSec, true)}`}
              className="group flex flex-1 flex-col items-center justify-end gap-1">
              <motion.div initial={{ height: 0 }} animate={{ height: h }} transition={{ delay: i * 0.04, duration: 0.5 }}
                className={cx('w-full max-w-[26px] rounded-[4px]', x.id === a.id ? 'bg-volt' : 'bg-white/[0.12] group-hover:bg-white/25')} />
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-dim tnum"><span>{shortDate(isoDate(all[0].start))}</span><span>{shortDate(isoDate(all.at(-1)!.start))}</span></div>
    </Card>
  )
}

// ------------------------------------------------------------------ viento
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']

async function fetchWind(a: Activity): Promise<NonNullable<Activity['wind']>> {
  const [lat, lon] = a.poly[0]
  const date = isoDate(a.start)
  const old = Date.now() - Date.parse(a.start) > 5 * 864e5
  const base = old ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast'
  const q = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=${date}&end_date=${date}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m&timezone=auto&wind_speed_unit=kmh`
  const r = await fetch(`${base}?${q}`)
  if (!r.ok) throw new Error('sin datos de viento')
  const H = (await r.json()).hourly
  const h0 = new Date(a.start).getHours()
  const h1 = Math.min(23, new Date(Date.parse(a.start) + a.elapsedSec * 1000).getHours())
  const idx = H.time.map((_: string, i: number) => i).filter((i: number) => i >= h0 && i <= Math.max(h0, h1) && H.wind_speed_10m[i] != null)
  if (!idx.length) throw new Error('sin datos de viento')
  const avg = (k: string) => idx.reduce((s: number, i: number) => s + H[k][i], 0) / idx.length
  // dirección promedio como vector (350° y 10° → 0°, no 180°)
  const vx = idx.reduce((s: number, i: number) => s + Math.sin((H.wind_direction_10m[i] * Math.PI) / 180) * H.wind_speed_10m[i], 0)
  const vy = idx.reduce((s: number, i: number) => s + Math.cos((H.wind_direction_10m[i] * Math.PI) / 180) * H.wind_speed_10m[i], 0)
  const from = Math.round(((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360)
  const split = windSplit(a.poly, from)
  return {
    speed: Math.round(avg('wind_speed_10m')), gust: Math.round(Math.max(...idx.map((i: number) => H.wind_gusts_10m[i] ?? 0))),
    from, temp: Math.round(avg('temperature_2m')),
    head: +split.head.toFixed(2), tail: +split.tail.toFixed(2), cross: +split.cross.toFixed(2),
  }
}

export function WindCard({ a }: { a: Activity }) {
  const { update } = useStore()
  const [err, setErr] = useState(false)
  const w = a.wind
  useEffect(() => {
    if (w || a.poly.length < 10) return
    let alive = true
    fetchWind(a)
      .then((wind) => alive && update((s) => ({ ...s, activities: s.activities.map((x) => (x.id === a.id ? { ...x, wind } : x)) })))
      .catch(() => alive && setErr(true))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, !!w])
  if (a.poly.length < 10 || err) return null
  if (!w) return <Card className="grid min-h-[170px] place-items-center p-5 text-mute"><Loader2 size={18} className="animate-spin" /></Card>
  const verdict = w.speed < 10 ? 'Casi sin viento' : w.head > 0.45 ? 'Mucho viento en contra' : w.tail > 0.45 ? 'Viento a favor' : 'Viento de costado'
  const segs = [
    { l: 'En contra', v: w.head, c: '#ff5d4a' },
    { l: 'De costado', v: w.cross, c: '#8d8f98' },
    { l: 'A favor', v: w.tail, c: '#3fc8a8' },
  ]
  return (
    <Card className="p-5">
      <SectionTitle right={<span className="text-xs text-mute tnum">{w.temp}°</span>}><span className="flex items-center gap-2"><Wind size={14} /> Viento</span></SectionTitle>
      <div className="mb-4 flex items-center gap-4">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-line-2">
          <Navigation size={20} className="text-volt-ink" style={{ transform: `rotate(${w.from + 180}deg)` }} />
        </div>
        <div>
          <div className="font-display text-xl font-semibold">{verdict}</div>
          <div className="text-xs text-mute tnum">{w.speed} km/h del {COMPASS[Math.round(w.from / 45) % 8]} · ráfagas {w.gust} km/h</div>
        </div>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full">
        {segs.map((s) => s.v > 0 && <motion.div key={s.l} initial={{ width: 0 }} animate={{ width: `${s.v * 100}%` }} transition={{ duration: 0.7 }} style={{ background: s.c }} />)}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-mute">
        {segs.map((s) => <span key={s.l} className="tnum"><span style={{ color: s.c }}>●</span> {s.l} {Math.round(s.v * 100)}%</span>)}
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ compartir
async function renderShare(a: Activity): Promise<Blob> {
  const W = 1080, H = 1920
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  await document.fonts.ready
  const font = getComputedStyle(document.body).getPropertyValue('--font-display') || 'system-ui'
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
  const glow = g.createRadialGradient(W / 2, 760, 50, W / 2, 760, 900)
  glow.addColorStop(0, 'rgba(230,223,207,0.10)'); glow.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = glow; g.fillRect(0, 0, W, H)

  // recorrido
  if (a.poly.length > 1) {
    const lat0 = a.poly.reduce((s, p) => s + p[0], 0) / a.poly.length
    const kx = Math.cos((lat0 * Math.PI) / 180)
    const xs = a.poly.map((p) => p[1] * kx), ys = a.poly.map((p) => -p[0])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const box = { x: 120, y: 330, w: W - 240, h: 860 }
    const sc = Math.min(box.w / (x1 - x0 || 1), box.h / (y1 - y0 || 1))
    const ox = box.x + (box.w - (x1 - x0) * sc) / 2, oy = box.y + (box.h - (y1 - y0) * sc) / 2
    g.lineJoin = 'round'; g.lineCap = 'round'
    for (const [lw, col, blur] of [[22, 'rgba(230,223,207,0.12)', 30], [7, '#e6dfcf', 0]] as const) {
      g.beginPath(); g.lineWidth = lw; g.strokeStyle = col; g.shadowColor = '#e6dfcf'; g.shadowBlur = blur
      xs.forEach((x, i) => { const px = ox + (x - x0) * sc, py = oy + (ys[i] - y0) * sc; i ? g.lineTo(px, py) : g.moveTo(px, py) })
      g.stroke()
    }
    g.shadowBlur = 0
    const dot = (i: number, col: string) => { g.beginPath(); g.fillStyle = col; g.arc(ox + (xs[i] - x0) * sc, oy + (ys[i] - y0) * sc, 14, 0, 7); g.fill() }
    dot(0, '#3fc8a8'); dot(xs.length - 1, '#ff5d4a')
  }

  g.fillStyle = '#8d8f98'; g.font = `500 34px ${font}`
  g.fillText(`${longDate(isoDate(a.start))} · ${timeOf(a.start)}`.toUpperCase(), 90, 150)
  g.fillStyle = '#f2f3f5'; g.font = `600 76px ${font}`
  const name = a.name.length > 24 ? a.name.slice(0, 23) + '…' : a.name
  g.fillText(name, 90, 250)

  const stats: [string, string, string][] = [
    ['Distancia', km(a.distanceKm), 'km'],
    ['Tiempo', dur(a.movingSec), ''],
    ['Vel. media', km(a.avgSpeed), 'km/h'],
  ]
  g.font = `600 150px ${font}`
  g.fillStyle = '#e6dfcf'
  g.fillText(stats[0][1], 90, 1420)
  const w0 = g.measureText(stats[0][1]).width
  g.font = `400 48px ${font}`; g.fillStyle = '#8d8f98'; g.fillText('km', 90 + w0 + 16, 1420)
  stats.slice(1).forEach(([l, v, u], i) => {
    const x = 90 + i * 460
    g.fillStyle = '#5c5e68'; g.font = `500 30px ${font}`; g.fillText(l.toUpperCase(), x, 1530)
    g.fillStyle = '#f2f3f5'; g.font = `600 96px ${font}`; g.fillText(v, x, 1630)
    if (u) { const vw = g.measureText(v).width; g.fillStyle = '#8d8f98'; g.font = `400 36px ${font}`; g.fillText(u, x + vw + 12, 1630) }
  })
  const extra = [a.elevGain ? `${a.elevGain} m ↑` : '', a.avgHr ? `${a.avgHr} ppm` : '', a.maxSpeed ? `máx ${km(a.maxSpeed)} km/h` : ''].filter(Boolean).join('   ·   ')
  g.fillStyle = '#8d8f98'; g.font = `400 36px ${font}`; g.fillText(extra, 90, 1730)
  g.fillStyle = '#5c5e68'; g.font = `600 34px ${font}`; g.fillText('BikeTraker', 90, 1840)

  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('no se pudo generar'))), 'image/png'))
}

export function ShareButton({ a }: { a: Activity }) {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  const share = async () => {
    setBusy(true)
    try {
      const blob = await renderShare(a)
      const file = new File([blob], `${a.name.replace(/[^\w\d-]+/g, '-').toLowerCase()}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: a.name })
      else {
        const url = URL.createObjectURL(blob)
        Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
        setTimeout(() => URL.revokeObjectURL(url), 2000)
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'err')
    }
    setBusy(false)
  }
  return <Button onClick={share} disabled={busy} aria-label="Compartir">{busy ? <Loader2 size={15} className="animate-spin" /> : <Share2 size={15} />}<span className="hidden sm:inline">Compartir</span></Button>
}
