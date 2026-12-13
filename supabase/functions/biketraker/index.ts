// BikeTraker · Edge Function única (Supabase).
// - Strava: conectar la cuenta (OAuth), refrescar el token y traer salidas con su recorrido.
// - Push: guardar la suscripción de cada dispositivo y mandar el aviso de clima a la mañana.
// - MCP: conector de sólo lectura para preguntarle a Claude por tus datos (/biketraker/mcp/<token>).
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
  if (req.method === 'OPTIONS') return new Response('ok', { headers: { ...cors, 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*' } })
  const mcp = new URL(req.url).pathname.match(/\/mcp\/([A-Za-z0-9_-]{20,})\/?$/)
  if (mcp) return handleMcp(req, mcp[1]).catch((e) => json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: (e as Error).message } }, 500))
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
      case 'mcp-token-create': return json(await mcpTokenCreate(user.id))
      case 'mcp-token-status': return json(await mcpTokenStatus(user.id))
      case 'mcp-token-revoke': await admin.from('biketraker_mcp').delete().eq('user_id', user.id); return json({ ok: true })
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

// ================================================================== MCP (conector para Claude)
// Endpoint: POST /functions/v1/biketraker/mcp/<token>  ·  JSON-RPC 2.0, "Streamable HTTP" con respuestas JSON.
// El token se genera desde la app (Datos → Claude); acá sólo se guarda su hash. Sólo lectura.

const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')

async function mcpTokenCreate(userId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  await admin.from('biketraker_mcp').delete().eq('user_id', userId)
  const { error } = await admin.from('biketraker_mcp').insert({ token_hash: await sha256(token), user_id: userId })
  if (error) throw new Error(error.message)
  return { token }
}
async function mcpTokenStatus(userId: string) {
  const { data } = await admin.from('biketraker_mcp').select('created_at,last_used_at').eq('user_id', userId).maybeSingle()
  return { connected: !!data, createdAt: data?.created_at ?? null, lastUsedAt: data?.last_used_at ?? null }
}

const TZ_DEFAULT = 'America/Argentina/Buenos_Aires'
async function loadUser(userId: string) {
  const [{ data: s }, { data: push }] = await Promise.all([
    admin.from('biketraker_state').select('state').eq('user_id', userId).maybeSingle(),
    admin.from('biketraker_push').select('lat,lon,tz').eq('user_id', userId).limit(1),
  ])
  const st = s?.state ?? {}
  const p = { hrRest: 60, hrMax: 190, ...(st.profile ?? {}) }
  const rides = (st.activities ?? []).filter(isRide).sort((a: any, b: any) => b.start.localeCompare(a.start))
  const tz = push?.[0]?.tz ?? TZ_DEFAULT
  let home: [number, number] = push?.[0]?.lat != null ? [push[0].lat, push[0].lon] : [-31.73, -60.53]
  const starts = rides.slice(0, 30).map((a: any) => a.poly?.[0]).filter(Boolean)
  if (starts.length >= 3) {
    const med = (v: number[]) => v.sort((x, y) => x - y)[Math.floor(v.length / 2)]
    home = [+med(starts.map((x: number[]) => x[0])).toFixed(2), +med(starts.map((x: number[]) => x[1])).toFixed(2)]
  }
  return { st, p, rides, tz, home }
}
type U = Awaited<ReturnType<typeof loadUser>>

