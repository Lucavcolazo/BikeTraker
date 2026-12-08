import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { get, set as idbSet, del, keys } from 'idb-keyval'
import * as cloud from './cloud'
import type { Activity, AppState, Bike, Component, TrackPoint } from './types'
import type { Parsed } from './parse'
// el lector de archivos (FIT, ZIP…) pesa: se baja recién cuando se importa algo
const parser = () => import('./parse')
import { STRAVA_CLIENT_ID, fn, stravaAuthorizeUrl, takeStravaCode } from './strava'
import { bikeOdometer, componentWear, isRide } from './metrics'
import { defaultPlans } from './plan'
import { isoDate, today, uid } from './format'

/** versión de la carga de fotos de Strava (2 = sin videos) */
const PHOTOS_V = 2

const KEY = 'ruta-state-v1'
const trkKey = (id: string) => `trk:${id}`

const BIKE_ID = 'bike-main'

// Pines en % del escenario de la foto (imagen 4:3 con 8% de margen): 8 + fracción × 84
const pin = (px: number, py: number) => ({ x: +(8 + (px / 2000) * 84).toFixed(1), y: +(8 + (py / 1500) * 84).toFixed(1) })

// pines de la foto anterior → foto nueva (estudio): sólo se mueven los que nunca reubicaste
const PIN_MOVES: [{ x: number; y: number }, { x: number; y: number }][] = [
  [pin(1400, 955), pin(1380, 951)], [pin(1565, 1080), pin(1628, 1003)], [pin(1110, 1040), pin(1092, 1065)],
  [pin(505, 965), pin(520, 1008)], [pin(1530, 895), pin(1515, 948)], [pin(320, 680), pin(330, 648)],
  [pin(1450, 700), pin(1450, 671)], [pin(560, 760), pin(605, 643)],
]
// relativa (sin '/') para que ande también bajo /BikeTraker/ en GitHub Pages
const PHOTO = 'bike-cube-v2.webp'

const defaultComponents = (): Component[] =>
  ([
    ['Cadena SRAM SX 11v', 'Transmisión', 2500, pin(1380, 951)],
    ['Lubricación de cadena', 'Mantenimiento', 250, undefined],
    ['Cassette SRAM SX 11v', 'Transmisión', 8000, pin(1628, 1003)],
    ['Plato SRAM SX (1x)', 'Transmisión', 10000, pin(1092, 1065)],
    ['Pastillas del. Shimano MT200', 'Frenos', 1500, pin(520, 1008)],
    ['Pastillas tras. Shimano MT200', 'Frenos', 1500, pin(1515, 948)],
    ['Cubierta del. Maxxis Aspen 2.25', 'Ruedas', 4000, pin(330, 648)],
    ['Cubierta tras. Maxxis Aspen 2.25', 'Ruedas', 3000, pin(1450, 671)],
    ['Líquido tubeless', 'Mantenimiento', 1500, undefined],
    ['Service horquilla RockShox Judy', 'Suspensión', 1500, pin(605, 643)],
    ['Service general', 'Mantenimiento', 2000, undefined],
  ] as const).map(([name, category, lifeKm, p]) => ({
    id: uid(),
    bikeId: BIKE_ID,
    name,
    category,
    lifeKm,
    installedKm: 0,
    installedDate: today(),
    ...(p ? { pin: p } : {}),
  }))

const defaultBike = (): Bike => ({
  id: BIKE_ID,
  name: 'Cube Analog',
  model: 'Cube Analog 29" · aluminio',
  kind: 'MTB hardtail 29"',
  weightKg: 12.5,
  initialKm: 0,
  color: '#35c4ef',
  photo: PHOTO,
  specs: [
    ['Cuadro', 'Cube Analog, aluminio, 29"'],
    ['Horquilla', 'RockShox Judy, 100 mm'],
    ['Transmisión', 'SRAM SX 1×11'],
    ['Bielas', 'SRAM SX'],
    ['Frenos', 'Shimano MT200 hidráulicos'],
    ['Ruedas', "Stan's NoTubes Crest / Alexrims Volar 2.1"],
    ['Cubiertas', 'Maxxis Aspen 29 × 2.25 tubeless'],
    ['Manubrio', 'MTI'],
    ['Tija', 'Sars Lite'],
    ['Asiento', 'MGM'],
    ['Peso', '≈ 12–13 kg'],
  ],
})

