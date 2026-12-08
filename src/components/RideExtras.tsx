import { useEffect, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import { Compass, Copy, Loader2, Navigation, Route, Share2, Trophy, Wind } from 'lucide-react'
import type { Activity } from '../lib/types'
import { useStore } from '../lib/store'
import { newRoads, records, sameRoute, windSplit } from '../lib/metrics'
import { dur, isoDate, km, shortDate } from '../lib/format'
import { Button, Card, Chip, Modal, SectionTitle, cx } from './ui'
import { TEMPLATES, canvasBlob, renderTemplate, type Tpl } from '../lib/shareCards'
import { go } from '../App'

// ------------------------------------------------------------------ récords
export function RecordChips({ a }: { a: Activity }) {
  const { state } = useStore()
  const set = useMemo(() => records(state.activities).setBy.get(a.id) ?? [], [state.activities, a.id])
  return <>{set.map((l) => <Chip key={l} color="#ffcc66" className="ml-1"><Trophy size={11} /> Récord · {l.toLowerCase()}</Chip>)}</>
}

// ------------------------------------------------------------------ misma ruta
export function SameRouteCard({ a }: { a: Activity }) {
  const { state } = useStore()
  const others = useMemo(() => sameRoute(a, state.activities), [a, state.activities])
  if (!others.length) return null
  const all = [...others, a].sort((x, y) => x.start.localeCompare(y.start))
  const fastest = [...all].sort((x, y) => y.avgSpeed - x.avgSpeed)
  const rank = fastest.findIndex((x) => x.id === a.id) + 1
  const best = fastest[0]
  const lo = Math.min(...all.map((x) => x.avgSpeed)), hi = Math.max(...all.map((x) => x.avgSpeed))
  return (
    <Card className="p-5">
      <SectionTitle right={<span className="text-xs text-mute">{all.length} veces</span>}><span className="flex items-center gap-2"><Route size={14} /> Misma ruta</span></SectionTitle>
      <div className="mb-4 flex items-baseline gap-2">
        <span className="font-display text-[34px] font-semibold leading-none tnum">#{rank}</span>
        <span className="text-sm text-mute">de {all.length} por velocidad{best.id === a.id ? ' · tu mejor vez acá' : ` · mejor: ${km(best.avgSpeed)} km/h`}</span>
      </div>
      <div className="flex h-[70px] items-end gap-1.5">
        {all.map((x, i) => {
          const h = hi > lo ? 18 + ((x.avgSpeed - lo) / (hi - lo)) * 52 : 50
          return (
            <button key={x.id} onClick={() => x.id !== a.id && go(`salidas/${x.id}`)} title={`${shortDate(isoDate(x.start))} · ${km(x.avgSpeed)} km/h · ${dur(x.movingSec, true)}`}
              className="group flex flex-1 flex-col items-center justify-end gap-1">
              <motion.div initial={{ height: 0 }} animate={{ height: h }} transition={{ delay: i * 0.04, duration: 0.5 }}
                className={cx('w-full max-w-[26px] rounded-[4px]', x.id === a.id ? 'bg-volt' : 'bg-white/[0.12] group-hover:bg-white/25')} />
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-dim tnum"><span>{shortDate(isoDate(all[0].start))}</span><span>{shortDate(isoDate(all.at(-1)!.start))}</span></div>
    </Card>
  )
}

// ------------------------------------------------------------------ caminos nuevos
const NEW = '#3fc8a8'
export function NewRoadsCard({ a }: { a: Activity }) {
  const { state } = useStore()
  const r = useMemo(() => newRoads(a, state.activities), [a, state.activities])
  const paths = useMemo(() => {
    if (!r) return null
    const poly = a.poly
    const lats = poly.map((p) => p[0]), lons = poly.map((p) => p[1])
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons)
    const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180))
    const w = (maxLon - minLon) * k || 1e-6, h = maxLat - minLat || 1e-6
    const sc = 88 / Math.max(w, h), ox = (100 - w * sc) / 2, oy = (100 - h * sc) / 2
    const pt = (p: [number, number]) => `${(ox + (p[1] - minLon) * k * sc).toFixed(1)},${(oy + (maxLat - p[0]) * sc).toFixed(1)}`
    const all = poly.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join('')
    let fresh = ''
    for (let i = 1; i < poly.length; i++) if (!r.flags[i] && !r.flags[i - 1]) fresh += `M${pt(poly[i - 1])}L${pt(poly[i])}`
    return { all, fresh }
  }, [a.poly, r])
  if (!r || !paths) return null
  const pct = Math.round(r.pct * 100)
  return (
    <Card className="flex items-center gap-5 p-5">
      <svg viewBox="0 0 100 100" className="h-[104px] w-[104px] shrink-0">
        <path d={paths.all} fill="none" stroke="rgb(255 255 255 / 0.22)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        <path d={paths.fresh} fill="none" stroke={NEW} strokeWidth={2.6} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="min-w-0">
        <SectionTitle className="!mb-2"><span className="flex items-center gap-2"><Compass size={14} /> Caminos nuevos</span></SectionTitle>
        <div className="flex items-baseline gap-2">
          <span className="font-display text-[34px] font-semibold leading-none tnum" style={{ color: pct ? NEW : undefined }}>{pct}%</span>
          {pct > 0 && <span className="text-sm text-mute tnum">{km(r.km)} km</span>}
        </div>
        <div className="mt-1.5 text-xs text-mute">{pct >= 60 ? 'Casi todo por calles nuevas' : pct >= 15 ? 'En verde, lo que nunca habías hecho' : pct > 0 ? 'Casi todo conocido · en verde lo nuevo' : 'Todo por calles conocidas'}</div>
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ viento
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']

async function fetchWind(a: Activity): Promise<NonNullable<Activity['wind']>> {
  const [lat, lon] = a.poly[0]
  const date = isoDate(a.start)
  const old = Date.now() - Date.parse(a.start) > 5 * 864e5
  const base = old ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast'
  const q = `latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&start_date=${date}&end_date=${date}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m&timezone=auto&wind_speed_unit=kmh`
  const r = await fetch(`${base}?${q}`)
  if (!r.ok) throw new Error('sin datos de viento')
  const H = (await r.json()).hourly
  const h0 = new Date(a.start).getHours()
  const h1 = Math.min(23, new Date(Date.parse(a.start) + a.elapsedSec * 1000).getHours())
  const idx = H.time.map((_: string, i: number) => i).filter((i: number) => i >= h0 && i <= Math.max(h0, h1) && H.wind_speed_10m[i] != null)
  if (!idx.length) throw new Error('sin datos de viento')
  const avg = (k: string) => idx.reduce((s: number, i: number) => s + H[k][i], 0) / idx.length
  // dirección promedio como vector (350° y 10° → 0°, no 180°)
  const vx = idx.reduce((s: number, i: number) => s + Math.sin((H.wind_direction_10m[i] * Math.PI) / 180) * H.wind_speed_10m[i], 0)
  const vy = idx.reduce((s: number, i: number) => s + Math.cos((H.wind_direction_10m[i] * Math.PI) / 180) * H.wind_speed_10m[i], 0)
  const from = Math.round(((Math.atan2(vx, vy) * 180) / Math.PI + 360) % 360)
  const split = windSplit(a.poly, from)
  return {
    speed: Math.round(avg('wind_speed_10m')), gust: Math.round(Math.max(...idx.map((i: number) => H.wind_gusts_10m[i] ?? 0))),
    from, temp: Math.round(avg('temperature_2m')),
    head: +split.head.toFixed(2), tail: +split.tail.toFixed(2), cross: +split.cross.toFixed(2),
  }
}

export function WindCard({ a }: { a: Activity }) {
  const { update } = useStore()
  const [err, setErr] = useState(false)
  const w = a.wind
  useEffect(() => {
    if (w || a.poly.length < 10) return
    let alive = true
    fetchWind(a)
      .then((wind) => alive && update((s) => ({ ...s, activities: s.activities.map((x) => (x.id === a.id ? { ...x, wind } : x)) })))
      .catch(() => alive && setErr(true))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id, !!w])
  if (a.poly.length < 10 || err) return null
  if (!w) return <Card className="grid min-h-[170px] place-items-center p-5 text-mute"><Loader2 size={18} className="animate-spin" /></Card>
  const verdict = w.speed < 10 ? 'Casi sin viento' : w.head > 0.45 ? 'Mucho viento en contra' : w.tail > 0.45 ? 'Viento a favor' : 'Viento de costado'
  const segs = [
    { l: 'En contra', v: w.head, c: '#ff5d4a' },
    { l: 'De costado', v: w.cross, c: '#8d8f98' },
    { l: 'A favor', v: w.tail, c: '#3fc8a8' },
  ]
  return (
    <Card className="p-5">
      <SectionTitle right={<span className="text-xs text-mute tnum">{w.temp}°</span>}><span className="flex items-center gap-2"><Wind size={14} /> Viento</span></SectionTitle>
      <div className="mb-4 flex items-center gap-4">
        <div className="grid h-14 w-14 shrink-0 place-items-center rounded-full border border-line-2">
          <Navigation size={20} className="text-volt-ink" style={{ transform: `rotate(${w.from + 180}deg)` }} />
        </div>
        <div>
          <div className="font-display text-xl font-semibold">{verdict}</div>
          <div className="text-xs text-mute tnum">{w.speed} km/h del {COMPASS[Math.round(w.from / 45) % 8]} · ráfagas {w.gust} km/h</div>
        </div>
      </div>
      <div className="flex h-2.5 overflow-hidden rounded-full">
        {segs.map((s) => s.v > 0 && <motion.div key={s.l} initial={{ width: 0 }} animate={{ width: `${s.v * 100}%` }} transition={{ duration: 0.7 }} style={{ background: s.c }} />)}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-mute">
        {segs.map((s) => <span key={s.l} className="tnum"><span style={{ color: s.c }}>●</span> {s.l} {Math.round(s.v * 100)}%</span>)}
      </div>
    </Card>
  )
}

// ------------------------------------------------------------------ compartir
const CHECKER = { backgroundColor: '#1c1c1f', backgroundImage: 'conic-gradient(#26262a 25%, transparent 0 50%, #26262a 0 75%, transparent 0)', backgroundSize: '22px 22px' }

export function ShareButton({ a }: { a: Activity }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)} aria-label="Compartir"><Share2 size={15} /><span className="hidden sm:inline">Compartir</span></Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Compartir" wide>
        {open && <ShareSheet a={a} />}
      </Modal>
    </>
  )
}

type Preview = { url: string; blob: Blob } | 'error'

function ShareSheet({ a }: { a: Activity }) {
  const { toast } = useStore()
  const list = useMemo(() => TEMPLATES.filter((t) => t.id !== 'foto' || a.photos?.length), [a.photos])
  const [tpl, setTpl] = useState<Tpl>(() => {
    const saved = localStorage.getItem('biketraker-share-tpl') as Tpl | null
    return saved && list.some((t) => t.id === saved) ? saved : 'mapa'
  })
  const [prev, setPrev] = useState<Partial<Record<Tpl, Preview>>>({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    const urls: string[] = []
    ;(async () => {
      // primero la elegida, después el resto
      for (const t of [tpl, ...list.map((x) => x.id).filter((x) => x !== tpl)]) {
        try {
          const blob = await canvasBlob(await renderTemplate(a, t))
          if (!alive) return
          const url = URL.createObjectURL(blob)
          urls.push(url)
          setPrev((p) => ({ ...p, [t]: { url, blob } }))
        } catch {
          if (alive) setPrev((p) => ({ ...p, [t]: 'error' }))
        }
      }
    })()
    return () => { alive = false; urls.forEach((u) => URL.revokeObjectURL(u)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id])

  const pick = (t: Tpl) => { setTpl(t); localStorage.setItem('biketraker-share-tpl', t) }
  const cur = prev[tpl]
  const ready = cur && cur !== 'error' ? cur : null
  const fileName = `${a.name.replace(/[^\w\d-]+/g, '-').toLowerCase()}-${tpl}.png`

  const share = async () => {
    if (!ready) return
    setBusy(true)
    try {
      const file = new File([ready.blob], fileName, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] })
      else {
        Object.assign(document.createElement('a'), { href: ready.url, download: fileName }).click()
        toast('Imagen descargada')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'err')
    }
    setBusy(false)
  }
  const copy = async () => {
    if (!ready) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': Promise.resolve(ready.blob) })])
      toast(tpl === 'sticker' ? 'Copiado · pegalo sobre una foto en tu historia' : 'Imagen copiada')
    } catch {
      toast('No se pudo copiar en este navegador · usá Compartir', 'err')
    }
  }
  const canCopy = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
  const sticker = tpl === 'sticker'

  return (
    <div className="grid gap-4">
      <div className="grid place-items-center rounded-2xl p-3" style={sticker ? CHECKER : { background: 'rgb(255 255 255 / 0.03)' }}>
        <div className={cx('relative overflow-hidden rounded-xl', sticker ? 'aspect-[1080/1500]' : 'aspect-[9/16] shadow-2xl')} style={{ height: 'min(44dvh, 520px)' }}>
          {ready ? <motion.img key={ready.url} src={ready.url} alt="" className="h-full w-full object-contain" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
            : cur === 'error' ? <div className="grid h-full place-items-center px-6 text-center text-sm text-mute">{tpl === 'foto' ? 'No se pudo usar la foto de Strava' : 'No se pudo generar'}</div>
            : <div className="grid h-full place-items-center"><Loader2 size={22} className="animate-spin text-mute" /></div>}
        </div>
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {list.map((t) => {
          const p = prev[t.id]
          return (
            <button key={t.id} onClick={() => pick(t.id)} className={cx('grid shrink-0 gap-1.5 rounded-xl p-1.5 text-left transition', tpl === t.id ? 'bg-white/[0.09] ring-1 ring-volt/60' : 'hover:bg-white/[0.04]')}>
              <div className="h-[92px] w-[52px] overflow-hidden rounded-md" style={t.id === 'sticker' ? CHECKER : { background: 'rgb(255 255 255 / 0.05)' }}>
                {p && p !== 'error' && <img src={p.url} alt="" className="h-full w-full object-cover" />}
              </div>
              <span className={cx('text-[11px]', tpl === t.id ? 'text-ink' : 'text-mute')}>{t.label}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-mute">{TEMPLATES.find((t) => t.id === tpl)?.hint}</span>
        <div className="flex gap-2">
          {canCopy && <Button variant={sticker ? 'primary' : 'ghost'} onClick={copy} disabled={!ready}><Copy size={15} /> Copiar</Button>}
          <Button variant={sticker && canCopy ? 'ghost' : 'primary'} onClick={share} disabled={!ready || busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Share2 size={15} />} Compartir</Button>
        </div>
      </div>
    </div>
  )
}
