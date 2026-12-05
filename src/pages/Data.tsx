import { useEffect, useRef, useState } from 'react'
import { Download, HardDrive, RotateCcw, ShieldCheck, Upload, AlertTriangle, FileUp, Trash2 } from 'lucide-react'
import { useStore } from '../lib/store'
import { daysBetween, isoDate, longDate, today } from '../lib/format'
import { Button, Card, Modal, PageHeader, SectionTitle } from '../components/ui'
import { CloudCard } from '../components/Cloud'

export default function DataPage() {
  const { state, exportBackup, restoreBackup, resetAll, clearActivities, importFiles } = useStore()
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [confirmActs, setConfirmActs] = useState(false)
  const restoreRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 }))
    navigator.storage?.persisted?.().then(setPersisted)
  }, [state])

  const since = state.lastBackupAt ? daysBetween(isoDate(state.lastBackupAt), today()) : null
  const mb = (b: number) => (b / 1024 / 1024).toFixed(1)

  return (
    <div className="grid gap-5">
      <PageHeader eyebrow="En este navegador y, si querés, en la nube" title="Tus datos" />

      <CloudCard />

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-6">
          <SectionTitle right={<HardDrive size={16} className="text-mute" />}>Dónde se guarda</SectionTitle>
          <p className="text-sm leading-relaxed text-mute">
            Todo se guarda primero en este navegador (IndexedDB), así la app anda rápida y sin conexión.
            Si activás la sincronización, además queda una copia en tu Supabase; si no, conviene bajar un backup cada tanto.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <Box l="Salidas" v={String(state.activities.length)} />
            <Box l="Ocupado" v={usage ? `${mb(usage.used)} MB` : '—'} />
            <Box l="Protegido" v={persisted == null ? '—' : persisted ? 'Sí' : 'No'} />
          </div>
        </Card>

        <Card className="p-6">
          <SectionTitle right={<ShieldCheck size={16} className={since == null || since > 7 ? 'text-amber' : 'text-volt-ink'} />}>Backup</SectionTitle>
          <p className="text-sm text-mute">
            {state.lastBackupAt ? <>Último backup: <span className="text-ink">{longDate(isoDate(state.lastBackupAt))}</span>{since! > 7 && <span className="text-amber"> · hace {since} días</span>}.</> : <span className="text-amber">Nunca hiciste un backup.</span>}
            {' '}Es un .json con todo: salidas con recorrido, planes, bici, fotos y registros. Guardalo en iCloud Drive o donde quieras y lo restaurás acá cuando lo necesites.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="primary" onClick={exportBackup}><Download size={16} /> Descargar backup</Button>
            <Button onClick={() => restoreRef.current?.click()}><Upload size={16} /> Restaurar</Button>
            <input ref={restoreRef} type="file" accept=".json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) restoreBackup(f); e.target.value = '' }} />
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <SectionTitle>Importar salidas</SectionTitle>
        <button onClick={() => filesRef.current?.click()} className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line-2 py-10 text-center transition hover:border-volt/50">
          <FileUp size={26} className="text-volt-ink" />
          <div className="font-medium">Elegí archivos o soltalos en cualquier parte de la app</div>
          <div className="text-xs text-mute">.gpx · .fit · .tcx · .gz · .zip de la exportación completa de Strava</div>
        </button>
        <input ref={filesRef} type="file" multiple accept=".gpx,.fit,.tcx,.gz,.zip" className="hidden" onChange={(e) => { if (e.target.files) importFiles(e.target.files); e.target.value = '' }} />
        <p className="mt-3 text-xs text-dim">Sólo se cargan las salidas en bici: running, caminatas y demás quedan afuera. Si volvés a subir el ZIP de Strava, las que ya estaban se actualizan sin duplicarse.</p>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="text-sm">
          <div>Borrar solo las salidas</div>
          <div className="text-xs text-mute">Para volver a importarlas desde Strava. Planes, bici, componentes y registros quedan como están.</div>
        </div>
        <Button variant="danger" disabled={!state.activities.length} onClick={() => setConfirmActs(true)}><Trash2 size={15} /> Borrar {state.activities.length} salidas</Button>
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3 border-hr/20 p-5">
        <div className="flex items-center gap-3 text-sm"><AlertTriangle size={16} className="text-hr" /> Borrar todo y empezar de cero</div>
        <Button variant="danger" onClick={() => setConfirm(true)}><RotateCcw size={15} /> Borrar datos</Button>
      </Card>

      <Modal open={confirmActs} onClose={() => setConfirmActs(false)} title="¿Borrar todas las salidas?">
        <p className="mb-5 text-sm text-mute">Se eliminan de este navegador las {state.activities.length} salidas con sus recorridos. Los planes, la bici, sus componentes y tus registros físicos no se tocan. Después podés volver a soltar el ZIP de Strava.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmActs(false)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { await clearActivities(); setConfirmActs(false) }}>Borrar salidas</Button>
        </div>
      </Modal>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="¿Borrar todos los datos?">
        <p className="mb-5 text-sm text-mute">Se eliminan de este navegador las {state.activities.length} salidas, recorridos, fotos, registros y cambios en los planes. No se puede deshacer; si querés, bajá un backup antes.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirm(false)}>Cancelar</Button>
          <Button variant="danger" onClick={async () => { await resetAll(); setConfirm(false) }}>Borrar todo</Button>
        </div>
      </Modal>
    </div>
  )
}

function Box({ l, v }: { l: string; v: string }) {
  return (
    <div className="rounded-xl bg-white/[0.03] px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-wider text-dim">{l}</div>
      <div className="font-display text-lg font-semibold tnum">{v}</div>
    </div>
  )
}
