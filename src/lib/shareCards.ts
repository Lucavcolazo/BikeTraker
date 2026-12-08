import type { Activity } from './types'
import { dur, isoDate, km, longDate, timeOf } from './format'

/** Plantillas de imagen para compartir una salida (historias 1080×1920 + sticker transparente). */
export type Tpl = 'mapa' | 'poster' | 'foto' | 'minimal' | 'sticker'
export const TEMPLATES: { id: Tpl; label: string; hint: string }[] = [
  { id: 'mapa', label: 'Mapa', hint: 'Mapa oscuro de fondo' },
  { id: 'poster', label: 'Póster', hint: 'Mapa claro en tarjeta' },
  { id: 'foto', label: 'Foto', hint: 'Tu foto de Strava' },
  { id: 'minimal', label: 'Minimal', hint: 'Solo el trazado' },
  { id: 'sticker', label: 'Sticker', hint: 'Transparente, para pegar sobre una foto' },
]

const W = 1080, H = 1920
type Box = { x: number; y: number; w: number; h: number }
type Ctx = CanvasRenderingContext2D

// ------------------------------------------------------------------ utilidades
const imgCache = new Map<string, Promise<HTMLImageElement>>()
function loadImg(url: string, ms = 9000): Promise<HTMLImageElement> {
  let p = imgCache.get(url)
  if (!p) {
    p = new Promise<HTMLImageElement>((res, rej) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      const t = setTimeout(() => rej(new Error('timeout')), ms)
      img.onload = () => { clearTimeout(t); res(img) }
      img.onerror = () => { clearTimeout(t); rej(new Error('no cargó')) }
      img.src = url
    })
    p.catch(() => imgCache.delete(url))
    imgCache.set(url, p)
  }
  return p
}

const fontOf = () => getComputedStyle(document.body).getPropertyValue('--font-display').trim() || 'system-ui, sans-serif'

function text(g: Ctx, s: string, x: number, y: number, size: number, color: string, weight = 600, align: CanvasTextAlign = 'left', spacing = 0) {
  g.font = `${weight} ${size}px ${fontOf()}`
  g.fillStyle = color
  g.textAlign = align
  if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = `${spacing}px`
  g.fillText(s, x, y)
  const w = g.measureText(s).width
  if ('letterSpacing' in g) (g as Ctx & { letterSpacing: string }).letterSpacing = '0px'
  g.textAlign = 'left'
  return w
}
/** valor grande + unidad chica al lado */
function value(g: Ctx, v: string, unit: string, x: number, y: number, size: number, color: string, unitColor: string, align: CanvasTextAlign = 'left') {
  g.font = `600 ${size}px ${fontOf()}`
  const vw = g.measureText(v).width
  g.font = `400 ${Math.round(size * 0.36)}px ${fontOf()}`
  const uw = unit ? g.measureText(unit).width + size * 0.1 : 0
  const x0 = align === 'center' ? x - (vw + uw) / 2 : align === 'right' ? x - vw - uw : x
  text(g, v, x0, y, size, color)
  if (unit) text(g, unit, x0 + vw + size * 0.1, y, Math.round(size * 0.36), unitColor, 400)
}

function fitName(g: Ctx, s: string, max: number, size: number) {
  g.font = `600 ${size}px ${fontOf()}`
  if (g.measureText(s).width <= max) return s
  while (s.length > 3 && g.measureText(s + '…').width > max) s = s.slice(0, -1)
  return s.trimEnd() + '…'
}

const stats = (a: Activity) => ({
  dist: km(a.distanceKm),
  time: dur(a.movingSec, true),
  speed: km(a.avgSpeed),
  date: `${longDate(isoDate(a.start))} · ${timeOf(a.start)}`,
})

function roundRect(g: Ctx, b: Box, r: number, fresh = true) {
  if (fresh) g.beginPath()
  g.moveTo(b.x + r, b.y)
  g.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r)
  g.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r)
  g.arcTo(b.x, b.y + b.h, b.x, b.y, r)
  g.arcTo(b.x, b.y, b.x + b.w, b.y, r)
  g.closePath()
}

