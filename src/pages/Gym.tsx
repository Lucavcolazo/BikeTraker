import { useMemo } from 'react'
import { motion } from 'motion/react'
import { Dumbbell, TrendingUp } from 'lucide-react'
import { useStore } from '../lib/store'
import { gymDayNames, gymNotes, gymRoutine, GYM_START } from '../lib/plan'
import { addDays, daysBetween, today } from '../lib/format'
import { Card, PageHeader, cx } from '../components/ui'

export default function GymPage() {
  const { state, update } = useStore()
  const t = today()
  const curWeek = Math.min(8, Math.max(1, Math.floor(daysBetween(GYM_START, t) / 7) + 1))
  const started = t >= GYM_START
  const doneCount = useMemo(() => Object.entries(state.gymDone).filter(([d, v]) => v && d >= GYM_START).length, [state.gymDone])

  const setKg = (ex: string, w: number, v: string) =>
    update((s) => ({ ...s, gymKg: { ...s.gymKg, [ex]: { ...(s.gymKg[ex] ?? {}), [w]: v } } }))

  return (
    <div>
      <PageHeader eyebrow="Lunes A · miércoles B · viernes C" title="Gym"
        right={<div className="rounded-xl border border-line px-4 py-2 text-sm"><span className="font-display text-lg font-semibold tnum">{doneCount}</span><span className="text-mute"> / 24 sesiones</span></div>} />
      <p className="mb-5 max-w-2xl text-sm text-mute">{gymNotes} Anotá los kg de cada semana; la flecha muestra cuánto subiste desde la primera.{!started && ' Arranca el lunes 4 de enero.'}</p>

      <div className="mb-5 flex gap-1.5 overflow-x-auto">
        {Array.from({ length: 8 }, (_, i) => i + 1).map((w) => {
          const start = addDays(GYM_START, (w - 1) * 7)
          const days = [0, 2, 4].map((o) => addDays(start, o))
          const n = days.filter((d) => state.gymDone[d]).length
          return (
            <div key={w} className={cx('min-w-[88px] flex-1 rounded-xl border px-3 py-2', started && w === curWeek ? 'border-volt/40 bg-volt/[0.05]' : 'border-line')}>
              <div className="text-[11px] text-mute">Semana {w}{w === 4 || w === 8 ? ' · desc.' : ''}</div>
              <div className="mt-1.5 flex gap-1">
                {days.map((d, i) => (
                  <button key={d} title={['A', 'B', 'C'][i]} onClick={() => update((s) => ({ ...s, gymDone: { ...s.gymDone, [d]: !s.gymDone[d] } }))}
                    className={cx('h-5 flex-1 rounded text-[10px] font-semibold transition', state.gymDone[d] ? 'bg-violet text-black' : 'bg-white/[0.05] text-dim hover:bg-white/[0.1]')}>{['A', 'B', 'C'][i]}</button>
                ))}
              </div>
              <div className="mt-1 text-[10px] text-dim tnum">{n}/3</div>
            </div>
          )
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {(['A', 'B', 'C'] as const).map((day, di) => (
          <Card key={day} delay={di * 0.06} className="overflow-hidden">
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-violet/15 font-display font-semibold text-violet">{day}</span>
              <div><div className="font-display font-semibold">{gymDayNames[day]}</div><div className="text-xs text-mute">{['Lunes', 'Miércoles', 'Viernes'][di]}</div></div>
              <Dumbbell size={16} className="ml-auto text-dim" />
            </div>
            <div className="divide-y divide-line">
              {gymRoutine.filter((e) => e.day === day).map((e) => {
                const log = state.gymKg[e.id] ?? {}
                const vals = Object.entries(log).filter(([, v]) => v && !isNaN(+v)).sort((a, b) => +a[0] - +b[0])
                const delta = vals.length > 1 ? +vals.at(-1)![1] - +vals[0][1] : 0
                return (
                  <div key={e.id} className="px-5 py-3">
                    <div className="mb-2 flex items-baseline justify-between gap-2">
                      <span className="text-sm">{e.name}</span>
                      <span className="flex items-center gap-2 text-xs text-mute">
                        {delta > 0 && <motion.span initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-0.5 text-volt-ink"><TrendingUp size={12} />+{delta} kg</motion.span>}
                        {e.scheme}
                      </span>
                    </div>
                    <div className="grid grid-cols-8 gap-1">
                      {Array.from({ length: 8 }, (_, i) => i + 1).map((w) => (
                        <input key={w} inputMode="decimal" placeholder={`S${w}`} value={log[w] ?? ''} onChange={(ev) => setKg(e.id, w, ev.target.value)}
                          className={cx('h-8 w-full rounded-md border bg-panel-2 text-center text-xs outline-none transition tnum placeholder:text-dim focus:border-violet/60', started && w === curWeek ? 'border-violet/30' : 'border-line')} />
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