export const initialState = (): AppState => ({
  version: 1,
  activities: [],
  bikes: [defaultBike()],
  components: defaultComponents(),
  services: [],
  profile: { name: '', hrMax: 190, hrRest: 60 },
  checkins: [],
  plans: defaultPlans(),
  planLog: {},
  gymDone: {},
  gymKg: {},
})

interface Toast { id: string; text: string; tone: 'ok' | 'err' | 'info' }

export interface StravaStatus { configured: boolean; connected: boolean; athlete?: string; phase: 'idle' | 'syncing' | 'error'; lastSync?: string; error?: string }

export interface CloudStatus {
  enabled: boolean
  email?: string
  phase: 'off' | 'syncing' | 'ok' | 'error'
  lastSync?: string
  error?: string
  /** primera vez en este navegador con datos acá y en la nube: hay que elegir */
  conflict?: { localRides: number; remoteRides: number; remoteAt: string }
}

interface Ctx {
  state: AppState
  ready: boolean
  update: (fn: (s: AppState) => AppState) => void
  importFiles: (files: File[] | FileList) => Promise<void>
  strava: StravaStatus
  stravaSync: (manual?: boolean) => Promise<void>
  stravaConnect: () => void
  stravaDisconnect: () => Promise<void>
  importing: boolean
  addManual: (a: Omit<Activity, 'id' | 'poly' | 'hasTrack' | 'source'>) => void
  deleteActivity: (id: string) => Promise<void>
  getTrack: (id: string) => Promise<TrackPoint[] | undefined>
  exportBackup: () => Promise<void>
  restoreBackup: (file: File) => Promise<void>
  resetAll: () => Promise<void>
  clearActivities: () => Promise<void>
  toasts: Toast[]
  toast: (text: string, tone?: Toast['tone']) => void
  cloud: CloudStatus
  /** con nube configurada hay que iniciar sesión para ver la app */
  auth: 'checking' | 'out' | 'in'
  cloudSignIn: (email: string, password: string) => Promise<void>
  cloudSignOut: () => Promise<void>
  syncNow: () => Promise<void>
  resolveConflict: (keep: 'cloud' | 'local') => Promise<void>
}

