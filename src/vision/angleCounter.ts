// Перенос AngleCounter.java (PokerTools, Android, V4) один в один: стопки и количество фишек по одному
// снимку под углом к столу. Любая правка алгоритма делается сначала в Android-версии и проверяется
// стендом tests/v4, затем переносится сюда; npm run bench сверяет результат с Java.
//
// 1. Сукно — самый частый насыщенный оттенок; тень на сукне того же оттенка, темнее — тоже сукно.
// 2. Нижний край «не сукна» по столбцам: у каждой стопки это нижняя половина эллипса основания.
// 3. Угол на стопку: угол телефона плюс смещение строки от центра кадра через фокус.
// 4. Верхняя грань — верхняя половина эллипса; высота боковины спереди / толщина фишки = количество,
//    с перспективой по высоте стопки, уточнением по яркому краю грани и «гребёнкой» стыков.

import { int, resize, segLength, segments, toLab, withoutLines, type Segment } from './imageTools'

export const WORK_WIDTH = 1600
/** Толщина фишки к диаметру: замер набора — 10 фишек 33,8 мм, диаметр 40 мм. */
const K = 0.0845

export interface Stack {
  baseB: number
  topC: number
  topB: number
  left: number
  right: number
  base: number
  center: number
  diameter: number
  pitch: number
  topOffset: number
  chips: number
  count: number
  /** Цвет боковины (L*, a*, b*) с поправкой на свет по белым вставкам. */
  balanced: number[] | null
  pigment: number[] | null
  /** Цвет верхней грани, так же. */
  face: number[] | null
}

function newStack(): Stack {
  return { baseB: 0, topC: 0, topB: 0, left: 0, right: 0, base: 0, center: 0, diameter: 0, pitch: 0, topOffset: 0, chips: 0, count: 0, balanced: null, pigment: null, face: null }
}

const MIN_INLAYS = 0.3
const NARROW_PART = 0.75
const MERGE_WIDTH = 1.3
const SEG_X_MAX = 0.1, SEG_X_Q = 0.02
const ROW_SPREAD = 0.6
const EDGE_INLAYS = 1
const FIT_WIDTH = 0.85
const FACE_R0 = 0.75
const WIDEN = 0.9
const MIN_PART = 0.5
const RUN_GAP = 4
const JUMP = 60, SPLIT_DEPTH = 60
const SHARED_MIN = 3
const SHARED_FLOOR = 0.6
const SENSOR_BIAS = -4
const HUE = 18, CHROMA = 0.35, LIGHT = 0.5
const SECOND_HUE = 35, SECOND_SHARE = 0.08
const LOCAL_BG = 12
const BRIGHT_RANGE = 6
const BRIGHT_PENALTY = 0.5
const COMB_SLACK = 0.3
const COMB_MIN = 5
const FRONT_SLACK = 9
const ANGLE_SLACK = 8, ANGLE_SLACK_TOP = 5

// Как Math.toRadians / Math.toDegrees в Java (те же константы — те же результаты до бита).
const rad = (d: number) => d * 0.017453292519943295
const deg = (r: number) => r * 57.29577951308232
const sortNum = (a: Float64Array | number[]) => (a instanceof Float64Array ? a.sort() : a.sort((x, y) => x - y))

function medianWidth(parts: number[][]): number {
  const ws = parts.map(p => p[1] - p[0]).sort((a, b) => a - b)
  return ws.length === 0 ? 0 : ws[int(ws.length / 2)]
}

