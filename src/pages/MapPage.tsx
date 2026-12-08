import { useMemo, useState } from 'react'
import { Map as MapIcon, ArrowUpRight } from 'lucide-react'
import { useStore } from '../lib/store'
import { isoDate, km, shortDate, dur } from '../lib/format'
import { totals } from '../lib/metrics'
import { Card, Empty, PageHeader, Segmented, cx } from '../components/ui'
import { AllRoutesMap } from '../components/maps'
import { go } from '../App'

type Range = '30' | '90' | 'all'

export default function MapPage() {
  const { state } = useStore()
  const [range, setRange] = useState<Range>('all')
  const [sel, setSel] = useState<string | null>(null)
  const [heat, setHeat] = useState(() => localStorage.getItem('biketraker-map-heat') === '1')
  const toggleHeat = (v: boolean) => { setHeat(v); localStorage.setItem('biketraker-map-heat', v ? '1' : '0') }
  const list = useMemo(() => {
    const cutoff = range === 'all' ? 0 : Date.now() - +range * 864e5
    return state.activities.filter((a) => a.poly.length > 1 && Date.parse(a.start) >= cutoff)
  }, [state.activities, range])
  const routes = useMemo(() => {
    const n = list.length
    return list.map((a, i) => ({ id: a.id, poly: a.poly, name: `${a.name} · ${km(a.distanceKm)} km`, color: i === 0 ? '#e6dfcf' : `color-mix(in srgb, #e6dfcf ${Math.max(25, 100 - (i / Math.max(1, n)) * 75)}%, #5cc8ff)` }))
  }, [list])
  const t = totals(list)
  const selected = list.find((a) => a.id === sel)

  return (
    <div>
      <PageHeader title="Mapa" right={
        <div className="flex flex-wrap gap-2">
          <Segmented value={heat ? 'heat' : 'routes'} onChange={(v) => toggleHeat(v === 'heat')} options={[{ value: 'routes', label: 'Recorridos' }, { value: 'heat', label: 'Calor' }]} />
          <Segmented value={range} onChange={setRange} options={[{ value: '30', label: '30 días' }, { value: '90', label: '90 días' }, { value: 'all', label: 'Todo' }]} />
        </div>} />
      {!list.length ? (
        <Card><Empty icon={<MapIcon size={22} />} title="Sin recorridos todavía" text="Cuando importes salidas con GPS (GPX o FIT), aparecen todas acá superpuestas." /></Card>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[1fr_300px]">
          <Card className="relative h-[70vh] min-h-[420px] overflow-hidden">
            <AllRoutesMap routes={routes} selected={sel} onSelect={setSel} heat={heat} />
            <div className="pointer-events-none absolute bottom-6 left-3 z-[500] flex gap-5 rounded-xl bg-bg/80 px-4 py-3 backdrop-blur">
              <div><div className="text-[10px] uppercase tracking-wider text-dim">Recorridos</div><div className="font-display text-lg font-semibold tnum">{t.rides}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-dim">Km</div><div className="font-display text-lg font-semibold tnum">{km(t.km, 0)}</div></div>
              <div><div className="text-[10px] uppercase tracking-wider text-dim">Horas</div><div className="font-display text-lg font-semibold tnum">{km(t.sec / 3600, 1)}</div></div>
            </div>
            {selected && (
              <button onClick={() => go(`salidas/${selected.id}`)} className="absolute right-3 top-3 z-[500] flex items-center gap-3 rounded-xl border border-line-2 bg-panel/90 px-4 py-3 text-left backdrop-blur">
                <div><div className="text-sm font-medium">{selected.name}</div><div className="text-xs text-mute">{shortDate(isoDate(selected.start))} · {km(selected.distanceKm)} km · {dur(selected.movingSec, true)}</div></div>
                <ArrowUpRight size={16} className="text-volt-ink" />
              </button>
            )}
          </Card>
          <Card className="max-h-[70vh] overflow-y-auto p-2">
            {list.map((a) => (
              <button key={a.id} onClick={() => setSel(a.id === sel ? null : a.id)} className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition', sel === a.id ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]')}>
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: sel === a.id ? '#fff' : '#e6dfcf' }} />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm">{a.name}</span><span className="text-xs text-mute">{shortDate(isoDate(a.start))}</span></span>
                <span className="text-sm tnum">{km(a.distanceKm)}<span className="text-xs text-mute"> km</span></span>
              </button>
            ))}
          </Card>
        </div>
      )}
    </div>
  )
}
