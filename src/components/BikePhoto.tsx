import { useEffect, useRef, useState } from 'react'
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react'
import { get } from 'idb-keyval'
import { putBlob, PULLED_EVENT } from '../lib/cloud'
import { Camera, ImagePlus, MousePointerClick, Trash2, Move3d } from 'lucide-react'
import type { Component } from '../lib/types'
import { useStore } from '../lib/store'
import { componentWear, wearColor } from '../lib/metrics'
import { km } from '../lib/format'
import { cx } from './ui'

/** Redimensiona manteniendo transparencia si la foto es PNG/HEIC recortada */
async function toDataURL(file: File, max = 1800): Promise<string> {
  const bmp = await createImageBitmap(file)
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * s)
  c.height = Math.round(bmp.height * s)
  const ctx = c.getContext('2d')!
  ctx.drawImage(bmp, 0, 0, c.width, c.height)
  // ¿tiene transparencia? (foto recortada con "Copiar sujeto")
  const sample = ctx.getImageData(0, 0, c.width, c.height).data
  let alpha = false
  for (let i = 3; i < sample.length; i += 4 * 97) if (sample[i] < 250) { alpha = true; break }
  return alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88)
}

export default function BikePhoto({ bikeId, fallback, odo, components, placing, onPlaced, onSelect, selected }: {
  bikeId: string
  fallback?: string
  odo: number
  components: Component[]
  placing: string | null
  onPlaced: (id: string, pin: { x: number; y: number }) => void
  onSelect: (id: string | null) => void
  selected: string | null
}) {
  const { toast } = useStore()
  const [photos, setPhotos] = useState<string[] | null>(null)
  const [frame, setFrame] = useState(0)
  const [cutout, setCutout] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; f: number } | null>(null)

  const mx = useMotionValue(0), my = useMotionValue(0)
  const rx = useSpring(useTransform(my, [-0.5, 0.5], [5, -5]), { stiffness: 120, damping: 18 })
  const ry = useSpring(useTransform(mx, [-0.5, 0.5], [-7, 7]), { stiffness: 120, damping: 18 })

  useEffect(() => { setPhotos(null); setFrame(0); get<string[]>(`photos:${bikeId}`).then((p) => setPhotos(p ?? (fallback ? [fallback] : []))) }, [bikeId, fallback])
  // si bajaron fotos de la nube, recargar
  useEffect(() => {
    const reload = () => get<string[]>(`photos:${bikeId}`).then((p) => setPhotos(p ?? (fallback ? [fallback] : [])))
    window.addEventListener(PULLED_EVENT, reload)
    return () => window.removeEventListener(PULLED_EVENT, reload)
  }, [bikeId, fallback])
  useEffect(() => { setCutout(/^data:image\/png|\.(png|webp)$/.test(photos?.[0] ?? '')) }, [photos])

  async function add(files: FileList) {
    try {
      const list = await Promise.all(Array.from(files).filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((f) => toDataURL(f)))
      const next = [...(photos ?? []).filter((p) => p !== fallback), ...list]
      await putBlob(`photos:${bikeId}`, next)
      setPhotos(next)
      toast(list.length > 1 ? `${list.length} fotos agregadas: arrastrá para girar la bici` : 'Foto agregada')
    } catch {
      toast('No pude leer esa imagen. Probá exportarla como PNG o JPG.', 'err')
    }
  }
  async function clear() { await putBlob(`photos:${bikeId}`, []); setPhotos([]); setFrame(0) }

  if (photos === null) return <div className="aspect-[4/3] animate-pulse rounded-2xl bg-panel-2" />

  if (!photos.length)
    return (
      <button onClick={() => fileRef.current?.click()} className="group grid aspect-[4/3] w-full place-items-center rounded-2xl border-2 border-dashed border-line-2 bg-[radial-gradient(circle_at_50%_60%,rgb(230_223_207/0.07),transparent_65%)] p-8 text-center transition hover:border-volt/50">
        <div className="flex max-w-sm flex-col items-center gap-3">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-volt/10 text-volt-ink transition group-hover:scale-110"><Camera size={26} /></div>
          <div className="font-display text-lg font-semibold">Subí la foto de tu bici</div>
          <p className="text-sm text-mute">Ideal: foto de costado, recortada sin fondo (en el iPhone mantené apretada la bici en Fotos → <b className="text-ink">Copiar</b> o <b className="text-ink">Compartir</b>). Si subís varias desde distintos ángulos, la podés girar arrastrando.</p>
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
      </button>
    )

  const multi = photos.length > 1
  const pinsOn = frame === 0

  return (
    <div className="relative">
      <div
        ref={stage}
        className={cx('relative aspect-[4/3] select-none overflow-hidden rounded-2xl', placing ? 'cursor-crosshair' : multi ? 'cursor-grab active:cursor-grabbing' : '')}
        style={{ perspective: 1200, background: cutout ? 'radial-gradient(ellipse 60% 50% at 50% 55%, rgb(230 223 207 / 0.10), transparent 70%), linear-gradient(180deg, #121614, #0b0d0c)' : '#0b0d0c' }}
        onPointerMove={(e) => {
          const r = stage.current!.getBoundingClientRect()
          mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5)
          if (drag.current && multi) {
            const step = r.width / (photos.length * 1.2)
            const d = Math.round((e.clientX - drag.current.x) / step)
            setFrame((((drag.current.f - d) % photos.length) + photos.length) % photos.length)
          }
        }}
        onPointerLeave={() => { mx.set(0); my.set(0); drag.current = null }}
        onPointerDown={(e) => {
          if (placing) {
            const r = stage.current!.getBoundingClientRect()
            onPlaced(placing, { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 })
            setFrame(0)
            return
          }
          drag.current = { x: e.clientX, f: frame }
        }}
        onPointerUp={() => (drag.current = null)}
      >
        {cutout && <div className="pointer-events-none absolute inset-x-[18%] bottom-[11%] h-[7%] rounded-[50%] bg-black/70 blur-xl" />}
        <motion.div className="absolute inset-0" style={{ rotateX: multi || placing ? 0 : rx, rotateY: multi || placing ? 0 : ry }}
          initial={{ opacity: 0, scale: 0.96, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
          {photos.map((src, i) => (
            <img key={i} src={src} alt="" draggable={false}
              className={cx('absolute inset-0 h-full w-full', cutout ? 'object-contain p-[6%]' : 'object-cover')}
              style={{ opacity: i === frame ? 1 : 0, filter: cutout ? 'drop-shadow(0 30px 30px rgb(0 0 0 / 0.5))' : undefined }} />
          ))}
          {!cutout && <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-bg/70 via-transparent to-transparent" />}

          {/* Pins de componentes */}
          {pinsOn && components.filter((c) => c.pin).map((c, i) => {
            const w = componentWear(c, odo)
            const col = wearColor(w.pct)
            const on = selected === c.id
            return (
              <div key={c.id} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ left: `${c.pin!.x}%`, top: `${c.pin!.y}%` }}>
              <motion.button
                initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.3 + i * 0.07, type: 'spring', stiffness: 400, damping: 20 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onSelect(on ? null : c.id) }}
                className="group relative block">
                <span className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ background: col }} />
                <span className="relative block h-4 w-4 rounded-full border-2 border-bg" style={{ background: col }} />
                <span className={cx('pointer-events-none absolute left-1/2 top-6 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line-2 bg-panel/95 px-2.5 py-1.5 text-left text-[11px] backdrop-blur transition', on ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>
                  <span className="block font-medium text-ink">{c.name}</span>
                  <span className="tnum" style={{ color: col }}>{Math.round(w.pct * 100)}%</span>
                  <span className="text-mute tnum"> · {w.left > 0 ? `${km(w.left, 0)} km restantes` : 'cambiar'}</span>
                </span>
              </motion.button>
              </div>
            )
          })}
        </motion.div>

        {placing && <div className="absolute inset-x-0 top-3 z-10 mx-auto flex w-fit items-center gap-2 rounded-full bg-volt px-3 py-1.5 text-xs font-medium text-black"><MousePointerClick size={14} /> Tocá dónde está en la foto</div>}
        {multi && !placing && (
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-bg/70 px-3 py-1.5 text-[11px] text-mute backdrop-blur">
            <Move3d size={13} /> Arrastrá para girar · {frame + 1}/{photos.length}
          </div>
        )}
      </div>
      <div className="absolute right-3 top-3 flex gap-1.5">
        <button onClick={() => fileRef.current?.click()} title="Agregar fotos" className="grid h-8 w-8 place-items-center rounded-lg bg-bg/70 text-mute backdrop-blur hover:text-ink"><ImagePlus size={15} /></button>
        <button onClick={clear} title="Quitar fotos" className="grid h-8 w-8 place-items-center rounded-lg bg-bg/70 text-mute backdrop-blur hover:text-hr"><Trash2 size={15} /></button>
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = '' }} />
    </div>
  )
}