/** Поиск стопок в рабочем снимке: {x0, x1, низ спереди, вставки}. */
function find(rgb: Int32Array, cloth: Uint8Array, w: number, h: number): number[][] {
  const yb = bottomContour(cloth, w, h)
  const marks: Segment[] = withoutLines(segments(rgb, w, h))
  let parts: number[][] = []
  for (const p of stacksKeepEdges(yb, w, h)) {
    let low = 0
    for (let x = p[0]; x <= p[1]; x++) if (!Number.isNaN(yb[x])) low = Math.max(low, yb[x])
    parts.push([p[0], p[1], low, 0])
  }
  // Края вставок над низом участка: у стопки их много, у пятен, теней и фона — нет.
  for (const p of parts) {
    const D = p[1] - p[0]
    let n = 0
    for (const s of marks) {
      if (s.x < p[0] || s.x > p[1]) continue
      if (s.bottom > p[2] + 3 || s.top < p[2] - 1.2 * D) continue
      n += segLength(s)
    }
    p[3] = n / Math.max(1, D)
  }
  parts = parts.filter(p => !(p[3] < MIN_INLAYS))
  // Участки, упёртые в край кадра, — фон; у стопки у края вставок много.
  parts = parts.filter(p => !((p[0] <= 2 || p[1] >= w - 3) && p[3] < EDGE_INLAYS))
  // Участок, упёртый в нижний край кадра, обрезан снизу (кружка, тарелка на переднем плане).
  parts = parts.filter(p => !(p[2] >= h - 4))
  if (parts.length === 0) return parts
  // Куски одной стопки: соседние, вместе не шире типичной стопки.
  let typical = medianWidth(parts)
  let merged = true
  while (merged) {
    merged = false
    for (let i = 0; i + 1 < parts.length; i++) {
      const l = parts[i], r = parts[i + 1]
      const together = r[1] - l[0]
      const narrow = l[1] - l[0] < NARROW_PART * typical || r[1] - r[0] < NARROW_PART * typical
      if (r[0] - l[1] <= 4 && narrow && together <= MERGE_WIDTH * typical) {
        parts[i] = [l[0], r[1], Math.max(l[2], r[2]), l[3] + r[3]]
        parts.splice(i + 1, 1)
        merged = true
        break
      }
    }
    typical = medianWidth(parts)
  }
  const t = typical
  parts = parts.filter(p => !(p[1] - p[0] < MIN_PART * t))
  // Стопки стоят на столе примерно в один ряд: низ намного выше остальных — фон вдали.
  if (parts.length >= 2) {
    const lows = parts.map(p => p[2]).sort((a, b) => a - b)
    const lowest = lows[lows.length - 1]
    const tt = medianWidth(parts)
    parts = parts.filter(p => !(lowest - p[2] > ROW_SPREAD * tt))
  }
  // Края стопки по краям вставок у низа: только расширяем.
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    const D = p[1] - p[0]
    let limL = i > 0 ? (parts[i - 1][0] + parts[i - 1][1]) / 2 : 0
    let limR = i + 1 < parts.length ? (parts[i + 1][0] + parts[i + 1][1]) / 2 : w - 1
    const grow = Math.max(SEG_X_MAX * D, WIDEN * typical - D)
    if (grow > SEG_X_MAX * D) {
      if (i > 0) limL = Math.max(limL, parts[i - 1][1])
      if (i + 1 < parts.length) limR = Math.min(limR, parts[i + 1][0])
    }
    limL = Math.max(limL, p[0] - grow)
    limR = Math.min(limR, p[1] + grow)
    const xs: number[] = []
    for (const s of marks) {
      if (s.x < limL || s.x > limR) continue
      if (s.bottom > p[2] + 3 || s.top < p[2] - 0.6 * D) continue
      for (let k = 0; k < segLength(s); k += 2) xs.push(s.x)
    }
    if (xs.length < 10) continue
    xs.sort((a, b) => a - b)
    const l = xs[int(SEG_X_Q * xs.length)], r = xs[int((1 - SEG_X_Q) * (xs.length - 1))]
    p[0] = Math.min(p[0], l)
    p[1] = Math.max(p[1], r)
  }
  if (FIT_WIDTH > 0 && parts.length >= 2) {
    // Узкий кусок — часть стопки: окно типичной ширины там, где больше всего «не сукна».
    const tw = medianWidth(parts)
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      if (p[1] - p[0] >= FIT_WIDTH * tw) continue
      const lo = i > 0 ? parts[i - 1][1] : 0, hi = i + 1 < parts.length ? parts[i + 1][0] : w - 1
      const y0 = int(Math.max(0, p[2] - 0.5 * tw)), y1 = int(Math.min(h - 1, p[2]))
      let bestC = -1, best = -1
      for (let c = int(Math.ceil(p[1] - tw / 2)); c <= p[0] + tw / 2; c++) {
        const a = Math.round(c - tw / 2), z = Math.round(c + tw / 2)
        if (a < lo || z > hi) continue
        let n = 0
        for (let y = y0; y <= y1; y += 2) for (let x = a; x <= z; x += 2) if (!cloth[y * w + x]) n++
        if (n > best) {
          best = n
          bestC = c
        }
      }
      if (bestC < 0) continue
      p[0] = bestC - tw / 2
      p[1] = bestC + tw / 2
    }
  }
  return parts
}

function stacksKeepEdges(yb: Float64Array, w: number, h: number): number[][] {
  const runs: number[][] = []
  let start = -1
  const jump = h / JUMP
  for (let x = 0; x <= w; x++) {
    const on = x < w && !Number.isNaN(yb[x]) && (start < 0 || Math.abs(yb[x] - yb[x - 1]) < jump)
    if (on && start < 0) start = x
    if (!on && start >= 0) {
      runs.push([start, x - 1])
      start = x < w && !Number.isNaN(yb[x]) ? x : -1
    }
  }
  const out: number[][] = []
  for (const r of runs) split(yb, r[0], r[1], h, out)
  return out.filter(r => !(r[1] - r[0] < int(w / 40)))
}

/** Снимок ARGB → стопки слева направо. angle — угол камеры к столу, focal — фокус для ширины 2560 (NaN — по умолчанию). */
export function count(argb: Int32Array, width: number, height: number, angle: number, focal: number): Stack[] {
  const scale = Math.min(1.0, WORK_WIDTH / width)
  const w = Math.round(width * scale), h = Math.round(height * scale)
  const rgb = scale < 1 ? resize(argb, width, height, w, h) : argb
  const f = ((Number.isNaN(focal) ? 1738 : focal) * w) / 2560.0
  const cloth = clothMask(rgb, w, h)
  const yb = bottomContour(cloth, w, h)
  const parts = find(rgb, cloth, w, h).map(r => [int(r[0]), int(r[1])])
  return count2(rgb, cloth, w, h, width, angle, f, yb, parts)
}

