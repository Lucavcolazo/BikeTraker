import { gunzipSync, unzipSync, strFromU8 } from 'fflate'
import { Decoder, Stream } from '@garmin/fitsdk'
import type { Activity, TrackPoint } from './types'
import { downsample, normalizeTrack, summarize } from './metrics'
import { uid } from './format'

export interface Parsed {
  activity: Activity
  points: TrackPoint[]
}

interface Meta {
  name?: string
  sport?: string
  /** totales de Strava (activities.csv) o de la sesión del FIT */
  distM?: number
  movingSec?: number
  elapsedSec?: number
  maxSpeedMs?: number
  elev?: number
  calories?: number
  avgHr?: number
  maxHr?: number
  startMs?: number
}

/** Rellena huecos de distancia (puntos sólo con pulso, etc.) en vez de descartarla.
 *  Si casi ningún punto la trae, la borra para recalcularla desde el GPS. */
function fillDistance(pts: TrackPoint[]) {
  const withD = pts.filter((p) => p.d !== undefined).length
  if (withD === pts.length) return
  if (withD < pts.length * 0.5) { pts.forEach((p) => { delete p.d; delete p.spd }); return }
  let last = 0
  for (const p of pts) {
    if (p.d === undefined) { p.d = last; delete p.spd } else last = p.d
  }
}

const num = (s: string | null | undefined) => {
  if (s == null || s === '') return undefined
  const n = parseFloat(s)
  return Number.isFinite(n) ? n : undefined
}

function childText(el: Element, local: string): string | null {
  for (const c of Array.from(el.getElementsByTagName('*'))) if (c.localName === local) return c.textContent
  return null
}

function parseGPX(text: string): { pts: TrackPoint[]; meta: Meta } {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const meta: Meta = {}
  const trk = doc.getElementsByTagName('trk')[0]
  if (trk) {
    for (const c of Array.from(trk.children)) {
      if (c.localName === 'name') meta.name = c.textContent?.trim() || undefined
      if (c.localName === 'type') meta.sport = c.textContent?.trim() || undefined
    }
  }
  if (!meta.name) meta.name = doc.querySelector('metadata > name')?.textContent?.trim() || undefined
  let nodes = Array.from(doc.getElementsByTagName('trkpt'))
  if (!nodes.length) nodes = Array.from(doc.getElementsByTagName('rtept'))
  const pts = nodes.map((n) => {
    const time = childText(n, 'time')
    return {
      lat: num(n.getAttribute('lat')),
      lon: num(n.getAttribute('lon')),
      ele: num(childText(n, 'ele')),
      t: time ? Date.parse(time) : undefined,
      hr: num(childText(n, 'hr')),
      cad: num(childText(n, 'cad')),
      pow: num(childText(n, 'power')),
    } as TrackPoint
  })
  return { pts, meta }
}

function parseTCX(text: string): { pts: TrackPoint[]; meta: Meta; calories?: number } {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const act = doc.getElementsByTagName('Activity')[0]
  const meta: Meta = { sport: act?.getAttribute('Sport') ?? undefined }
  const notes = act ? childText(act, 'Notes') : null
  if (notes) meta.name = notes.trim()
  let calories = 0
  for (const l of Array.from(doc.getElementsByTagName('Lap'))) {
    const c = l.getElementsByTagName('Calories')[0]
    if (c) calories += +(c.textContent ?? 0)
  }
  const pts = Array.from(doc.getElementsByTagName('Trackpoint')).map((n) => {
    const time = childText(n, 'Time')
    const hrEl = Array.from(n.getElementsByTagName('*')).find((c) => c.localName === 'HeartRateBpm')
    return {
      t: time ? Date.parse(time) : undefined,
      lat: num(childText(n, 'LatitudeDegrees')),
      lon: num(childText(n, 'LongitudeDegrees')),
      ele: num(childText(n, 'AltitudeMeters')),
      d: num(childText(n, 'DistanceMeters')),
      hr: hrEl ? num(childText(hrEl, 'Value')) : undefined,
      cad: num(childText(n, 'Cadence')),
      pow: num(childText(n, 'Watts')),
    } as TrackPoint
  })
  fillDistance(pts)
  return { pts, meta, calories: calories || undefined }
}

