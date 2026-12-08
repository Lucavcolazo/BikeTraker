import type { Activity, Profile, TrackPoint, Component, Bike } from './types'
import { addDays, isoDate, today, weekStart } from './format'

export const R = 6371000
export function haversine(a: [number, number], b: [number, number]) {
  const toR = Math.PI / 180
  const dLat = (b[0] - a[0]) * toR
  const dLon = (b[1] - a[1]) * toR
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/** Fill d (cumulative meters) and spd (m/s) where missing; sort by time. */
export function normalizeTrack(pts: TrackPoint[]): TrackPoint[] {
  const p = pts.filter((x) => x.t !== undefined || x.lat !== undefined)
  if (p.every((x) => x.t !== undefined)) p.sort((a, b) => a.t! - b.t!)
  // el Watch graba el pulso cada ~5 s y la distancia cada 1 s: arrastro el último pulso
  // en huecos cortos para que la curva y el tiempo en zonas no queden cortados
  let lastHr: number | undefined, lastHrT = -Infinity
  for (const x of p) {
    if (x.hr) { lastHr = x.hr; lastHrT = x.t ?? lastHrT }
    else if (lastHr && x.t !== undefined && x.t - lastHrT <= 15000) x.hr = lastHr
  }
  const needD = p.some((x) => x.d === undefined)
  let acc = 0
  for (let i = 0; i < p.length; i++) {
    if (needD) {
      if (i > 0 && p[i].lat !== undefined && p[i - 1].lat !== undefined)
        acc += haversine([p[i - 1].lat!, p[i - 1].lon!], [p[i].lat!, p[i].lon!])
      p[i].d = acc
    }
  }
  // smoothed speed over a ~6s window
  for (let i = 0; i < p.length; i++) {
    if (p[i].spd !== undefined && !needD) continue
    if (p[i].t === undefined) { p[i].spd = 0; continue }
    let j = i
    while (j > 0 && p[j - 1].t !== undefined && p[i].t! - p[j - 1].t! <= 6000) j--
    const dt = (p[i].t! - (p[j].t ?? p[i].t!)) / 1000
    p[i].spd = dt > 0 ? Math.max(0, ((p[i].d ?? 0) - (p[j].d ?? 0)) / dt) : i > 0 ? p[i - 1].spd : 0
  }
  return p
}

export function summarize(pts: TrackPoint[]) {
  const n = pts.length
  const distanceKm = n ? (pts[n - 1].d ?? 0) / 1000 : 0
  let moving = 0
  let elapsed = 0
  const hrSec: Record<string, number> = {}
  let hrSum = 0, hrT = 0, maxHr = 0, cadSum = 0, cadT = 0, powSum = 0, powT = 0, maxSpd = 0
  for (let i = 1; i < n; i++) {
    const dt = ((pts[i].t ?? 0) - (pts[i - 1].t ?? 0)) / 1000
    if (dt <= 0) continue
    elapsed += dt
    const dd = (pts[i].d ?? 0) - (pts[i - 1].d ?? 0)
    const sp = dd / dt
    const isMoving = dt < 60 && sp > 0.8
    if (isMoving) moving += dt
    const hr = pts[i].hr
    if (hr && dt < 60) {
      hrSum += hr * dt; hrT += dt
      maxHr = Math.max(maxHr, hr)
      const k = String(Math.round(hr))
      hrSec[k] = (hrSec[k] ?? 0) + dt
    }
    if (isMoving && pts[i].cad) { cadSum += pts[i].cad! * dt; cadT += dt }
    if (isMoving && pts[i].pow !== undefined) { powSum += pts[i].pow! * dt; powT += dt }
    if ((pts[i].spd ?? 0) < 25) maxSpd = Math.max(maxSpd, pts[i].spd ?? 0)
  }
  // elevation gain with hysteresis
  let gain = 0
  let ref: number | undefined
  for (const p of pts) {
    if (p.ele === undefined) continue
    if (ref === undefined) { ref = p.ele; continue }
    if (p.ele - ref > 3) { gain += p.ele - ref; ref = p.ele }
    else if (ref - p.ele > 3) ref = p.ele
  }
  return {
    distanceKm,
    movingSec: moving || elapsed,
    elapsedSec: elapsed,
    elevGain: Math.round(gain),
    avgHr: hrT ? Math.round(hrSum / hrT) : undefined,
    maxHr: maxHr || undefined,
    avgSpeed: moving ? distanceKm / (moving / 3600) : 0,
    maxSpeed: maxSpd ? maxSpd * 3.6 : undefined,
    avgCad: cadT ? Math.round(cadSum / cadT) : undefined,
    avgPow: powT ? Math.round(powSum / powT) : undefined,
    hrSec: hrT ? hrSec : undefined,
  }
}

/** Douglas-Peucker-ish uniform downsample keeping endpoints */
export function downsample<T>(arr: T[], max: number): T[] {
  if (arr.length <= max) return arr
  const out: T[] = []
  const step = (arr.length - 1) / (max - 1)
  for (let i = 0; i < max; i++) out.push(arr[Math.round(i * step)])
  return out
}

// ---------- Zones (Apple Watch usa % de FC de reserva) ----------
export const ZONE_COLORS = ['#5cc8ff', '#3fc8a8', '#ffd84a', '#ff9a3d', '#ff4d5e']
export const ZONE_NAMES = ['Z1 Recuperación', 'Z2 Base aeróbica', 'Z3 Tempo', 'Z4 Umbral', 'Z5 Máximo']
const ZONE_PCT = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0]

