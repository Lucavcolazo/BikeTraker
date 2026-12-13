/**
 * Sincronización con Supabase (opcional).
 * - biketraker_state: todo el AppState en una fila por usuario.
 * - biketraker_blobs: recorridos (trk:<id>) y fotos (photos:<bikeId>) comprimidos.
 * La app sigue funcionando offline con IndexedDB; esto sólo sube y baja cambios.
 */
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate'
import { del, get, keys, set } from 'idb-keyval'
import type { AppState } from './types'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY_ = import.meta.env.VITE_SUPABASE_KEY as string | undefined
export const cloudEnabled = !!(URL_ && KEY_)
export const SUPABASE_URL = URL_ ?? ''

let client: SupabaseClient | null = null
export function sb(): SupabaseClient | null {
  if (!cloudEnabled) return null
  client ??= createClient(URL_!, KEY_!, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'biketraker-auth' } })
  return client
}

// ---- meta local de sincronización -------------------------------------------------
export interface CloudMeta {
  /** id del usuario con el que se sincronizó este navegador */
  userId?: string
  /** updated_at de la fila remota en la última sincronización */
  remoteAt?: string
  /** cambios de blobs pendientes de subir */
  outbox: Record<string, 'put' | 'del'>
  /** hay cambios locales del estado sin subir (desde esta fecha) */
  dirtyAt?: string
}
const META = 'cloud-meta'
export async function getMeta(): Promise<CloudMeta> {
  return { outbox: {}, ...((await get<CloudMeta>(META)) ?? {}) }
}
export const setMeta = (m: CloudMeta) => set(META, m)

let outboxChain = Promise.resolve()
function queue(key: string, op: 'put' | 'del') {
  outboxChain = outboxChain.then(async () => {
    const m = await getMeta()
    m.outbox[key] = op
    await setMeta(m)
  })
  return outboxChain
}

/** Guardar un recorrido / fotos localmente y anotarlo para subir. */
export async function putBlob(key: string, value: unknown) {
  await set(key, value)
  if (cloudEnabled) { await queue(key, 'put'); window.dispatchEvent(new Event(BLOB_EVENT)) }
}
export async function delBlob(key: string) {
  await del(key)
  if (cloudEnabled) { await queue(key, 'del'); window.dispatchEvent(new Event(BLOB_EVENT)) }
}
/** se dispara cuando cambia un recorrido/foto local (para programar la subida) */
export const BLOB_EVENT = 'biketraker:blob'
/** se dispara cuando bajaron blobs de la nube (para recargar fotos) */
export const PULLED_EVENT = 'biketraker:pulled'
export const isBlobKey = (k: unknown) => /^(trk|photos):/.test(String(k))

// ---- compresión ----------------------------------------------------------------
function pack(v: unknown): string {
  const gz = gzipSync(strToU8(JSON.stringify(v)), { level: 6 })
  let s = ''
  for (let i = 0; i < gz.length; i += 0x8000) s += String.fromCharCode(...gz.subarray(i, i + 0x8000))
  return btoa(s)
}
function unpack<T>(b64: string): T {
  const bin = atob(b64)
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return JSON.parse(strFromU8(gunzipSync(u8)))
}

// ---- auth ----------------------------------------------------------------------
export async function currentUser(): Promise<User | null> {
  const c = sb()
  if (!c) return null
  const { data } = await c.auth.getSession()
  return data.session?.user ?? null
}
export async function signIn(email: string, password: string) {
  const { data, error } = await sb()!.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Mail o contraseña incorrectos' : error.message)
  return data.user
}
export async function signOut() {
  await sb()?.auth.signOut()
  const m = await getMeta()
  await setMeta({ outbox: m.outbox, dirtyAt: m.dirtyAt })
}

// ---- estado --------------------------------------------------------------------
export async function fetchRemote(): Promise<{ state: AppState; updated_at: string } | null> {
  const { data, error } = await sb()!.from('biketraker_state').select('state, updated_at').maybeSingle()
  if (error) throw friendly(error)
  return data as { state: AppState; updated_at: string } | null
}
export async function fetchRemoteAt(): Promise<string | null> {
  const { data, error } = await sb()!.from('biketraker_state').select('updated_at').maybeSingle()
  if (error) throw friendly(error)
  return (data?.updated_at as string) ?? null
}
export async function pushState(state: AppState, userId: string): Promise<string> {
  const updated_at = new Date().toISOString()
  const { error } = await sb()!.from('biketraker_state').upsert({ user_id: userId, state, updated_at })
  if (error) throw friendly(error)
  return updated_at
}

// ---- blobs ---------------------------------------------------------------------
/** Sube lo pendiente del outbox (o todo lo local si all=true). */
export async function pushBlobs(userId: string, all = false) {
  const m = await getMeta()
  const pending: Record<string, 'put' | 'del'> = { ...m.outbox }
  if (all) for (const k of await keys()) if (isBlobKey(k)) pending[String(k)] ??= 'put'
  const entries = Object.entries(pending)
  if (!entries.length) return 0
  const c = sb()!
  const puts: { user_id: string; key: string; data: string; updated_at: string }[] = []
  const dels: string[] = []
  for (const [k, op] of entries) {
    if (op === 'del') { dels.push(k); continue }
    const v = await get(k)
    if (v === undefined) dels.push(k)
    else puts.push({ user_id: userId, key: k, data: pack(v), updated_at: new Date().toISOString() })
  }
  // de a tandas para no mandar requests enormes
  for (let i = 0; i < puts.length; i += 8) {
    const { error } = await c.from('biketraker_blobs').upsert(puts.slice(i, i + 8))
    if (error) throw friendly(error)
  }
  if (dels.length) {
    const { error } = await c.from('biketraker_blobs').delete().in('key', dels)
    if (error) throw friendly(error)
  }
  // limpiar del outbox sólo lo que se subió (pudo haber cambios nuevos mientras tanto)
  const after = await getMeta()
  for (const [k, op] of entries) if (after.outbox[k] === op) delete after.outbox[k]
  await setMeta(after)
  return entries.length
}

/** Baja los blobs cambiados desde `since` y borra los que ya no existen en la nube. */
export async function pullBlobs(since?: string) {
  const c = sb()!
  const { data: list, error } = await c.from('biketraker_blobs').select('key, updated_at')
  if (error) throw friendly(error)
  const remote = new Set((list ?? []).map((r) => r.key as string))
  const outbox = (await getMeta()).outbox
  const want = (list ?? []).filter((r) => !outbox[r.key] && (!since || r.updated_at > since)).map((r) => r.key as string)
  for (let i = 0; i < want.length; i += 8) {
    const { data, error: e2 } = await c.from('biketraker_blobs').select('key, data').in('key', want.slice(i, i + 8))
    if (e2) throw friendly(e2)
    for (const r of data ?? []) await set(r.key, unpack(r.data))
  }
  for (const k of await keys()) if (isBlobKey(k) && !remote.has(String(k)) && !outbox[String(k)]) await del(k)
  window.dispatchEvent(new Event(PULLED_EVENT))
  return want.length
}

function friendly(e: { message: string; code?: string }) {
  if (e.code === 'PGRST205' || e.code === '42P01' || /biketraker_/.test(e.message) && /not find|does not exist/.test(e.message))
    return new Error('Faltan las tablas de BikeTraker en Supabase (correr supabase/biketraker.sql)')
  return new Error(e.message)
}