/** Камера и стопка в разрезе (мм при диаметре фишки 40 мм): row(z) — строка переднего края на высоте z, z(row) — обратно. */
class Persp {
  R = 0
  Hc = 0
  thc = 0
  f = 0
  h2 = 0
  static of(tilt: number, Dp: number, frontBottom: number, f: number, h: number): Persp {
    const p = new Persp()
    p.f = f
    p.h2 = h / 2.0
    const phi = Math.atan((frontBottom - p.h2) / f), alpha = tilt + phi
    p.thc = tilt
    const rho = (f * 40) / Dp / Math.cos(phi)
    p.R = rho * Math.cos(alpha)
    p.Hc = rho * Math.sin(alpha)
    return p
  }
  row(z: number) {
    return this.h2 + this.f * Math.tan(Math.atan((this.Hc - z) / this.R) - this.thc)
  }
  z(row: number) {
    return this.Hc - this.R * Math.tan(this.thc + Math.atan((row - this.h2) / this.f))
  }
}

function count2(rgb: Int32Array, cloth: Uint8Array, w: number, h: number, width: number, angle: number, f: number, yb: Float64Array, parts: number[][]): Stack[] {
  let shared = NaN
  if (parts.length >= SHARED_MIN) {
    const ds = parts.map(p => p[1] - p[0]).sort((a, b) => a - b)
    shared = ds.length % 2 === 1 ? ds[int(ds.length / 2)] : (ds[ds.length / 2 - 1] + ds[ds.length / 2]) / 2
    // Стопка разрезана на узкие куски — общему диаметру не верим.
    if (shared < SHARED_FLOOR * ds[ds.length - 1]) shared = NaN
  }
  const result: Stack[] = []
  for (const p of parts) {
    const s = measure2(rgb, cloth, w, h, p[0], p[1], yb, angle, f, parts, shared)
    if (s == null) continue
    sideColor(rgb, w, h, s)
    const k = width / w
    s.baseB *= k; s.topC *= k; s.topB *= k
    s.left *= k; s.right *= k; s.base *= k; s.center *= k; s.diameter *= k; s.pitch *= k; s.topOffset *= k
    result.push(s)
  }
  return result
}

const lum8 = (c: number) => int((((c >> 16) & 255) * 299 + ((c >> 8) & 255) * 587 + (c & 255) * 114) / 1000)

/** Цвет боковины между дугой основания и передним краем грани и цвет кольца верхней грани. */
function sideColor(rgb: Int32Array, w: number, h: number, s: Stack) {
  const half = s.diameter / 2
  const px: number[][] = []
  for (let x = s.center - 0.7 * half; x <= s.center + 0.7 * half; x += 1) {
    const u = (x - s.center) / half, r = Math.sqrt(Math.max(0, 1 - u * u))
    const yBottom = s.base + s.baseB * r, yTop = s.topC + s.topB * r
    for (let t = 0.1; t <= 0.9; t += 0.02) {
      const xi = Math.round(x), yi = Math.round(yBottom + t * (yTop - yBottom))
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue
      const c = rgb[yi * w + xi]
      px.push([lum8(c), c])
    }
  }
  const side = darkAndBalanced(px)
  if (side != null) {
    s.pigment = side[0]
    s.balanced = side[1]
  }
  const fx: number[][] = []
  for (let a = 0; a < 2 * Math.PI; a += 0.01)
    for (let r = FACE_R0; r <= 0.93; r += 0.03) {
      const xi = Math.round(s.center + r * half * Math.cos(a)), yi = Math.round(s.topC + r * s.topB * Math.sin(a))
      if (xi < 0 || yi < 0 || xi >= w || yi >= h) continue
      const c = rgb[yi * w + xi]
      fx.push([lum8(c), c])
    }
  const face = darkAndBalanced(fx)
  if (face != null) s.face = face[1]
}

function darkAndBalanced(px: number[][]): number[][] | null {
  if (px.length < 30) return null
  px.sort((a, b) => a[0] - b[0])
  const third = int(px.length / 3)
  const dark = medianRgb(px.slice(0, third)), white = medianRgb(px.slice(px.length - third))
  const bal = [0, 0, 0]
  for (let c = 0; c < 3; c++) bal[c] = Math.min(255, (dark[c] * 235) / Math.max(60, white[c]))
  return [toLab(int(dark[0]), int(dark[1]), int(dark[2])), toLab(int(bal[0]), int(bal[1]), int(bal[2]))]
}

function medianRgb(px: number[][]): number[] {
  const n = px.length
  const ch = [new Int32Array(n), new Int32Array(n), new Int32Array(n)]
  for (let i = 0; i < n; i++) {
    const c = px[i][1]
    ch[0][i] = (c >> 16) & 255
    ch[1][i] = (c >> 8) & 255
    ch[2][i] = c & 255
  }
  return ch.map(a => a.sort()[int(n / 2)])
}