export function zoneBounds(p: Profile): number[] {
  return ZONE_PCT.map((x) => Math.round(p.hrRest + (p.hrMax - p.hrRest) * x))
}

export function zoneOf(hr: number, p: Profile): number {
  const b = zoneBounds(p)
  for (let z = 4; z >= 0; z--) if (hr >= b[z]) return z
  return 0
}

export function zoneSeconds(hrSec: Record<string, number> | undefined, p: Profile): number[] {
  const out = [0, 0, 0, 0, 0]
  if (!hrSec) return out
  for (const [bpm, s] of Object.entries(hrSec)) out[zoneOf(+bpm, p)] += s
  return out
}

export function activityZones(a: Activity, p: Profile): number[] {
  if (a.hrSec) return zoneSeconds(a.hrSec, p)
  if (a.zoneMin?.some((x) => x > 0)) return a.zoneMin.map((m) => (m || 0) * 60)
  return [0, 0, 0, 0, 0]
}

const ZONE_MID = [0.55, 0.65, 0.75, 0.85, 0.95]
const trimpUnit = (r: number) => r * 0.64 * Math.exp(1.92 * r)

/** Banister TRIMP; con zonas o FC media cargadas a mano; si no, estimación por duración */
export function trimp(a: Activity, p: Profile): number {
  if (!a.hrSec && a.zoneMin?.some((x) => x > 0)) return a.zoneMin.reduce((t, m, z) => t + (m || 0) * trimpUnit(ZONE_MID[z]), 0)
  if (!a.hrSec && a.avgHr) return (a.movingSec / 60) * trimpUnit(Math.min(1, Math.max(0, (a.avgHr - p.hrRest) / (p.hrMax - p.hrRest))))
  if (a.hrSec) {
    let t = 0
    for (const [bpm, s] of Object.entries(a.hrSec)) {
      const r = Math.min(1, Math.max(0, (+bpm - p.hrRest) / (p.hrMax - p.hrRest)))
      t += (s / 60) * r * 0.64 * Math.exp(1.92 * r)
    }
    return t
  }
  const feel = a.feel ?? 5
  return (a.movingSec / 60) * (0.45 + feel * 0.06)
}

export interface LoadPoint { date: string; load: number; ctl: number; atl: number; tsb: number }

export function loadSeries(acts: Activity[], p: Profile, days = 90): LoadPoint[] {
  if (!acts.length) return []
  const byDay = new Map<string, number>()
  let first = today()
  for (const a of acts) {
    const d = isoDate(a.start)
    if (d < first) first = d
    byDay.set(d, (byDay.get(d) ?? 0) + trimp(a, p))
  }
  const start = addDays(first, -1)
  const end = today()
  let ctl = 0, atl = 0
  const out: LoadPoint[] = []
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const load = byDay.get(d) ?? 0
    const tsb = ctl - atl
    ctl += (load - ctl) / 42
    atl += (load - atl) / 7
    out.push({ date: d, load: Math.round(load), ctl: +ctl.toFixed(1), atl: +atl.toFixed(1), tsb: +tsb.toFixed(1) })
  }
  return out.slice(-days)
}

export function formLabel(tsb: number): { label: string; tone: string } {
  if (tsb > 15) return { label: 'Muy fresco', tone: 'text-sky' }
  if (tsb > 5) return { label: 'Fresco', tone: 'text-volt-ink' }
  if (tsb > -10) return { label: 'Equilibrado', tone: 'text-volt-ink' }
  if (tsb > -25) return { label: 'Cargando', tone: 'text-amber' }
  return { label: 'Fatigado', tone: 'text-hr' }
}

// ---------- Aggregations ----------
/** ¿Es una salida en bici? (Strava exporta también caminatas, running, gym…) */
export const isRide = (a: Activity) => /ciclismo|rodillo|mtb|gravel|e-?bike|ride|bici|cycl/i.test(a.sport) && !/run/i.test(a.sport)
export const ridesOnly = (acts: Activity[]) => acts.filter(isRide)

