import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Card, cx } from './ui'

/** Fotos de la salida (vienen de Strava) + visor a pantalla completa. */
export default function Photos({ photos }: { photos: string[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const n = photos.length
  useEffect(() => {
    if (open === null) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null)
      if (e.key === 'ArrowRight') setOpen((i) => (i! + 1) % n)
      if (e.key === 'ArrowLeft') setOpen((i) => (i! - 1 + n) % n)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, n])

  return (
    <>
      <Card className="p-3">
        <div className={cx('grid gap-2', n === 1 ? 'grid-cols-1' : n === 2 ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3')}>
          {photos.map((src, i) => (
            <motion.button key={src} onClick={() => setOpen(i)} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }}
              className={cx('group relative overflow-hidden rounded-xl bg-panel-2', n === 1 ? 'aspect-[16/9]' : 'aspect-[4/3]', n >= 3 && i === 0 && 'md:col-span-2 md:row-span-2 md:aspect-auto')}>
              <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.03]" />
            </motion.button>
          ))}
        </div>
      </Card>

      <AnimatePresence>
        {open !== null && (
          <motion.div className="fixed inset-0 z-[3000] grid place-items-center bg-black/90 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(null)}>
            <AnimatePresence mode="wait">
              <motion.img key={open} src={photos[open]} alt="" referrerPolicy="no-referrer" onClick={(e) => e.stopPropagation()}
                className="max-h-[88dvh] max-w-[94vw] rounded-xl object-contain"
                initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
                drag={n > 1 ? 'x' : false} dragConstraints={{ left: 0, right: 0 }} dragElastic={0.4}
                onDragEnd={(_, info) => { if (info.offset.x < -60) setOpen((open + 1) % n); else if (info.offset.x > 60) setOpen((open - 1 + n) % n) }} />
            </AnimatePresence>
            <button aria-label="Cerrar" onClick={() => setOpen(null)} className="absolute right-4 top-[max(env(safe-area-inset-top),16px)] rounded-full bg-white/10 p-2 text-ink hover:bg-white/20"><X size={18} /></button>
            {n > 1 && (
              <>
                <button aria-label="Anterior" onClick={(e) => { e.stopPropagation(); setOpen((open - 1 + n) % n) }} className="absolute left-3 hidden rounded-full bg-white/10 p-2 hover:bg-white/20 md:block"><ChevronLeft size={20} /></button>
                <button aria-label="Siguiente" onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % n) }} className="absolute right-3 hidden rounded-full bg-white/10 p-2 hover:bg-white/20 md:block"><ChevronRight size={20} /></button>
                <div className="absolute bottom-[max(env(safe-area-inset-bottom),20px)] text-xs text-mute tnum">{open + 1} / {n}</div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