// ---------- сукно ----------

function hueDistance(a: number, b: number, hue: number): number {
  const d = deg(Math.atan2(b, a)) - hue
  return Math.abs((((d % 360) + 540) % 360) - 180)
}

export function clothMask(rgb: Int32Array, w: number, h: number): Uint8Array {
  const n = w * h
  const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const c = rgb[i]
    const l = toLab((c >> 16) & 255, (c >> 8) & 255, c & 255)
    L[i] = l[0]
    A[i] = l[1]
    B[i] = l[2]
  }
  const hist = new Int32Array(360)
  for (let i = int(n / 2); i < n; i += 3) {
    if (Math.hypot(A[i], B[i]) < 12) continue
    hist[int(Math.floor(deg(Math.atan2(B[i], A[i])) + 360)) % 360]++
  }
  let hue = 0, bestSum = 0
  for (let a = 0; a < 360; a++) {
    let s = 0
    for (let d = -5; d <= 5; d++) s += hist[(a + d + 360) % 360]
    if (s > bestSum) {
      bestSum = s
      hue = a
    }
  }
  const chromas: number[] = [], lights: number[] = []
  for (let i = int(n / 2); i < n; i += 3) {
    const c = Math.hypot(A[i], B[i])
    if (c < 12 || hueDistance(A[i], B[i], hue) > 8) continue
    chromas.push(c)
    lights.push(L[i])
  }
  const mask = new Uint8Array(n)
  if (chromas.length === 0) return mask
  sortNum(chromas)
  sortNum(lights)
  const c0 = chromas[int(chromas.length / 2)], l0 = lights[int(lights.length / 2)]
  for (let i = 0; i < n; i++) {
    const c = Math.hypot(A[i], B[i])
    mask[i] = c >= Math.max(6, CHROMA * c0) && hueDistance(A[i], B[i], hue) <= HUE && L[i] >= LIGHT * l0 ? 1 : 0
  }
  // Второй цвет сукна (освещённое и затенённое при контровом свете).
  const h2 = new Int32Array(360)
  let all = 0
  for (let i = int(n / 2); i < n; i += 3) {
    all++
    if (mask[i] || Math.hypot(A[i], B[i]) < 12) continue
    h2[int(Math.floor(deg(Math.atan2(B[i], A[i])) + 360)) % 360]++
  }
  let hue2 = 0, s2 = 0
  for (let a0 = 0; a0 < 360; a0++) {
    let s = 0
    for (let d = -5; d <= 5; d++) s += h2[(a0 + d + 360) % 360]
    if (s > s2) {
      s2 = s
      hue2 = a0
    }
  }
  const dh = Math.abs(((((hue2 - hue) % 360) + 540) % 360) - 180)
  if (dh <= SECOND_HUE && s2 >= SECOND_SHARE * all) {
    const cs2: number[] = [], ls2: number[] = []
    for (let i = int(n / 2); i < n; i += 3) {
      const c = Math.hypot(A[i], B[i])
      if (mask[i] || c < 12 || hueDistance(A[i], B[i], hue2) > 8) continue
      cs2.push(c)
      ls2.push(L[i])
    }
    sortNum(cs2)
    sortNum(ls2)
    const c2 = cs2[int(cs2.length / 2)], l2 = ls2[int(ls2.length / 2)]
    for (let i = 0; i < n; i++) {
      if (mask[i]) continue
      const c = Math.hypot(A[i], B[i])
      mask[i] = c >= Math.max(6, CHROMA * c2) && hueDistance(A[i], B[i], hue2) <= HUE && L[i] >= LIGHT * l2 && Math.abs(L[i] - l2) < 25 ? 1 : 0
    }
  }
  return mask
}

// ---------- нижний контур и стопки ----------

/** Нижний край «не сукна» по столбцам: первая снизу полоса не короче minRun; медиана по соседям. */
function bottomContour(cloth: Uint8Array, w: number, h: number): Float64Array {
  const minRun = Math.max(6, int(h / 32))
  const raw = new Float64Array(w)
  for (let x = 0; x < w; x++) {
    raw[x] = NaN
    let run = 0, gap = 0, start = -1
    for (let y = h - 1; y >= 0; y--) {
      if (!cloth[y * w + x]) {
        if (run === 0) start = y
        gap = 0
        if (++run >= minRun) {
          raw[x] = start
          break
        }
      } else if (run > 0 && ++gap <= RUN_GAP) {
        // короткий просвет «сукна» внутри боковины не рвёт полосу
      } else {
        run = 0
        gap = 0
      }
    }
  }
  const out = new Float64Array(w)
  const r = Math.max(2, int(w / 200))
  for (let x = 0; x < w; x++) {
    const v: number[] = []
    for (let d = -r; d <= r; d++) {
      const q = x + d
      if (q >= 0 && q < w && !Number.isNaN(raw[q])) v.push(raw[q])
    }
    if (v.length <= r) {
      out[x] = NaN
      continue
    }
    v.sort((a, b) => a - b)
    out[x] = v[int(v.length / 2)]
  }
  return out
}