export function kmByDay(acts: Activity[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const a of acts) {
    const d = isoDate(a.start)
    m.set(d, (m.get(d) ?? 0) + a.distanceKm)
  }
  return m
}

export function actsInRange(acts: Activity[], from: string, to: string) {
  return acts.filter((a) => {
    const d = isoDate(a.start)
    return d >= from && d <= to
  })
}

export function totals(acts: Activity[]) {
  return acts.reduce(
    (t, a) => ({
      km: t.km + a.distanceKm,
      sec: t.sec + a.movingSec,
      elev: t.elev + a.elevGain,
      rides: t.rides + 1,
      longest: Math.max(t.longest, a.distanceKm),
    }),
    { km: 0, sec: 0, elev: 0, rides: 0, longest: 0 },
  )
}

export function weeklyKm(acts: Activity[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const a of acts) {
    const w = weekStart(isoDate(a.start))
    m.set(w, (m.get(w) ?? 0) + a.distanceKm)
  }
  return m
}

export function bikeOdometer(bike: Bike, acts: Activity[], defaultBikeId?: string) {
  return (
    bike.initialKm +
    acts.filter((a) => isRide(a) && (a.bikeId ?? defaultBikeId) === bike.id).reduce((s, a) => s + a.distanceKm, 0)
  )
}

export function componentWear(c: Component, odo: number) {
  const used = Math.max(0, odo - c.installedKm)
  return { used, pct: c.lifeKm > 0 ? used / c.lifeKm : 0, left: c.lifeKm - used }
}

export function wearColor(pct: number) {
  if (pct >= 1) return '#ff4d5e'
  if (pct >= 0.8) return '#ff9a3d'
  if (pct >= 0.6) return '#ffd84a'
  return '#e6dfcf'
}

/** Racha semanal como Strava: semanas seguidas con al menos una salida.
 *  Si esta semana todavía no saliste, la racha sigue viva desde la semana pasada (atRisk). */
export function weekStreak(acts: Activity[], nWeeks = 12) {
  const rode = new Set(ridesOnly(acts).map((a) => weekStart(isoDate(a.start))))
  const cur = weekStart(today())
  const atRisk = !rode.has(cur) && rode.has(addDays(cur, -7))
  let w = rode.has(cur) ? cur : addDays(cur, -7)
  let current = 0
  while (rode.has(w)) { current++; w = addDays(w, -7) }
  let best = 0, run = 0
  const first = [...rode].sort()[0]
  if (first) for (let x = first; x <= cur; x = addDays(x, 7)) { run = rode.has(x) ? run + 1 : 0; best = Math.max(best, run) }
  const weeks = Array.from({ length: nWeeks }, (_, i) => { const s = addDays(cur, -7 * (nWeeks - 1 - i)); return { start: s, rode: rode.has(s), current: s === cur } })
  return { current, best, atRisk, weeks }
}

/** Recuperación (0–100 %): cuánto queda de la fatiga de tus últimas salidas.
 *  Cada salida deja una carga (TRIMP) que se va yendo con el tiempo (vida media ~12 h).
 *  Lo que aguantás depende de tu fitness: con más base, la misma salida te pega menos. */
const REC_TAU = 18 // h
export function recovery(acts: Activity[], p: Profile, at = Date.now()) {
  const rides = ridesOnly(acts).filter((a) => Date.parse(a.start) < at && at - Date.parse(a.start) < 7 * 864e5)
  const ctl = loadSeries(acts, p, 1).at(-1)?.ctl ?? 0
  const cap = 90 + ctl * 3
  const residual = (t: number) => rides.reduce((s, a) => {
    const end = Date.parse(a.start) + (a.elapsedSec || a.movingSec) * 1000
    const h = Math.max(0, (t - end) / 36e5)
    return s + trimp(a, p) * Math.exp(-h / REC_TAU)
  }, 0)
  const pctAt = (t: number) => Math.round(Math.max(5, Math.min(100, 100 - 60 * (residual(t) / cap))))
  const pct = pctAt(at)
  // horas hasta estar al 90 %
  const r = residual(at), target = cap * (10 / 60)
  const hoursToReady = r > target ? Math.ceil(REC_TAU * Math.log(r / target)) : 0
  const label = pct >= 90 ? 'Recuperado' : pct >= 75 ? 'Casi listo' : pct >= 55 ? 'Recuperándote' : pct >= 35 ? 'Cansado' : 'Necesitás descanso'
  const color = pct >= 90 ? '#3fc8a8' : pct >= 75 ? '#e6dfcf' : pct >= 55 ? '#ffb547' : '#ff5d4a'
  return { pct, hoursToReady, label, color, last: rides[0] }
}
