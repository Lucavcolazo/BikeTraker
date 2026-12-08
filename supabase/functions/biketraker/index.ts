// BikeTraker · Edge Function única (Supabase).
// - Strava: conectar la cuenta (OAuth), refrescar el token y traer salidas con su recorrido.
// - Push: guardar la suscripción de cada dispositivo y mandar el aviso de clima a la mañana.
//
// Secrets necesarios (Supabase → Edge Functions → Secrets):
//   STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY
// Deploy con "Verify JWT" desactivado: la función valida la sesión ella misma, y la acción
// "morning" (la llama el cron de GitHub cada hora) no hace nada fuera de la hora elegida.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const STRAVA_ID = Deno.env.get('STRAVA_CLIENT_ID') ?? ''
const STRAVA_SECRET = Deno.env.get('STRAVA_CLIENT_SECRET') ?? ''
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails('mailto:biketraker@example.com', VAPID_PUBLIC, VAPID_PRIVATE)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function userFrom(req: Request) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) throw new Error('Sin sesión')
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data.user) throw new Error('Sesión inválida')
  return data.user
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json().catch(() => ({}))
    const { action } = body
    if (action === 'morning') return json(await morning())
    const user = await userFrom(req)
    switch (action) {
      case 'strava-status': return json(await stravaStatus(user.id))
      case 'strava-exchange': return json(await stravaExchange(user.id, body.code))
      case 'strava-activities': return json(await stravaActivities(user.id, body.after, body.limit))
      case 'strava-photos': return json(await stravaPhotos(user.id))
      case 'strava-disconnect': await admin.from('biketraker_strava').delete().eq('user_id', user.id); return json({ ok: true })
      case 'push-subscribe': return json(await pushSubscribe(user.id, body))
      case 'push-unsubscribe': await admin.from('biketraker_push').delete().eq('endpoint', body.endpoint).eq('user_id', user.id); return json({ ok: true })
      case 'push-test': return json(await pushTest(user.id))
      case 'push-notify': return json(await pushNotify(user.id, body))
      default: return json({ error: 'acción desconocida' }, 400)
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 400)
  }
})

// ------------------------------------------------------------------ Strava
async function stravaToken(params: Record<string, string>) {
  const r = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: STRAVA_ID, client_secret: STRAVA_SECRET, ...params }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(j.message ?? 'Strava rechazó el pedido')
  return j
}

async function stravaExchange(userId: string, code: string) {
  if (!code) throw new Error('Falta el código de Strava')
  const t = await stravaToken({ code, grant_type: 'authorization_code' })
  const name = [t.athlete?.firstname, t.athlete?.lastname].filter(Boolean).join(' ')
  const { error } = await admin.from('biketraker_strava').upsert({
    user_id: userId, athlete_id: t.athlete?.id, athlete_name: name,
    access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, updated_at: new Date().toISOString(),
  })
  if (error) throw new Error(error.message)
  return { connected: true, athlete: name }
}

async function stravaStatus(userId: string) {
  const { data } = await admin.from('biketraker_strava').select('athlete_name').eq('user_id', userId).maybeSingle()
  return { connected: !!data, athlete: data?.athlete_name ?? null, configured: !!(STRAVA_ID && STRAVA_SECRET) }
}

async function accessToken(userId: string) {
  const { data } = await admin.from('biketraker_strava').select('*').eq('user_id', userId).maybeSingle()
  if (!data) throw new Error('Strava no está conectado')
  if (data.expires_at > Date.now() / 1000 + 120) return data.access_token as string
  const t = await stravaToken({ grant_type: 'refresh_token', refresh_token: data.refresh_token })
  await admin.from('biketraker_strava').update({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at, updated_at: new Date().toISOString() }).eq('user_id', userId)
  return t.access_token as string
}

const RIDE_TYPES = new Set(['Ride', 'MountainBikeRide', 'GravelRide', 'EBikeRide', 'EMountainBikeRide', 'VirtualRide', 'Velomobile', 'Handcycle'])

