import { describe, expect, it } from 'vitest'
import { kopToInput, parseKop, rub, settle, defaultChips, mergeChips, type Game } from '../src/logic/model'
import { exportJson, importText, parseExport, Store } from '../src/logic/store'

const chips = defaultChips()
const stack = (n5: number) => ({ counts: { 1: n5 }, extra: 0 })
const game = (id: number, ends: number[]): Game => ({
  id, title: 'Игра ' + id, rateKop: 100, chips, phase: 'COUNTING', proportional: false,
  players: ends.map((e, i) => ({ id: i + 1, name: 'И' + i, start: stack(100), rebuys: [], end: stack(e) })),
})

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null } setItem(k: string, v: string) { this.m.set(k, v) } }

describe('деньги', () => {
  it('рубли и ввод курса', () => {
    expect(rub(123456789)).toBe('1 234 567,89 ₽')
    expect(rub(-500)).toBe('−5 ₽')
    expect(kopToInput(100)).toBe('1')
    expect(kopToInput(150)).toBe('1.5')
    expect(kopToInput(100000)).toBe('1000')
    expect(parseKop('2,5')).toBe(250)
    expect(parseKop('0')).toBeNull()
    expect(parseKop('abc')).toBeNull()
  })
  it('выплаты по копейке в сумме дают депозит', () => {
    const g = game(1, [100, 100, 101])
    const p = settle(g)!
    expect(p.reduce((s, x) => s + x.payoutKop, 0)).toBe(500 * 100 * 3)
  })
})

describe('набор фишек', () => {
  it('id фишек игры сохраняются', () => {
    const g = game(1, [1])
    const lib = [{ ...chips[1], id: 9 }, { ...chips[0], id: 7 }]
    expect(mergeChips(g, lib).map(c => c.id)).toEqual([2, 1])
  })
})

describe('экспорт и импорт', () => {
  it('формат Android читается и пишется', () => {
    const android = '{"app":"PokerTools","format":1,"games":[{"id":1765600000000,"title":"Игра","rate":100,"phase":"FINISHED","proportional":false,"chips":[{"id":1,"name":"Красная","value":5,"color":-3790808}],"players":[{"id":1,"name":"А","start":{"counts":{"1":10},"extra":0},"rebuys":[{"counts":{"1":5},"extra":0}],"end":{"counts":{"1":15},"extra":0}}]}]}'
    const games = parseExport(android)!
    expect(games[0].players[0].rebuys[0].counts[1]).toBe(5)
    expect(parseExport(exportJson(games))).toEqual(games)
  })
  it('импорт добавляет только отсутствующие игры', () => {
    const store = new Store(new Mem())
    store.importGames([game(1, [1]), game(3, [1])])
    store.update(1, g => ({ ...g, title: 'Своя' }))
    const r = store.importGames([game(1, [1]), game(2, [1])])
    expect(r).toEqual({ added: 1, skipped: 1 })
    expect(store.games.map(g => g.id)).toEqual([3, 2, 1])
    expect(store.find(1)!.title).toBe('Своя')
    expect(importText(r)).toBe('Добавлено: 1 игра. Уже были на телефоне: 1 игра.')
  })
  it('чужой файл не принимается', () => {
    expect(parseExport('{"a":1}')).toBeNull()
    expect(parseExport('не json')).toBeNull()
  })
})
