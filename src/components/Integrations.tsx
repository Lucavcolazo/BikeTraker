import { useEffect, useState } from 'react'
import { AlertTriangle, Bell, BellOff, Loader2, RefreshCw, Share, Unplug } from 'lucide-react'
import { useStore } from '../lib/store'
import { fn, currentSubscription, isIOS, isStandalone, pushSupported, subscribePush, unsubscribePush, VAPID_PUBLIC_KEY } from '../lib/strava'
import { homeOf } from './Weather'
import { Button, Card, SectionTitle, cx } from './ui'

function ago(iso?: string) {
  if (!iso) return ''
  const m = (Date.now() - Date.parse(iso)) / 60000
  if (m < 1) return 'recién'
  if (m < 60) return `hace ${Math.round(m)} min`
  if (m < 1440) return `hace ${Math.round(m / 60)} h`
  return `hace ${Math.round(m / 1440)} d`
}

function StravaMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="#fc5200" aria-hidden>
      <path d="M15.39 17.94 13.3 13.8h-3.07L15.39 24l5.15-10.2h-3.07M10.32 0 3.4 13.8h4.08l2.84-5.5 2.83 5.5h4.05" />
    </svg>
  )
}

export function StravaCard() {
  const { strava, stravaConnect, stravaDisconnect, stravaSync } = useStore()
  if (!strava.configured) return null
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
      <div className="grid gap-1">
        <SectionTitle className="!mb-2"><span className="flex items-center gap-2"><StravaMark /> Strava</span></SectionTitle>
        {strava.connected ? (
          <>
            <div className="text-sm">{strava.athlete || 'Conectado'}</div>
            {strava.phase === 'error'
              ? <div className="flex items-start gap-2 text-sm text-hr"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {strava.error}</div>
              : <div className="text-xs text-dim">{strava.phase === 'syncing' ? 'Buscando salidas…' : strava.lastSync ? `Revisado ${ago(strava.lastSync)}` : 'Se revisa al abrir la app'}</div>}
          </>
        ) : (
          <div className="text-sm text-mute">{strava.phase === 'error' ? <span className="text-hr">{strava.error}</span> : 'Las salidas nuevas entran solas'}</div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {strava.connected ? (
          <>
            <Button onClick={() => stravaSync(true)} disabled={strava.phase === 'syncing'}><RefreshCw size={15} className={cx(strava.phase === 'syncing' && 'animate-spin')} /> Traer ahora</Button>
            <Button onClick={() => stravaDisconnect()}><Unplug size={15} /> Desconectar</Button>
          </>
        ) : (
          <button onClick={stravaConnect} className="inline-flex items-center gap-2 rounded-xl bg-[#fc5200] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.97]">
            Conectar con Strava
          </button>
        )}
      </div>
    </Card>
  )
}

const HOURS = [5, 6, 7, 8, 9, 10, 11, 12]

export function NotifyCard() {
  const { state, toast } = useStore()
  const [on, setOn] = useState<boolean | null>(null)
  const [hour, setHour] = useState(() => +(localStorage.getItem('biketraker-push-hour') ?? 7))
  const [busy, setBusy] = useState(false)

  useEffect(() => { currentSubscription().then((s) => setOn(!!s)).catch(() => setOn(false)) }, [])
  if (!VAPID_PUBLIC_KEY) return null

  const needsInstall = isIOS() && !isStandalone()
  const supported = pushSupported()

  const enable = async (h = hour) => {
    setBusy(true)
    try {
      const [lat, lon] = homeOf(state.activities)
      await subscribePush({ hour: h, lat, lon })
      localStorage.setItem('biketraker-push-hour', String(h))
      setOn(true)
    } catch (e) { toast((e as Error).message, 'err') }
    setBusy(false)
  }
  const disable = async () => {
    setBusy(true)
    try { await unsubscribePush(); setOn(false) } catch (e) { toast((e as Error).message, 'err') }
    setBusy(false)
  }
  const test = async () => {
    setBusy(true)
    try { const r = await fn<{ sent: number }>('push-test'); toast(r.sent ? 'Aviso enviado' : 'No se pudo enviar', r.sent ? 'ok' : 'err') } catch (e) { toast((e as Error).message, 'err') }
    setBusy(false)
  }

  return (
    <Card className="grid gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid gap-1">
          <SectionTitle className="!mb-2"><span className="flex items-center gap-2"><Bell size={15} /> Aviso a la mañana</span></SectionTitle>
          <div className="text-sm text-mute">{on ? `Todos los días a las ${hour} h, con la mejor ventana para salir · los lunes, el resumen de la semana` : 'Cómo viene el día para salir y resumen de los lunes'}</div>
        </div>
        {supported && !needsInstall && (
          <div className="flex flex-wrap gap-2">
            {on && <Button onClick={test} disabled={busy}>Probar</Button>}
            {on
              ? <Button onClick={disable} disabled={busy}><BellOff size={15} /> Apagar</Button>
              : <Button variant="primary" onClick={() => enable()} disabled={busy || on === null}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Bell size={15} />} Activar</Button>}
          </div>
        )}
      </div>

      {needsInstall ? (
        <div className="flex items-start gap-3 rounded-xl bg-white/[0.04] p-3 text-sm text-mute">
          <Share size={16} className="mt-0.5 shrink-0 text-ink" />
          <span>En iPhone primero instalá la app: <span className="text-ink">Compartir → Agregar a inicio</span>, y activalo desde ahí.</span>
        </div>
      ) : !supported ? (
        <div className="text-sm text-dim">Este navegador no soporta notificaciones.</div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {HOURS.map((h) => (
            <button key={h} disabled={busy}
              onClick={() => { setHour(h); localStorage.setItem('biketraker-push-hour', String(h)); if (on) enable(h) }}
              className={cx('rounded-lg px-2.5 py-1 text-xs tnum transition', h === hour ? 'bg-volt text-black' : 'bg-white/[0.05] text-mute hover:text-ink')}>
              {h} h
            </button>
          ))}
        </div>
      )}
    </Card>
  )
}

/** estado chiquito de Strava para la barra lateral / header */
export function StravaBadge({ iconOnly }: { iconOnly?: boolean }) {
  const { strava } = useStore()
  if (!strava.configured || !strava.connected) return null
  const text = strava.phase === 'syncing' ? 'Buscando salidas…' : strava.phase === 'error' ? 'Error con Strava' : strava.lastSync ? `Strava · ${ago(strava.lastSync)}` : 'Strava conectado'
  return (
    <a href="#/datos" title={strava.error ?? text} aria-label={text} className={cx('inline-flex items-center gap-1.5 text-xs transition hover:opacity-80', strava.phase === 'error' ? 'text-hr' : 'text-mute')}>
      {strava.phase === 'syncing' ? <Loader2 size={14} className="animate-spin" /> : <StravaMark />}
      {!iconOnly && text}
    </a>
  )
}
