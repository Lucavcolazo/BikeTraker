import { motion, useReducedMotion } from 'motion/react'

/** Ilustración animada del clima (códigos WMO de Open-Meteo). */
type Kind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'storm'

export function kindOf(code: number): Kind {
  if (code >= 95) return 'storm'
  if (code >= 80 || (code >= 61 && code <= 67)) return 'rain'
  if (code >= 51 && code <= 57) return 'drizzle'
  if (code === 45 || code === 48) return 'fog'
  if (code === 3) return 'cloudy'
  if (code === 1 || code === 2) return 'partly'
  return 'clear'
}

const CLOUD = 'M19 46h27a10 10 0 0 0 1.6-19.9A14 14 0 0 0 21 28.6 8.8 8.8 0 0 0 19 46z'
const SUN = '#ffcc66'
const MOON = '#e6dfcf'

export default function WeatherArt({ code, day, size = 76 }: { code: number; day: boolean; size?: number }) {
  const still = useReducedMotion()
  const k = kindOf(code)
  const loop = (duration: number, delay = 0) => (still ? { duration: 0 } : { duration, delay, repeat: Infinity, ease: 'linear' as const })

  const sun = (cx: number, cy: number, r: number) => (
    <g>
      <motion.g style={{ originX: `${cx}px`, originY: `${cy}px` }} animate={still ? undefined : { rotate: 360 }} transition={loop(40)}>
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4
          return <line key={i} x1={cx + Math.cos(a) * (r + 4)} y1={cy + Math.sin(a) * (r + 4)} x2={cx + Math.cos(a) * (r + 8)} y2={cy + Math.sin(a) * (r + 8)} stroke={SUN} strokeWidth={2.4} strokeLinecap="round" />
        })}
      </motion.g>
      <circle cx={cx} cy={cy} r={r + 6} fill={SUN} opacity={0.12} />
      <circle cx={cx} cy={cy} r={r} fill={SUN} />
    </g>
  )
  const moon = (cx: number, cy: number, r: number) => (
    <g>
      <path d={`M${cx + r * 0.35} ${cy - r} a${r} ${r} 0 1 0 ${r * 0.65} ${r * 1.55} a${r * 0.8} ${r * 0.8} 0 0 1 -${r * 0.65} -${r * 1.55}z`} fill={MOON} />
      {[[cx + r * 1.4, cy - r * 0.6, 0], [cx + r * 0.9, cy + r * 0.9, 1.2], [cx - r * 1.3, cy - r * 1.1, 2.1]].map(([x, y, d], i) => (
        <motion.circle key={i} cx={x} cy={y} r={1.1} fill={MOON} animate={still ? undefined : { opacity: [0.2, 1, 0.2] }} transition={{ ...loop(3, d), ease: 'easeInOut' }} />
      ))}
    </g>
  )
  const cloud = (fill: string, dx = 0, dy = 0, scale = 1, drift = 1.5) => (
    <motion.path d={CLOUD} fill={fill} transform={`translate(${dx} ${dy}) scale(${scale})`}
      animate={still ? undefined : { x: [0, drift, 0] }} transition={{ ...loop(6), ease: 'easeInOut' }} />
  )
  const drops = (n: number, len: number, color: string, speed: number) => (
    <g>
      {Array.from({ length: n }, (_, i) => {
        const x = 24 + i * (20 / Math.max(1, n - 1))
        return (
          <motion.line key={i} x1={x} x2={x - 2} y1={49} y2={49 + len} stroke={color} strokeWidth={2} strokeLinecap="round"
            animate={still ? undefined : { y: [0, 9], opacity: [0, 1, 0] }} transition={loop(speed, i * (speed / n))} />
        )
      })}
    </g>
  )

  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0 overflow-visible">
      {k === 'clear' && (day ? sun(32, 32, 11) : moon(30, 32, 12))}
      {k === 'partly' && (
        <>
          {day ? sun(24, 24, 8) : moon(24, 23, 8)}
          {cloud('#d9d2c3', 4, 4, 0.9)}
        </>
      )}
      {k === 'cloudy' && (
        <>
          {cloud('#5e5b54', -8, -8, 0.85, -1.5)}
          {cloud('#cfc8b8', 2, 2, 0.95)}
        </>
      )}
      {k === 'fog' && (
        <>
          {cloud('#8a867c', 0, -6, 0.9)}
          {[44, 50, 56].map((y, i) => (
            <motion.line key={y} x1={14 + i * 3} x2={50 - i * 2} y1={y} y2={y} stroke="#8d8f98" strokeWidth={2.4} strokeLinecap="round"
              animate={still ? undefined : { x: [0, i % 2 ? -3 : 3, 0] }} transition={{ ...loop(4 + i), ease: 'easeInOut' }} />
          ))}
        </>
      )}
      {k === 'drizzle' && (
        <>
          {drops(3, 3, '#7fd0ff', 1.4)}
          {cloud('#bdb6a7', 0, -4)}
        </>
      )}
      {k === 'rain' && (
        <>
          {drops(4, 6, '#5cc8ff', 0.9)}
          {cloud('#9b968a', 0, -4)}
        </>
      )}
      {k === 'storm' && (
        <>
          {drops(3, 6, '#5cc8ff', 0.8)}
          {cloud('#55524c', 0, -4)}
          <motion.path d="M33 40l-6 10h5l-3 9 9-12h-5l3-7z" fill={SUN}
            animate={still ? undefined : { opacity: [0, 1, 0, 1, 0, 0] }} transition={{ ...loop(2.6), times: [0, 0.05, 0.1, 0.15, 0.3, 1] }} />
        </>
      )}
    </svg>
  )
}
