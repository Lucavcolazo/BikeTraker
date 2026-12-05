import { unzipSync, strFromU8 } from 'fflate'
import type { Plan, PlanDay, PlanWeekMeta } from './types'
import { addDays, isoDate, weekStart, uid } from './format'

// ---------- Plan inicial, tomado de "Plan verano 2027.xlsx" ----------
const serial = (n: number) => new Date(Date.UTC(1899, 11, 30) + n * 864e5).toISOString().slice(0, 10)

const dec: [number, string, number][] = [
  [46364, 'Zona 2', 15], [46366, 'Zona 2', 15], [46369, 'Salida larga suave', 20],
  [46371, 'Zona 2', 20], [46373, 'Zona 2', 20], [46376, 'Salida larga suave', 25],
  [46378, 'Zona 2', 20], [46380, 'Zona 2', 25], [46383, 'Salida larga suave', 35],
  [46385, 'Zona 2', 20], [46387, 'Zona 2', 20], [46390, 'Salida larga suave', 30],
]

const summerWeeks: [string, string][] = [
  ['Base', 'Zona 2, sin intervalos'],
  ['Carga', 'Intervalos 5 × 3 min fuerte / 3 suave'],
  ['Carga', 'Intervalos 6 × 3 min fuerte / 3 suave'],
  ['Descarga', 'Zona 2, sin intervalos'],
  ['Carga', 'Intervalos 4 × 5 min fuerte / 4 suave'],
  ['Carga', 'Intervalos 5 × 5 min fuerte / 4 suave'],
  ['Pico', 'Intervalos 6 × 4 min fuerte / 3 suave'],
  ['Descarga', 'Zona 2, sin intervalos'],
]
// [lun..dom] km por semana
const summerKm: number[][] = [
  [0, 25, 25, 0, 0, 0, 40], [0, 30, 30, 0, 0, 0, 45], [15, 30, 30, 0, 0, 0, 45], [0, 25, 25, 0, 0, 0, 35],
  [15, 30, 30, 0, 0, 0, 50], [20, 32, 33, 0, 0, 0, 55], [20, 35, 35, 0, 0, 0, 65], [0, 30, 30, 0, 0, 0, 50],
]
const gymByDow = ['A - Empuje', '', 'B - Tirón', '', 'C - Piernas y core', '', '']

function summerRide(focus: string, dow: number, km: number) {
  return [km > 0 ? 'Rodaje muy suave' : 'Sin bici', focus, 'Zona 2', 'Descanso', 'Descanso', 'Libre / técnica 30-45 min suave (opcional)', 'Salida larga en zona 2'][dow]
}

export function defaultPlans(): Plan[] {
  const decMeta: Record<string, PlanWeekMeta> = {}
  for (let w = 0; w < 4; w++) decMeta[serial(46363 + w * 7)] = { type: 'Base', focus: 'Todo en zona 2: tenés que poder hablar' }
  const sumMeta: Record<string, PlanWeekMeta> = {}
  summerWeeks.forEach(([type, focus], w) => (sumMeta[serial(46391 + w * 7)] = { type, focus }))
  return [
    {
      id: 'plan-dic',
      name: 'Diciembre · base aeróbica',
      description: 'Solo bici, volver a la base aeróbica. Este finde (5-6/12), opcional: 15 km suaves.',
      color: '#5cc8ff',
      active: true,
      days: dec.map(([s, ride, km]) => ({ date: serial(s), ride, km })),
      weekMeta: decMeta,
    },
    {
      id: 'plan-verano',
      name: 'Verano 2027 · ene–feb',
      description: 'De 85 a 155 km por semana, gym lunes/miércoles/viernes. Marzo: vuelta a la universidad.',
      color: '#e6dfcf',
      active: true,
      days: summerKm.flatMap((row, wi) =>
        row.map((km, dow) => ({
          date: serial(46391 + wi * 7 + dow),
          ride: summerRide(summerWeeks[wi][1], dow, km),
          km,
          gym: gymByDow[dow] || undefined,
        })),
      ),
      weekMeta: sumMeta,
    },
  ]
}

// ---------- Helpers ----------
export interface PlanWeek {
  start: string
  end: string
  index: number
  km: number
  longKm: number
  rides: number
  meta?: PlanWeekMeta
  days: PlanDay[]
}

