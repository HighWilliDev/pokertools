// Перенос V4.kt: номинал стопки по цвету боковины (и грани у стопок из 1–2 фишек), калибровка набора.
import type { Chip } from '../logic/model'
import type { Stack } from './angleCounter'
import { classifyLab, labPalette } from './imageTools'

/** Угол снимка из галереи неизвестен — считаем, что снимали как положено. */
export const DEFAULT_ANGLE = 22
export const RECOMMENDED: [number, number] = [20, 25]

/** Положение телефона в момент снимка: angle — угол оси камеры вниз от горизонта, roll — горизонт. */
export interface Shot {
  angle: number
  roll: number
}

export interface StackColumn {
  chipId: number
  count: number
}

export interface Recognition {
  columns: StackColumn[]
  stacks: Stack[]
  problem: string | null
  notice: string | null
}

export const angleOf = (shot: Shot | null) => (shot && !Number.isNaN(shot.angle) ? shot.angle : DEFAULT_ANGLE)

function angleNotice(shot: Shot | null): string | null {
  if (!shot || Number.isNaN(shot.angle)) return null
  return shot.angle < 15 || shot.angle > 35 ? `Снято под ${Math.round(shot.angle)}°, точнее всего счёт под 20–25° к столу.` : null
}

/** Отличие цветов (L*, a*, b*) с отступом offset в эталоне; яркость — с половинным весом. */
function distance(a: number[], b: number[], offset = 0) {
  const dl = (a[0] - b[offset]) / 2, da = a[1] - b[offset + 1], db = a[2] - b[offset + 2]
  return Math.sqrt(dl * dl + da * da + db * db)
}

/** Раскладка для имени отладочного снимка: «8x100 4x50 …» слева направо. */
export const layoutText = (columns: StackColumn[], chips: Chip[]) => columns.map(c => `${c.count}x${chips.find(x => x.id === c.chipId)?.value ?? 0}`).join(' ')

export function recognize(stacks: Stack[], shot: Shot | null, chips: Chip[], sides: Record<number, number[]>): Recognition {
  if (stacks.length === 0)
    return { columns: [], stacks, notice: null, problem: 'Стопки не найдены. Снимите под углом 20–25° к столу: стопки стоят в ряд на сукне, целиком в кадре и не у самого края.' }
  const calibrated = chips.filter(c => sides[c.id] != null)
  const palette = labPalette(chips.map(c => c.color))
  const columns = stacks.map(s => {
    const side = s.balanced
    const face = s.count <= 2 ? s.face : null
    let chip: Chip
    if (side == null) chip = chips[0]
    else if (calibrated.length > 0) {
      const score = (c: Chip) => {
        const ref = sides[c.id]
        return distance(side, ref) + (face != null && ref.length >= 6 ? distance(face, ref, 3) : 0)
      }
      chip = calibrated.reduce((best, c) => (score(c) < score(best) ? c : best))
    } else chip = chips[classifyLab(side, palette)]
    return { chipId: chip.id, count: s.count }
  })
  const notes = [angleNotice(shot)]
  if (calibrated.length === 0) notes.push('Набор не откалиброван: номиналы по цвету могут быть неточными. Откалибруйте набор в «Фишки и калибровка».')
  else if (calibrated.length < chips.length) notes.push('Не все фишки откалиброваны: ' + chips.filter(c => sides[c.id] == null).map(c => c.value).join(', ') + '.')
  const notice = notes.filter(Boolean).join(' ')
  return { columns, stacks, problem: null, notice: notice || null }
}

export interface Calibration {
  sides: Record<number, number[]>
  stacks: Stack[]
  problem: string | null
}

/** Калибровка по снимку под углом 20–25°: по стопке каждой фишки набора слева направо. */
export function calibrate(stacks: Stack[], chips: Chip[]): Calibration {
  if (stacks.length !== chips.length)
    return { sides: {}, stacks, problem: `Найдено стопок: ${stacks.length}, нужно ${chips.length} (по одной на каждую фишку набора). Поставьте стопки в один ряд с промежутками, целиком в кадре и не у самого края.` }
  const sides: Record<number, number[]> = {}
  stacks.forEach((s, i) => {
    if (s.balanced) sides[chips[i].id] = [...s.balanced, ...(s.face ?? [])]
  })
  if (Object.keys(sides).length !== chips.length) return { sides: {}, stacks, problem: 'Не у всех стопок удалось измерить цвет. Снимите при более ровном свете.' }
  return { sides, stacks, problem: null }
}

/** Цвет L*a*b* → CSS rgb(). */
export function labToCss(lab: number[]): string {
  const fy = (lab[0] + 16) / 116, fx = fy + lab[1] / 500, fz = fy - lab[2] / 200
  const inv = (t: number) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787)
  const x = inv(fx) * 0.95047, y = inv(fy), z = inv(fz) * 1.08883
  const g = (c: number) => Math.min(255, Math.max(0, Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255)))
  return `rgb(${g(3.2406 * x - 1.5372 * y - 0.4986 * z)}, ${g(-0.9689 * x + 1.8758 * y + 0.0415 * z)}, ${g(0.0557 * x - 0.204 * y + 1.057 * z)})`
}