function split(yb: Float64Array, x0: number, x1: number, h: number, out: number[][]) {
  const n = x1 - x0 + 1, edge = Math.max(10, int(n / 8))
  let best = -1, depth = 0
  for (let i = edge; i < n - edge; i++) {
    const v = yb[x0 + i]
    let min = true
    for (let j = -6; j <= 6 && min; j++) if (yb[x0 + i + j] < v) min = false
    if (!min) continue
    let l = 0, r = 0
    for (let j = 0; j < i; j++) l = Math.max(l, yb[x0 + j])
    for (let j = i; j < n; j++) r = Math.max(r, yb[x0 + j])
    const d = Math.min(l, r) - v
    if (d > depth) {
      depth = d
      best = i
    }
  }
  if (best > 0 && depth > h / SPLIT_DEPTH) {
    split(yb, x0, x0 + best, h, out)
    split(yb, x0 + best, x1, h, out)
  } else out.push([x0, x1])
}

// ---------- стопка ----------

function measure2(rgb: Int32Array, cloth: Uint8Array, w: number, h: number, x0: number, x1: number, yb: Float64Array, angle: number, f: number, all: number[][], dPitch: number): Stack | null {
  const s = newStack()
  const D = x1 - x0, cx = (x0 + x1) / 2.0
  const Dp = Number.isNaN(dPitch) ? D : dPitch
  const n = x1 - x0 + 1
  const xs = new Float64Array(n), ys = new Float64Array(n)
  let c = 0, lowest = 0
  for (let x = x0; x <= x1; x++) {
    if (Number.isNaN(yb[x])) continue
    xs[c] = x
    ys[c++] = yb[x]
    lowest = Math.max(lowest, yb[x])
  }
  if (c < 10) return null
  const thB = rad(angle) + Math.atan((lowest - h / 2.0) / f)
  const bot = arcFit(xs, ys, c, cx, D, +1, (D / 2) * Math.sin(Math.max(0.05, thB - rad(ANGLE_SLACK))), (D / 2) * Math.sin(Math.min(1.4, thB + rad(ANGLE_SLACK))))
  if (bot == null) return null
  const yc = bot[0], Bb = bot[1]
  const ya = int(Math.max(0, yc - 4.5 * D))
  const fgLocal = localForeground(rgb, cloth, w, x0, x1, ya, int(Math.min(h - 1, yc)), all)
  const gap = Math.max(3, int(h / 150))
  c = 0
  for (let x = int(x0 + 0.05 * D); x <= x1 - 0.05 * D; x++) {
    let last = -1, miss = 0
    for (let y = int(Math.min(h - 1, yc)); y >= ya && miss <= gap; y--) {
      if (fgLocal[y - ya][x - x0]) {
        last = y
        miss = 0
      } else if (last >= 0) miss++
    }
    if (last < 0) continue
    xs[c] = x
    ys[c++] = last
  }
  if (c < 10) return null
  let topY = ys[0]
  for (let i = 0; i < c; i++) topY = Math.min(topY, ys[i])
  const thT = Math.asin(Math.min(1, Bb / (D / 2))) + Math.atan((topY - lowest) / f)
  const top = arcFit(xs, ys, c, cx, D, -1, (D / 2) * Math.sin(Math.max(0.03, thT - rad(ANGLE_SLACK_TOP))), (D / 2) * Math.sin(Math.min(1.4, thT + rad(ANGLE_SLACK_TOP))))
  if (top == null) return null
  let ytc = top[0], Bt = top[1]
  const faceD = D
  let frontTop = ytc + Bt
  const frontBottom = yc + Bb
  let height = frontBottom - frontTop
  {
    // Передний край грани: перебираем прогиб B около угла на грань, берём самый резкий перепад.
    const backTop = ytc - Bt
    const thTop = Math.asin(Math.min(1, Bb / (D / 2))) + Math.atan((backTop - frontBottom) / f)
    const bLo = (faceD / 2) * Math.sin(Math.max(0.03, thTop - rad(FRONT_SLACK)))
    const bHi = (faceD / 2) * Math.sin(Math.min(1.4, thTop + rad(FRONT_SLACK)))
    const fe = frontEdge(rgb, w, h, cx, faceD, backTop, bLo, bHi, frontBottom)
    if (fe != null) {
      Bt = fe[0]
      ytc = backTop + Bt
      frontTop = backTop + 2 * Bt
      height = frontBottom - frontTop
    }
  }
  const thetaImg = Math.asin(Math.max(0, Math.min(1, (Bb + Bt) / D)))
  s.left = x0
  s.right = x1
  s.center = cx
  s.diameter = D
  s.base = yc
  const p0 = K * Dp * Math.cos(thetaImg)
  const y0 = int(Math.max(1, frontTop)), y1 = int(Math.min(h - 2, frontBottom))
  const S = new Float64Array(h)
  for (let y = 1; y < h - 1; y++) {
    let sum = 0, m = 0
    for (let x = int(cx - (((0.3 * D) / 2) * 2) / 2); x <= cx + (0.3 * D) / 2; x++) {
      sum += Math.abs(lum(rgb[(y + 1) * w + x]) - lum(rgb[(y - 1) * w + x]))
      m++
    }
    S[y] = m > 0 ? sum / m : 0
  }
  let pitch = period(S, y0, y1, 0.7 * p0, 1.35 * p0)
  if (Number.isNaN(pitch)) pitch = p0
  let wMeasured: number, measured: number
  {
    // Шаг по геометрии; у высоких стопок — измеренный период стыков, если он близок к геометрии.
    const thFace = Math.asin(Math.min(1, (2 * Bt) / D))
    const yMid = (frontTop + frontBottom) / 2
    const thMid = thFace + Math.atan((yMid - ytc) / f)
    const pg = K * Dp * Math.cos(thMid)
    measured = pitch
    const nGeo = height / pg
    wMeasured = Math.max(0, Math.min(1, (nGeo - 4) / 6))
    if (Math.abs(measured / pg - 1) > 0.15) wMeasured = 0
    pitch = wMeasured * measured + (1 - wMeasured) * pg
  }
  // Перспектива: верх стопки ближе к камере, и верхние фишки на снимке толще нижних.
  const ps = Persp.of(rad(angle + SENSOR_BIAS), Dp, frontBottom, f, h)
  let t = K * 40
  if (wMeasured > 0) {
    const zMid = ps.z((frontTop + frontBottom) / 2)
    const pModel = ps.row(zMid - t / 2) - ps.row(zMid + t / 2)
    t *= 1 + wMeasured * (measured / pModel - 1)
  }
  const chips = ps.z(frontTop) / t
  {
    // Верхняя фишка: грань светлее боковины — на переднем крае грани яркость резко растёт.
    const n0 = Math.round(chips)
    let best = n0, bestScore = -1e9
    for (let k = Math.max(1, n0 - BRIGHT_RANGE); k <= n0 + BRIGHT_RANGE; k++) {
      const cand = ps.row(k * t)
      const below = ps.row((k - 1) * t) - cand, above = cand - ps.row((k + 1) * t)
      const lb = bandFeatures(rgb, w, h, cx, faceD, cand, cand + below, Bt)[1]
      const la = bandFeatures(rgb, w, h, cx, faceD, cand - above, cand, Bt)[1]
      let sc = la - lb
      sc -= BRIGHT_PENALTY * Math.abs(k - chips) * 10
      if (sc > bestScore) {
        bestScore = sc
        best = k
      }
    }
    s.chips = best
    s.count = best
    // Уточняем передний край по скачку яркости, затем «гребёнка» стыков между ним и низом.
    const c0 = ps.row(best * t)
    let yBest = c0, sBest = -1e9
    const pt = ps.row((best - 1) * t) - c0
    for (let y = c0 - 0.6 * pt; y <= c0 + 0.6 * pt; y += 0.5) {
      const lb = bandFeatures(rgb, w, h, cx, faceD, y, y + 0.5 * pt, Bt)[1]
      const la = bandFeatures(rgb, w, h, cx, faceD, y - 0.5 * pt, y, Bt)[1]
      if (la - lb > sBest) {
        sBest = la - lb
        yBest = y
      }
    }
    const side = frontBottom - yBest
    const prof = new Float64Array(h)
    const ya3 = int(Math.max(1, yBest + 1)), yz3 = int(Math.min(h - 2, frontBottom - 1))
    for (let y = ya3; y <= yz3; y++) {
      let sum = 0, m = 0
      for (let x = int(cx - 0.15 * faceD); x <= cx + 0.15 * faceD; x++) {
        sum += Math.abs(lumAt(rgb, w, x, y + 1) - lumAt(rgb, w, x, y - 1))
        m++
      }
      prof[y] = m > 0 ? sum / m : 0
    }
    const p2 = pitch
    let n2 = Math.round(side / p2)
    {
      const nc = Math.round(ps.z(yBest) / t)
      let bestN = nc, bestC = -1e9
      for (let nn = Math.max(2, nc - 2); nn <= nc + 2; nn++) {
        let best2 = -1e9
        const frac = new Float64Array(2 * nn + 1)
        for (let i = 0; i <= 2 * nn; i++) frac[i] = (frontBottom - ps.row((i * t) / 2)) / (frontBottom - ps.row(nn * t))
        const slack = COMB_SLACK * pitch
        for (let dt = -slack; dt <= slack; dt += 1)
          for (let db = -slack; db <= slack; db += 1) {
            const bottom0 = frontBottom + db, len = bottom0 - (yBest + dt)
            let on = 0, off = 0
            for (let i = 1; i < nn; i++) on += seamAt(prof, bottom0 - len * frac[2 * i], 1)
            for (let i = 0; i < nn; i++) {
              const k = Math.round(bottom0 - len * frac[2 * i + 1])
              if (k >= 0 && k < prof.length) off += prof[k]
            }
            const cc = on / (nn - 1) - off / nn
            if (cc > best2) best2 = cc
          }
        if (best2 > bestC) {
          bestC = best2
          bestN = nn
        }
      }
      if (nc >= COMB_MIN) n2 = bestN
    }
    if (n2 >= 1) {
      s.count = n2
      s.chips = side / p2
    }
  }
  s.baseB = Bb
  s.topC = ytc
  s.topB = Bt
  s.pitch = pitch
  s.topOffset = height
  s.chips = ps.z(frontTop) / t
  return s
}