export function planRange(p: Plan) {
  const ds = p.days.map((d) => d.date).sort()
  return { start: ds[0], end: ds[ds.length - 1] }
}

export function planWeeks(p: Plan): PlanWeek[] {
  const map = new Map<string, PlanDay[]>()
  for (const d of [...p.days].sort((a, b) => a.date.localeCompare(b.date))) {
    const w = weekStart(d.date)
    if (!map.has(w)) map.set(w, [])
    map.get(w)!.push(d)
  }
  return [...map.entries()].map(([start, days], i) => ({
    start,
    end: addDays(start, 6),
    index: i + 1,
    days,
    km: days.reduce((a, d) => a + d.km, 0),
    longKm: Math.max(0, ...days.map((d) => d.km)),
    rides: days.filter((d) => d.km > 0).length,
    meta: p.weekMeta[start],
  }))
}

export interface PlannedDay extends PlanDay { planId: string; planName: string; color: string }

export function plannedByDate(plans: Plan[]): Map<string, PlannedDay> {
  const m = new Map<string, PlannedDay>()
  for (const p of plans) if (p.active) for (const d of p.days) m.set(d.date, { ...d, planId: p.id, planName: p.name, color: p.color })
  return m
}

export function plannedWeekKm(plans: Plan[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const p of plans) if (p.active) for (const d of p.days) {
    const w = weekStart(d.date)
    m.set(w, (m.get(w) ?? 0) + d.km)
  }
  return m
}

export const WEEK_TYPE_COLOR: Record<string, string> = {
  Base: '#5cc8ff', Carga: '#e6dfcf', Descarga: '#a78bfa', Pico: '#ff9a3d', Competencia: '#ff5d4a', Libre: '#8b948f',
}

// ---------- Importar un plan desde Excel / CSV ----------
/**
 * Busca una hoja con columnas "Fecha" y "Km plan" (o "Km"), y opcionalmente
 * "Salida"/"Bici", "Gym", "Tipo". Funciona con el formato de tu Excel actual.
 */
export async function importPlanFile(file: File): Promise<Plan> {
  const name = file.name.replace(/\.(xlsx|csv)$/i, '')
  let rows: (string | number | undefined)[][] = []
  if (/\.csv$/i.test(file.name)) {
    rows = (await file.text()).split(/\r?\n/).map((l) => l.split(/[;,]/))
  } else {
    const sheets = readXlsx(new Uint8Array(await file.arrayBuffer()))
    rows = sheets.find((s) => headerIdx(s) >= 0) ?? []
  }
  const h = headerIdx(rows)
  if (h < 0) throw new Error('No encontré columnas "Fecha" y "Km plan" en el archivo')
  const head = rows[h].map((x) => String(x ?? '').toLowerCase().trim())
  const col = (...names: string[]) => head.findIndex((c) => names.some((n) => c.startsWith(n)))
  const iDate = col('fecha'), iKm = col('km plan', 'km'), iRide = col('bici', 'salida', 'sesión', 'sesion'), iGym = col('gym')
  const days: PlanDay[] = []
  for (const r of rows.slice(h + 1)) {
    const date = toDate(r[iDate])
    if (!date) continue
    const kmv = parseFloat(String(r[iKm] ?? '0').replace(',', '.')) || 0
    const gym = iGym >= 0 ? String(r[iGym] ?? '').trim() : ''
    days.push({ date, km: kmv, ride: iRide >= 0 ? String(r[iRide] ?? '').trim() || (kmv ? 'Salida' : 'Descanso') : kmv ? 'Salida' : 'Descanso', gym: gym && gym !== '-' ? gym : undefined })
  }
  if (!days.length) throw new Error('El archivo no tiene días con fecha')
  return { id: uid(), name, color: '#ffb547', active: true, days, weekMeta: {} }
}

function headerIdx(rows: (string | number | undefined)[][]) {
  return rows.findIndex((r) => {
    const c = r.map((x) => String(x ?? '').toLowerCase().trim())
    return c.includes('fecha') && c.some((x) => x.startsWith('km'))
  })
}