// ------------------------------------------------------------------ mapa (web mercator)
const merc = (lat: number, lon: number): [number, number] => {
  const s = Math.sin((lat * Math.PI) / 180)
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]
}

function projector(poly: [number, number][], fit: Box) {
  const w = poly.map((p) => merc(p[0], p[1]))
  const xs = w.map((p) => p[0]), ys = w.map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  // no acercar más que zoom ~17 aunque la salida sea cortita
  const S = Math.min(fit.w / (x1 - x0 || 1e-9), fit.h / (y1 - y0 || 1e-9), 512 * 2 ** 17)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, fx = fit.x + fit.w / 2, fy = fit.y + fit.h / 2
  const toPx = (p: [number, number]): [number, number] => [fx + (p[0] - cx) * S, fy + (p[1] - cy) * S]
  const fromPx = (px: number, py: number): [number, number] => [cx + (px - fx) / S, cy + (py - fy) / S]
  return { S, pts: w.map(toPx), toPx, fromPx }
}
type Proj = ReturnType<typeof projector>

/** tono del mapa sobre los píxeles ya dibujados (igual que el mapa oscuro de la app, o uno claro cálido) */
function tone(g: Ctx, b: Box, mode: 'dark' | 'light') {
  const x = Math.max(0, Math.round(b.x)), y = Math.max(0, Math.round(b.y))
  const w = Math.min(g.canvas.width - x, Math.round(b.w)), h = Math.min(g.canvas.height - y, Math.round(b.h))
  const im = g.getImageData(x, y, w, h), d = im.data
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gr = d[i + 1], bl = d[i + 2]
    const L = 0.299 * r + 0.587 * gr + 0.114 * bl
    if (mode === 'dark') {
      // invertir luminancia conservando el color, apagado y oscuro
      const Li = (255 - L) * 0.74
      d[i] = Li + (r - L) * 0.3; d[i + 1] = Li + (gr - L) * 0.3; d[i + 2] = Li + (bl - L) * 0.3 + 3
    } else {
      const Ll = 40 + L * 0.84
      d[i] = (Ll + (r - L) * 0.3) * 0.86 + 230 * 0.14
      d[i + 1] = (Ll + (gr - L) * 0.3) * 0.86 + 223 * 0.14
      d[i + 2] = (Ll + (bl - L) * 0.3) * 0.86 + 207 * 0.14
    }
  }
  g.putImageData(im, x, y)
}

/** dibuja mosaicos de OpenStreetMap que cubren `clip`, con el tono pedido; devuelve si cargaron */
async function drawTiles(g: Ctx, pr: Proj, clip: Box, mode: 'dark' | 'light') {
  const z = Math.max(2, Math.min(18, Math.round(Math.log2(pr.S / 256))))
  const n = 2 ** z, T = pr.S / n
  const [wx0, wy0] = pr.fromPx(clip.x, clip.y)
  const [wx1, wy1] = pr.fromPx(clip.x + clip.w, clip.y + clip.h)
  const jobs: Promise<{ img: HTMLImageElement; tx: number; ty: number }>[] = []
  for (let ty = Math.floor(wy0 * n); ty <= Math.floor(wy1 * n); ty++) {
    if (ty < 0 || ty >= n) continue
    for (let tx = Math.floor(wx0 * n); tx <= Math.floor(wx1 * n); tx++) {
      const x = ((tx % n) + n) % n
      const url = `https://tile.openstreetmap.org/${z}/${x}/${ty}.png`
      jobs.push(loadImg(url).then((img) => ({ img, tx, ty })))
    }
  }
  const res = await Promise.allSettled(jobs)
  let ok = 0
  g.imageSmoothingQuality = 'high'
  for (const r of res) {
    if (r.status !== 'fulfilled') continue
    const [px, py] = pr.toPx([r.value.tx / n, r.value.ty / n])
    g.drawImage(r.value.img, Math.floor(px), Math.floor(py), Math.ceil(T) + 1, Math.ceil(T) + 1)
    ok++
  }
  const good = jobs.length > 0 && ok / jobs.length > 0.6
  if (good) tone(g, clip, mode)
  return good
}

