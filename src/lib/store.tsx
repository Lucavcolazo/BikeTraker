import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { get, set as idbSet, del, keys } from 'idb-keyval'
import type { Activity, AppState, Bike, Component, TrackPoint } from './types'
import { parseFile } from './parse'
import { isRide } from './metrics'
import { defaultPlans } from './plan'
import { isoDate, today, uid } from './format'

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

interface Ctx {
  state: AppState
  ready: boolean
  update: (fn: (s: AppState) => AppState) => void
  importFiles: (files: File[] | FileList) => Promise<void>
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
          other.forEach((a) => del(trkKey(a.id)).catch(() => {}))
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
  }, [state, ready])

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = uid()
    setToasts((t) => [...t, { id, text, tone }])
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const update = useCallback((fn: (s: AppState) => AppState) => setState(fn), [])

  const importFiles = useCallback(async (list: File[] | FileList) => {
    const files = Array.from(list)
    if (!files.length) return
    setImporting(true)
    let added = 0, dup = 0, notBike = 0
    const errors: string[] = []
    const fresh: Activity[] = []
    const updated: Activity[] = []
    // snapshot for dedup
    const existing = stateRef.current.activities
    for (const f of files) {
      try {
        const parsed = await parseFile(f)
        for (const { activity, points } of parsed) {
          // la app es sólo para la bici: running, caminatas, etc. no se cargan
          if (!isRide(activity)) { notBike++; continue }
          const t = Date.parse(activity.start)
          // mismo archivo ya importado: actualizo los datos (p. ej. tras una corrección del importador)
          // conservando lo que cargaste a mano (bici, esfuerzo, notas, zonas)
          const same = existing.find((a) => a.fileName && a.fileName === activity.fileName && Math.abs(Date.parse(a.start) - t) < 120000)
          if (same) {
            const keepName = !/^Salida (matutina|de la tarde|nocturna)$/.test(same.name) && !activity.name
            await idbSet(trkKey(same.id), points)
            updated.push({ ...same, ...activity, id: same.id, name: keepName ? same.name : activity.name,
              bikeId: same.bikeId, feel: same.feel, notes: same.notes, zoneMin: same.zoneMin, activeKcal: same.activeKcal, tempC: same.tempC })
            continue
          }
          const isDup = [...existing, ...fresh].some(
            (a) => Math.abs(Date.parse(a.start) - t) < 120000 && Math.abs(a.distanceKm - activity.distanceKm) < 0.5,
          )
          if (isDup) { dup++; continue }
          await idbSet(trkKey(activity.id), points)
          fresh.push(activity)
          added++
        }
      } catch (e) {
        errors.push(`${f.name}: ${(e as Error).message}`)
      }
    }
    if (fresh.length || updated.length) {
      const upd = new Map(updated.map((a) => [a.id, a]))
      setState((s) => ({ ...s, activities: [...s.activities.map((a) => upd.get(a.id) ?? a), ...fresh].sort((a, b) => b.start.localeCompare(a.start)) }))
    }
    setImporting(false)
    const fixed = updated.length
    const skip = notBike ? `${notBike} que no eran en bici quedaron afuera` : ''
    if (added || fixed) toast([added && `${added} ${added === 1 ? 'salida importada' : 'salidas importadas'}`, fixed && `${fixed} actualizadas`, dup && `${dup} sin cambios`, skip].filter(Boolean).join(' · '))
    else if (dup) toast(`Esas salidas ya estaban cargadas`, 'info')
    else if (notBike) toast(`No había salidas en bici: ${skip}`, 'info')
    errors.slice(0, 3).forEach((e) => toast(e, 'err'))
  }, [toast])

  const addManual: Ctx['addManual'] = useCallback((a) => {
    const act: Activity = { ...a, id: uid(), poly: [], hasTrack: false, source: 'manual' }
    setState((s) => ({ ...s, activities: [...s.activities, act].sort((x, y) => y.start.localeCompare(x.start)) }))
    toast('Salida agregada')
  }, [toast])

  const deleteActivity = useCallback(async (id: string) => {
    await del(trkKey(id))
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
      for (const [id, pts] of Object.entries(data.tracks ?? {})) await idbSet(trkKey(id), pts)
      for (const [id, ph] of Object.entries(data.photos ?? {})) await idbSet(`photos:${id}`, ph)
      setState({ ...initialState(), ...data.state })
      toast(`Backup restaurado: ${data.state.activities?.length ?? 0} salidas`)
    } catch (e) {
      toast((e as Error).message, 'err')
    }
  }, [toast])

  const clearActivities = useCallback(async () => {
    const n = stateRef.current.activities.length
    for (const k of await keys()) if (String(k).startsWith('trk:')) await del(k)
    setState((s) => ({ ...s, activities: [] }))
    toast(`${n} salidas borradas. Plan, bici y registros siguen igual.`, 'info')
  }, [toast])

  const resetAll = useCallback(async () => {
    for (const k of await keys()) if (/^(trk|photos):/.test(String(k))) await del(k)
    await del(KEY)
    setState(initialState())
    toast('Datos borrados', 'info')
  }, [toast])

  const value = useMemo(
    () => ({ state, ready, update, importFiles, importing, addManual, deleteActivity, getTrack, exportBackup, restoreBackup, resetAll, clearActivities, toasts, toast }),
    [state, ready, update, importFiles, importing, addManual, deleteActivity, getTrack, exportBackup, restoreBackup, resetAll, clearActivities, toasts, toast],
  )
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}
