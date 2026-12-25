// Перенос ImageTools.java (PokerTools, Android) один в один: края белых вставок фишек, цвет в L*a*b*,
// палитра набора, уменьшение снимка. Пиксели — Int32Array ARGB, как int[] в Java.

const CONTRAST = 30

/** Отрезок края: x, верх и низ (включительно), знак перепада. */
export interface Segment {
  x: number
  top: number
  bottom: number
  sign: number
}

export const segLength = (s: Segment) => s.bottom - s.top + 1

/** Целая часть как (int) в Java. */
export const int = Math.trunc

/**
 * Вертикальные края вставок: контраст через два пикселя по любому из каналов RGB, склеенный по
 * вертикали с допуском ±1 пиксель.
 */
export function segments(rgb: Int32Array, w: number, h: number): Segment[] {
  const light = new Int32Array(w * h)
  for (let i = 0; i < light.length; i++) {
    const c = rgb[i]
    light[i] = int((((c >> 16) & 255) * 299 + ((c >> 8) & 255) * 587 + (c & 255) * 114) / 1000)
  }
  const contrast = new Int32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 2; x < w - 2; x++) {
      const a = rgb[row + x - 2], b = rgb[row + x + 2]
      let best = 0
      for (let shift = 0; shift <= 16; shift += 8) best = Math.max(best, Math.abs(((b >> shift) & 255) - ((a >> shift) & 255)))
      contrast[row + x] = light[row + x + 2] >= light[row + x - 2] ? best : -best
    }
  }
  const edge = new Int8Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 3; x < w - 3; x++) {
      const c = contrast[row + x]
      if (Math.abs(c) < CONTRAST) continue
      if (Math.abs(c) >= Math.abs(contrast[row + x - 1]) && Math.abs(c) > Math.abs(contrast[row + x + 1])) edge[row + x] = c > 0 ? 1 : -1
    }
  }
  const minLength = Math.max(4, Math.round(h * 0.005)), maxLength = Math.round(h * 0.12)
  const used = new Uint8Array(w * h)
  const result: Segment[] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (edge[i] === 0 || used[i]) continue
      const sign = edge[i]
      let cx = x, cy = y, n = 0, sumX = 0
      for (;;) {
        used[cy * w + cx] = 1
        n++
        sumX += cx
        if (cy + 1 >= h) break
        let next = -1
        const below = (cy + 1) * w
        if (edge[below + cx] === sign && !used[below + cx]) next = cx
        else if (cx > 0 && edge[below + cx - 1] === sign && !used[below + cx - 1]) next = cx - 1
        else if (cx + 1 < w && edge[below + cx + 1] === sign && !used[below + cx + 1]) next = cx + 1
        if (next < 0) break
        cx = next
        cy++
      }
      if (n >= minLength && n <= maxLength) result.push({ x: sumX / n, top: y, bottom: cy, sign })
    }
  return result
}

const LINE_DX = 2.5
const LINE_GAP = 3

/** Убирает отрезки, продолжающие друг друга по вертикали на том же x (линии фона). */
export function withoutLines(segs: Segment[]): Segment[] {
  const sorted = [...segs].sort((a, b) => a.x - b.x)
  const line = new Uint8Array(sorted.length)
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]
    for (let j = i + 1; j < sorted.length && sorted[j].x - a.x <= LINE_DX; j++) {
      const b = sorted[j]
      if (a.sign !== b.sign) continue
      const gapDown = b.top - a.bottom, gapUp = a.top - b.bottom
      if ((gapDown >= -1 && gapDown <= LINE_GAP) || (gapUp >= -1 && gapUp <= LINE_GAP)) {
        line[i] = 1
        line[j] = 1
      }
    }
  }
  return sorted.filter((_, i) => !line[i])
}

// ---------- цвет ----------

const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16.0 / 116)
const LINEAR = new Float64Array(256)
for (let v = 0; v < 256; v++) {
  const c = v / 255.0
  LINEAR[v] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function toLab(r8: number, g8: number, b8: number): [number, number, number] {
  const r = LINEAR[r8], g = LINEAR[g8], b = LINEAR[b8]
  const x = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = labF(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** Палитра ARGB → тройки L*, a*, b*. */
export function labPalette(palette: number[]): number[] {
  const out: number[] = []
  for (const p of palette) out.push(...toLab((p >> 16) & 255, (p >> 8) & 255, p & 255))
  return out
}

/** Math.IEEEremainder из Java. */
function ieeeRemainder(x: number, y: number): number {
  const q = x / y
  let n = Math.round(q)
  if (Math.abs(q - Math.trunc(q)) === 0.5) n = 2 * Math.round(q / 2)
  return x - n * y
}

/** Номер цвета палитры: по оттенку для цветных, по яркости для серых. */
export function classifyLab(m: number[], palette: number[]): number {
  const grey = Math.hypot(m[1], m[2]) < Math.min(12, 5 + 0.2 * m[0])
  let best = 0, bestDistance = Number.MAX_VALUE
  for (let c = 0; c < palette.length / 3; c++) {
    const l = palette[3 * c], a = palette[3 * c + 1], b = palette[3 * c + 2]
    const paletteGrey = Math.hypot(a, b) < Math.min(12, 5 + 0.2 * l)
    const d = paletteGrey !== grey ? 100 + Math.hypot(m[1] - a, m[2] - b)
      : grey ? Math.abs(m[0] - l)
      : Math.abs(ieeeRemainder(Math.atan2(m[2], m[1]) - Math.atan2(b, a), 2 * Math.PI))
    if (d < bestDistance) {
      bestDistance = d
      best = c
    }
  }
  return best
}

/** Уменьшение усреднением по площади. */
export function resize(src: Int32Array, sw: number, sh: number, dw: number, dh: number): Int32Array {
  const out = new Int32Array(dw * dh)
  const fx = sw / dw, fy = sh / dh
  for (let y = 0; y < dh; y++) {
    const y0 = int(y * fy), y1 = Math.max(y0 + 1, Math.min(sh, int((y + 1) * fy)))
    for (let x = 0; x < dw; x++) {
      const x0 = int(x * fx), x1 = Math.max(x0 + 1, Math.min(sw, int((x + 1) * fx)))
      let r = 0, g = 0, b = 0, n = 0
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * sw
        for (let xx = x0; xx < x1; xx++) {
          const c = src[row + xx]
          r += (c >> 16) & 255
          g += (c >> 8) & 255
          b += c & 255
          n++
        }
      }
      out[y * dw + x] = 0xff000000 | (int(r / n) << 16) | (int(g / n) << 8) | int(b / n)
    }
  }
  return out
}
