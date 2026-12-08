import { useEffect, useMemo } from 'react'
import { MapContainer, TileLayer, Polyline, CircleMarker, useMap, Tooltip, ZoomControl } from 'react-leaflet'
import L from 'leaflet'
import { motion } from 'motion/react'
import type { TrackPoint } from '../lib/types'

export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
export const TILE_ATTR = '&copy; OpenStreetMap'

function FitBounds({ bounds }: { bounds: L.LatLngBoundsExpression | null }) {
  const map = useMap()
  useEffect(() => {
    if (bounds) map.fitBounds(bounds, { padding: [28, 28], animate: false })
  }, [map, bounds])
  return null
}

/** Colour ramp: low -> high */
function ramp(t: number) {
  const stops = [
    [92, 200, 255],
    [63, 200, 168],
    [255, 216, 74],
    [255, 93, 74],
  ]
  t = Math.min(1, Math.max(0, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(t))
  const f = t - i
  const c = stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

export type ColorBy = 'speed' | 'hr' | 'ele' | 'plain'

export function RouteMap({ points, colorBy = 'speed', hoverIdx, className }: { points: TrackPoint[]; colorBy?: ColorBy; hoverIdx?: number | null; className?: string }) {
  const gps = useMemo(() => points.filter((p) => p.lat !== undefined && p.lon !== undefined), [points])
  const bounds = useMemo(() => (gps.length ? L.latLngBounds(gps.map((p) => [p.lat!, p.lon!] as [number, number])) : null), [gps])

  const segments = useMemo(() => {
    if (colorBy === 'plain' || gps.length < 2) return null
    const val = (p: TrackPoint) => (colorBy === 'speed' ? (p.spd ?? 0) * 3.6 : colorBy === 'hr' ? p.hr : p.ele)
    const vals = gps.map(val).filter((v): v is number => v !== undefined && v > 0).sort((a, b) => a - b)
    if (!vals.length) return null
    const lo = vals[Math.floor(vals.length * 0.05)]
    const hi = vals[Math.floor(vals.length * 0.95)]
    const chunk = Math.max(1, Math.floor(gps.length / 350))
    const segs: { pos: [number, number][]; color: string }[] = []
    for (let i = 0; i < gps.length - 1; i += chunk) {
      const slice = gps.slice(i, i + chunk + 1)
      const vs = slice.map(val).filter((v): v is number => v !== undefined)
      const avg = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : lo
      segs.push({ pos: slice.map((p) => [p.lat!, p.lon!]), color: ramp((avg - lo) / (hi - lo || 1)) })
    }
    return segs
  }, [gps, colorBy])

  const hover = hoverIdx != null ? points[hoverIdx] : null
  if (!gps.length) return null
  const start = gps[0]
  const end = gps[gps.length - 1]
  return (
    <MapContainer className={className} preferCanvas zoomControl={false} scrollWheelZoom attributionControl style={{ height: '100%', width: '100%' }} bounds={bounds!}>
      <TileLayer url={TILE_URL} attribution={TILE_ATTR} className="rv-tiles" />
      <ZoomControl position="bottomright" />
      <FitBounds bounds={bounds} />
      <Polyline positions={gps.map((p) => [p.lat!, p.lon!])} pathOptions={{ color: '#000', weight: 8, opacity: 0.55 }} />
      {segments ? (
        segments.map((s, i) => <Polyline key={i} positions={s.pos} pathOptions={{ color: s.color, weight: 4, opacity: 1, lineCap: 'round' }} />)
      ) : (
        <Polyline positions={gps.map((p) => [p.lat!, p.lon!])} pathOptions={{ color: '#e6dfcf', weight: 4 }} />
      )}
      <CircleMarker center={[start.lat!, start.lon!]} radius={6} pathOptions={{ color: '#000', weight: 3, fillColor: '#e6dfcf', fillOpacity: 1 }} />
      <CircleMarker center={[end.lat!, end.lon!]} radius={6} pathOptions={{ color: '#000', weight: 3, fillColor: '#ff5d4a', fillOpacity: 1 }} />
      {hover?.lat !== undefined && (
        <CircleMarker center={[hover.lat!, hover.lon!]} radius={7} pathOptions={{ color: '#fff', weight: 3, fillColor: '#000', fillOpacity: 1 }} />
      )}
    </MapContainer>
  )
}

export function legendGradient() {
  return `linear-gradient(90deg, ${[0, 0.33, 0.66, 1].map(ramp).join(',')})`
}

/** Lightweight SVG preview of a route (no tiles) */
export function RouteSketch({ poly, className, stroke = '#e6dfcf', animateDraw = true }: { poly: [number, number][]; className?: string; stroke?: string; animateDraw?: boolean }) {
  const d = useMemo(() => {
    if (poly.length < 2) return ''
    const lats = poly.map((p) => p[0])
    const lons = poly.map((p) => p[1])
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLon = Math.min(...lons), maxLon = Math.max(...lons)
    const k = Math.cos(((minLat + maxLat) / 2) * (Math.PI / 180))
    const w = (maxLon - minLon) * k || 1e-6
    const h = maxLat - minLat || 1e-6
    const s = 88 / Math.max(w, h)
    const ox = (100 - w * s) / 2, oy = (100 - h * s) / 2
    return poly.map((p, i) => `${i ? 'L' : 'M'}${(ox + (p[1] - minLon) * k * s).toFixed(1)},${(oy + (maxLat - p[0]) * s).toFixed(1)}`).join('')
  }, [poly])
  if (!d) return <div className={className} />
  return (
    <svg viewBox="0 0 100 100" className={className} preserveAspectRatio="xMidYMid meet">
      <motion.path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        initial={(animateDraw ? { pathLength: 0, opacity: 0.4 } : false) as any}
        animate={{ pathLength: 1, opacity: 1 } as any}
        transition={{ duration: 1.4, ease: [0.65, 0, 0.35, 1] }}
      />
    </svg>
  )
}

export function AllRoutesMap({ routes, selected, onSelect, className, heat }: { routes: { id: string; poly: [number, number][]; name: string; color: string }[]; selected?: string | null; onSelect?: (id: string) => void; className?: string; heat?: boolean }) {
  const bounds = useMemo(() => {
    const all = routes.flatMap((r) => r.poly)
    return all.length ? L.latLngBounds(all) : null
  }, [routes])
  const center: [number, number] = [-34.6, -58.45]
  return (
    <MapContainer className={className} preferCanvas zoomControl={false} style={{ height: '100%', width: '100%' }} center={center} zoom={11} {...(bounds ? { bounds } : {})}>
      <TileLayer url={TILE_URL} attribution={TILE_ATTR} className="rv-tiles" />
      <ZoomControl position="bottomright" />
      <FitBounds bounds={bounds} />
      {heat && routes.map((r) => <Polyline key={`g-${r.id}`} positions={r.poly} interactive={false} pathOptions={{ color: '#ff9a3d', weight: 9, opacity: 0.05, lineCap: 'round' }} />)}
      {heat && routes.map((r) => <Polyline key={`c-${r.id}`} positions={r.poly} interactive={false} pathOptions={{ color: '#ffd84a', weight: 2.5, opacity: 0.2, lineCap: 'round' }} />)}
      {[...routes].sort((a, b) => (a.id === selected ? 1 : 0) - (b.id === selected ? 1 : 0)).map((r) => (
        <Polyline
          key={r.id}
          positions={r.poly}
          eventHandlers={{ click: () => onSelect?.(r.id) }}
          pathOptions={{
            color: selected === r.id ? '#5cc8ff' : r.color,
            weight: selected === r.id ? 5 : heat ? 8 : 3,
            opacity: selected === r.id ? 0.9 : heat ? 0 : selected ? 0.25 : 0.75,
          }}
        >
          <Tooltip sticky className="rv-tip">{r.name}</Tooltip>
        </Polyline>
      ))}
    </MapContainer>
  )
}