const r1 = (n: number, d = 1) => +n.toFixed(d)
const hms = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min` }
const ZB = (p: any) => [0.5, 0.6, 0.7, 0.8, 0.9].map((x) => Math.round(p.hrRest + (p.hrMax - p.hrRest) * x))
function zonesMin(a: any, p: any) {
  const out = [0, 0, 0, 0, 0]
  if (a.hrSec) { const b = ZB(p); for (const [bpm, s] of Object.entries(a.hrSec)) { let z = 0; for (let k = 4; k >= 0; k--) if (+bpm >= b[k]) { z = k; break } out[z] += (s as number) / 60 } }
  else if (a.zoneMin) a.zoneMin.forEach((m: number, i: number) => (out[i] = m || 0))
  return out.map((m) => Math.round(m))
}

function rideOut(a: any, u: U, detail = false) {
  const o: any = {
    id: a.id, nombre: a.name, fecha: dayIn(a.start, u.tz), hora: new Intl.DateTimeFormat('es-AR', { timeZone: u.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(a.start)),
    km: r1(a.distanceKm), tiempo_movimiento: hms(a.movingSec), tiempo_total: hms(a.elapsedSec || a.movingSec), vel_media_kmh: r1(a.avgSpeed), vel_max_kmh: a.maxSpeed ? r1(a.maxSpeed) : undefined,
    desnivel_m: a.elevGain, fc_media: a.avgHr, fc_max: a.maxHr, kcal: a.activeKcal ?? a.calories, carga_trimp: Math.round(trimp(a, u.p)),
    esfuerzo_1a10: a.feel, notas: a.notes || undefined, fotos: a.photos?.length || undefined,
  }
  if (a.wind) o.viento = { media_kmh: Math.round(a.wind.speed), rafagas_kmh: Math.round(a.wind.gust), temp_c: Math.round(a.wind.temp), en_contra_pct: a.wind.head, a_favor_pct: a.wind.tail }
  if (detail) {
    const z = zonesMin(a, u.p)
    if (z.some((x) => x)) o.minutos_por_zona = { Z1_recuperacion: z[0], Z2_base: z[1], Z3_tempo: z[2], Z4_umbral: z[3], Z5_maximo: z[4] }
    o.cadencia = a.avgCad; o.potencia = a.avgPow; o.temperatura_c = a.tempC
  }
  return o
}

function loadAt(u: U, untilDay: string) {
  const byDay = new Map<string, number>()
  for (const a of u.rides) { const d = dayIn(a.start, u.tz); byDay.set(d, (byDay.get(d) ?? 0) + trimp(a, u.p)) }
  const days = [...byDay.keys()].sort()
  let ctl = 0, atl = 0
  if (days.length) for (let d = shiftDay(days[0], -1); d <= untilDay; d = shiftDay(d, 1)) { const l = byDay.get(d) ?? 0; ctl += (l - ctl) / 42; atl += (l - atl) / 7 }
  return { ctl, atl, tsb: ctl - atl }
}
function recoveryAt(u: U, at: number, ctl: number, extra: { end: number; load: number }[] = []) {
  const k = u.st.recK ?? 1
  const items = [...u.rides.map((a: any) => ({ end: Date.parse(a.start) + (a.elapsedSec || a.movingSec) * 1000, load: trimp(a, u.p) })), ...extra]
  const r = items.reduce((s, x) => (x.end > at || at - x.end > 7 * 864e5 ? s : s + x.load * Math.exp(-((at - x.end) / 36e5) / 18)), 0) * k
  return Math.round(Math.max(5, Math.min(100, 100 - 60 * (r / (90 + ctl * 3)))))
}
function hoursTo90(u: U, from: number, ctl: number, extra: { end: number; load: number }[] = []) {
  for (let h = 0; h <= 120; h++) if (recoveryAt(u, from + h * 36e5, ctl, extra) >= 90) return h
  return 120
}
const formaTxt = (tsb: number) => (tsb > 15 ? 'muy fresco' : tsb > 5 ? 'fresco' : tsb > -10 ? 'equilibrado' : tsb > -25 ? 'cargando (acumulando entrenamiento)' : 'muy cargado')

function kmBetween(u: U, from: string, to: string) {
  const xs = u.rides.filter((a: any) => { const d = dayIn(a.start, u.tz); return d >= from && d <= to })
  return { km: r1(xs.reduce((s: number, a: any) => s + a.distanceKm, 0)), salidas: xs.length, horas: r1(xs.reduce((s: number, a: any) => s + a.movingSec, 0) / 3600) }
}
const mondayOf = (d: string) => shiftDay(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7))

function resumen(u: U) {
  const today = localParts(u.tz).date
  const yearAgo = `${+today.slice(0, 4) - 1}${today.slice(4)}`
  const { ctl, atl, tsb } = loadAt(u, today)
  const now = Date.now()
  const rec = recoveryAt(u, now, ctl)
  const h90 = hoursTo90(u, now, ctl)
  const wk = mondayOf(today)
  let streak = 0
  for (let m = kmBetween(u, wk, today).salidas ? wk : shiftDay(wk, -7); kmBetween(u, m, shiftDay(m, 6)).salidas && streak < 520; m = shiftDay(m, -7)) streak++
  const year = kmBetween(u, today.slice(0, 4) + '-01-01', today)
  const doy = (Date.parse(today) - Date.parse(today.slice(0, 4) + '-01-01')) / 864e5 + 1
  const goal = u.p.yearGoalKm
  const bikes = u.st.bikes ?? []
  const defBike = bikes[0]?.id
  const maint = (u.st.components ?? []).flatMap((c: any) => {
    const b = bikes.find((x: any) => x.id === c.bikeId)
    if (!b || !c.lifeKm) return []
    const odo = b.initialKm + u.rides.filter((a: any) => (a.bikeId ?? defBike) === b.id).reduce((s: number, a: any) => s + a.distanceKm, 0)
    const used = Math.max(0, odo - c.installedKm)
    return used / c.lifeKm >= 0.75 ? [{ componente: c.name, bici: b.name, uso_pct: Math.round((used / c.lifeKm) * 100), km_restantes: Math.round(c.lifeKm - used) }] : []
  })
  const best = (f: (a: any) => number) => u.rides.reduce((m: any, a: any) => (!m || f(a) > f(m) ? a : m), null)
  const birth = u.p.birthYear
  return {
    hoy: today,
    perfil: { nombre: u.p.name || undefined, edad: birth ? +today.slice(0, 4) - birth : undefined, peso_kg: u.p.weightKg, altura_cm: u.p.heightCm, fc_max: u.p.hrMax, fc_reposo: u.p.hrRest, vo2max: u.p.vo2max, objetivo_peso_kg: u.p.weightGoal },
    recuperacion: { pct_ahora: rec, horas_hasta_90pct: h90, nota: 'Modelo propio: carga TRIMP reciente que decae (~18 h) contra el fitness. 90 % o más = listo para una salida exigente.' },
    estado: { fitness_ctl: r1(ctl), fatiga_atl: r1(atl), forma_tsb: r1(tsb), forma: formaTxt(tsb) },
    racha_semanas_con_salidas: streak,
    km: {
      esta_semana: kmBetween(u, wk, today), semana_pasada: kmBetween(u, shiftDay(wk, -7), shiftDay(wk, -1)),
      este_mes: kmBetween(u, today.slice(0, 8) + '01', today), mismo_mes_hace_un_anio_a_esta_altura: kmBetween(u, yearAgo.slice(0, 8) + '01', yearAgo),
      este_anio: year, anio_pasado_a_esta_altura: kmBetween(u, yearAgo.slice(0, 4) + '-01-01', yearAgo),
      promedio_semanal_ultimas_8: r1(kmBetween(u, shiftDay(wk, -56), shiftDay(wk, -1)).km / 8),
    },
    objetivo_anual: goal ? { km: goal, hechos: year.km, proyeccion_fin_de_anio: Math.round((year.km / doy) * 365), deberias_llevar_hoy: Math.round((goal * doy) / 365) } : null,
    ultima_salida: u.rides[0] ? rideOut(u.rides[0], u) : null,
    records: u.rides.length ? { mas_larga_km: r1(best((a) => a.distanceKm).distanceKm), mejor_vel_media_kmh: r1(best((a) => (a.distanceKm >= 10 ? a.avgSpeed : 0)).avgSpeed), mas_desnivel_m: best((a) => a.elevGain).elevGain } : null,
    mantenimiento_proximo: maint,
    total: { salidas: u.rides.length, km: Math.round(u.rides.reduce((s: number, a: any) => s + a.distanceKm, 0)) },
  }
}

async function pronostico(u: U, dias = 2) {
  const vars = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,is_day'
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${u.home[0]}&longitude=${u.home[1]}&hourly=${vars}&timezone=auto&forecast_days=${Math.min(7, Math.max(1, dias))}&wind_speed_unit=kmh`)
  const H = (await r.json()).hourly
  const { date, hour } = localParts(u.tz)
  const hours = H.time.map((time: string, i: number) => ({
    time, temp: H.temperature_2m[i], feels: H.apparent_temperature[i], rainProb: H.precipitation_probability[i] ?? 0, rain: H.precipitation[i] ?? 0,
    code: H.weather_code[i], wind: H.wind_speed_10m[i], gust: H.wind_gusts_10m[i], dir: H.wind_direction_10m[i], uv: H.uv_index[i] ?? 0, day: H.is_day[i] === 1,
  })).filter((h: any) => h.time.slice(0, 10) > date || +h.time.slice(11, 13) >= hour)
  const COMP = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']
  const byDay: Record<string, any> = {}
  for (const h of hours) {
    const d = h.time.slice(0, 10)
    ;(byDay[d] ??= { fecha: d, horas: [] }).horas.push({ hora: +h.time.slice(11, 13), temp: Math.round(h.temp), sensacion: Math.round(h.feels), lluvia_prob: h.rainProb, lluvia_mm: h.rain, viento_kmh: Math.round(h.wind), rafagas_kmh: Math.round(h.gust), viento_desde: COMP[Math.round(h.dir / 45) % 8], uv: Math.round(h.uv), de_dia: h.day, puntaje_para_salir: rideScore(h) })
  }
  for (const d of Object.values(byDay)) {
    const hs = d.horas.filter((h: any) => h.de_dia)
    let best: any = null
    for (let i = 0; i + 1 < hs.length; i++) { const avg = (hs[i].puntaje_para_salir + hs[i + 1].puntaje_para_salir) / 2; if (!best || avg > best.puntaje) best = { desde: hs[i].hora, hasta: hs[i + 1].hora + 1, puntaje: Math.round(avg) } }
    d.mejor_ventana_2h = best
  }
  return { ubicacion: { lat: u.home[0], lon: u.home[1], nota: 'donde suele arrancar las salidas' }, escala_puntaje: '0–100 · 80+ ideal, 60+ buena, 40+ regular, menos: mejor no', dias: Object.values(byDay) }
}