/** «Не фон» в окне стопки: далеко по цвету от полос слева и справа и не сукно. */
function localForeground(rgb: Int32Array, cloth: Uint8Array, w: number, x0: number, x1: number, ya: number, yz: number, all: number[][]): Uint8Array[] {
  const D = x1 - x0
  const la = int(Math.max(0, x0 - 0.3 * D)), lz = int(x0 - 0.06 * D), ra = int(x1 + 0.06 * D), rz = int(Math.min(w - 1, x1 + 0.3 * D))
  const out: Uint8Array[] = []
  for (let y = ya; y <= yz; y++) out.push(new Uint8Array(x1 - x0 + 1))
  const other = new Uint8Array(w)
  for (const r of all) {
    if (r[0] === x0 && r[1] === x1) continue
    const m = int(0.04 * (r[1] - r[0]))
    for (let x = Math.max(0, r[0] - m); x <= Math.min(w - 1, r[1] + m); x++) other[x] = 1
  }
  for (let y = ya; y <= yz; y++) {
    const left = medianLab(rgb, w, y, la, lz, other), right = medianLab(rgb, w, y, ra, rz, other)
    const row = out[y - ya]
    for (let x = x0; x <= x1; x++) {
      const c = rgb[y * w + x]
      if (cloth[y * w + x]) continue
      const p = toLab((c >> 16) & 255, (c >> 8) & 255, c & 255)
      const bg = (left != null && dist(p, left) < LOCAL_BG) || (right != null && dist(p, right) < LOCAL_BG)
      row[x - x0] = bg ? 0 : 1
    }
  }
  return out
}