function toDate(v: unknown): string | null {
  if (v == null || v === '') return null
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) return serial(Math.floor(Number(v)))
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (m) return isoDate(new Date(+(m[3].length === 2 ? '20' + m[3] : m[3]), +m[2] - 1, +m[1]))
  return null
}

function readXlsx(bytes: Uint8Array): (string | number | undefined)[][][] {
  const files = unzipSync(bytes)
  const xml = (p: string) => (files[p] ? new DOMParser().parseFromString(strFromU8(files[p]), 'application/xml') : null)
  const shared: string[] = []
  const ss = xml('xl/sharedStrings.xml')
  if (ss) for (const si of Array.from(ss.getElementsByTagName('si'))) shared.push(Array.from(si.getElementsByTagName('t')).map((t) => t.textContent).join(''))
  const sheets = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)![0]) - parseInt(b.match(/\d+/)![0]))
  return sheets.map((k) => {
    const doc = xml(k)!
    return Array.from(doc.getElementsByTagName('row')).map((row) => {
      const out: (string | number | undefined)[] = []
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const ref = c.getAttribute('r') ?? ''
        const letters = ref.replace(/\d+/g, '')
        let ci = 0
        for (const ch of letters) ci = ci * 26 + (ch.charCodeAt(0) - 64)
        const t = c.getAttribute('t')
        const v = c.getElementsByTagName('v')[0]?.textContent
        let val: string | number | undefined
        if (t === 's' && v != null) val = shared[+v]
        else if (t === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent).join('')
        else if (v != null) val = isNaN(+v) ? v : +v
        out[ci - 1] = val
      }
      return out
    })
  })
}

// ---------- Guía (reglas + gym) ----------
export interface Exercise { id: string; day: 'A' | 'B' | 'C'; name: string; scheme: string }

export const gymRoutine: Exercise[] = [
  ['A', 'Pecho inclinado', '3 × 8'], ['A', 'Aperturas pecho', '3 × 8'], ['A', 'Press militar', '3 × 8'],
  ['A', 'Vuelos laterales', '3 × 8'], ['A', 'Tríceps katana', '3 × 8'], ['A', 'Extensión tríceps polea', '3 × 8'],
  ['A', 'Antebrazos mancuerna', '3 × 12'],
  ['B', 'Jalón al pecho agarre abierto', '3 × 8'], ['B', 'Jalón al pecho agarre cerrado', '3 × 8'], ['B', 'Remo', '3 × 8'],
  ['B', 'Remo unilateral', '3 × 8'], ['B', 'Face pull', '3 × 12'], ['B', 'Bíceps polea', '3 × 8'], ['B', 'Bíceps barra W', '3 × 8'],
  ['C', 'Prensa vertical', '3 × 8'], ['C', 'Peso muerto rumano', '3 × 8'], ['C', 'Sentadilla búlgara (por pierna)', '3 × 8'],
  ['C', 'Camilla cuádriceps', '3 × 8'], ['C', 'Camilla femoral', '3 × 8'], ['C', 'Extensión de puntas de pie', '3 × 8'],
  ['C', 'Plancha', '3 × 30-45 s'],
].map(([day, name, scheme], i) => ({ id: `ex${i}`, day: day as 'A' | 'B' | 'C', name, scheme }))

export const gymDayNames = { A: 'Empuje', B: 'Tirón', C: 'Piernas y core' }
export const gymNotes = 'Semana 1: 2 series con 3 reps de reserva. Semana 2: piernas 2 series. Semanas 4 y 8: 2 series.'
export const GYM_START = serial(46391)

export const rules: [string, string][] = [
  ['Zona 2', 'Podés hablar en frases. Usá las zonas del Apple Watch.'],
  ['Intervalos', '15 min de entrada en calor y 10 de vuelta a la calma, dentro de los km del día.'],
  ['Subir de semana', 'Si terminaste fundido o hiciste menos del 80%, repetí la semana anterior.'],
  ['Descarga', 'Semanas de descarga: menos volumen para asimilar.'],
  ['Calor', 'Salir cuando baje el sol, dos caramañolas; más de 90 min: comida y sales.'],
  ['Frenar', 'Dolor en el pecho, mareo o desmayo: parar y buscar atención médica. Dolor de rodilla que persiste: consultar.'],
]