const SC = 180 / 2 ** 31
function parseFIT(bytes: Uint8Array): { pts: TrackPoint[]; meta: Meta; calories?: number; elev?: number } {
  const decoder = new Decoder(Stream.fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer))
  if (!decoder.isFIT()) throw new Error('No es un archivo FIT válido')
  const { messages } = decoder.read({ convertDateTimesToDates: true, expandComponents: true, mergeHeartRates: true })
  const recs: any[] = (messages as any).recordMesgs ?? []
  const session: any = ((messages as any).sessionMesgs ?? [])[0]
  const pts = recs.map((r) => ({
    t: r.timestamp ? new Date(r.timestamp).getTime() : undefined,
    lat: r.positionLat != null ? r.positionLat * SC : undefined,
    lon: r.positionLong != null ? r.positionLong * SC : undefined,
    ele: r.enhancedAltitude ?? r.altitude,
    d: r.distance,
    spd: r.enhancedSpeed ?? r.speed,
    hr: r.heartRate,
    cad: r.cadence,
    pow: r.power,
  })) as TrackPoint[]
  fillDistance(pts)
  const maxSpd = session?.enhancedMaxSpeed ?? session?.maxSpeed
  return {
    pts,
    meta: {
      sport: session?.sport ? String(session.sport) : undefined,
      distM: session?.totalDistance || undefined,
      movingSec: session?.totalTimerTime || undefined,
      maxSpeedMs: maxSpd || undefined,
    },
    calories: session?.totalCalories,
    elev: session?.totalAscent,
  }
}

const SPORT_ES: Record<string, string> = {
  cycling: 'Ciclismo', biking: 'Ciclismo', ride: 'Ciclismo', '1': 'Ciclismo', bike: 'Ciclismo',
  running: 'Running', run: 'Running', walking: 'Caminata', walk: 'Caminata', hiking: 'Trekking',
  virtualride: 'Rodillo', ebikeride: 'E-bike', mountainbikeride: 'MTB', gravelride: 'Gravel', emountainbikeride: 'E-bike',
  weighttraining: 'Gym', workout: 'Entrenamiento', swim: 'Natación', swimming: 'Natación', other: 'Otro',
  // tipos del export de Strava en español
  bicicleta: 'Ciclismo', ciclismo: 'Ciclismo', ciclismoeninteriores: 'Rodillo', bicicletavirtual: 'Rodillo',
  bicicletademontaña: 'MTB', bicicletadegravilla: 'Gravel', bicicletaeléctrica: 'E-bike', bicicletademontañaeléctrica: 'E-bike',
  carrera: 'Running', caminata: 'Caminata', senderismo: 'Trekking', natación: 'Natación',
  entrenamientoconpesas: 'Gym', entrenamiento: 'Entrenamiento', otro: 'Otro',
}
export function sportName(s?: string) {
  if (!s) return 'Ciclismo'
  return SPORT_ES[s.toLowerCase().replace(/[\s_-]/g, '')] ?? s.charAt(0).toUpperCase() + s.slice(1)
}

export function autoName(startMs: number) {
  const d = new Date(startMs)
  const h = d.getHours()
  const part = h < 12 ? 'matutina' : h < 19 ? 'de la tarde' : 'nocturna'
  return `Salida ${part}`
}