function tendencias(u: U, semanas = 12) {
  const today = localParts(u.tz).date
  const wk = mondayOf(today)
  const out = []
  for (let i = Math.min(52, Math.max(1, semanas)) - 1; i >= 0; i--) {
    const from = shiftDay(wk, -7 * i), to = shiftDay(from, 6)
    const xs = u.rides.filter((a: any) => { const d = dayIn(a.start, u.tz); return d >= from && d <= to })
    const sec = xs.reduce((s: number, a: any) => s + a.movingSec, 0), kmW = xs.reduce((s: number, a: any) => s + a.distanceKm, 0)
    const hr = xs.filter((a: any) => a.avgHr)
    const { ctl, tsb } = loadAt(u, to > today ? today : to)
    out.push({ semana_desde: from, salidas: xs.length, km: r1(kmW), horas: r1(sec / 3600), vel_media_kmh: sec ? r1(kmW / (sec / 3600)) : null, fc_media: hr.length ? Math.round(hr.reduce((s: number, a: any) => s + a.avgHr, 0) / hr.length) : null, desnivel_m: xs.reduce((s: number, a: any) => s + (a.elevGain || 0), 0), carga: Math.round(xs.reduce((s: number, a: any) => s + trimp(a, u.p), 0)), fitness_al_cierre: r1(ctl), forma_al_cierre: r1(tsb), sensacion_1a5: u.st.weekFeel?.[from] })
  }
  return { semanas: out }
}

