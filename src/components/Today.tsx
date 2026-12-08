import { useMemo } from 'react'
import { motion } from 'motion/react'
import { CalendarCheck, CloudSun, Zap } from 'lucide-react'
import { useStore } from '../lib/store'
import { plannedByDate, type PlannedDay } from '../lib/plan'
import { calibrateRecovery, FEEL_LABEL, recovery, ridesOnly } from '../lib/metrics'
import { addDays, isoDate, km, today } from '../lib/format'
import { forecastNow, rideScore, useForecast } from './Weather'
import { Card, Ring, cx } from './ui'

type Rec = ReturnType<typeof recovery>
type Win = ReturnType<typeof forecastNow>['win']

/** la recomendación del día: junta recuperación, clima y plan.
 *  Si hoy ya no queda ventana con luz, habla de mañana (con la recuperación que vas a tener a esa hora). */
export function advise(rec: Rec, win: Win, plan: PlannedDay | undefined, rodeKm: number, tomorrowPlan?: PlannedDay, recThen?: Rec) {
  const when = win ? `de ${+win.start.slice(11, 13)} a ${+win.end.slice(11, 13) + 1} h` : ''
  if (rodeKm > 0 && !win?.tomorrow) return { title: 'Ya saliste hoy', sub: `${km(rodeKm)} km en la bolsa · ahora a recuperar`, tone: '#3fc8a8', day: 'Hoy' }
  const tomorrow = !!win?.tomorrow
  const r = tomorrow && recThen ? recThen : rec
  const p = tomorrow ? tomorrowPlan : plan
  const day = tomorrow ? 'Mañana' : 'Hoy'
  const pre = tomorrow ? 'Mañana: ' : ''
  if (p && !p.km) return { title: `${pre}descanso, según el plan`, sub: r.pct < 90 ? 'Te viene bien para recuperar' : 'Si te pica, algo muy suave', tone: '#5cc8ff', day }
  if (r.pct < 35) return { title: `${pre}toca descanso`, sub: 'Tus piernas todavía cargan las últimas salidas', tone: '#ff5d4a', day }
  if (!win || win.avg < 40) return { title: `${pre}el clima no acompaña`, sub: 'Rodillo o descanso', tone: '#ffb547', day }
  if (r.pct < 60) return { title: `${pre}salida suave · 30–45 min`, sub: `Zona 1–2, sin apretar · mejor ${when}`, tone: '#ffb547', day }
  if (r.pct < 80) return p
    ? { title: `${pre}${p.ride} · ${Math.round(p.km * 0.8)} km`, sub: `El plan dice ${p.km} km: acortalo un poco · mejor ${when}`, tone: '#e6dfcf', day }
    : { title: `${pre}salida tranquila · 45–75 min`, sub: `Ritmo cómodo · mejor ${when}`, tone: '#e6dfcf', day }
  return p
    ? { title: `${pre}${p.ride} · ${p.km} km`, sub: `Estás para cumplirlo · mejor ${when}`, tone: '#3fc8a8', day }
    : { title: `${pre}día para darle`, sub: `Fondo largo o intervalos · mejor ${when}`, tone: '#3fc8a8', day }
}