function routePath(g: Ctx, pts: [number, number][]) {
  g.beginPath()
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
}
function drawRoute(g: Ctx, pts: [number, number][], o: { color: string; width: number; casing?: string; glow?: string; dots?: boolean }) {
  if (pts.length < 2) return
  g.lineJoin = 'round'; g.lineCap = 'round'
  if (o.glow) { g.save(); g.shadowColor = o.glow; g.shadowBlur = 34; g.strokeStyle = o.glow; g.globalAlpha = 0.35; g.lineWidth = o.width * 2.6; routePath(g, pts); g.stroke(); g.restore() }
  if (o.casing) { g.strokeStyle = o.casing; g.lineWidth = o.width + 8; routePath(g, pts); g.stroke() }
  g.strokeStyle = o.color; g.lineWidth = o.width; routePath(g, pts); g.stroke()
  if (o.dots) {
    const dot = ([x, y]: [number, number], c: string) => { g.beginPath(); g.fillStyle = '#fff'; g.arc(x, y, o.width * 1.7, 0, 7); g.fill(); g.beginPath(); g.fillStyle = c; g.arc(x, y, o.width * 1.15, 0, 7); g.fill() }
    dot(pts[0], '#3fc8a8'); dot(pts[pts.length - 1], '#ff5d4a')
  }
}

/** trazado sin mapa, encajado en una caja (plano, sin mercator) */
function flatPts(poly: [number, number][], box: Box): [number, number][] {
  const lat0 = poly.reduce((s, p) => s + p[0], 0) / poly.length
  const kx = Math.cos((lat0 * Math.PI) / 180)
  const xs = poly.map((p) => p[1] * kx), ys = poly.map((p) => -p[0])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const sc = Math.min(box.w / (x1 - x0 || 1e-9), box.h / (y1 - y0 || 1e-9))
  const ox = box.x + (box.w - (x1 - x0) * sc) / 2, oy = box.y + (box.h - (y1 - y0) * sc) / 2
  return xs.map((x, i) => [ox + (x - x0) * sc, oy + (ys[i] - y0) * sc])
}

function vgrad(g: Ctx, y0: number, y1: number, from: string, to: string) {
  const gr = g.createLinearGradient(0, y0, 0, y1)
  gr.addColorStop(0, from); gr.addColorStop(1, to)
  g.fillStyle = gr; g.fillRect(0, Math.min(y0, y1), W, Math.abs(y1 - y0))
}

const ATTR = '© OpenStreetMap'

// ------------------------------------------------------------------ plantillas
async function tplMapa(g: Ctx, a: Activity) {
  const s = stats(a)
  g.fillStyle = '#0e0e10'; g.fillRect(0, 0, W, H)
  let tiles = false
  if (a.poly.length > 1) {
    const pr = projector(a.poly, { x: 130, y: 470, w: 820, h: 820 })
    tiles = await drawTiles(g, pr, { x: 0, y: 0, w: W, h: H }, 'dark')
    if (!tiles) { g.fillStyle = '#0e0e10'; g.fillRect(0, 0, W, H) }
    vgrad(g, 0, 560, 'rgba(8,8,9,0.92)', 'rgba(8,8,9,0)')
    vgrad(g, 1240, 1920, 'rgba(8,8,9,0)', 'rgba(8,8,9,0.96)')
    drawRoute(g, pr.pts, { color: '#e6dfcf', width: 9, casing: 'rgba(0,0,0,0.55)', glow: '#e6dfcf', dots: true })
  }
  text(g, s.date.toUpperCase(), 90, 150, 32, 'rgba(255,255,255,0.6)', 500, 'left', 3)
  text(g, fitName(g, a.name, 900, 78), 90, 250, 78, '#f4f1ea')
  text(g, 'DISTANCIA', 90, 1440, 30, 'rgba(255,255,255,0.5)', 500, 'left', 3)
  value(g, s.dist, 'km', 86, 1590, 168, '#e6dfcf', 'rgba(255,255,255,0.6)')
  text(g, 'TIEMPO', 90, 1690, 30, 'rgba(255,255,255,0.5)', 500, 'left', 3)
  value(g, s.time, '', 90, 1780, 84, '#f4f1ea', '')
  text(g, 'VEL. MEDIA', 560, 1690, 30, 'rgba(255,255,255,0.5)', 500, 'left', 3)
  value(g, s.speed, 'km/h', 560, 1780, 84, '#f4f1ea', 'rgba(255,255,255,0.6)')
  text(g, 'BikeTraker', 90, 1866, 30, 'rgba(255,255,255,0.4)', 600)
  if (tiles) text(g, ATTR, W - 60, 1866, 22, 'rgba(255,255,255,0.35)', 400, 'right')
}

