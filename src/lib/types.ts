export interface TrackPoint {
  lat?: number
  lon?: number
  /** epoch ms */
  t?: number
  ele?: number
  hr?: number
  cad?: number
  pow?: number
  /** cumulative distance, meters */
  d?: number
  /** speed m/s */
  spd?: number
}

export interface Activity {
  id: string
  name: string
  /** ISO start datetime */
  start: string
  sport: string
  source: 'gpx' | 'tcx' | 'fit' | 'manual' | 'strava'
  stravaId?: number
  /** fotos de Strava (urls del CDN) */
  photos?: string[]
  /** viento durante la salida (Open-Meteo histórico) */
  wind?: { speed: number; gust: number; from: number; temp: number; head: number; tail: number; cross: number }
  distanceKm: number
  movingSec: number
  elapsedSec: number
  elevGain: number
  avgHr?: number
  maxHr?: number
  avgSpeed: number
  maxSpeed?: number
  avgCad?: number
  avgPow?: number
  calories?: number
  /** downsampled [lat, lon] for previews */
  poly: [number, number][]
  hasTrack: boolean
  /** seconds spent at each bpm */
  hrSec?: Record<string, number>
  bikeId?: string
  /** esfuerzo 1-10 (como el Apple Watch) */
  feel?: number
  notes?: string
  fileName?: string
  /** minutos en zonas Z1..Z5 cargados a mano (desde el resumen del Watch) */
  zoneMin?: number[]
  activeKcal?: number
  tempC?: number
}

export interface PlanDay {
  date: string
  ride: string
  km: number
  gym?: string
}

export interface PlanWeekMeta {
  type: string
  focus?: string
}

export interface Plan {
  id: string
  name: string
  description?: string
  color: string
  active: boolean
  days: PlanDay[]
  /** keyed by Monday YYYY-MM-DD */
  weekMeta: Record<string, PlanWeekMeta>
}

export interface Bike {
  id: string
  name: string
  model: string
  kind: string
  weightKg?: number
  initialKm: number
  color: string
  /** imagen incluida en la app (si no subiste fotos) */
  photo?: string
  /** ficha técnica: [parte, detalle] */
  specs?: [string, string][]
}

export interface Component {
  id: string
  bikeId: string
  name: string
  category: string
  /** bike odometer (km) when installed */
  installedKm: number
  installedDate: string
  lifeKm: number
  notes?: string
  /** posición en la foto de la bici, en % */
  pin?: { x: number; y: number }
}

export interface Service {
  id: string
  bikeId: string
  date: string
  title: string
  notes?: string
  cost?: number
}

export interface Profile {
  name: string
  birthYear?: number
  heightCm?: number
  hrMax: number
  hrRest: number
  weightGoal?: number
  /** se cargan una vez y se actualizan cuando cambian */
  weightKg?: number
  vo2max?: number
}

export interface CheckIn {
  date: string
  weight?: number
  restHr?: number
  sleepH?: number
  energy?: number
  soreness?: number
  vo2max?: number
  notes?: string
}

export interface PlanLog {
  feel?: number
  notes?: string
  skipped?: boolean
}

export interface AppState {
  version: 1
  activities: Activity[]
  bikes: Bike[]
  components: Component[]
  services: Service[]
  profile: Profile
  checkins: CheckIn[]
  plans: Plan[]
  planLog: Record<string, PlanLog>
  gymDone: Record<string, boolean>
  /** exerciseId -> week(1..8) -> kg */
  gymKg: Record<string, Record<string, string>>
  lastBackupAt?: string
  /** sensación de la semana (1–5), clave = lunes de la semana */
  weekFeel?: Record<string, number>
  /** epoch (s) de la última salida traída de Strava: la próxima sync pide lo posterior */
  stravaAfter?: number
  /** ya se trajeron las fotos del historial */
  stravaPhotosAt?: string
  stravaPhotosV?: number
  /** cómo amaneciste cada día (1–5), para calibrar la recuperación */
  dailyFeel?: Record<string, number>
  /** factor de calibración de la recuperación (1 = sin ajustar) */
  recK?: number
  /** avisos de mantenimiento ya mandados: componente → nivel (0.9 o 1) */
  wearAlerts?: Record<string, number>
}