async function stravaActivities(userId: string, after?: number, limit = 12) {
  const tok = await accessToken(userId)
  const h = { Authorization: `Bearer ${tok}` }
  const q = new URLSearchParams({ per_page: '50', page: '1' })
  if (after) q.set('after', String(Math.floor(after)))
  const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?${q}`, { headers: h })
  if (r.status === 429) throw new Error('Strava pidió esperar un rato (límite de pedidos)')
  if (!r.ok) throw new Error(`Strava: ${r.status}`)
  const list = (await r.json()) as any[]
  // de la más vieja a la más nueva, sólo bici; un tope por llamada para cuidar el límite de Strava
  const rides = list.filter((a) => RIDE_TYPES.has(a.sport_type ?? a.type)).sort((a, b) => a.start_date.localeCompare(b.start_date))
  const batch = rides.slice(0, Math.min(limit, 20))
  const out = []
  for (const a of batch) {
    const keys = 'time,latlng,distance,altitude,heartrate,cadence,watts,velocity_smooth'
    const s = await fetch(`https://www.strava.com/api/v3/activities/${a.id}/streams?keys=${keys}&key_by_type=true`, { headers: h })
    const streams = s.ok ? await s.json() : {}
    out.push({
      id: a.id, name: a.name, sport_type: a.sport_type ?? a.type, start_date: a.start_date,
      distance: a.distance, moving_time: a.moving_time, elapsed_time: a.elapsed_time,
      total_elevation_gain: a.total_elevation_gain, average_heartrate: a.average_heartrate, max_heartrate: a.max_heartrate,
      max_speed: a.max_speed, average_cadence: a.average_cadence, average_watts: a.average_watts, kilojoules: a.kilojoules,
      streams,
      photos: a.total_photo_count ? await photosOf(a.id, h) : [],
    })
  }
  return { activities: out, more: rides.length > batch.length }
}

/** urls de las fotos de una salida (las sirve el CDN de Strava, se pueden mostrar directo) */
async function photosOf(id: number, h: Record<string, string>): Promise<string[]> {
  const r = await fetch(`https://www.strava.com/api/v3/activities/${id}/photos?size=1600&photo_sources=true`, { headers: h })
  if (!r.ok) return []
  const list = (await r.json()) as any[]
  // sólo fotos: los videos vienen como una miniatura borrosa y no se pueden reproducir acá
  return list.filter((p) => !p.video_url && p.media_type !== 2).map((p) => (p.urls ? (Object.values(p.urls)[0] as string) : null)).filter((u): u is string => !!u && u.startsWith('https://'))
}

/** una sola vez: fotos de todo el historial (sólo pide las salidas que tienen alguna) */
async function stravaPhotos(userId: string) {
  const tok = await accessToken(userId)
  const h = { Authorization: `Bearer ${tok}` }
  const withPhotos: any[] = []
  for (let page = 1; page <= 5; page++) {
    const r = await fetch(`https://www.strava.com/api/v3/athlete/activities?per_page=200&page=${page}`, { headers: h })
    if (r.status === 429) throw new Error('Strava pidió esperar un rato (límite de pedidos)')
    if (!r.ok) throw new Error(`Strava: ${r.status}`)
    const list = (await r.json()) as any[]
    withPhotos.push(...list.filter((a) => a.total_photo_count > 0 && RIDE_TYPES.has(a.sport_type ?? a.type)))
    if (list.length < 200) break
  }
  const out = []
  for (const a of withPhotos.slice(0, 60)) out.push({ id: a.id, start_date: a.start_date, photos: await photosOf(a.id, h) })
  return { v: 2, activities: out }
}

// ------------------------------------------------------------------ Push
async function pushSubscribe(userId: string, b: any) {
  const sub = b.subscription
  if (!sub?.endpoint) throw new Error('Suscripción inválida')
  const { error } = await admin.from('biketraker_push').upsert({
    endpoint: sub.endpoint, user_id: userId, subscription: sub,
    lat: b.lat, lon: b.lon, tz: b.tz || 'America/Argentina/Buenos_Aires', hour: b.hour ?? 7,
  })
  if (error) throw new Error(error.message)
  return { ok: true, vapid: !!VAPID_PRIVATE }
}

async function send(row: any, payload: unknown) {
  try {
    await webpush.sendNotification(row.subscription, JSON.stringify(payload), { TTL: 3 * 3600 })
    return true
  } catch (e) {
    const code = (e as any).statusCode
    if (code === 404 || code === 410) await admin.from('biketraker_push').delete().eq('endpoint', row.endpoint)
    return false
  }
}

async function pushTest(userId: string) {
  const { data } = await admin.from('biketraker_push').select('*').eq('user_id', userId)
  let sent = 0
  for (const row of data ?? []) if (await send(row, await forecastMessage(row))) sent++
  return { sent }
}

/** aviso que manda la propia app (p. ej. mantenimiento de la bici) a tus dispositivos */
async function pushNotify(userId: string, b: any) {
  if (!b.title) throw new Error('Falta el título')
  const { data } = await admin.from('biketraker_push').select('*').eq('user_id', userId)
  let sent = 0
  for (const row of data ?? []) if (await send(row, { title: String(b.title).slice(0, 120), body: String(b.body ?? '').slice(0, 240), tag: b.tag ?? 'app', url: './' })) sent++
  return { sent }
}

