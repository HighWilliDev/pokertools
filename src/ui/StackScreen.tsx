import { useState } from 'preact/hooks'
import { matchLibrary, rub, stackTotal, type Chip, type Game, type Stack } from '../logic/model'
import type { Store } from '../logic/store'
import { countStacks, markup, shareDebugPhoto } from '../vision/photo'
import { angleOf, layoutText, recognize, type Recognition, type Shot, type StackColumn } from '../vision/v4'
import { ChipRow, Dialog, Page, Panel, Step } from './components'
import { usePhotoSource } from './PhotoSource'

const NB = (t: string) => t.replace(/ /g, ' ')

export function StackScreen({ store, game, playerId, kind, index, onDone, toast }: { store: Store; game: Game; playerId: number; kind: string; index: number; onDone: () => void; toast: (t: string) => void }) {
  const player = game.players.find(p => p.id === playerId)
  const initial: Stack = (kind === 'start' ? player?.start : kind === 'end' ? player?.end : player?.rebuys[index]) ?? { counts: {}, extra: 0 }
  const [counts, setCounts] = useState<Record<number, number>>({ ...initial.counts })
  const [extra, setExtra] = useState(initial.extra === 0 ? '' : String(initial.extra))
  const [help, setHelp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ rec: Recognition; preview: string; photo: HTMLCanvasElement; shot: Shot | null } | null>(null)
  const [applied, setApplied] = useState<string | null>(null)

  const photo = usePhotoSource(async (canvas, shot) => {
    setBusy(true)
    setResult(null)
    setApplied(null)
    const sides: Record<number, number[]> = {}
    for (const chip of game.chips) {
      const side = matchLibrary(store.library, chip)?.side
      if (side) sides[chip.id] = side
    }
    try {
      const stacks = await countStacks(canvas, angleOf(shot))
      const rec = recognize(stacks, shot, game.chips, sides)
      setResult({ rec, shot, photo: canvas, preview: markup(canvas, stacks, stacks.map((_, i) => String(i + 1))) })
    } catch {
      toast('Не удалось распознать снимок')
    } finally {
      setBusy(false)
    }
  }, toast)

  if (!player) return null
  const stack: Stack = { counts: Object.fromEntries(Object.entries(counts).filter(([, v]) => v > 0)), extra: Number(extra) || 0 }
  const total = stackTotal(stack, game.chips)
  const set = (id: number, v: number) => setCounts({ ...counts, [id]: Math.max(0, Math.min(9999, v)) })

  const save = () => {
    store.update(game.id, g => ({
      ...g,
      proportional: false,
      players: g.players.map(p => {
        if (p.id !== playerId) return p
        if (kind === 'start') return { ...p, start: stack }
        if (kind === 'end') return { ...p, end: stack }
        return index < 0 ? { ...p, rebuys: [...p.rebuys, stack] } : { ...p, rebuys: p.rebuys.map((r, i) => (i === index ? stack : r)) }
      }),
    }))
    onDone()
  }

  const what = kind === 'start' ? 'начальный стек' : kind === 'end' ? 'финальный стек' : 'докуп'
  return (
    <>
      <Page
        title={`${player.name}: ${what}`}
        onBack={onDone}
        actions={
          <button class="icon-btn" aria-label="Как сфотографировать фишки" onClick={() => setHelp(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
            </svg>
          </button>
        }
        bottom={
          <>
            <div class="total">Итого: {total} ед. = {NB(rub(total * game.rateKop))}</div>
            <button class="btn wide" disabled={kind === 'rebuy' && total <= 0} onClick={save}>
              Сохранить
            </button>
          </>
        }
      >
        <Panel>{photo.buttons(!busy)}</Panel>
        {busy && <div class="progress" />}
        {result && (
          <>
            <ResultPanel
              key={result.preview}
              result={result.rec}
              preview={result.preview}
              chips={game.chips}
              rateKop={game.rateKop}
              onApply={found => {
                setCounts(found)
                setExtra('')
                setApplied(result.preview)
                setResult(null)
              }}
            />
            <button
              class="text-btn"
              onClick={() => shareDebugPhoto(result.photo, layoutText(result.rec.columns, game.chips), result.shot).catch(() => toast('Не удалось сохранить снимок'))}
            >
              Отправить снимок для отладки
            </button>
          </>
        )}
        {!result && applied && <img class="preview" src={applied} alt="Снимок с результатом распознавания" />}
        <p>Количество фишек, которое будет сохранено:</p>
        {game.chips.map(chip => {
          const n = counts[chip.id] ?? 0
          return (
            <ChipRow chip={chip}>
              <Step label="−" onClick={() => set(chip.id, n - 1)} />
              <input
                class="count"
                inputMode="numeric"
                placeholder="0"
                value={n === 0 ? '' : String(n)}
                onInput={e => set(chip.id, Number((e.currentTarget.value.match(/\d/g) ?? []).join('').slice(0, 4)) || 0)}
              />
              <Step label="+" onClick={() => set(chip.id, n + 1)} />
            </ChipRow>
          )
        })}
        <label class="field">
          <span>Дополнительно суммой номиналов (без фишек)</span>
          <input inputMode="numeric" value={extra} onInput={e => setExtra((e.currentTarget.value.match(/\d/g) ?? []).join('').slice(0, 9))} />
        </label>
      </Page>
      {photo.overlay}
      {help && (
        <Dialog
          title="Как сфотографировать фишки"
          onClose={() => setHelp(false)}
          actions={
            <button class="text-btn" onClick={() => setHelp(false)}>
              Понятно
            </button>
          }
        >
          <p>Сложите фишки по номиналам в ровные стопки в один ряд, с промежутками в палец.</p>
          <p>
            Снимайте сверху-сбоку, под углом 20–25° к столу, держа телефон горизонтально: камера приложения показывает угол, держите его в зелёной зоне и горизонт ровно. Все стопки в кадре
            целиком, от сукна до верхней фишки. Без вспышки.
          </p>
          <p>Номинал определяется по цвету фишек: один раз откалибруйте набор по снимку под тем же углом в «Фишки и калибровка».</p>
        </Dialog>
      )}
    </>
  )
}

function ResultPanel({ result, preview, chips, rateKop, onApply }: { result: Recognition; preview: string; chips: Chip[]; rateKop: number; onApply: (c: Record<number, number>) => void }) {
  const [choices, setChoices] = useState<StackColumn[]>(result.columns)
  const [menu, setMenu] = useState(-1)
  const counts: Record<number, number> = {}
  for (const c of choices) counts[c.chipId] = (counts[c.chipId] ?? 0) + c.count
  const total = stackTotal({ counts, extra: 0 }, chips)
  const change = (i: number, c: StackColumn) => setChoices(choices.map((x, k) => (k === i ? c : x)))
  return (
    <Panel>
      <h2>Результат распознавания</h2>
      <img class="preview" src={preview} alt="Снимок с результатом распознавания" />
      {result.problem || result.columns.length === 0 ? (
        <p class="error">{result.problem ?? 'Стопки не найдены.'}</p>
      ) : (
        <>
          {result.notice && <p class="muted">{result.notice}</p>}
          <div class="total">На фото: {total} ед. = {NB(rub(total * rateKop))}</div>
          <button class="btn wide" onClick={() => onApply(counts)}>
            Использовать результат
          </button>
          {choices.map((choice, i) => {
            const chip = chips.find(c => c.id === choice.chipId)!
            return (
              <div class="result-row">
                <span class="stacktag">{i + 1}</span>
                <ChipRow
                  chip={chip}
                  denomination={
                    <span class="menu-anchor">
                      <button class="text-btn small" onClick={() => setMenu(menu === i ? -1 : i)}>
                        {chip.value} ▾
                      </button>
                      {menu === i && (
                        <div class="menu">
                          {chips.map(o => (
                            <button
                              onClick={() => {
                                change(i, { ...choice, chipId: o.id })
                                setMenu(-1)
                              }}
                            >
                              {o.name} · {o.value}
                            </button>
                          ))}
                        </div>
                      )}
                    </span>
                  }
                >
                  <Step label="−" disabled={choice.count <= 0} onClick={() => change(i, { ...choice, count: choice.count - 1 })} />
                  <span class="bigcount">{choice.count}</span>
                  <Step label="+" onClick={() => change(i, { ...choice, count: choice.count + 1 })} />
                </ChipRow>
              </div>
            )
          })}
        </>
      )}
    </Panel>
  )
}