export default function TodayCard() {
  const { state, update } = useStore()
  const acts = useMemo(() => ridesOnly(state.activities), [state.activities])
  const { hours } = useForecast(acts)
  const t = today()
  const rec = useMemo(() => recovery(state.activities, state.profile, Date.now(), state.recK ?? 1), [state.activities, state.profile, state.recK])
  const plan = useMemo(() => plannedByDate(state.plans).get(t), [state.plans, t])
  const rodeKm = acts.filter((a) => isoDate(a.start) === t).reduce((s, a) => s + a.distanceKm, 0)
  const fc = hours ? forecastNow(hours) : null
  const win = fc?.win ?? null
  const tomorrowPlan = useMemo(() => plannedByDate(state.plans).get(addDays(t, 1)), [state.plans, t])
  const recThen = win?.tomorrow ? recovery(state.activities, state.profile, new Date(win.start).getTime(), state.recK ?? 1) : undefined
  const adv = advise(rec, win, plan, rodeKm, tomorrowPlan, recThen)
  const shownRec = recThen ?? rec
  const feel = state.dailyFeel?.[t]
  const wxScore = fc?.win ? fc.win.avg : fc ? rideScore(fc.now).score : null

  const setFeel = (f: number) => update((s) => {
    const dailyFeel = { ...(s.dailyFeel ?? {}), [t]: f }
    return { ...s, dailyFeel, recK: calibrateRecovery(s.activities, s.profile, dailyFeel) }
  })

  return (
    <Card className="overflow-hidden p-0">
      <div className="relative p-5 md:p-6">
        <div className="pointer-events-none absolute inset-0 opacity-60" style={{ background: `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${adv.tone} 14%, transparent), transparent 60%)` }} />
        <div className="relative grid gap-5 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-mute">{adv.day === 'Hoy' ? '¿Salgo hoy?' : '¿Salgo mañana?'}</div>
            <motion.h2 key={adv.title} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
              className="mt-1 font-display text-[28px] font-semibold leading-tight md:text-[34px]" style={{ color: adv.tone }}>{adv.title.charAt(0).toUpperCase() + adv.title.slice(1)}</motion.h2>
            <p className="mt-1 text-sm text-mute">{adv.sub}</p>
          </div>
          <div className="flex gap-2">
            <Pill icon={<Zap size={12} />} label={recThen ? 'Recup. mañana' : 'Recuperación'} value={`${shownRec.pct}%`} color={shownRec.color} pct={shownRec.pct / 100} />
            <Pill icon={<CloudSun size={12} />} label={win?.tomorrow ? 'Clima mañana' : 'Clima'} value={wxScore === null ? '…' : String(wxScore)} color={scoreColor(wxScore)} pct={(wxScore ?? 0) / 100} />
            <Pill icon={<CalendarCheck size={12} />} label={win?.tomorrow ? 'Plan mañana' : 'Plan'} value={(win?.tomorrow ? tomorrowPlan : plan) ? ((win?.tomorrow ? tomorrowPlan : plan)!.km ? `${(win?.tomorrow ? tomorrowPlan : plan)!.km} km` : 'Libre') : '—'} color="#8d8f98" />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-5 py-3 md:px-6">
        <span className="text-xs text-mute">¿Cómo amaneciste?</span>
        <div className="flex flex-wrap gap-1">
          {[1, 2, 3, 4, 5].map((f) => (
            <button key={f} onClick={() => setFeel(f)}
              className={cx('rounded-lg px-2.5 py-1 text-xs transition', feel === f ? 'bg-volt text-black' : 'bg-white/[0.04] text-mute hover:text-ink')}>
              {FEEL_LABEL[f]}
            </button>
          ))}
        </div>
        {state.recK && state.recK !== 1 && <span className="ml-auto text-[11px] text-dim">Ajustado a vos ×{state.recK}</span>}
      </div>
    </Card>
  )
}

function Pill({ icon, label, value, color, pct }: { icon: React.ReactNode; label: string; value: string; color: string; pct?: number }) {
  return (
    <div className="flex min-w-[92px] flex-1 flex-col items-center gap-1.5 rounded-xl border border-line bg-black/20 px-3 py-3 md:flex-none">
      {pct !== undefined ? (
        <Ring pct={pct} size={44} stroke={4} color={color}><span className="font-display text-[13px] font-semibold tnum">{value}</span></Ring>
      ) : (
        <div className="grid h-[44px] place-items-center font-display text-[15px] font-semibold tnum">{value}</div>
      )}
      <div className="flex items-center gap-1 text-[10px] uppercase tracking-[0.08em] text-mute">{icon}{label}</div>
    </div>
  )
}

const scoreColor = (v: number | null) => v === null ? '#5c5e68' : v >= 80 ? '#e6dfcf' : v >= 60 ? '#3fc8a8' : v >= 40 ? '#ffb547' : '#ff5d4a'
