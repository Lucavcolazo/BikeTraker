export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

/** local YYYY-MM-DD */
export function isoDate(d: Date | string | number): string {
  const x = new Date(d)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISODate(s)
  d.setDate(d.getDate() + n)
  return isoDate(d)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 864e5)
}

/** Monday of the week (YYYY-MM-DD) */
export function weekStart(s: string): string {
  const d = parseISODate(s)
  const dow = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - dow)
  return isoDate(d)
}

export const today = () => isoDate(new Date())

const DOW = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const DOW_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const MON_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export const dow = (s: string) => DOW[parseISODate(s).getDay()]
export const dowLong = (s: string) => DOW_LONG[parseISODate(s).getDay()]
export const monthLong = (m: number) => MON_LONG[m]
export function shortDate(s: string) {
  const d = parseISODate(s)
  return `${d.getDate()} ${MON[d.getMonth()]}`
}
export function longDate(s: string) {
  const d = parseISODate(s)
  return `${DOW_LONG[d.getDay()]} ${d.getDate()} de ${MON_LONG[d.getMonth()]}`
}
export function timeOf(iso: string) {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function dur(sec: number, short = false): string {
  sec = Math.round(sec)
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  if (short) return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export const km = (n: number, dec = 1) =>
  n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

export const num = (n: number, dec = 0) =>
  n.toLocaleString('es-AR', { minimumFractionDigits: dec, maximumFractionDigits: dec })

export function relDays(s: string): string {
  const n = daysBetween(s, today())
  if (n === 0) return 'hoy'
  if (n === 1) return 'ayer'
  if (n === -1) return 'mañana'
  if (n < 0) return `en ${-n} días`
  return `hace ${n} días`
}

/** 1 salida · 3 salidas */
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