const dist = (a: number[], b: number[]) => Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]))

function medianLab(rgb: Int32Array, w: number, y: number, xa: number, xz: number, other: Uint8Array): number[] | null {
  const len = Math.max(0, xz - xa + 1)
  const l = new Float64Array(len), a = new Float64Array(len), b = new Float64Array(len)
  let n = 0
  for (let x = xa; x <= xz; x++) {
    if (other[x]) continue
    const c = rgb[y * w + x]
    const p = toLab((c >> 16) & 255, (c >> 8) & 255, c & 255)
    l[n] = p[0]
    a[n] = p[1]
    b[n++] = p[2]
  }
  if (n < 4) return null
  const ls = l.subarray(0, n).sort(), as = a.subarray(0, n).sort(), bs = b.subarray(0, n).sort()
  return [ls[int(n / 2)], as[int(n / 2)], bs[int(n / 2)]]
}

function seamAt(prof: Float64Array, y: number, r: number): number {
  let m = 0
  for (let k = Math.floor(y - r); k <= Math.ceil(y + r); k++) if (k >= 0 && k < prof.length) m = Math.max(m, prof[k])
  return m
}

/** Полоса между дугами: {вертикальные края у краёв, яркость посередине}. */
function bandFeatures(rgb: Int32Array, w: number, h: number, cx: number, D: number, y0: number, y1: number, B: number): number[] {
  let v = 0, L = 0, nv = 0, nl = 0
  for (let u = -0.9; u <= 0.9; u += 2.0 / D) {
    const sag = B * (1 - Math.sqrt(1 - u * u))
    const x = Math.round(cx + (u * D) / 2)
    if (x < 1 || x >= w - 1) continue
    for (let y = int(Math.ceil(y0 - sag + 1)); y <= y1 - sag - 1; y++) {
      if (y < 0 || y >= h) continue
      if (Math.abs(u) >= 0.3) {
        v += Math.abs(lumAt(rgb, w, x + 1, y) - lumAt(rgb, w, x - 1, y))
        nv++
      }
      if (Math.abs(u) < 0.5) {
        L += lumAt(rgb, w, x, y)
        nl++
      }
    }
  }
  return [nv > 0 ? v / nv : 0, nl > 0 ? L / nl : 0]
}

const lum = (c: number) => 0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)
const lumAt = (rgb: Int32Array, w: number, x: number, y: number) => lum(rgb[y * w + x])

