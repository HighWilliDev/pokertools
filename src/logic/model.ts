// Перенос Model.kt и Library.kt (PokerTools, Android). Деньги — в копейках (целые числа).

export interface Chip {
  id: number
  name: string
  value: number
  /** ARGB, как Int в Android (может быть отрицательным). */
  color: number
}

/** Стек: количество фишек по типам плюс сумма номиналов, введённая без разбивки. */
export interface Stack {
  counts: Record<number, number>
  extra: number
}

export interface Player {
  id: number
  name: string
  start: Stack
  rebuys: Stack[]
  end: Stack | null
}

export type Phase = 'SETUP' | 'PLAYING' | 'COUNTING' | 'FINISHED'

export const PHASE_TITLE: Record<Phase, string> = {
  SETUP: 'Подготовка',
  PLAYING: 'Идёт игра',
  COUNTING: 'Подсчёт стеков',
  FINISHED: 'Завершена',
}

export interface Game {
  id: number
  title: string
  rateKop: number
  chips: Chip[]
  players: Player[]
  phase: Phase
  proportional: boolean
}

export const emptyStack = (): Stack => ({ counts: {}, extra: 0 })

export const stackTotal = (s: Stack, chips: Chip[]) => chips.reduce((sum, c) => sum + c.value * (s.counts[c.id] ?? 0), 0) + s.extra

export const invested = (p: Player, chips: Chip[]) => stackTotal(p.start, chips) + p.rebuys.reduce((s, r) => s + stackTotal(r, chips), 0)

export const investedUnits = (g: Game) => g.players.reduce((s, p) => s + invested(p, g.chips), 0)
export const endUnits = (g: Game) => g.players.reduce((s, p) => s + (p.end ? stackTotal(p.end, g.chips) : 0), 0)
export const depositKop = (g: Game) => investedUnits(g) * g.rateKop
export const allCounted = (g: Game) => g.players.length > 0 && g.players.every(p => p.end != null)
export const balanced = (g: Game) => endUnits(g) === investedUnits(g)

export interface Payout {
  player: Player
  investedKop: number
  payoutKop: number
}

/**
 * Депозит делится пропорционально финальным стекам; остаток раздаётся по копейке (метод наибольших
 * остатков), поэтому сумма выплат всегда равна депозиту. BigInt — как BigInteger в Android.
 */
export function settle(g: Game): Payout[] | null {
  const total = endUnits(g)
  if (!allCounted(g) || total <= 0) return null
  const deposit = BigInt(depositKop(g))
  const parts = g.players.map(p => {
    const v = deposit * BigInt(stackTotal(p.end!, g.chips))
    return { q: v / BigInt(total), r: v % BigInt(total) }
  })
  const pay = parts.map(p => Number(p.q))
  let left = depositKop(g) - pay.reduce((a, b) => a + b, 0)
  const order = parts.map((_, i) => i).sort((a, b) => (parts[b].r > parts[a].r ? 1 : parts[b].r < parts[a].r ? -1 : 0))
  for (const i of order) {
    if (left <= 0) break
    pay[i] += 1
    left--
  }
  return g.players.map((p, i) => ({ player: p, investedKop: invested(p, g.chips) * g.rateKop, payoutKop: pay[i] }))
}

export const defaultChips = (): Chip[] => [
  { id: 1, name: 'Красная', value: 5, color: 0xffc62828 | 0 },
  { id: 2, name: 'Зелёная', value: 25, color: 0xff2e7d32 | 0 },
  { id: 3, name: 'Синяя', value: 50, color: 0xff1565c0 | 0 },
  { id: 4, name: 'Чёрная', value: 100, color: 0xff212121 | 0 },
]

const NBSP = ' '

export function rub(kop: number): string {
  const a = Math.abs(kop)
  const whole = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  const frac = a % 100 === 0 ? '' : ',' + String(a % 100).padStart(2, '0')
  return (kop < 0 ? '−' : '') + whole + frac + ' ₽'
}

export const signedRub = (kop: number) => (kop > 0 ? '+' : '') + rub(kop)
export const unbreakable = (t: string) => t.replace(/ /g, NBSP)

export function kopToInput(kop: number): string {
  const s = (kop / 100).toFixed(2)
  return s.replace(/\.?0+$/, '')
}

export function parseKop(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(t) && !/^\.\d+$/.test(t)) return null
  const v = Number(t)
  if (!(v > 0) || v > 1_000_000) return null
  const kop = Math.round(v * 100 + 1e-9)
  return kop > 0 ? kop : null
}

export function dateText(time: number): string {
  const d = new Date(time)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export function shareText(g: Game): string {
  const lines: string[] = ['♠ ' + g.title]
  const date = dateText(g.id)
  if (!g.title.includes(date)) lines.push(date)
  lines.push('Общий депозит: ' + rub(depositKop(g)), '')
  const result = settle(g)
  if (result == null) {
    lines.push('Игра ещё не рассчитана.')
    for (const p of g.players) lines.push(p.name + ': внесено ' + rub(invested(p, g.chips) * g.rateKop))
  } else {
    for (const it of [...result].sort((a, b) => b.payoutKop - b.investedKop - (a.payoutKop - a.investedKop)))
      lines.push(`${it.player.name}: получает ${rub(it.payoutKop)} (внесено ${rub(it.investedKop)}, итог ${signedRub(it.payoutKop - it.investedKop)})`)
    if (!balanced(g)) lines.push('', 'Фишки не сошлись, депозит распределён пропорционально стекам.')
  }
  return lines.join('\n') + '\n'
}

// ---------- общий набор фишек ----------

/** Фишка набора; side — эталонный цвет по калибровке (боковина L*a*b* и, если есть, грань). */
export interface LibraryChip {
  chip: Chip
  side: number[] | null
}

const violet: Chip = { id: 5, name: 'Светло-фиолетовая', value: 500, color: 0xffb96e9b | 0 }
export const INITIAL_COLOR = 0xfff9a825 | 0
export const defaultLibrary = (): LibraryChip[] => [...defaultChips(), violet].map(chip => ({ chip, side: null }))

/** Настройки для фишки игры: по номиналу, при совпадении номиналов по названию. */
export function matchLibrary(items: LibraryChip[], chip: Chip): LibraryChip | undefined {
  const same = items.filter(it => it.chip.value === chip.value)
  return same.find(it => it.chip.name === chip.name) ?? same[0]
}

/** Набор незавершённой игры после изменения общего: id сохраняются, фишки из стеков не удаляются. */
export function mergeChips(g: Game, library: Chip[]): Chip[] {
  const free = [...g.chips]
  let next = Math.max(0, ...g.chips.map(c => c.id)) + 1
  const merged = library.map(chip => {
    const old = free.find(c => c.value === chip.value && c.name === chip.name) ?? free.find(c => c.value === chip.value)
    if (old) {
      free.splice(free.indexOf(old), 1)
      return { ...chip, id: old.id }
    }
    return { ...chip, id: next++ }
  })
  const used = free.filter(chip =>
    g.players.some(p => [p.start, ...p.rebuys, ...(p.end ? [p.end] : [])].some(s => (s.counts[chip.id] ?? 0) > 0)),
  )
  return [...merged, ...used]
}

const sameChips = (a: Chip[], b: Chip[]) => a.length === b.length && a.every((c, i) => c.id === b[i].id && c.name === b[i].name && c.value === b[i].value && c.color === b[i].color)
export { sameChips }
