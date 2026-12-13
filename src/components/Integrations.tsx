import { useEffect, useState } from 'react'
import { AlertTriangle, Bell, BellOff, Check, Copy, Loader2, RefreshCw, Share, Sparkles, Unplug } from 'lucide-react'
import { SUPABASE_URL, cloudEnabled } from '../lib/cloud'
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

/** enlace secreto para usar BikeTraker como conector en Claude (MCP) */
export function ClaudeCard() {
  const { toast } = useStore()
  const [st, setSt] = useState<{ connected: boolean; lastUsedAt: string | null } | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => { if (cloudEnabled) fn('mcp-token-status').then(setSt).catch(() => setSt({ connected: false, lastUsedAt: null })) }, [])
  if (!cloudEnabled) return null

  const create = async () => {
    if (st?.connected && !confirm('El enlace anterior deja de funcionar. ¿Crear uno nuevo?')) return
    setBusy(true)
    try {
      const { token } = await fn<{ token: string }>('mcp-token-create')
      setLink(`${SUPABASE_URL}/functions/v1/biketraker/mcp/${token}`)
      setSt({ connected: true, lastUsedAt: null })
    } catch (e) { toast((e as Error).message, 'err') }
    setBusy(false)
  }
  const revoke = async () => {
    setBusy(true)
    try { await fn('mcp-token-revoke'); setSt({ connected: false, lastUsedAt: null }); setLink(null); toast('Enlace revocado') } catch (e) { toast((e as Error).message, 'err') }
    setBusy(false)
  }
  const copy = async () => {
    if (!link) return
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800) } catch { toast('No se pudo copiar', 'err') }
  }

  return (
    <Card className="grid gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="grid gap-1">
          <SectionTitle className="!mb-2"><span className="flex items-center gap-2"><Sparkles size={15} className="text-[#d97757]" /> Claude</span></SectionTitle>
          <div className="text-sm text-mute">
            {st?.connected
              ? (st.lastUsedAt ? `Conectado · usado ${ago(st.lastUsedAt)}` : 'Enlace creado · todavía sin usar')
              : 'Preguntale a Claude si podés salir, cómo te iría o qué comer, con tus datos'}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {st?.connected && <Button onClick={revoke} disabled={busy}><Unplug size={15} /> Revocar</Button>}
          <Button variant={st?.connected ? 'ghost' : 'primary'} onClick={create} disabled={busy || st === null}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} {st?.connected ? 'Nuevo enlace' : 'Crear enlace'}
          </Button>
        </div>
      </div>

      {link && (
        <div className="grid gap-3 rounded-xl bg-white/[0.04] p-4">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-black/40 px-3 py-2 text-xs text-ink">{link}</code>
            <Button onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copiado' : 'Copiar'}</Button>
          </div>
          <ol className="grid list-decimal gap-1 pl-5 text-sm text-mute">
            <li>En Claude: <span className="text-ink">Configuración → Conectores → Agregar conector personalizado</span>.</li>
            <li>Nombre <span className="text-ink">BikeTraker</span>, pegá este enlace como URL y guardá.</li>
            <li>En un chat, activá BikeTraker y preguntá: <span className="text-ink">«¿puedo salir hoy?»</span></li>
          </ol>
          <div className="text-xs text-dim">Es como una contraseña: no lo compartas. Se muestra una sola vez; si lo perdés, creá uno nuevo.</div>
        </div>
      )}
    </Card>
  )
}