function estimarSalida(u: U, km: number, desnivel = 0, intensidad = 'normal', inicio?: string) {
  const recent = u.rides.filter((a: any) => a.distanceKm >= 5 && a.movingSec > 0).slice(0, 15)
  if (!recent.length) throw new Error('Todavía no hay salidas para estimar')
  const avg = (f: (a: any) => number, xs = recent) => xs.reduce((s: number, a: any) => s + f(a), 0) / xs.length
  const f = intensidad === 'suave' ? 0.9 : intensidad === 'fuerte' ? 1.07 : 1
  const climb = desnivel / Math.max(1, km) // m por km
  const speed = avg((a) => a.avgSpeed) * f * Math.max(0.7, 1 - Math.max(0, climb - avg((a) => (a.elevGain || 0) / a.distanceKm)) * 0.012)
  const sec = (km / speed) * 3600
  const perHour = avg((a) => trimp(a, u.p) / (a.movingSec / 3600)) * (intensidad === 'suave' ? 0.7 : intensidad === 'fuerte' ? 1.35 : 1)
  const load = perHour * (sec / 3600)
  const withKcal = recent.filter((a: any) => a.activeKcal ?? a.calories)
  const kcalPerKm = withKcal.length ? avg((a) => (a.activeKcal ?? a.calories) / a.distanceKm, withKcal) : (u.p.weightKg ?? 75) * 0.28
  const kcal = Math.round(kcalPerKm * km * (intensidad === 'suave' ? 0.85 : intensidad === 'fuerte' ? 1.15 : 1) + desnivel * (u.p.weightKg ?? 75) * 0.0024)
  const start = inicio ? Date.parse(inicio) : Date.now()
  const today = localParts(u.tz).date
  const { ctl } = loadAt(u, today)
  const end = start + sec * 1000
  const h = sec / 3600
  return {
    km, desnivel_m: desnivel, intensidad,
    tiempo_estimado: hms(sec), vel_media_estimada_kmh: r1(speed),
    kcal_estimadas: kcal,
    carga_estimada_trimp: Math.round(load),
    recuperacion_al_salir_pct: recoveryAt(u, start, ctl),
    recuperacion_al_terminar_pct: recoveryAt(u, end, ctl, [{ end, load }]),
    horas_para_volver_al_90pct_despues: hoursTo90(u, end, ctl, [{ end, load }]),
    guia_nutricion: {
      carbohidratos_g_por_hora_durante: h < 1 ? 0 : h < 2.5 ? '30–60' : '60–90',
      agua_ml_por_hora: '500–750 (más con calor)',
      antes: h >= 1.5 ? 'comida con carbohidratos 2–3 h antes' : 'no hace falta nada especial',
      despues: 'carbohidratos + ~20–30 g de proteína dentro de las 2 h',
      nota: 'pautas generales de nutrición deportiva, no indicación médica',
    },
    base: `promedio de tus últimas ${recent.length} salidas`,
  }
}

