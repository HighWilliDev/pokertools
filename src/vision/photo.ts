// Снимок → пиксели → счёт в фоне; снимок с разметкой; отладочная выгрузка снимка.
import type { Stack } from './angleCounter'
import type { Shot } from './v4'
import type { CountRequest } from './worker'

/** Длинная сторона снимка для распознавания — как в Android-версии. */
const MAX_SIDE = 2560

export interface Photo {
  canvas: HTMLCanvasElement
  shot: Shot | null
}

function canvasOf(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * scale)
  c.height = Math.round(h * scale)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(source, 0, 0, c.width, c.height)
  return c
}

/** Фото из галереи или системной камеры: поворот по EXIF учитывает сам браузер. */
export async function photoFromFile(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file)
  try {
    return canvasOf(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

export const photoFromVideo = (video: HTMLVideoElement) => canvasOf(video, video.videoWidth, video.videoHeight)

function pixelsOf(canvas: HTMLCanvasElement): Int32Array {
  const data = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data
  const out = new Int32Array(canvas.width * canvas.height)
  for (let i = 0; i < out.length; i++) out[i] = (0xff << 24) | (data[4 * i] << 16) | (data[4 * i + 1] << 8) | data[4 * i + 2]
  return out
}

let worker: Worker | null = null
let nextId = 1
const waiting = new Map<number, { ok: (s: Stack[]) => void; fail: (e: Error) => void }>()

/** Стопки на снимке (в фоновом потоке). */
export function countStacks(canvas: HTMLCanvasElement, angle: number): Promise<Stack[]> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = e => {
      const w = waiting.get(e.data.id)
      if (!w) return
      waiting.delete(e.data.id)
      e.data.error ? w.fail(new Error(e.data.error)) : w.ok(e.data.stacks)
    }
  }
  const pixels = pixelsOf(canvas)
  const id = nextId++
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail })
    const q: CountRequest = { id, pixels, width: canvas.width, height: canvas.height, angle }
    worker!.postMessage(q, [pixels.buffer])
  })
}

const MINT = '#A9E3C3', INK = '#103928', TAG_BG = '#40564A', TAG_FG = '#E0EAE2'

/** Снимок с контуром каждой стопки и подписью «номер/номинал × количество» (как PhotoMarkup на Android). */
export function markup(photo: HTMLCanvasElement, stacks: Stack[], labels: string[]): string {
  const scale = Math.min(1, 1280 / photo.width)
  const c = document.createElement('canvas')
  c.width = Math.round(photo.width * scale)
  c.height = Math.round(photo.height * scale)
  const g = c.getContext('2d')!
  g.drawImage(photo, 0, 0, c.width, c.height)
  const unit = c.width / 328
  stacks.forEach((s, i) => {
    const half = s.diameter / 2, steps = 32
    const x = (k: number) => s.center - half + (2 * half * k) / steps
    const root = (k: number) => {
      const u = (x(k) - s.center) / half
      return Math.sqrt(Math.max(0, 1 - u * u))
    }
    const path = new Path2D()
    for (let k = 0; k <= steps; k++) {
      const px = x(k) * scale, py = (s.base + s.baseB * root(k)) * scale
      k === 0 ? path.moveTo(px, py) : path.lineTo(px, py)
    }
    for (let k = steps; k >= 0; k--) path.lineTo(x(k) * scale, (s.topC - s.topB * root(k)) * scale)
    path.closePath()
    for (let k = 0; k <= steps; k++) {
      const px = x(k) * scale, py = (s.topC + s.topB * root(k)) * scale
      k === 0 ? path.moveTo(px, py) : path.lineTo(px, py)
    }
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.strokeStyle = 'rgba(16,57,40,.6)'
    g.lineWidth = 2.2 * unit
    g.stroke(path)
    g.strokeStyle = MINT
    g.lineWidth = 1.1 * unit
    g.stroke(path)
    tag(g, unit, c.width, c.height, labels[i] ?? String(i + 1), s.count, s.center * scale, (s.topC - s.topB) * scale)
  })
  return c.toDataURL('image/jpeg', 0.9)
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  g.fill()
}

function tag(g: CanvasRenderingContext2D, unit: number, cw: number, ch: number, label: string, count: number, x: number, y: number) {
  g.font = `600 ${11.5 * unit}px -apple-system, system-ui, sans-serif`
  g.textBaseline = 'middle'
  g.textAlign = 'center'
  const quantity = `× ${count}`
  const countWidth = g.measureText(quantity).width + 8 * unit
  const height = 19 * unit, inset = 1.5 * unit, margin = 2 * unit
  const tileWidth = Math.max(height - 2 * inset, g.measureText(label).width + 6 * unit)
  const width = inset + tileWidth + countWidth
  const left = Math.min(Math.max(margin, x - width / 2), Math.max(margin, cw - margin - width))
  const top = Math.min(Math.max(margin, y - height - margin), Math.max(margin, ch - margin - height))
  g.fillStyle = INK
  roundRect(g, left, top, width, height, 5 * unit)
  g.fillStyle = TAG_BG
  roundRect(g, left + inset, top + inset, tileWidth, height - 2 * inset, 3.5 * unit)
  g.fillStyle = TAG_FG
  g.fillText(label, left + inset + tileWidth / 2, top + height / 2)
  g.fillStyle = '#fff'
  g.fillText(quantity, left + inset + tileWidth + countWidth / 2, top + height / 2)
}

/**
 * Снимок для отладки в том виде, в каком его получило распознавание. Имя — результат, «V4», положение
 * телефона и дата-время, как у Android-версии, плюс «iOS»: «10x5 5x25 V4 a22 r0 iOS 20261225-153012.jpg».
 */
export async function shareDebugPhoto(photo: HTMLCanvasElement, layout: string, shot: Shot | null) {
  const blob = await new Promise<Blob | null>(ok => photo.toBlob(ok, 'image/jpeg', 0.95))
  if (!blob) throw new Error('jpeg')
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  const prefix = layout.replace(/[^0-9x ]/g, '').trim()
  const tagText = shot && !Number.isNaN(shot.angle) ? `a${Math.round(shot.angle)} r${Math.round(shot.roll)} ` : ''
  const name = (prefix ? prefix + ' ' : '') + 'V4 ' + tagText + 'iOS ' + stamp + '.jpg'
  await shareFile(new File([blob], name, { type: 'image/jpeg' }), 'Распознано: ' + layout)
}

/** Поделиться файлом (меню iOS «Поделиться»); где нельзя — скачать. */
export async function shareFile(file: File, text?: string) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], ...(text ? { text } : {}) })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
