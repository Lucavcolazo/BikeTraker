import { useState } from 'react'
import { Cloud, CloudOff, Loader2, LogOut, RefreshCw, AlertTriangle, Check } from 'lucide-react'
import { useStore } from '../lib/store'
import { relDays } from '../lib/format'
import { Button, Card, Field, Modal, SectionTitle, cx } from './ui'

function ago(iso?: string) {
  if (!iso) return ''
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'recién'
  if (s < 3600) return `hace ${Math.round(s / 60)} min`
  return relDays(iso.slice(0, 10))
}

/** Tarjeta de la sección Datos: iniciar sesión y estado de la sincronización. */
export function CloudCard() {
  const { cloud, cloudSignIn, cloudSignOut, syncNow } = useStore()
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  if (!cloud.enabled) return null
  const signedIn = cloud.phase !== 'off'

  return (
    <Card className="p-6">
      <SectionTitle right={<CloudBadge />}>Sincronización en la nube</SectionTitle>
      {!signedIn ? (
        <form className="grid gap-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(''); setLoading(true)
          try { await cloudSignIn(email.trim(), pass); setPass('') } catch (x) { setErr((x as Error).message) } finally { setLoading(false) }
        }}>
          <p className="text-sm leading-relaxed text-mute">
            Entrá con tu cuenta de Supabase y tus salidas, planes, bici y recorridos quedan guardados en la nube: los ves igual en la compu y en el celu, y si borrás el navegador no perdés nada.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mail"><input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Contraseña"><input className="field" type="password" autoComplete="current-password" required value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
          </div>
          {err && <p className="text-sm text-hr">{err}</p>}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-dim">Usá la misma cuenta que en luckdashboard.</span>
            <Button variant="primary" type="submit" disabled={loading}>{loading ? <Loader2 size={15} className="animate-spin" /> : <Cloud size={15} />} Entrar y sincronizar</Button>
          </div>
        </form>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-1 text-sm">
            <div className="text-mute">Conectado como <span className="text-ink">{cloud.email}</span></div>
            {cloud.phase === 'error'
              ? <div className="flex items-start gap-2 text-hr"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {cloud.error}</div>
              : <div className="text-mute">Cada cambio se sube solo en unos segundos, y al volver a la pestaña se bajan los cambios de tus otros dispositivos.{cloud.lastSync && <> Última sincronización: <span className="text-ink">{ago(cloud.lastSync)}</span>.</>}</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => syncNow()} disabled={cloud.phase === 'syncing'}><RefreshCw size={15} className={cx(cloud.phase === 'syncing' && 'animate-spin')} /> Sincronizar ahora</Button>
            <Button onClick={() => cloudSignOut()}><LogOut size={15} /> Cerrar sesión</Button>
          </div>
        </div>
      )}
    </Card>
  )
}

export function CloudBadge({ compact }: { compact?: boolean }) {
  const { cloud } = useStore()
  if (!cloud.enabled) return null
  const map = {
    off: { icon: <CloudOff size={13} />, text: 'Sin sincronizar', cls: 'text-dim' },
    syncing: { icon: <Loader2 size={13} className="animate-spin" />, text: 'Sincronizando…', cls: 'text-mute' },
    ok: { icon: <Check size={13} />, text: 'En la nube', cls: 'text-volt-ink' },
    error: { icon: <AlertTriangle size={13} />, text: 'Error al sincronizar', cls: 'text-hr' },
  }[cloud.phase]
  return (
    <a href="#/datos" className={cx('inline-flex items-center gap-1.5 text-xs transition hover:opacity-80', map.cls, compact && 'justify-center')} title={cloud.error}>
      {map.icon}{map.text}
    </a>
  )
}

/** Primera vez en un navegador con datos acá y en la nube: elegir cuál queda. */
export function CloudConflict() {
  const { cloud, resolveConflict } = useStore()
  const c = cloud.conflict
  return (
    <Modal open={!!c} onClose={() => {}} title="¿Con qué datos te quedás?">
      {c && (
        <div className="grid gap-4">
          <p className="text-sm text-mute">Este navegador y la nube tienen datos distintos. Elegí cuál usar; el otro se reemplaza.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button onClick={() => resolveConflict('cloud')} className="rounded-2xl border border-volt/30 bg-volt/[0.04] p-4 text-left transition hover:bg-volt/[0.08]">
              <div className="flex items-center gap-2 font-medium"><Cloud size={16} /> Lo de la nube</div>
              <div className="mt-1 text-sm text-mute">{c.remoteRides} salidas · guardado {ago(c.remoteAt)}</div>
            </button>
            <button onClick={() => resolveConflict('local')} className="rounded-2xl border border-line p-4 text-left transition hover:bg-white/[0.04]">
              <div className="font-medium">Lo de este navegador</div>
              <div className="mt-1 text-sm text-mute">{c.localRides} salidas · lo subo y reemplaza la nube</div>
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