const MCP_TOOLS = [
  { name: 'resumen', description: 'Estado actual del ciclista: recuperación (% y horas hasta estar listo), fitness/fatiga/forma, racha, km de la semana/mes/año comparados con el año pasado, objetivo anual con proyección, última salida, récords, perfil (peso, edad, FC) y repuestos por cambiar. Usala primero para casi cualquier pregunta.', inputSchema: { type: 'object', properties: {} } },
  { name: 'salidas', description: 'Lista de salidas en bici (más nuevas primero) con km, tiempos, velocidades, desnivel, pulso, kcal, carga, viento y notas.', inputSchema: { type: 'object', properties: { desde: { type: 'string', description: 'YYYY-MM-DD (opcional)' }, hasta: { type: 'string', description: 'YYYY-MM-DD (opcional)' }, limite: { type: 'number', description: 'máximo de salidas, por defecto 20, hasta 200' } } } },
  { name: 'salida', description: 'Detalle de una salida por id: además de lo de la lista, minutos por zona de pulso, cadencia, potencia y temperatura.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'pronostico', description: 'Pronóstico por hora donde suele salir, con un puntaje 0–100 de qué tan bueno está para salir en bici y la mejor ventana de 2 h de cada día.', inputSchema: { type: 'object', properties: { dias: { type: 'number', description: '1 a 7, por defecto 2' } } } },
  { name: 'tendencias', description: 'Semana por semana: salidas, km, horas, velocidad media, pulso medio, desnivel, carga, fitness y forma al cierre, y cómo se sintió.', inputSchema: { type: 'object', properties: { semanas: { type: 'number', description: 'por defecto 12, hasta 52' } } } },
  { name: 'estimar_salida', description: 'Estima cómo le iría en una salida planeada según sus salidas recientes: tiempo, velocidad, kcal, carga, recuperación antes/después y horas para recuperarse, más pautas de comida e hidratación.', inputSchema: { type: 'object', properties: { km: { type: 'number' }, desnivel_m: { type: 'number' }, intensidad: { type: 'string', enum: ['suave', 'normal', 'fuerte'] }, inicio: { type: 'string', description: 'fecha y hora ISO de salida (opcional, por defecto ahora)' } }, required: ['km'] } },
]

async function mcpCall(u: U, name: string, a: any) {
  switch (name) {
    case 'resumen': return resumen(u)
    case 'salidas': {
      const lim = Math.min(200, Math.max(1, a.limite ?? 20))
      return u.rides.filter((x: any) => { const d = dayIn(x.start, u.tz); return (!a.desde || d >= a.desde) && (!a.hasta || d <= a.hasta) }).slice(0, lim).map((x: any) => rideOut(x, u))
    }
    case 'salida': { const x = u.rides.find((r: any) => r.id === a.id); if (!x) throw new Error('No encontré esa salida'); return rideOut(x, u, true) }
    case 'pronostico': return await pronostico(u, a.dias ?? 2)
    case 'tendencias': return tendencias(u, a.semanas ?? 12)
    case 'estimar_salida': return estimarSalida(u, +a.km, +(a.desnivel_m ?? 0), a.intensidad ?? 'normal', a.inicio)
    default: throw new Error(`Herramienta desconocida: ${name}`)
  }
}

const MCP_INSTRUCTIONS = 'Datos de BikeTraker, el dashboard de ciclismo del usuario (salidas del Apple Watch y Strava). Respondé en español rioplatense. Para "¿puedo salir?" combiná resumen (recuperación) con pronostico; para "¿cómo me iría?" usá estimar_salida; para comida usá el peso y las kcal estimadas. Las pautas de nutrición son generales, no médicas.'

async function handleMcp(req: Request, token: string) {
  const mh = { ...cors, 'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Content-Type': 'application/json' }
  if (req.method === 'GET') return new Response('Este servidor no usa SSE', { status: 405, headers: { ...mh, Allow: 'POST' } })
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: mh })
  const { data: row } = await admin.from('biketraker_mcp').select('user_id,last_used_at').eq('token_hash', await sha256(token)).maybeSingle()
  if (!row) return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Enlace inválido o revocado' } }), { status: 401, headers: mh })
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 36e5) admin.from('biketraker_mcp').update({ last_used_at: new Date().toISOString() }).eq('token_hash', await sha256(token)).then(() => {})
  const body = await req.json().catch(() => null)
  if (!body) return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }), { status: 400, headers: mh })
  let u: U | null = null
  const one = async (m: any) => {
    if (m.id === undefined || m.id === null) return null // notificación
    const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result })
    try {
      switch (m.method) {
        case 'initialize': return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'biketraker', title: 'BikeTraker', version: '1.0.0' }, instructions: MCP_INSTRUCTIONS })
        case 'ping': return ok({})
        case 'tools/list': return ok({ tools: MCP_TOOLS })
        case 'resources/list': return ok({ resources: [] })
        case 'prompts/list': return ok({ prompts: [] })
        case 'tools/call': {
          u ??= await loadUser(row.user_id)
          try {
            const out = await mcpCall(u, m.params?.name, m.params?.arguments ?? {})
            return ok({ content: [{ type: 'text', text: JSON.stringify(out) }] })
          } catch (e) {
            return ok({ content: [{ type: 'text', text: (e as Error).message }], isError: true })
          }
        }
        default: return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Método no soportado: ${m.method}` } }
      }
    } catch (e) {
      return { jsonrpc: '2.0', id: m.id, error: { code: -32603, message: (e as Error).message } }
    }
  }
  const res = Array.isArray(body) ? (await Promise.all(body.map(one))).filter(Boolean) : await one(body)
  if (!res || (Array.isArray(res) && !res.length)) return new Response(null, { status: 202, headers: mh })
  return new Response(JSON.stringify(res), { status: 200, headers: mh })
}