function localParts(tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour }
}
const dayIn = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
const shiftDay = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10)
const fmtKm = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: n < 100 ? 1 : 0 })

/** los lunes: resumen de la semana que terminó (km, salidas, racha) */
async function weekSummary(row: any, today: string) {
  const { data } = await admin.from('biketraker_state').select('state').eq('user_id', row.user_id).maybeSingle()
  const rides = (data?.state?.activities ?? []).filter(isRide)
  if (!rides.length) return null
  const tz = row.tz || 'America/Argentina/Buenos_Aires'
  const days = rides.map((a: any) => ({ d: dayIn(a.start, tz), km: a.distanceKm ?? 0 }))
  const inWeek = (mon: string) => days.filter((x: any) => x.d >= mon && x.d <= shiftDay(mon, 6))
  const lastMon = shiftDay(today, -7)
  const w = inWeek(lastMon)
  const kmW = w.reduce((s: number, x: any) => s + x.km, 0)
  const prev = inWeek(shiftDay(lastMon, -7)).reduce((s: number, x: any) => s + x.km, 0)
  let streak = 0
  for (let m = lastMon; inWeek(m).length && streak < 520; m = shiftDay(m, -7)) streak++
  if (!w.length) return { title: 'Semana pasada sin salidas', body: 'Arrancá esta con una vuelta corta', tag: 'semana', url: './' }
  const diff = prev ? Math.round(((kmW - prev) / prev) * 100) : null
  const title = `Semana pasada: ${fmtKm(kmW)} km en ${w.length} ${w.length === 1 ? 'salida' : 'salidas'}`
  const body = [streak > 1 ? `Racha de ${streak} semanas` : null, diff !== null ? `${diff >= 0 ? '+' : ''}${diff}% vs la anterior` : null].filter(Boolean).join(' · ') || 'Bien ahí'
  return { title, body, tag: 'semana', url: './' }
}

/** la llama el cron cada hora: avisa a quien tenga elegida esta hora y todavía no recibió hoy */
async function morning() {
  const { data } = await admin.from('biketraker_push').select('*')
  let sent = 0
  for (const row of data ?? []) {
    const { date, hour } = localParts(row.tz)
    if (hour !== row.hour || row.last_sent === date) continue
    if (await send(row, await forecastMessage(row))) {
      sent++
      await admin.from('biketraker_push').update({ last_sent: date }).eq('endpoint', row.endpoint)
      // lunes: además, el resumen de la semana
      if (new Date(date + 'T12:00:00Z').getUTCDay() === 1) {
        const w = await weekSummary(row, date).catch(() => null)
        if (w && (await send(row, w))) sent++
      }
    }
  }
  return { sent }
}

// ------------------------------------------------------------------ Clima (misma lógica que la app)
interface Hour { time: string; feels: number; temp: number; rainProb: number; rain: number; code: number; wind: number; gust: number; uv: number; day: boolean }

function rideScore(h: Hour) {
  let s = 100
  const t = h.feels
  if (t < 14) s -= (14 - t) * 4
  else if (t > 27) s -= (t - 27) * (t > 33 ? 7 : 4)
  if (h.gust > 22) s -= h.gust <= 35 ? (h.gust - 22) * 1.4 : 18 + (h.gust - 35) * 2.6
  else if (h.wind > 20) s -= (h.wind - 20) * 1.5
  if (h.rainProb > 25) s -= (h.rainProb - 25) * 0.7
  if (h.rain >= 0.2) s -= h.rain >= 1 ? 50 : 30
  if (h.code >= 95) s = Math.min(s, 5)
  if (h.day && h.uv >= 8) s -= h.uv >= 10 ? 14 : 8
  if (!h.day) s = Math.min(s - 5, 55)
  return Math.max(0, Math.min(100, Math.round(s)))
}