async function tplPoster(g: Ctx, a: Activity) {
  const s = stats(a)
  const INK = '#151412', MUTE = 'rgba(21,20,18,0.55)'
  const card: Box = { x: 60, y: 300, w: 960, h: 1080 }
  g.fillStyle = '#f3efe6'; g.fillRect(card.x, card.y, card.w, card.h)
  let tiles = false
  let pts: [number, number][] = []
  if (a.poly.length > 1) {
    const pr = projector(a.poly, { x: card.x + 110, y: card.y + 110, w: card.w - 220, h: card.h - 220 })
    g.save(); g.beginPath(); g.rect(card.x, card.y, card.w, card.h); g.clip()
    tiles = await drawTiles(g, pr, card, 'light')
    g.restore()
    pts = pr.pts
  }
  // fondo con un hueco redondeado: tapa todo lo que quedó fuera de la tarjeta
  g.beginPath(); g.rect(0, 0, W, H); roundRect(g, card, 48, false)
  g.fillStyle = '#e6dfcf'; g.fill('evenodd')
  g.save(); roundRect(g, card, 48); g.clip()
  drawRoute(g, pts, { color: '#ff5d4a', width: 10, casing: '#ffffff', dots: true })
  if (tiles) text(g, ATTR, card.x + card.w - 28, card.y + card.h - 26, 20, 'rgba(0,0,0,0.45)', 400, 'right')
  g.restore()
  text(g, s.date.toUpperCase(), 80, 140, 30, MUTE, 500, 'left', 3)
  text(g, fitName(g, a.name, 920, 76), 80, 236, 76, INK)
  const cols: [string, string, string][] = [['DISTANCIA', s.dist, 'km'], ['TIEMPO', s.time, ''], ['VEL. MEDIA', s.speed, 'km/h']]
  cols.forEach(([l, v, u], i) => {
    const x = 80 + i * 330
    text(g, l, x, 1480, 28, MUTE, 500, 'left', 3)
    value(g, v, u, x, 1580, i === 0 ? 96 : 80, INK, MUTE)
  })
  g.fillStyle = 'rgba(21,20,18,0.15)'; g.fillRect(80, 1650, W - 160, 2)
  const extra = [a.elevGain ? `${a.elevGain} m de desnivel` : '', a.avgHr ? `${a.avgHr} ppm` : '', a.maxSpeed ? `máx ${km(a.maxSpeed)} km/h` : ''].filter(Boolean).join('  ·  ')
  text(g, extra, 80, 1730, 34, MUTE, 400)
  text(g, 'BikeTraker', 80, 1850, 32, INK, 600)
}

async function tplFoto(g: Ctx, a: Activity) {
  const s = stats(a)
  const img = await loadImg(a.photos![0], 12000)
  const sc = Math.max(W / img.width, H / img.height)
  g.drawImage(img, (W - img.width * sc) / 2, (H - img.height * sc) / 2, img.width * sc, img.height * sc)
  vgrad(g, 0, 420, 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0)')
  vgrad(g, 1080, 1920, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.85)')
  if (a.poly.length > 1) {
    g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 16
    drawRoute(g, flatPts(a.poly, { x: 680, y: 100, w: 320, h: 320 }), { color: '#ffffff', width: 7 })
    g.restore()
  }
  text(g, s.date.toUpperCase(), 80, 1340, 30, 'rgba(255,255,255,0.75)', 500, 'left', 3)
  text(g, fitName(g, a.name, 920, 72), 80, 1430, 72, '#ffffff')
  const cols: [string, string, string][] = [['DISTANCIA', s.dist, 'km'], ['TIEMPO', s.time, ''], ['VEL. MEDIA', s.speed, 'km/h']]
  cols.forEach(([l, v, u], i) => {
    const x = 80 + i * 330
    text(g, l, x, 1560, 28, 'rgba(255,255,255,0.65)', 500, 'left', 3)
    value(g, v, u, x, 1660, i === 0 ? 92 : 78, '#ffffff', 'rgba(255,255,255,0.75)')
  })
  text(g, 'BikeTraker', 80, 1840, 30, 'rgba(255,255,255,0.6)', 600)
}

