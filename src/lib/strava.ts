/** Strava y notificaciones: todo pasa por la Edge Function "biketraker" (los secretos quedan en Supabase). */
import { sb } from './cloud'

export const STRAVA_CLIENT_ID = import.meta.env.VITE_STRAVA_CLIENT_ID as string | undefined
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
const STATE = 'biketraker-strava'

export async function fn<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const c = sb()
  if (!c) throw new Error('Sin nube configurada')
  const { data, error } = await c.functions.invoke('biketraker', { body: { action, ...body } })
  if (error) {
    // el cuerpo del error trae el mensaje de la función
    let msg = error.message
    try { msg = (await (error as any).context?.json())?.error ?? msg } catch { /* sin cuerpo */ }
    if (/Failed to send|Function not found|404/i.test(msg)) msg = 'Falta publicar la función "biketraker" en Supabase'
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.error)
  return data as T
}

const redirectUri = () => window.location.origin + window.location.pathname

export function stravaAuthorizeUrl() {
  const q = new URLSearchParams({
    client_id: STRAVA_CLIENT_ID ?? '', response_type: 'code', redirect_uri: redirectUri(),
    approval_prompt: 'auto', scope: 'read,activity:read_all', state: STATE,
  })
  return `https://www.strava.com/oauth/authorize?${q}`
}

/** al volver de Strava: ?code=…&state=biketraker-strava. Devuelve el código y limpia la URL. */
export function takeStravaCode(): { code?: string; denied?: boolean } {
  const q = new URLSearchParams(window.location.search)
  if (q.get('state') !== STATE) return {}
  const code = q.get('code') ?? undefined
  const denied = !!q.get('error')
  window.history.replaceState(null, '', redirectUri() + (window.location.hash || '#/datos'))
  return { code, denied }
}

// --------------------------------------------------------------- push
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const s = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}

export async function currentSubscription() {
  if (!pushSupported()) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription()) ?? null
}

export async function subscribePush(opts: { hour: number; lat: number; lon: number }) {
  if (!VAPID_PUBLIC_KEY) throw new Error('Falta la clave VAPID pública')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('No diste permiso para notificaciones')
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('./sw.js'))
  await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) }))
  await fn('push-subscribe', { subscription: sub.toJSON(), hour: opts.hour, lat: opts.lat, lon: opts.lon, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
  return sub
}

export async function unsubscribePush() {
  const sub = await currentSubscription()
  if (!sub) return
  await fn('push-unsubscribe', { endpoint: sub.endpoint }).catch(() => {})
  await sub.unsubscribe()
}