function build(base: { pts: TrackPoint[]; meta: Meta; calories?: number; elev?: number }, source: Activity['source'], fileName: string, extra?: Meta): Parsed {
  const pts = normalizeTrack(base.pts)
  // Strava (CSV) manda; si no hay CSV, la sesión del FIT. Sirve para rodillo / salidas sin GPS.
  const tot: Meta = { ...base.meta, ...Object.fromEntries(Object.entries(extra ?? {}).filter(([, v]) => v !== undefined)) }
  // archivos casi vacíos (p. ej. relojes que exportan 1 punto): se cargan igual si Strava tiene los totales
  if (pts.length < 2 && !tot.distM && !tot.movingSec) throw new Error('El archivo no tiene puntos de recorrido')
  const s = summarize(pts)
  if (tot.distM && Math.abs(tot.distM / 1000 - s.distanceKm) > 0.05) s.distanceKm = tot.distM / 1000
  if (tot.movingSec) s.movingSec = tot.movingSec
  if (tot.elapsedSec) s.elapsedSec = Math.max(s.elapsedSec, tot.elapsedSec)
  if (s.movingSec) s.avgSpeed = s.distanceKm / (s.movingSec / 3600)
  if (tot.maxSpeedMs) s.maxSpeed = tot.maxSpeedMs * 3.6
  if (tot.avgHr && !s.avgHr) s.avgHr = Math.round(tot.avgHr)
  if (tot.maxHr && !s.maxHr) s.maxHr = Math.round(tot.maxHr)
  const startMs = pts.find((p) => p.t)?.t ?? tot.startMs ?? Date.now()
  const gps = pts.filter((p) => p.lat !== undefined && p.lon !== undefined).map((p) => [+p.lat!.toFixed(5), +p.lon!.toFixed(5)] as [number, number])
  const activity: Activity = {
    id: uid(),
    name: extra?.name || base.meta.name || autoName(startMs),
    start: new Date(startMs).toISOString(),
    sport: sportName(extra?.sport || base.meta.sport),
    source,
    ...s,
    elevGain: Math.round(tot.elev ?? base.elev ?? s.elevGain),
    calories: tot.calories ?? base.calories,
    poly: downsample(gps, 400),
    hasTrack: pts.length >= 2,
    fileName,
  }
  return { activity, points: pts }
}

function parseBytes(name: string, bytes: Uint8Array, extra?: Meta): Parsed[] {
  const lower = name.toLowerCase()
  if (lower.endsWith('.gz')) return parseBytes(name.slice(0, -3), gunzipSync(bytes), extra)
  if (lower.endsWith('.zip')) return parseZip(bytes)
  if (lower.endsWith('.gpx')) return [build(parseGPX(strFromU8(bytes)), 'gpx', name, extra)]
  if (lower.endsWith('.tcx')) return [build(parseTCX(strFromU8(bytes).trimStart()), 'tcx', name, extra)]
  if (lower.endsWith('.fit')) return [build(parseFIT(bytes), 'fit', name, extra)]
  throw new Error('Formato no soportado (usá .gpx, .tcx, .fit, .gz o .zip)')
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur); rows.push(row); row = []; cur = ''
    } else cur += c
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows
}