async function tplMinimal(g: Ctx, a: Activity) {
  const s = stats(a)
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
  const glow = g.createRadialGradient(W / 2, 760, 50, W / 2, 760, 900)
  glow.addColorStop(0, 'rgba(230,223,207,0.10)'); glow.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = glow; g.fillRect(0, 0, W, H)
  if (a.poly.length > 1) drawRoute(g, flatPts(a.poly, { x: 120, y: 330, w: W - 240, h: 860 }), { color: '#e6dfcf', width: 7, glow: '#e6dfcf', dots: true })
  text(g, s.date.toUpperCase(), 90, 150, 32, '#8d8f98', 500, 'left', 3)
  text(g, fitName(g, a.name, 900, 76), 90, 250, 76, '#f2f3f5')
  value(g, s.dist, 'km', 86, 1420, 150, '#e6dfcf', '#8d8f98')
  text(g, 'TIEMPO', 90, 1530, 30, '#5c5e68', 500, 'left', 3)
  value(g, s.time, '', 90, 1630, 96, '#f2f3f5', '')
  text(g, 'VEL. MEDIA', 550, 1530, 30, '#5c5e68', 500, 'left', 3)
  value(g, s.speed, 'km/h', 550, 1630, 96, '#f2f3f5', '#8d8f98')
  const extra = [a.elevGain ? `${a.elevGain} m ↑` : '', a.avgHr ? `${a.avgHr} ppm` : ''].filter(Boolean).join('   ·   ')
  text(g, extra, 90, 1730, 36, '#8d8f98', 400)
  text(g, 'BikeTraker', 90, 1840, 34, '#5c5e68', 600)
}

/** sticker estilo Strava: fondo transparente, todo en blanco con sombra suave */
async function tplSticker(g: Ctx, a: Activity, h: number) {
  const s = stats(a)
  const cx = W / 2
  g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 14; g.shadowOffsetY = 2
  const rows: [string, string, string][] = [['Distancia', s.dist, 'km'], ['Tiempo', s.time, ''], ['Vel. media', s.speed, 'km/h']]
  rows.forEach(([l, v, u], i) => {
    const y = 120 + i * 230
    text(g, l, cx, y, 38, '#ffffff', 500, 'center')
    value(g, v, u, cx, y + 118, 118, '#ffffff', '#ffffff', 'center')
  })
  if (a.poly.length > 1) drawRoute(g, flatPts(a.poly, { x: 240, y: 800, w: 600, h: h - 1000 }), { color: '#ffffff', width: 10 })
  text(g, 'BIKETRAKER', cx, h - 70, 32, '#ffffff', 600, 'center', 8)
}

export const STICKER_H = 1500

export async function renderTemplate(a: Activity, tpl: Tpl): Promise<HTMLCanvasElement> {
  await document.fonts.ready
  const c = document.createElement('canvas')
  c.width = W; c.height = tpl === 'sticker' ? STICKER_H : H
  const g = c.getContext('2d')!
  if (tpl === 'mapa') await tplMapa(g, a)
  else if (tpl === 'poster') await tplPoster(g, a)
  else if (tpl === 'foto') await tplFoto(g, a)
  else if (tpl === 'sticker') await tplSticker(g, a, c.height)
  else await tplMinimal(g, a)
  return c
}

export const canvasBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('No se pudo generar la imagen'))), 'image/png'))
