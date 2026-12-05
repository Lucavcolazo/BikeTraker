import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ChevronDown, FileUp, PencilLine, Route, Search, Watch, HeartPulse, SlidersHorizontal, X } from 'lucide-react'
import { useStore } from '../lib/store'
import { weekStart, isoDate, shortDate, addDays, km, dur, dow, timeOf, today } from '../lib/format'
import { totals } from '../lib/metrics'
import { Button, Card, Chip, Empty, PageHeader, Segmented, cx } from '../components/ui'
import type { Activity } from '../lib/types'
import { RouteSketch } from '../components/maps'
import ActivityForm from '../components/ActivityForm'
import { go } from '../App'

export default function Activities() {
  const { state, importFiles } = useStore()
  const [manual, setManual] = useState(false)
  const [q, setQ] = useState('')
  const [help, setHelp] = useState(false)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState<Filters>(loadFilters)
  const fileRef = useRef<HTMLInputElement>(null)
  useEffect(() => { try { localStorage.setItem(FKEY, JSON.stringify(f)) } catch { /* sin storage */ } }, [f])
  const set = (k: keyof Filters) => (v: string) => setF((x) => ({ ...x, [k]: v }))

  const list = useMemo(() => {
    const n = (v: string) => (v.trim() === '' ? undefined : parseFloat(v.replace(',', '.')))
    const kmMin = n(f.kmMin), kmMax = n(f.kmMax), vMin = n(f.vMin), vMax = n(f.vMax)
    const ql = q.toLowerCase()
    const out = state.activities.filter((a) => {
      if (ql && !a.name.toLowerCase().includes(ql) && !a.notes?.toLowerCase().includes(ql)) return false
      if (kmMin !== undefined && a.distanceKm < kmMin) return false
      if (kmMax !== undefined && a.distanceKm > kmMax) return false
      const d = isoDate(a.start)
      if (f.from && d < f.from) return false
      if (f.to && d > f.to) return false
      if ((vMin !== undefined || vMax !== undefined) && a.maxSpeed === undefined) return false
      if (vMin !== undefined && a.maxSpeed! < vMin) return false
      if (vMax !== undefined && a.maxSpeed! > vMax) return false
      return true
    })
    const key: Record<Sort, (a: Activity) => number> = {
      fecha: (a) => -Date.parse(a.start),
      km: (a) => -a.distanceKm,
      punta: (a) => -(a.maxSpeed ?? 0),
      media: (a) => -a.avgSpeed,
    }
    return out.sort((a, b) => key[f.sort](a) - key[f.sort](b))
  }, [state.activities, q, f])

  const groups = useMemo(() => {
    if (f.sort !== 'fecha') return [['', list] as [string, Activity[]]]
    const m = new Map<string, Activity[]>()
    for (const a of list) {
      const w = weekStart(isoDate(a.start))
      if (!m.has(w)) m.set(w, [])
      m.get(w)!.push(a)
    }
    return [...m.entries()]
  }, [list, f.sort])

  const active = activeChips(f)
  const shown = totals(list)
  const t0 = today()
  const presets: [string, string, string][] = [
    ['Este mes', t0.slice(0, 8) + '01', ''],
    ['Últimos 30 días', addDays(t0, -29), ''],
    ['Últimos 90 días', addDays(t0, -89), ''],
    ['Este año', t0.slice(0, 4) + '-01-01', ''],
  ]

  return (
    <div>
      <PageHeader
        eyebrow={`${state.activities.length} salidas`}
        title="Salidas"
        right={
          <>
            <Button onClick={() => setManual(true)}><PencilLine size={16} /> Cargar a mano</Button>
            <Button variant="primary" onClick={() => fileRef.current?.click()}><FileUp size={16} /> Importar archivo</Button>
            <input ref={fileRef} type="file" multiple accept=".gpx,.fit,.tcx,.gz,.zip" className="hidden" onChange={(e) => { if (e.target.files) importFiles(e.target.files); e.target.value = '' }} />
          </>
        }
      />

      <Card className="mb-5 overflow-hidden">
        <button onClick={() => setHelp((h) => !h)} className="flex w-full items-center gap-3 px-5 py-4 text-left text-sm">
          <Watch size={17} className="text-volt-ink" />
          <span className="flex-1">¿Cómo saco los archivos del Apple Watch o de Strava?</span>
          <ChevronDown size={16} className={cx('text-mute transition-transform', help && 'rotate-180')} />
        </button>
        <motion.div initial={false} animate={{ height: help ? 'auto' : 0 }} className="overflow-hidden">
          <div className="grid gap-5 border-t border-line px-5 py-5 text-sm text-mute md:grid-cols-3">
            <HelpCol n="1" title="Una salida desde Strava">
              Abrí la actividad en strava.com (desde la compu) → menú <b className="text-ink">⋯</b> → <b className="text-ink">Exportar GPX</b> o <b className="text-ink">Exportar original</b> (.fit). Soltalo acá. Trae mapa, pulso, cadencia y altimetría.
            </HelpCol>
            <HelpCol n="2" title="Todo tu historial de Strava">
              strava.com → Configuración → Mi cuenta → <b className="text-ink">Descargar o eliminar tu cuenta</b> → Solicitar archivo. Te llega un .zip por mail: subilo entero, lee los nombres desde activities.csv.
            </HelpCol>
            <HelpCol n="3" title="Sin archivo">
              Usá <b className="text-ink">Cargar a mano</b> y copiá el resumen de la app Fitness del iPhone: tiempo, distancia, kcal, desnivel, FC media/máx y minutos en cada zona. Sin mapa, pero cuenta para todo lo demás.
            </HelpCol>
          </div>
        </motion.div>
      </Card>

      {state.activities.length > 0 && (
        <div className="mb-5 grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" />
              <input className="field pl-9" placeholder="Buscar por nombre o nota" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <Button variant={open || active.length ? 'soft' : 'ghost'} onClick={() => setOpen((o) => !o)}>
              <SlidersHorizontal size={15} /> Filtros{active.length ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-volt px-1.5 text-[11px] font-semibold text-black">{active.length}</span> : null}
            </Button>
            <div className="ml-auto flex items-center gap-2 text-xs text-mute">
              Ordenar
              <Segmented value={f.sort} onChange={(v) => setF((x) => ({ ...x, sort: v }))} options={[{ value: 'fecha', label: 'Fecha' }, { value: 'km', label: 'Km' }, { value: 'punta', label: 'Punta' }, { value: 'media', label: 'Media' }]} />
            </div>
          </div>

          <motion.div initial={false} animate={{ height: open ? 'auto' : 0, opacity: open ? 1 : 0 }} transition={{ duration: 0.25 }} className="overflow-hidden">
            <Card className="grid gap-5 p-5 md:grid-cols-3">
              <Range label="Distancia" unit="km" min={f.kmMin} max={f.kmMax} onMin={set('kmMin')} onMax={set('kmMax')}
                quick={[['Cortas', '', '20'], ['20–40', '20', '40'], ['Largas', '40', '']]} onQuick={(a, b) => setF((x) => ({ ...x, kmMin: a, kmMax: b }))} />
              <div className="grid content-start gap-2">
                <div className="text-xs font-medium text-mute">Fecha</div>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" className="field" value={f.from} onChange={(e) => set('from')(e.target.value)} aria-label="Desde" />
                  <input type="date" className="field" value={f.to} onChange={(e) => set('to')(e.target.value)} aria-label="Hasta" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map(([l, a, b]) => <QuickBtn key={l} on={f.from === a && f.to === b} onClick={() => setF((x) => ({ ...x, from: a, to: b }))}>{l}</QuickBtn>)}
                </div>
              </div>
              <Range label="Velocidad punta" unit="km/h" min={f.vMin} max={f.vMax} onMin={set('vMin')} onMax={set('vMax')}
                quick={[['+30', '30', ''], ['+40', '40', ''], ['+50', '50', '']]} onQuick={(a, b) => setF((x) => ({ ...x, vMin: a, vMax: b }))} />
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4 md:col-span-3">
                <Button variant="ghost" onClick={() => setF((x) => ({ ...EMPTY, sort: x.sort }))} disabled={!active.length}>Limpiar filtros</Button>
              </div>
            </Card>
          </motion.div>

          {active.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {active.map(([k, label]) => (
                <button key={k} onClick={() => setF((x) => ({ ...x, ...CLEAR[k] }))} className="flex items-center gap-1.5 rounded-full border border-line-2 bg-panel-2 px-2.5 py-1 hover:border-hr/40">
                  {label} <X size={12} className="text-mute" />
                </button>
              ))}
              <span className="ml-1 text-mute tnum">{list.length} de {state.activities.length} salidas · {km(shown.km, 0)} km · {dur(shown.sec, true)}</span>
            </div>
          )}
        </div>
      )}

      {!state.activities.length ? (
        <Card>
          <Empty icon={<Route size={22} />} title="Cargá tu primera salida" text="Arrastrá un .gpx/.fit de Strava, o cargala a mano con los datos del Watch."
            action={<div className="flex gap-2"><Button onClick={() => setManual(true)}>Cargar a mano</Button><Button variant="primary" onClick={() => fileRef.current?.click()}>Importar archivo</Button></div>} />
        </Card>
      ) : (
        <div className="grid gap-7">
          {!list.length && (
            <Card><Empty icon={<SlidersHorizontal size={22} />} title="Ninguna salida con esos filtros" text="Probá ampliar el rango de km, fechas o velocidad." action={<Button onClick={() => setF((x) => ({ ...EMPTY, sort: x.sort }))}>Limpiar filtros</Button>} /></Card>
          )}
          {list.length > 0 && groups.map(([w, acts], gi) => {
            const t = totals(acts)
            return (
              <section key={w}>
                <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 px-1">
                  <h2 className="font-display text-sm font-semibold">{w ? `Semana del ${shortDate(w)} al ${shortDate(addDays(w, 6))}` : `Ordenadas por ${({ km: 'distancia', punta: 'velocidad punta', media: 'velocidad media', fecha: 'fecha' } as const)[f.sort]}`}</h2>
                  <div className="flex gap-4 text-xs text-mute tnum"><span><b className="font-medium text-ink">{km(t.km)}</b> km</span><span>{dur(t.sec, true)}</span><span>{t.elev} m ↑</span></div>
                </div>
                <div className="grid gap-2">
                  {acts.map((a, i) => (
                    <motion.button key={a.id} onClick={() => go(`salidas/${a.id}`)}
                      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(gi * 0.05 + i * 0.03, 0.5) }}
                      className="group flex items-center gap-4 rounded-2xl border border-line bg-panel/80 p-3 text-left transition hover:border-line-2 hover:bg-panel-2">
                      <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-white/[0.03]">
                        {a.poly.length > 1 ? <RouteSketch poly={a.poly} className="h-14 w-14" animateDraw={false} /> : <HeartPulse size={22} className="text-dim" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{a.name}</span>
                          {a.source === 'manual' && <Chip>manual</Chip>}
                        </div>
                        <div className="mt-0.5 text-xs text-mute">{dow(isoDate(a.start))} {shortDate(isoDate(a.start))} · {timeOf(a.start)} · {a.sport}</div>
                      </div>
                      <div className="hidden gap-6 text-right sm:flex">
                        <Col v={km(a.distanceKm)} u="km" hl={f.sort === 'km'} />
                        <Col v={dur(a.movingSec, true)} />
                        <Col v={km(a.avgSpeed)} u="km/h" hl={f.sort === 'media'} />
                        <Col v={a.maxSpeed ? km(a.maxSpeed) : '—'} u={a.maxSpeed ? 'punta' : ''} hl={f.sort === 'punta'} />
                        <Col v={a.avgHr ? String(a.avgHr) : '—'} u="ppm" />
                      </div>
                      <div className="text-right sm:hidden"><Col v={km(a.distanceKm)} u="km" /></div>
                    </motion.button>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
      {manual && <ActivityForm open={manual} onClose={() => setManual(false)} />}
    </div>
  )
}

function Col({ v, u, hl }: { v: string; u?: string; hl?: boolean }) {
  return <div className={cx('min-w-[60px] font-display text-[15px] font-semibold tnum', hl && 'text-volt-ink')}>{v}{u && <span className="ml-0.5 text-[11px] font-normal text-mute">{u}</span>}</div>
}

// ---------- Filtros ----------
type Sort = 'fecha' | 'km' | 'punta' | 'media'
interface Filters { kmMin: string; kmMax: string; from: string; to: string; vMin: string; vMax: string; sort: Sort }
const EMPTY: Filters = { kmMin: '', kmMax: '', from: '', to: '', vMin: '', vMax: '', sort: 'fecha' }
const FKEY = 'rv-filtros-salidas'
function loadFilters(): Filters {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(FKEY) ?? '{}') } } catch { return EMPTY }
}
const CLEAR: Record<string, Partial<Filters>> = { km: { kmMin: '', kmMax: '' }, fecha: { from: '', to: '' }, punta: { vMin: '', vMax: '' } }
function rangeLabel(a: string, b: string, u: string) {
  if (a && b) return `${a}–${b} ${u}`
  if (a) return `≥ ${a} ${u}`
  return `≤ ${b} ${u}`
}
function activeChips(f: Filters): [string, string][] {
  const out: [string, string][] = []
  if (f.kmMin || f.kmMax) out.push(['km', rangeLabel(f.kmMin, f.kmMax, 'km')])
  if (f.from || f.to) out.push(['fecha', f.from && f.to ? `${shortDate(f.from)} → ${shortDate(f.to)}` : f.from ? `desde ${shortDate(f.from)}` : `hasta ${shortDate(f.to)}`])
  if (f.vMin || f.vMax) out.push(['punta', `punta ${rangeLabel(f.vMin, f.vMax, 'km/h')}`])
  return out
}

function QuickBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={cx('rounded-full px-2.5 py-1 text-[11px] transition', on ? 'bg-volt text-black' : 'bg-white/[0.05] text-mute hover:text-ink')}>{children}</button>
}

function Range({ label, unit, min, max, onMin, onMax, quick, onQuick }: { label: string; unit: string; min: string; max: string; onMin: (v: string) => void; onMax: (v: string) => void; quick: [string, string, string][]; onQuick: (a: string, b: string) => void }) {
  return (
    <div className="grid content-start gap-2">
      <div className="text-xs font-medium text-mute">{label} <span className="text-dim">({unit})</span></div>
      <div className="grid grid-cols-2 gap-2">
        <input className="field tnum" type="number" min={0} inputMode="decimal" placeholder="mín" value={min} onChange={(e) => onMin(e.target.value)} />
        <input className="field tnum" type="number" min={0} inputMode="decimal" placeholder="máx" value={max} onChange={(e) => onMax(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {quick.map(([l, a, b]) => <QuickBtn key={l} on={min === a && max === b} onClick={() => onQuick(a, b)}>{l}</QuickBtn>)}
      </div>
    </div>
  )
}

function HelpCol({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2 text-ink"><span className="grid h-5 w-5 place-items-center rounded-full bg-volt/15 text-[11px] font-semibold text-volt-ink">{n}</span>{title}</div>
      <p className="leading-relaxed">{children}</p>
    </div>
  )
}
