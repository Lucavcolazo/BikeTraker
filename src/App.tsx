import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Activity as ActIcon, Bike, CalendarRange, Dumbbell, HeartPulse, LayoutGrid, Map, Upload, Database, Loader2, MoreHorizontal } from 'lucide-react'
import { useStore } from './lib/store'
import { cx } from './components/ui'
import { CloudBadge, CloudConflict, Login } from './components/Cloud'
import { StravaBadge } from './components/Integrations'
// cada pantalla se baja recién cuando la abrís: la app arranca más rápido en el celular
const Overview = lazy(() => import('./pages/Overview'))
const Activities = lazy(() => import('./pages/Activities'))
const ActivityDetail = lazy(() => import('./pages/ActivityDetail'))
const PlanPage = lazy(() => import('./pages/Plan'))
const MapPage = lazy(() => import('./pages/MapPage'))
const BikePage = lazy(() => import('./pages/BikePage'))
const BodyPage = lazy(() => import('./pages/Body'))
const GymPage = lazy(() => import('./pages/Gym'))
const DataPage = lazy(() => import('./pages/Data'))

export function useRoute() {
  const [hash, setHash] = useState(() => window.location.hash.slice(2))
  useEffect(() => {
    const h = () => setHash(window.location.hash.slice(2))
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  return hash.split('/')
}
export const go = (path: string) => { window.location.hash = '/' + path }

/** pestañas fijas abajo en el celular; el resto va en "Más" */
const MAIN = ['', 'salidas', 'plan', 'mapa']

const NAV = [
  { path: '', label: 'Inicio', icon: LayoutGrid },
  { path: 'salidas', label: 'Salidas', icon: ActIcon },
  { path: 'plan', label: 'Plan', icon: CalendarRange },
  { path: 'mapa', label: 'Mapa', icon: Map },
  { path: 'bici', label: 'Bici', icon: Bike },
  { path: 'fisico', label: 'Físico', icon: HeartPulse },
  { path: 'gym', label: 'Gym', icon: Dumbbell },
  { path: 'datos', label: 'Datos', icon: Database },
]

export default function App() {
  const route = useRoute()
  const { ready, importFiles, toasts, auth } = useStore()
  const [drag, setDrag] = useState(false)
  const [more, setMore] = useState(false)
  const depth = useRef(0)

  useEffect(() => { window.scrollTo({ top: 0 }); setMore(false) }, [route[0], route[1]])

  const page = (() => {
    switch (route[0]) {
      case 'salidas': return route[1] ? <ActivityDetail id={route[1]} /> : <Activities />
      case 'plan': return <PlanPage />
      case 'mapa': return <MapPage />
      case 'bici': return <BikePage />
      case 'fisico': return <BodyPage />
      case 'gym': return <GymPage />
      case 'datos': return <DataPage />
      default: return <Overview />
    }
  })()

  if (auth === 'checking') return <div className="grid min-h-dvh place-items-center text-mute"><Loader2 className="animate-spin" /></div>
  if (auth === 'out') return <Login />

  return (
    <div
      className="min-h-dvh"
      onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { depth.current++; setDrag(true) } }}
      onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false) }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); depth.current = 0; setDrag(false); importFiles(e.dataTransfer.files) }}
    >
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-[1000] hidden w-[232px] flex-col border-r border-line bg-bg/80 px-4 py-6 backdrop-blur-xl lg:flex">
        <a href="#/" className="mb-8 flex items-center gap-2.5 px-2">
          <Logo />
          <div>
            <div className="font-display text-[17px] font-semibold leading-none">BikeTraker</div>
          </div>
        </a>
        <nav className="flex flex-col gap-0.5">
          {NAV.map((n) => {
            const active = route[0] === n.path
            return (
              <a key={n.path} href={`#/${n.path}`} className={cx('relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors', active ? 'text-ink' : 'text-mute hover:text-ink')}>
                {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-xl bg-white/[0.06]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                {active && <motion.span layoutId="nav-dot" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-volt" />}
                <n.icon size={17} className="relative" />
                <span className="relative">{n.label}</span>
              </a>
            )
          })}
        </nav>
        <div className="mt-auto grid gap-2 px-2">
          <StravaBadge />
          <CloudBadge />
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-[1000] flex items-center justify-between border-b border-line bg-bg/85 px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)] backdrop-blur-xl lg:hidden">
        <a href="#/" className="flex items-center gap-2"><Logo /><span className="font-display font-semibold">BikeTraker</span></a>
        <div className="flex items-center gap-3">
          <StravaBadge iconOnly />
          <CloudBadge iconOnly />
        </div>
      </header>


      <main className="px-4 pb-28 pt-6 md:px-8 lg:ml-[232px] lg:pb-12 lg:pt-10">
        <div className="mx-auto max-w-[1280px]">
          {ready ? (
            <motion.div key={route.slice(0, 2).join('/')} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}>
              <Suspense fallback={<div className="grid h-[60vh] place-items-center text-mute"><Loader2 className="animate-spin" /></div>}>{page}</Suspense>
            </motion.div>
          ) : (
            <div className="grid h-[60vh] place-items-center text-mute"><Loader2 className="animate-spin" /></div>
          )}
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-[1000] flex justify-around border-t border-line bg-bg/90 px-1 pb-[max(env(safe-area-inset-bottom),6px)] pt-1.5 backdrop-blur-xl lg:hidden">
        {NAV.filter((n) => MAIN.includes(n.path)).map((n) => {
          const active = route[0] === n.path
          return (
            <a key={n.path} href={`#/${n.path}`} className={cx('flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1 text-[10px]', active ? 'text-volt-ink' : 'text-mute')}>
              <n.icon size={20} />
              {n.label}
            </a>
          )
        })}
        <button onClick={() => setMore((m) => !m)} className={cx('flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1 text-[10px]', more || !MAIN.includes(route[0]) ? 'text-volt-ink' : 'text-mute')}>
          <MoreHorizontal size={20} />
          Más
        </button>
      </nav>

      {/* Mobile "Más" */}
      <AnimatePresence>
        {more && (
          <>
            <motion.div className="fixed inset-0 z-[999] bg-black/50 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMore(false)} />
            <motion.div className="fixed inset-x-3 bottom-[calc(max(env(safe-area-inset-bottom),6px)+64px)] z-[1001] grid grid-cols-2 gap-2 rounded-2xl border border-line-2 bg-panel-2 p-2 shadow-2xl lg:hidden"
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}>
              {NAV.filter((n) => !MAIN.includes(n.path)).map((n) => (
                <a key={n.path} href={`#/${n.path}`} className={cx('flex items-center gap-3 rounded-xl px-4 py-3.5 text-sm', route[0] === n.path ? 'bg-white/[0.07] text-ink' : 'text-mute active:bg-white/[0.05]')}>
                  <n.icon size={18} /> {n.label}
                </a>
              ))}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Drop overlay */}
      <AnimatePresence>
        {drag && (
          <motion.div className="pointer-events-none fixed inset-0 z-[3000] grid place-items-center bg-bg/80 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div initial={{ scale: 0.94 }} animate={{ scale: 1 }} className="flex flex-col items-center gap-4 rounded-3xl border-2 border-dashed border-volt/60 px-16 py-14 text-center">
              <Upload size={36} className="text-volt-ink" />
              <div className="font-display text-2xl font-semibold">Soltá tus salidas</div>
              <div className="text-sm text-mute">.gpx · .fit · .tcx · .gz · export .zip de Strava</div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <CloudConflict />

      {/* Toasts */}
      <div className="fixed bottom-24 right-4 z-[3001] flex flex-col gap-2 lg:bottom-6">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} layout initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }}
              className={cx('max-w-sm rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl', t.tone === 'err' ? 'border-hr/30 bg-[#2a1310]/90 text-[#ffb3a8]' : t.tone === 'info' ? 'border-line-2 bg-panel-2/90' : 'border-volt/30 bg-[#1a1916]/90 text-[#efe9dc]')}>
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  )
}

function Logo() {
  return (
    <div className="grid h-9 w-9 place-items-center rounded-xl bg-volt/10 ring-1 ring-volt/25">
      <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" stroke="#e6dfcf" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="9" cy="20" r="5" /><circle cx="23" cy="20" r="5" /><path d="M9 20l5-9h6l3 9M14 11l-2-3h-2M20 11l1-3h2" />
      </svg>
    </div>
  )
}
