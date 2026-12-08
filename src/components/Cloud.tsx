import { useState } from 'react'
import { motion } from 'motion/react'
import { Cloud, CloudOff, Loader2, LogOut, RefreshCw, AlertTriangle, Check, Bike } from 'lucide-react'
import { useStore } from '../lib/store'
import { plural, relDays } from '../lib/format'
import { Button, Card, Field, Modal, SectionTitle, cx } from './ui'

function ago(iso?: string) {
  if (!iso) return ''
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'recién'
  if (s < 3600) return `hace ${Math.round(s / 60)} min`
  return relDays(iso.slice(0, 10))
}

/** Pantalla de inicio de sesión: sin sesión no se ve nada de la app. */
export function Login() {
  const { cloudSignIn } = useStore()
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(false)
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <motion.form initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: 'easeOut' }}
        className="w-full max-w-[360px]"
        onSubmit={async (e) => {
          e.preventDefault(); setErr(''); setLoading(true)
          try { await cloudSignIn(email.trim(), pass) } catch (x) { setErr((x as Error).message); setLoading(false) }
        }}>
        <div className="mb-8 flex flex-col items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl border border-line-2 bg-panel-2"><Bike size={22} className="text-volt-ink" /></span>
          <h1 className="font-display text-2xl font-semibold">BikeTraker</h1>
        </div>
        <div className="grid gap-3">
          <Field label="Mail"><input className="field" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Contraseña"><input className="field" type="password" autoComplete="current-password" required value={pass} onChange={(e) => setPass(e.target.value)} /></Field>
          {err && <p className="text-sm text-hr">{err}</p>}
          <Button variant="primary" type="submit" disabled={loading} className="mt-2 w-full justify-center py-3">
            {loading ? <Loader2 size={16} className="animate-spin" /> : 'Entrar'}
          </Button>
        </div>
      </motion.form>
    </div>
  )
}

/** Datos → cuenta y estado de la sincronización. */
export function CloudCard() {
  const { cloud, cloudSignOut, syncNow } = useStore()
  if (!cloud.enabled) return null
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
      <div className="grid gap-1">
        <SectionTitle>Cuenta</SectionTitle>
        <div className="-mt-2 text-sm text-mute">{cloud.email}</div>
        {cloud.phase === 'error'
          ? <div className="flex items-start gap-2 text-sm text-hr"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {cloud.error}</div>
          : cloud.lastSync && <div className="text-xs text-dim">Sincronizado {ago(cloud.lastSync)}</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => syncNow()} disabled={cloud.phase === 'syncing'}><RefreshCw size={15} className={cx(cloud.phase === 'syncing' && 'animate-spin')} /> Sincronizar</Button>
        <Button onClick={() => cloudSignOut()}><LogOut size={15} /> Salir</Button>
      </div>
    </Card>
  )
}

export function CloudBadge({ iconOnly }: { iconOnly?: boolean }) {
  const { cloud } = useStore()
  if (!cloud.enabled) return null
  const map = {
    off: { icon: <CloudOff size={14} />, text: 'Sin sincronizar', cls: 'text-dim' },
    syncing: { icon: <Loader2 size={14} className="animate-spin" />, text: 'Sincronizando…', cls: 'text-mute' },
    ok: { icon: iconOnly ? <Cloud size={14} /> : <Check size={13} />, text: 'En la nube', cls: 'text-volt-ink' },
    error: { icon: <AlertTriangle size={14} />, text: 'Error al sincronizar', cls: 'text-hr' },
  }[cloud.phase]
  return (
    <a href="#/datos" aria-label={map.text} title={cloud.error ?? map.text} className={cx('inline-flex items-center gap-1.5 text-xs transition hover:opacity-80', map.cls)}>
      {map.icon}{!iconOnly && map.text}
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
        <div className="grid gap-2 sm:grid-cols-2">
          <button onClick={() => resolveConflict('cloud')} className="rounded-2xl border border-volt/30 bg-volt/[0.04] p-4 text-left transition hover:bg-volt/[0.08]">
            <div className="flex items-center gap-2 font-medium"><Cloud size={16} /> Nube</div>
            <div className="mt-1 text-sm text-mute">{plural(c.remoteRides, 'salida')} · {ago(c.remoteAt)}</div>
          </button>
          <button onClick={() => resolveConflict('local')} className="rounded-2xl border border-line p-4 text-left transition hover:bg-white/[0.04]">
            <div className="font-medium">Este navegador</div>
            <div className="mt-1 text-sm text-mute">{plural(c.localRides, 'salida')}</div>
          </button>
        </div>
      )}
    </Modal>
  )
}