/** Перебор B: дуга y = backTop + B + B·√(1−u²); счёт — средний перепад цвета поперёк дуги. {B, счёт}. */
function frontEdge(rgb: Int32Array, w: number, h: number, cx: number, D: number, backTop: number, bLo: number, bHi: number, frontBottom: number): number[] | null {
  let best = -1, bestB = NaN
  const samples = 80
  for (let B = bLo; B <= bHi; B += 0.5) {
    if (backTop + 2 * B > frontBottom) break
    let sum = 0, n = 0
    for (let k = 0; k < samples; k++) {
      const u = -0.95 + (1.9 * k) / (samples - 1)
      if (Math.abs(u) < 0.1) continue
      const q = Math.sqrt(1 - u * u)
      const x = cx + (u * D) / 2, y = backTop + B + B * q
      let nx = u / (D / 2), ny = q / B
      const nn = Math.hypot(nx, ny)
      nx /= nn
      ny /= nn
      let g = 0
      for (let c = 0; c < 3; c++) {
        const sh = 16 - 8 * c
        const v1 = sample(rgb, w, h, x + 2 * nx, y + 2 * ny, sh), v0 = sample(rgb, w, h, x - 2 * nx, y - 2 * ny, sh)
        if (Number.isNaN(v1) || Number.isNaN(v0)) continue
        g += Math.abs(v1 - v0)
      }
      sum += g
      n++
    }
    const score = n > 0 ? sum / n : 0
    if (score > best) {
      best = score
      bestB = B
    }
  }
  return Number.isNaN(bestB) ? null : [bestB, best]
}

function sample(rgb: Int32Array, w: number, h: number, x: number, y: number, sh: number): number {
  const xi = Math.floor(x), yi = Math.floor(y)
  if (xi < 0 || yi < 0 || xi + 1 >= w || yi + 1 >= h) return NaN
  const fx = x - xi, fy = y - yi
  const a = (rgb[yi * w + xi] >> sh) & 255, b = (rgb[yi * w + xi + 1] >> sh) & 255, c = (rgb[(yi + 1) * w + xi] >> sh) & 255, d = (rgb[(yi + 1) * w + xi + 1] >> sh) & 255
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
}

function arcFit(xs: Float64Array, ys: Float64Array, n: number, cx: number, D: number, sign: number, bMin: number, bMax: number): number[] | null {
  const use = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const u = (xs[i] - cx) / (D / 2)
    use[i] = Math.abs(u) < 0.85 ? 1 : 0
  }
  let c0 = 0, B = 0
  for (let iter = 0; iter < 4; iter++) {
    let sq = 0, sy = 0, sqq = 0, sqy = 0, m = 0
    for (let i = 0; i < n; i++) {
      if (!use[i]) continue
      const u = (xs[i] - cx) / (D / 2), q = sign * Math.sqrt(1 - u * u)
      sq += q
      sy += ys[i]
      sqq += q * q
      sqy += q * ys[i]
      m++
    }
    if (m < 8) return null
    const den = m * sqq - sq * sq
    if (Math.abs(den) < 1e-9) return null
    B = (m * sqy - sq * sy) / den
    if (B < bMin || B > bMax || Number.isNaN(B)) {
      B = Math.max(bMin, Math.min(bMax, Number.isNaN(B) ? (bMin + bMax) / 2 : B))
      const v = new Float64Array(m)
      let k = 0
      for (let i = 0; i < n; i++) {
        if (!use[i]) continue
        const u = (xs[i] - cx) / (D / 2)
        v[k++] = ys[i] - sign * B * Math.sqrt(1 - u * u)
      }
      v.sort()
      c0 = v[int(m / 2)]
    } else c0 = (sy - B * sq) / m
    const r = new Float64Array(m)
    let k = 0
    for (let i = 0; i < n; i++) {
      if (!use[i]) continue
      const u = (xs[i] - cx) / (D / 2)
      r[k++] = Math.abs(ys[i] - c0 - B * sign * Math.sqrt(1 - u * u))
    }
    r.sort()
    const lim = Math.max(2, 2.5 * r[int(m / 2)])
    for (let i = 0; i < n; i++) {
      if (!use[i]) continue
      const u = (xs[i] - cx) / (D / 2)
      const e = (ys[i] - c0 - B * sign * Math.sqrt(1 - u * u)) * sign
      if (e > lim) use[i] = 0
    }
  }
  return B < 0 ? null : [c0, B]
}

/** Период сигнала на [t0, t1] в пределах [lo, hi]: максимум автокорреляции с уточнением параболой. */
function period(s: Float64Array, t0: number, t1: number, lo: number, hi: number): number {
  if (t1 - t0 < 2 * lo) return NaN
  let mean = 0
  for (let t = t0; t < t1; t++) mean += s[t]
  mean /= t1 - t0
  const a = Math.floor(lo), b = Math.ceil(hi)
  const ac = new Float64Array(b + 2)
  for (let L = Math.max(1, a - 1); L <= b + 1; L++) {
    let sum = 0, n = 0
    for (let t = t0; t + L < t1; t++) {
      sum += (s[t] - mean) * (s[t + L] - mean)
      n++
    }
    ac[L] = n > 0 ? sum / n : 0
  }
  let best = -1
  for (let L = Math.max(1, a); L <= b; L++) if (best < 0 || ac[L] > ac[best]) best = L
  if (best <= 0 || ac[best] <= 0) return NaN
  const l = ac[best - 1], c = ac[best], r = ac[best + 1], den = l - 2 * c + r
  return den < 0 ? best + (0.5 * (l - r)) / den : best
}