const StoreCtx = createContext<Ctx>(null as unknown as Ctx)
export const useStore = () => useContext(StoreCtx)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(initialState)
  const [ready, setReady] = useState(false)
  const [importing, setImporting] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const saveTimer = useRef<number>()
  const stateRef = useRef(state)
  stateRef.current = state
  const [cloudSt, setCloudSt] = useState<CloudStatus>({ enabled: cloud.cloudEnabled, phase: 'off' })
  const [auth, setAuth] = useState<Ctx['auth']>(cloud.cloudEnabled ? 'checking' : 'in')
  useEffect(() => {
    if (!cloud.cloudEnabled) return
    cloud.currentUser().then((u) => setAuth(u ? 'in' : 'out'))
    const sub = cloud.sb()!.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') setAuth('out') })
    return () => sub.data.subscription.unsubscribe()
  }, [])
  const userRef = useRef<{ id: string; email?: string } | null>(null)
  /** true mientras se aplica un estado bajado de la nube (no hay que volver a subirlo) */
  const applyingRemote = useRef(false)
  /** sólo se sube después de una primera sincronización exitosa en esta sesión */
  const synced = useRef(false)
  const pushTimer = useRef<number>()
  const busy = useRef(false)

  useEffect(() => {
    get<AppState>(KEY)
      .then((s) => {
        if (!s) return
        // migración: si todavía está la bici genérica sin tocar, la reemplazo por la Cube
        const generic = s.bikes?.length === 1 && s.bikes[0].id === BIKE_ID && s.bikes[0].name === 'Mi bici' && !s.bikes[0].model
        if (generic) s = { ...s, bikes: [defaultBike()], components: [...s.components.filter((c) => c.bikeId !== BIKE_ID), ...defaultComponents()] }
        // físico: peso y VO2 pasan al perfil (antes eran registros diarios)
        if (s.profile && (s.profile.weightKg === undefined || s.profile.vo2max === undefined) && s.checkins?.length) {
          const byDate = [...s.checkins].sort((a, b) => b.date.localeCompare(a.date))
          s = { ...s, profile: { ...s.profile,
            weightKg: s.profile.weightKg ?? byDate.find((c) => c.weight)?.weight,
            vo2max: s.profile.vo2max ?? byDate.find((c) => c.vo2max)?.vo2max } }
        }
        // foto nueva de la bici (render de estudio) + pines reubicados
        const oldPhoto = s.bikes?.some((b) => b.photo === '/bike-cube.webp')
        if (s.bikes?.some((b) => b.photo?.startsWith('/bike-cube'))) s = { ...s, bikes: s.bikes.map((b) => (b.photo?.startsWith('/bike-cube') ? { ...b, photo: PHOTO } : b)) }
        if (oldPhoto) {
          s = {
            ...s,
            components: s.components.map((c) => {
              const m = c.pin && PIN_MOVES.find(([o]) => Math.abs(o.x - c.pin!.x) < 0.05 && Math.abs(o.y - c.pin!.y) < 0.05)
              return m ? { ...c, pin: m[1] } : c
            }),
          }
        }
        // paleta nueva: el acento de los planes pasa a hueso
        s = { ...s, plans: (s.plans ?? []).map((p) => (p.color === '#c8f560' || p.color === '#2d5be3' ? { ...p, color: '#e6dfcf' } : p)) }
        // sólo bici: saco running, caminatas, etc. que hayan entrado antes (y sus recorridos)
        const other = (s.activities ?? []).filter((a) => !isRide(a))
        if (other.length) {
          other.forEach((a) => cloud.delBlob(trkKey(a.id)).catch(() => {}))
          s = { ...s, activities: s.activities.filter(isRide) }
        }
        setState({ ...initialState(), ...s })
      })
      .finally(() => setReady(true))
    navigator.storage?.persist?.().catch(() => {})
  }, [])

  useEffect(() => {
    if (!ready) return
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => idbSet(KEY, state), 250)
    if (applyingRemote.current) { applyingRemote.current = false; return }
    if (cloud.cloudEnabled) markDirty()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, ready])

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = uid()
    setToasts((t) => [...t, { id, text, tone }])
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  // ---------------------------------------------------------------- nube
  const applyRemote = (remote: AppState) => {
    applyingRemote.current = true
    setState({ ...initialState(), ...remote })
  }

  async function markDirty() {
    const m = await cloud.getMeta()
    if (!m.dirtyAt) await cloud.setMeta({ ...m, dirtyAt: new Date().toISOString() })
    schedulePush()
  }

  function schedulePush(ms = 2500) {
    if (!userRef.current || !synced.current) return
    window.clearTimeout(pushTimer.current)
    pushTimer.current = window.setTimeout(() => { push().catch(() => {}) }, ms)
  }

  async function push() {
    const u = userRef.current
    if (!u || !synced.current) return
    if (busy.current) return schedulePush(1500)
    busy.current = true
    setCloudSt((c) => ({ ...c, phase: 'syncing', error: undefined }))
    try {
      const m = await cloud.getMeta()
      if (m.dirtyAt) {
        await new Promise((r) => setTimeout(r, 300)) // que termine el guardado local
        const at = await cloud.pushState(stateRef.current, u.id)
        const now = await cloud.getMeta()
        await cloud.setMeta({ ...now, userId: u.id, remoteAt: at, dirtyAt: now.dirtyAt === m.dirtyAt ? undefined : now.dirtyAt })
      }
      await cloud.pushBlobs(u.id)
      setCloudSt((c) => ({ ...c, phase: 'ok', lastSync: new Date().toISOString() }))
    } catch (e) {
      setCloudSt((c) => ({ ...c, phase: 'error', error: (e as Error).message }))
    } finally {
      busy.current = false
    }
  }

  /** baja cambios si otro dispositivo subió algo desde la última vez */
  async function pull() {
    const u = userRef.current
    if (!u || !synced.current || busy.current) return
    const m = await cloud.getMeta()
    if (m.dirtyAt) return schedulePush(200)
    try {
      const at = await cloud.fetchRemoteAt()
      if (!at || (m.remoteAt && at <= m.remoteAt)) return
      busy.current = true
      setCloudSt((c) => ({ ...c, phase: 'syncing' }))
      const remote = await cloud.fetchRemote()
      if (remote) {
        applyRemote(remote.state)
        await cloud.pullBlobs(m.remoteAt)
        await cloud.setMeta({ ...(await cloud.getMeta()), userId: u.id, remoteAt: remote.updated_at })
      }
      setCloudSt((c) => ({ ...c, phase: 'ok', lastSync: new Date().toISOString() }))
    } catch (e) {
      setCloudSt((c) => ({ ...c, phase: 'error', error: (e as Error).message }))
    } finally {
      busy.current = false
    }
  }

  /** primera sincronización al abrir la app o al iniciar sesión */
  async function initialSync() {
    const u = userRef.current
    if (!u) return
    busy.current = true
    setCloudSt((c) => ({ ...c, phase: 'syncing', error: undefined, email: u.email }))
    try {
      const m = await cloud.getMeta()
      const remote = await cloud.fetchRemote()
      const local = stateRef.current
      if (!remote) {
        // nube vacía: subo todo lo de este navegador
        const at = await cloud.pushState(local, u.id)
        await cloud.setMeta({ ...(await cloud.getMeta()), userId: u.id, remoteAt: at, dirtyAt: undefined })
        synced.current = true
        await cloud.pushBlobs(u.id, true)
        toast('Tus datos quedaron guardados en la nube')
      } else if (m.userId === u.id) {
        // este navegador ya sincronizaba: gana lo más nuevo
        synced.current = true
        const remoteNewer = !m.remoteAt || remote.updated_at > m.remoteAt
        if (m.dirtyAt && (!remoteNewer || m.dirtyAt > remote.updated_at)) {
          const at = await cloud.pushState(local, u.id)
          await cloud.setMeta({ ...(await cloud.getMeta()), remoteAt: at, dirtyAt: undefined })
        } else if (remoteNewer) {
          applyRemote(remote.state)
          await cloud.pullBlobs(m.remoteAt)
          await cloud.setMeta({ ...(await cloud.getMeta()), remoteAt: remote.updated_at, dirtyAt: undefined })
        }
        await cloud.pushBlobs(u.id)
      } else if (!local.activities.length) {
        // navegador nuevo y vacío: bajo todo
        applyRemote(remote.state)
        await cloud.pullBlobs()
        await cloud.setMeta({ outbox: {}, userId: u.id, remoteAt: remote.updated_at })
        synced.current = true
        toast(`Datos bajados de la nube: ${remote.state.activities?.length ?? 0} salidas`)
      } else {
        // datos acá y allá: que elija
        setCloudSt((c) => ({ ...c, phase: 'ok', conflict: { localRides: local.activities.length, remoteRides: remote.state.activities?.length ?? 0, remoteAt: remote.updated_at } }))
        return
      }
      setCloudSt((c) => ({ ...c, phase: 'ok', lastSync: new Date().toISOString(), conflict: undefined }))
    } catch (e) {
      setCloudSt((c) => ({ ...c, phase: 'error', error: (e as Error).message }))
    } finally {
      busy.current = false
    }
  }

  const resolveConflict = useCallback(async (keep: 'cloud' | 'local') => {
    const u = userRef.current
    if (!u) return
    busy.current = true
    setCloudSt((c) => ({ ...c, phase: 'syncing', conflict: undefined }))
    try {
      if (keep === 'cloud') {
        const remote = await cloud.fetchRemote()
        if (remote) {
          applyRemote(remote.state)
          await cloud.setMeta({ outbox: {}, userId: u.id, remoteAt: remote.updated_at })
          await cloud.pullBlobs()
        }
        toast('Listo: este navegador ahora tiene lo de la nube')
      } else {
        const at = await cloud.pushState(stateRef.current, u.id)
        await cloud.setMeta({ ...(await cloud.getMeta()), userId: u.id, remoteAt: at, dirtyAt: undefined })
        await cloud.pushBlobs(u.id, true)
        // recorridos que estaban sólo en la nube y ya no se usan
        toast('Listo: la nube ahora tiene lo de este navegador')
      }
      synced.current = true
      setCloudSt((c) => ({ ...c, phase: 'ok', lastSync: new Date().toISOString() }))
    } catch (e) {
      setCloudSt((c) => ({ ...c, phase: 'error', error: (e as Error).message }))
    } finally {
      busy.current = false
    }
  }, [toast])

  // sesión guardada al abrir la app
  useEffect(() => {
    if (!ready || !cloud.cloudEnabled) return
    cloud.currentUser().then((u) => {
      if (!u) return setCloudSt((c) => ({ ...c, phase: 'off' }))
      userRef.current = { id: u.id, email: u.email }
      initialSync()
    })
    const onBlob = () => schedulePush(1500)
    const onFocus = () => { if (document.visibilityState === 'visible') pull() }
    window.addEventListener(cloud.BLOB_EVENT, onBlob)
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    const iv = window.setInterval(() => pull(), 5 * 60 * 1000)
    return () => {
      window.removeEventListener(cloud.BLOB_EVENT, onBlob)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(iv)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  const cloudSignIn = useCallback(async (email: string, password: string) => {
    const u = await cloud.signIn(email, password)
    userRef.current = { id: u.id, email: u.email }
    setAuth('in')
    initialSync()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const cloudSignOut = useCallback(async () => {
    await push().catch(() => {})
    await cloud.signOut()
    userRef.current = null
    synced.current = false
    setCloudSt({ enabled: cloud.cloudEnabled, phase: 'off' })
    setAuth('out')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast])

  const syncNow = useCallback(async () => {
    if (!synced.current) return initialSync()
    await push()
    await pull()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])


  const update = useCallback((fn: (s: AppState) => AppState) => setState(fn), [])

  /** suma salidas parseadas (archivos o Strava): sólo bici, actualiza las ya importadas, salta duplicadas */
  const ingest = useCallback(async (parsed: Parsed[]) => {
    let added = 0, dup = 0, notBike = 0
    const fresh: Activity[] = []
    const updated: Activity[] = []
    const existing = stateRef.current.activities
    for (const { activity, points } of parsed) {
      // la app es sólo para la bici: running, caminatas, etc. no se cargan
      if (!isRide(activity)) { notBike++; continue }
      const t = Date.parse(activity.start)
      // mismo archivo ya importado: actualizo los datos conservando lo que cargaste a mano
      const same = existing.find((a) => a.fileName && a.fileName === activity.fileName && Math.abs(Date.parse(a.start) - t) < 120000)
      if (same) {
        const keepName = !/^Salida (matutina|de la tarde|nocturna)$/.test(same.name) && !activity.name
        await cloud.putBlob(trkKey(same.id), points)
        updated.push({ ...same, ...activity, id: same.id, name: keepName ? same.name : activity.name,
          bikeId: same.bikeId, feel: same.feel, notes: same.notes, zoneMin: same.zoneMin, activeKcal: same.activeKcal, tempC: same.tempC })
        continue
      }
      const match = [...existing, ...fresh].find(
        (a) => Math.abs(Date.parse(a.start) - t) < 120000 && Math.abs(a.distanceKm - activity.distanceKm) < 0.5,
      )
      if (match) {
        dup++
        // la misma salida ya estaba (p. ej. del export): sólo le sumo las fotos de Strava
        if (activity.photos?.length && !match.photos?.length && existing.includes(match)) updated.push({ ...match, photos: activity.photos, stravaId: activity.stravaId })
        continue
      }
      await cloud.putBlob(trkKey(activity.id), points)
      fresh.push(activity)
      added++
    }
    if (fresh.length || updated.length) {
      const upd = new Map(updated.map((a) => [a.id, a]))
      setState((s) => ({ ...s, activities: [...s.activities.map((a) => upd.get(a.id) ?? a), ...fresh].sort((a, b) => b.start.localeCompare(a.start)) }))
    }
    return { added, dup, notBike, fixed: updated.length }
  }, [])

  const importFiles = useCallback(async (list: File[] | FileList) => {
    const files = Array.from(list)
    if (!files.length) return
    setImporting(true)
    const errors: string[] = []
    const all: Parsed[] = []
    const { parseFile } = await parser()
    for (const f of files) {
      try { all.push(...(await parseFile(f))) } catch (e) { errors.push(`${f.name}: ${(e as Error).message}`) }
    }
    const { added, dup, notBike, fixed } = await ingest(all)
    setImporting(false)
    const skip = notBike ? `${notBike} que no eran en bici quedaron afuera` : ''
    if (added || fixed) toast([added && `${added} ${added === 1 ? 'salida importada' : 'salidas importadas'}`, fixed && `${fixed} actualizadas`, dup && `${dup} sin cambios`, skip].filter(Boolean).join(' · '))
    else if (dup) toast(`Esas salidas ya estaban cargadas`, 'info')
    else if (notBike) toast(`No había salidas en bici: ${skip}`, 'info')
    errors.slice(0, 3).forEach((e) => toast(e, 'err'))
  }, [toast, ingest])

  // ------------------------------------------------------------- Strava
  const [strava, setStrava] = useState<StravaStatus>({ configured: !!STRAVA_CLIENT_ID && cloud.cloudEnabled, connected: false, phase: 'idle' })
  const stravaBusy = useRef(false)

  const stravaSync = useCallback(async (manual = false) => {
    if (stravaBusy.current) return
    stravaBusy.current = true
    setStrava((s) => ({ ...s, phase: 'syncing', error: undefined }))
    try {
      const acts = stateRef.current.activities
      // primera vez: desde la última salida que ya tenías (lo viejo vino por el export)
      const lastLocal = acts.length ? Math.floor(Date.parse(acts[0].start) / 1000) - 6 * 3600 : 0
      let after = stateRef.current.stravaAfter ?? lastLocal
      let total = { added: 0, fixed: 0, dup: 0 }
      for (let round = 0; round < 5; round++) {
        const r = await fn<{ activities: any[]; more: boolean }>('strava-activities', { after, limit: 12 })
        const { fromStrava } = await parser()
        const parsed: Parsed[] = []
        for (const a of r.activities) { try { parsed.push(fromStrava(a)) } catch { /* sin datos */ } }
        const res = await ingest(parsed)
        total = { added: total.added + res.added, fixed: total.fixed + res.fixed, dup: total.dup + res.dup }
        const newest = r.activities.reduce((m, a) => Math.max(m, Math.floor(Date.parse(a.start_date) / 1000)), after)
        if (newest > after) { after = newest; setState((s) => ({ ...s, stravaAfter: newest })) }
        if (!r.more) break
      }
      // una sola vez: fotos de las salidas que ya tenías
      if (stateRef.current.stravaPhotosV !== PHOTOS_V) try {
        const r = await fn<{ v?: number; activities: { id: number; start_date: string; photos: string[] }[] }>('strava-photos')
        if (r.v !== PHOTOS_V) throw new Error('función vieja')
        const byId = new Map(r.activities.map((x) => [x.id, x]))
        // reemplaza las fotos de cada salida encontrada (así también se van los videos que habían entrado antes)
        const patch = new Map<string, { photos?: string[]; stravaId: number }>()
        for (const a of stateRef.current.activities) {
          const hit = (a.stravaId && byId.get(a.stravaId)) || r.activities.find((x) => Math.abs(Date.parse(x.start_date) - Date.parse(a.start)) < 120000)
          if (hit) patch.set(a.id, { photos: hit.photos.length ? hit.photos : undefined, stravaId: hit.id })
        }
        const n = [...patch.values()].filter((p) => p.photos).length
        setState((s) => ({ ...s, stravaPhotosAt: new Date().toISOString(), stravaPhotosV: PHOTOS_V, activities: s.activities.map((a) => (patch.has(a.id) ? { ...a, ...patch.get(a.id)! } : a)) }))
        if (n || manual) toast(n ? `Strava: fotos agregadas a ${n} ${n === 1 ? 'salida' : 'salidas'}` : 'Strava: no hay fotos en tus salidas', 'info')
      } catch { /* función vieja sin fotos: se reintenta la próxima vez */ }
      const at = new Date().toISOString()
      localStorage.setItem('biketraker-strava-at', at)
      setStrava((s) => ({ ...s, phase: 'idle', lastSync: at }))
      if (total.added) toast(`Strava: ${total.added} ${total.added === 1 ? 'salida nueva' : 'salidas nuevas'}`)
      else if (manual) toast('Strava: no hay salidas nuevas', 'info')
    } catch (e) {
      const msg = (e as Error).message
      setStrava((s) => ({ ...s, phase: 'error', error: msg, connected: /no está conectado/.test(msg) ? false : s.connected }))
      if (manual) toast(msg, 'err')
    } finally {
      stravaBusy.current = false
    }
  }, [ingest, toast])

  const stravaConnect = useCallback(() => { window.location.href = stravaAuthorizeUrl() }, [])
  const stravaDisconnect = useCallback(async () => {
    await fn('strava-disconnect').catch(() => {})
    setStrava((s) => ({ ...s, connected: false, athlete: undefined }))
    setState((s) => ({ ...s, stravaAfter: undefined }))
    toast('Strava desconectado', 'info')
  }, [toast])

  // mantenimiento: cuando un componente llega al 90 % o al 100 % de su vida, aviso una sola vez
  useEffect(() => {
    if (!ready || auth !== 'in') return
    const st = stateRef.current
    const defBike = st.bikes[0]?.id
    const alerts = { ...(st.wearAlerts ?? {}) }
    const msgs: string[] = []
    let reset = false
    for (const c of st.components) {
      const bike = st.bikes.find((b) => b.id === c.bikeId)
      if (!bike || !c.lifeKm) continue
      const { pct, left } = componentWear(c, bikeOdometer(bike, st.activities, defBike))
      const level = pct >= 1 ? 1 : pct >= 0.9 ? 0.9 : 0
      // repuesto nuevo: vuelve a avisar cuando se gaste
      if (!level && alerts[c.id]) { delete alerts[c.id]; reset = true }
      if (level && (alerts[c.id] ?? 0) < level) {
        msgs.push(level === 1 ? `${c.name}: toca cambiarlo` : `${c.name}: le quedan ${Math.max(0, Math.round(left))} km`)
        alerts[c.id] = level
      }
    }
    if (!msgs.length && !reset) return
    setState((s) => ({ ...s, wearAlerts: alerts }))
    if (!msgs.length) return
    msgs.forEach((m) => toast(`Mantenimiento · ${m}`, 'info'))
    if (cloud.cloudEnabled) fn('push-notify', { title: 'Mantenimiento de la bici', body: msgs.join(' · '), tag: 'wear' }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, auth, state.activities.length, state.components])

  // al entrar: canjear el código si volvemos de Strava, ver estado y sincronizar (cada 15 min como mucho)
  useEffect(() => {
    if (!ready || auth !== 'in' || !strava.configured) return
    let alive = true
    ;(async () => {
      const { code, denied } = takeStravaCode()
      try {
        if (denied) toast('Strava: no se dio permiso', 'err')
        if (code) {
          const r = await fn<{ athlete: string }>('strava-exchange', { code })
          if (!alive) return
          setStrava((s) => ({ ...s, connected: true, athlete: r.athlete }))
          toast(`Strava conectado${r.athlete ? ` · ${r.athlete}` : ''}`)
          return stravaSync(true)
        }
        const st = await fn<{ connected: boolean; athlete: string | null }>('strava-status')
        if (!alive) return
        const last = localStorage.getItem('biketraker-strava-at') ?? undefined
        setStrava((s) => ({ ...s, connected: st.connected, athlete: st.athlete ?? undefined, lastSync: last }))
        if (st.connected && (!last || Date.now() - Date.parse(last) > 15 * 60000)) stravaSync()
      } catch (e) {
        if (alive) setStrava((s) => ({ ...s, phase: 'error', error: (e as Error).message }))
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, auth, strava.configured])

  const addManual: Ctx['addManual'] = useCallback((a) => {
    const act: Activity = { ...a, id: uid(), poly: [], hasTrack: false, source: 'manual' }
    setState((s) => ({ ...s, activities: [...s.activities, act].sort((x, y) => y.start.localeCompare(x.start)) }))
    toast('Salida agregada')
  }, [toast])

  const deleteActivity = useCallback(async (id: string) => {
    await cloud.delBlob(trkKey(id))
    setState((s) => ({ ...s, activities: s.activities.filter((a) => a.id !== id) }))
    toast('Salida eliminada', 'info')
  }, [toast])

  const getTrack = useCallback((id: string) => get<TrackPoint[]>(trkKey(id)), [])

  const exportBackup = useCallback(async () => {
    const tracks: Record<string, TrackPoint[]> = {}
    for (const a of state.activities) if (a.hasTrack) { const t = await get<TrackPoint[]>(trkKey(a.id)); if (t) tracks[a.id] = t }
    const photos: Record<string, string[]> = {}
    for (const b of state.bikes) { const ph = await get<string[]>(`photos:${b.id}`); if (ph?.length) photos[b.id] = ph }
    const now = new Date().toISOString()
    const data = { app: 'biketraker', exportedAt: now, state: { ...state, lastBackupAt: now }, tracks, photos }
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `biketraker-backup-${isoDate(new Date())}.json`
    a.click()
    URL.revokeObjectURL(url)
    setState((s) => ({ ...s, lastBackupAt: now }))
    toast('Backup descargado')
  }, [state, toast])

  const restoreBackup = useCallback(async (file: File) => {
    try {
      const data = JSON.parse(await file.text())
      if (!['biketraker', 'ruta-verano'].includes(data.app) || !data.state) throw new Error('No parece un backup de BikeTraker')
      for (const [id, pts] of Object.entries(data.tracks ?? {})) await cloud.putBlob(trkKey(id), pts)
      for (const [id, ph] of Object.entries(data.photos ?? {})) await cloud.putBlob(`photos:${id}`, ph)
      setState({ ...initialState(), ...data.state })
      toast(`Backup restaurado: ${data.state.activities?.length ?? 0} salidas`)
    } catch (e) {
      toast((e as Error).message, 'err')
    }
  }, [toast])

  const clearActivities = useCallback(async () => {
    const n = stateRef.current.activities.length
    for (const k of await keys()) if (String(k).startsWith('trk:')) await cloud.delBlob(String(k))
    setState((s) => ({ ...s, activities: [] }))
    toast(`${n} salidas borradas. Plan, bici y registros siguen igual.`, 'info')
  }, [toast])

  const resetAll = useCallback(async () => {
    for (const k of await keys()) if (/^(trk|photos):/.test(String(k))) await cloud.delBlob(String(k))
    await del(KEY)
    setState(initialState())
    toast('Datos borrados', 'info')
  }, [toast])

  const value = useMemo(
    () => ({ state, ready, update, importFiles, importing, addManual, deleteActivity, getTrack, exportBackup, restoreBackup, resetAll, clearActivities, toasts, toast, cloud: cloudSt, auth, cloudSignIn, cloudSignOut, syncNow, resolveConflict, strava, stravaSync, stravaConnect, stravaDisconnect }),
    [state, ready, update, importFiles, importing, addManual, deleteActivity, getTrack, exportBackup, restoreBackup, resetAll, clearActivities, toasts, toast, cloudSt, auth, cloudSignIn, cloudSignOut, syncNow, resolveConflict, strava, stravaSync, stravaConnect, stravaDisconnect],
  )
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}