async function forecastMessage(row: any) {
  const lat = row.lat ?? -32.07, lon = row.lon ?? -60.46
  const vars = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,uv_index,is_day'
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=${vars}&timezone=auto&forecast_days=1&wind_speed_unit=kmh`)
  const H = (await r.json()).hourly
  const hours: Hour[] = H.time.map((time: string, i: number) => ({
    time, temp: H.temperature_2m[i], feels: H.apparent_temperature[i], rainProb: H.precipitation_probability[i] ?? 0, rain: H.precipitation[i] ?? 0,
    code: H.weather_code[i], wind: H.wind_speed_10m[i], gust: H.wind_gusts_10m[i], uv: H.uv_index[i] ?? 0, day: H.is_day[i] === 1,
  }))
  const { hour } = localParts(row.tz)
  const rest = hours.filter((h) => +h.time.slice(11, 13) >= hour)
  let best: { i: number; avg: number } | null = null
  for (let i = 0; i + 1 < rest.length; i++) {
    if (!rest[i].day || !rest[i + 1].day) continue
    const avg = (rideScore(rest[i]) + rideScore(rest[i + 1])) / 2
    if (!best || avg > best.avg) best = { i, avg }
  }
  if (!best) return { title: 'Hoy no hay buena ventana para salir', body: 'Revisá el pronóstico en la app', tag: 'clima' }
  const a = rest[best.i], b = rest[best.i + 1]
  const from = +a.time.slice(11, 13), to = +b.time.slice(11, 13) + 1
  const sc = Math.round(best.avg)
  const rec = await recoveryOf(row.user_id).catch(() => null)
  if (rec !== null && rec < 45) {
    return { title: `Hoy mejor descansar · recuperación ${rec} %`, body: `Si salís, suave y corto: lo mejor ${from}–${to} h · ${Math.round(a.temp)}°, ráfagas ${Math.round(Math.max(a.gust, b.gust))} km/h`, tag: 'clima', url: './' }
  }
  const title = sc >= 80 ? `Hoy está ideal para salir · ${from}–${to} h` : sc >= 60 ? `Buen día para salir · ${from}–${to} h` : sc >= 40 ? `Día regular · lo mejor ${from}–${to} h` : 'Hoy viene complicado para salir'
  const gust = Math.round(Math.max(a.gust, b.gust)), rain = Math.max(a.rainProb, b.rainProb)
  const body = `${rec !== null ? `Recuperación ${rec} % · ` : ''}${Math.round(a.temp)}°${Math.round(a.feels) !== Math.round(a.temp) ? ` (ST ${Math.round(a.feels)}°)` : ''} · ráfagas ${gust} km/h · lluvia ${rain}%`
  return { title, body, tag: 'clima', url: './' }
}

// ------------------------------------------------------------------ Recuperación (misma lógica que la app)
const isRide = (a: any) => /ciclismo|rodillo|mtb|gravel|e-?bike|ride|bici|cycl/i.test(a.sport) && !/run/i.test(a.sport)
const ZONE_MID = [0.55, 0.65, 0.75, 0.85, 0.95]
const unit = (r: number) => r * 0.64 * Math.exp(1.92 * r)
function trimp(a: any, p: any) {
  const rel = (hr: number) => Math.min(1, Math.max(0, (hr - p.hrRest) / (p.hrMax - p.hrRest)))
  if (!a.hrSec && a.zoneMin?.some((x: number) => x > 0)) return a.zoneMin.reduce((t: number, m: number, z: number) => t + (m || 0) * unit(ZONE_MID[z]), 0)
  if (!a.hrSec && a.avgHr) return (a.movingSec / 60) * unit(rel(a.avgHr))
  if (a.hrSec) return Object.entries(a.hrSec).reduce((t, [bpm, sec]) => t + ((sec as number) / 60) * unit(rel(+bpm)), 0)
  return (a.movingSec / 60) * (0.45 + (a.feel ?? 5) * 0.06)
}
async function recoveryOf(userId: string): Promise<number | null> {
  const { data } = await admin.from('biketraker_state').select('state').eq('user_id', userId).maybeSingle()
  const st = data?.state
  if (!st?.activities?.length) return null
  const p = st.profile ?? { hrRest: 60, hrMax: 190 }
  const rides = st.activities.filter(isRide)
  // fitness (EMA 42 días de la carga diaria)
  const byDay = new Map<string, number>()
  for (const a of rides) { const d = a.start.slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + trimp(a, p)) }
  const days = [...byDay.keys()].sort()
  let ctl = 0
  for (let t = Date.parse(days[0]); t <= Date.now(); t += 864e5) ctl += ((byDay.get(new Date(t).toISOString().slice(0, 10)) ?? 0) - ctl) / 42
  const now = Date.now()
  const r = rides.reduce((s: number, a: any) => {
    const end = Date.parse(a.start) + (a.elapsedSec || a.movingSec) * 1000
    if (end > now || now - end > 7 * 864e5) return s
    return s + trimp(a, p) * Math.exp(-((now - end) / 36e5) / 18)
  }, 0) * (st.recK ?? 1)
  return Math.round(Math.max(5, Math.min(100, 100 - 60 * (r / (90 + ctl * 3)))))
}