/** Strava bulk export: activities.csv + activities/*.fit.gz|gpx|tcx.gz */
function parseZip(bytes: Uint8Array): Parsed[] {
  // sólo descomprime actividades y el CSV (el export de Strava trae fotos que pueden pesar mucho)
  const files = unzipSync(bytes, { filter: (f) => /(^|\/)activities(\/|\.csv$)/i.test(f.name) })
  const metaByFile = new Map<string, Meta>()
  const csvKey = Object.keys(files).find((k) => k.toLowerCase().endsWith('activities.csv'))
  if (csvKey) {
    const rows = parseCSV(strFromU8(files[csvKey]))
    const h = (rows[0] ?? []).map((x) => x.trim().replace(/^\uFEFF/, ''))
    // el export viene en el idioma de la cuenta: buscamos en inglés y en español
    const col = (names: string[], last = false) => {
      for (const n of names) { const i = last ? h.lastIndexOf(n) : h.indexOf(n); if (i >= 0) return i }
      return -1
    }
    const iName = col(['Activity Name', 'Nombre de la actividad'])
    const iType = col(['Activity Type', 'Tipo de actividad'])
    const iFile = col(['Filename', 'Nombre del archivo'])
    // las columnas repetidas: la última es la de unidades base (metros, segundos, m/s)
    const iDist = col(['Distance', 'Distancia'], true)
    const iMov = col(['Moving Time', 'Tiempo en movimiento'])
    const iEla = col(['Elapsed Time', 'Tiempo transcurrido'], true)
    const iMax = col(['Max Speed', 'Velocidad máxima'])
    const iElev = col(['Elevation Gain', 'Desnivel positivo'])
    const iCal = col(['Calories', 'Calorías'])
    const iAvgHr = col(['Average Heart Rate', 'Frecuencia cardiaca promedio'])
    const iMaxHr = col(['Max Heart Rate', 'Frecuencia cardiaca máxima'])
    const n = (r: string[], i: number) => {
      if (i < 0 || !r[i]) return undefined
      const v = parseFloat(r[i].includes(',') && !r[i].includes('.') ? r[i].replace(',', '.') : r[i].replace(/,/g, ''))
      return Number.isFinite(v) && v > 0 ? v : undefined
    }
    for (const r of rows.slice(1)) {
      if (iFile < 0 || !r[iFile]) continue
      metaByFile.set(r[iFile].split('/').pop()!, {
        name: r[iName] || undefined, sport: r[iType] || undefined,
        distM: n(r, iDist), movingSec: n(r, iMov), elapsedSec: n(r, iEla), maxSpeedMs: n(r, iMax),
        elev: n(r, iElev), calories: n(r, iCal), avgHr: n(r, iAvgHr), maxHr: n(r, iMaxHr),
      })
    }
  }
  const out: Parsed[] = []
  for (const [path, data] of Object.entries(files)) {
    if (!/\.(gpx|tcx|fit)(\.gz)?$/i.test(path)) continue
    const base = path.split('/').pop()!
    try { out.push(...parseBytes(base, data, metaByFile.get(base))) } catch { /* skip broken */ }
  }
  return out
}

export async function parseFile(file: File): Promise<Parsed[]> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  return parseBytes(file.name, bytes)
}

/** Salida de la API de Strava (resumen + streams) → misma forma que un archivo importado */
export function fromStrava(a: any): Parsed {
  const st = a.streams ?? {}
  const t0 = Date.parse(a.start_date)
  const time: number[] = st.time?.data ?? []
  const ll: [number, number][] | undefined = st.latlng?.data
  const pts: TrackPoint[] = time.map((sec, i) => {
    const p: TrackPoint = { t: t0 + sec * 1000 }
    if (ll?.[i]) { p.lat = ll[i][0]; p.lon = ll[i][1] }
    const v = (k: string) => st[k]?.data?.[i] as number | undefined
    if (v('distance') !== undefined) p.d = v('distance')
    if (v('altitude') !== undefined) p.ele = v('altitude')
    if (v('heartrate')) p.hr = v('heartrate')
    if (v('cadence') !== undefined) p.cad = v('cadence')
    if (v('watts') !== undefined) p.pow = v('watts')
    if (v('velocity_smooth') !== undefined) p.spd = v('velocity_smooth')
    return p
  })
  const meta: Meta = {
    name: a.name, sport: a.sport_type, startMs: t0,
    distM: a.distance, movingSec: a.moving_time, elapsedSec: a.elapsed_time, maxSpeedMs: a.max_speed,
    elev: a.total_elevation_gain, avgHr: a.average_heartrate, maxHr: a.max_heartrate,
    calories: a.kilojoules ? Math.round(a.kilojoules / 4.184 / 0.24) : undefined,
  }
  const r = build({ pts, meta }, 'strava', `strava-${a.id}`, meta)
  r.activity.stravaId = a.id
  if (a.photos?.length) r.activity.photos = a.photos
  return r
}
