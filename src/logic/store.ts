// Хранение на телефоне (localStorage Safari) в том же JSON, что games.json Android-версии, и файл обмена играми.
import { dateText, defaultLibrary, INITIAL_COLOR, mergeChips, sameChips, type Chip, type Game, type LibraryChip, type Phase, type Player, type Stack } from './model'

const GAMES = 'pokertools.games'
const LIBRARY = 'pokertools.library'
export const EXPORT_APP = 'PokerTools'
export const EXPORT_FORMAT = 1

// ---------- JSON (формат Android) ----------

const stackJson = (s: Stack) => ({ counts: Object.fromEntries(Object.entries(s.counts).map(([k, v]) => [String(k), v])), extra: s.extra })

function stackFrom(o: any): Stack {
  const counts: Record<number, number> = {}
  for (const [k, v] of Object.entries(o?.counts ?? {})) counts[Number(k)] = Number(v)
  return { counts, extra: Number(o?.extra ?? 0) }
}

export const gameJson = (g: Game) => ({
  id: g.id,
  title: g.title,
  rate: g.rateKop,
  phase: g.phase,
  proportional: g.proportional,
  chips: g.chips.map(c => ({ id: c.id, name: c.name, value: c.value, color: c.color })),
  players: g.players.map(p => ({
    id: p.id,
    name: p.name,
    start: stackJson(p.start),
    rebuys: p.rebuys.map(stackJson),
    ...(p.end ? { end: stackJson(p.end) } : {}),
  })),
})

const PHASES: Phase[] = ['SETUP', 'PLAYING', 'COUNTING', 'FINISHED']

export function gameFrom(o: any): Game {
  if (typeof o?.id !== 'number' || typeof o.title !== 'string' || !Array.isArray(o.chips) || !Array.isArray(o.players)) throw new Error('не игра')
  return {
    id: o.id,
    title: o.title,
    rateKop: Number(o.rate),
    phase: PHASES.includes(o.phase) ? o.phase : 'SETUP',
    proportional: !!o.proportional,
    chips: o.chips.map((c: any) => ({ id: Number(c.id), name: String(c.name), value: Number(c.value), color: Number(c.color) | 0 })),
    players: o.players.map((p: any): Player => ({
      id: Number(p.id),
      name: String(p.name),
      start: stackFrom(p.start),
      rebuys: (p.rebuys ?? []).map(stackFrom),
      end: p.end ? stackFrom(p.end) : null,
    })),
  }
}

/** Файл обмена: {"app": "PokerTools", "format": 1, "games": [...]} — общий с Android-версией. */
export const exportJson = (games: Game[]) => JSON.stringify({ app: EXPORT_APP, format: EXPORT_FORMAT, games: games.map(gameJson) }, null, 1)

export function parseExport(text: string): Game[] | null {
  try {
    const o = JSON.parse(text.trim())
    const list = Array.isArray(o) ? o : o?.app === EXPORT_APP && Array.isArray(o.games) ? o.games : null
    return list ? list.map(gameFrom) : null
  } catch {
    return null
  }
}

export interface ImportResult {
  added: number
  skipped: number
}

function gamesWord(n: number) {
  const m10 = n % 10, m100 = n % 100
  const w = m10 === 1 && m100 !== 11 ? 'игра' : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'игры' : 'игр'
  return `${n} ${w}`
}

export function importText(r: ImportResult): string {
  if (r.added === 0 && r.skipped === 0) return 'В файле нет игр.'
  if (r.added === 0) return `Новых игр нет: ${gamesWord(r.skipped)} уже есть на телефоне.`
  if (r.skipped === 0) return `Добавлено: ${gamesWord(r.added)}.`
  return `Добавлено: ${gamesWord(r.added)}. Уже были на телефоне: ${gamesWord(r.skipped)}.`
}

// ---------- хранилище ----------

type Listener = () => void

export class Store {
  games: Game[] = []
  library: LibraryChip[] = []
  private listeners = new Set<Listener>()

  constructor(private storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {
    try {
      const raw = storage.getItem(GAMES)
      if (raw) this.games = (JSON.parse(raw) as any[]).map(gameFrom)
    } catch {
      // повреждённые данные сохраняем отдельно, чтобы не затереть
      storage.setItem(GAMES + '.broken', storage.getItem(GAMES) ?? '')
      this.games = []
    }
    try {
      const raw = storage.getItem(LIBRARY)
      this.library = raw
        ? (JSON.parse(raw) as any[]).map(o => ({
            chip: { id: Number(o.id), name: String(o.name), value: Number(o.value), color: Number(o.color) | 0 },
            side: Array.isArray(o.side) && (o.side.length === 3 || o.side.length === 6) ? o.side.map(Number) : null,
          }))
        : defaultLibrary()
    } catch {
      this.library = defaultLibrary()
    }
    this.syncChips()
  }

  subscribe(l: Listener) {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private changed() {
    this.listeners.forEach(l => l())
  }

  find = (id: number) => this.games.find(g => g.id === id)
  chips = (): Chip[] => this.library.map(it => it.chip)

  /** Переносит общий набор фишек во все незавершённые игры. */
  syncChips() {
    let changed = false
    this.games = this.games.map(g => {
      if (g.phase === 'FINISHED') return g
      const chips = mergeChips(g, this.chips())
      if (sameChips(chips, g.chips)) return g
      changed = true
      return { ...g, chips }
    })
    if (changed) this.save()
    this.changed()
  }

  create(): Game {
    const now = Date.now()
    const game: Game = { id: now, title: 'Игра ' + dateText(now), rateKop: this.games[0]?.rateKop ?? 100, chips: this.chips(), players: [], phase: 'SETUP', proportional: false }
    this.games = [game, ...this.games]
    this.save()
    return game
  }

  update(id: number, change: (g: Game) => Game) {
    const i = this.games.findIndex(g => g.id === id)
    if (i < 0) return
    const old = this.games[i]
    let next = change(old)
    // Новый игрок получает начальный стек предыдущего.
    if (next.players.length === old.players.length + 1 && old.players.length > 0) {
      const prev = old.players[old.players.length - 1]
      next = { ...next, players: [...next.players.slice(0, -1), { ...next.players[next.players.length - 1], start: prev.start }] }
    }
    this.games = this.games.map((g, k) => (k === i ? next : g))
    this.save()
  }

  delete(id: number) {
    this.games = this.games.filter(g => g.id !== id)
    this.save()
  }

  /** Импорт только добавляет игры, которых нет (по id — времени создания); существующие не меняются. */
  importGames(incoming: Game[]): ImportResult {
    let added = 0, skipped = 0
    const games = [...this.games]
    for (const g of incoming) {
      if (games.some(x => x.id === g.id)) skipped++
      else {
        games.push(g)
        added++
      }
    }
    if (added > 0) {
      this.games = games.sort((a, b) => b.id - a.id)
      this.save()
    }
    return { added, skipped }
  }

  // ---------- набор ----------

  changeChip(id: number, edit: (it: LibraryChip) => LibraryChip) {
    this.library = this.library.map(it => (it.chip.id === id ? edit(it) : it))
    this.saveLibrary()
  }

  addChip() {
    const id = Math.max(0, ...this.library.map(it => it.chip.id)) + 1
    this.library = [...this.library, { chip: { id, name: 'Новая', value: 1000, color: INITIAL_COLOR }, side: null }]
    this.saveLibrary()
  }

  removeChip(id: number) {
    if (this.library.length <= 1) return
    this.library = this.library.filter(it => it.chip.id !== id)
    this.saveLibrary()
  }

  calibrateSides(sides: Record<number, number[]>) {
    this.library = this.library.map(it => (sides[it.chip.id] ? { ...it, side: sides[it.chip.id] } : it))
    this.saveLibrary()
  }

  resetSides() {
    this.library = this.library.map(it => ({ ...it, side: null }))
    this.saveLibrary()
  }

  resetLibrary() {
    this.library = defaultLibrary()
    this.saveLibrary()
  }

  private saveLibrary() {
    this.storage.setItem(LIBRARY, JSON.stringify(this.library.map(it => ({ ...it.chip, ...(it.side ? { side: it.side } : {}) }))))
    this.syncChips()
  }

  private save() {
    this.storage.setItem(GAMES, JSON.stringify(this.games.map(gameJson)))
    this.changed()
  }
}
