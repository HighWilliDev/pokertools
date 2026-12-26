import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import {
  allCounted, balanced, depositKop, endUnits, invested, investedUnits, kopToInput, parseKop, PHASE_TITLE, rub, settle, shareText, signedRub, stackTotal, unbreakable,
  type Game, type Phase, type Player,
} from '../logic/model'
import { exportJson, importText, parseExport, Store } from '../logic/store'
import { shareFile } from '../vision/photo'
import { CalibrationScreen, ChipsScreen } from './ChipsScreens'
import { Confirm, Dialog, Felt, Page, Panel, Toast } from './components'
import { infographicFile } from './infographic'
import { PokerHands } from './PokerHands'
import { StackScreen } from './StackScreen'

declare const __APP_VERSION__: string

type Route =
  | { to: 'home' }
  | { to: 'game'; id: number }
  | { to: 'stack'; id: number; player: number; kind: string; index: number }
  | { to: 'chips'; id: number }
  | { to: 'calib'; id: number }

/** Имя файла игры: «PokerTools Игра 13.12.2026 11-30.json» (без символов, запрещённых в именах файлов). */
const fileName = (title: string) => ('PokerTools ' + title).replace(/[\\/:*?"<>|]+/g, '-').trim() + '.json'

async function shareGamesFile(games: Game[], title: string) {
  await shareFile(new File([exportJson(games)], fileName(title), { type: 'application/json' }))
}

async function shareGameText(g: Game, toast: (t: string) => void) {
  const text = shareText(g)
  if (navigator.share) {
    try {
      await navigator.share({ title: g.title, text })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  await navigator.clipboard?.writeText(text)
  toast('Текст скопирован')
}

async function shareGameImage(g: Game, toast: (t: string) => void) {
  try {
    await shareFile(await infographicFile(g))
  } catch {
    toast('Не удалось создать картинку')
  }
}

/** «Поделиться игрой»: итоги картинкой или текстом, либо файлом игры для импорта на другом телефоне. */
function ShareDialog({ game, toast, onClose }: { game: Game; toast: (t: string) => void; onClose: () => void }) {
  const run = (f: () => unknown) => () => {
    onClose()
    f()
  }
  return (
    <Dialog
      title="Поделиться игрой"
      onClose={onClose}
      actions={
        <button class="text-btn" onClick={onClose}>
          Отмена
        </button>
      }
    >
      <div class="column">
        <button class="btn wide" onClick={run(() => shareGameImage(game, toast))}>
          Результаты картинкой
        </button>
        <button class="btn outlined wide" onClick={run(() => shareGameText(game, toast))}>
          Результаты текстом
        </button>
        <button class="btn outlined wide" onClick={run(() => shareGamesFile([game], game.title).catch(() => toast('Не удалось сохранить файл')))}>
          {/* Скобки неразрывные: не влезло в строку — переносится «(для импорта)» целиком */}
          Файлом игры {'(для\u00A0импорта)'}
        </button>
        <p class="muted small">Файл игры открывается в PokerTools на другом телефоне — Android или iPhone — через «Импорт игр»: игра добавится, ничего не удалив.</p>
      </div>
    </Dialog>
  )
}

export function App() {
  const store = useMemo(() => new Store(), [])
  const [, refresh] = useReducer((n: number, _: number) => n + 1, 0)
  useEffect(() => {
    const off = store.subscribe(() => refresh(0))
    return () => {
      off()
    }
  }, [store])
  const [route, setRoute] = useState<Route>({ to: 'home' })
  const [toastText, setToast] = useState<string | null>(null)
  const toast = (t: string) => setToast(t)
  useEffect(() => {
    if (!toastText) return
    const id = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(id)
  }, [toastText])
  useEffect(() => window.scrollTo(0, 0), [route])

  const game = 'id' in route ? store.find(route.id) : undefined
  const toGame = () => setRoute(game ? { to: 'game', id: game.id } : { to: 'home' })
  let screen
  if (route.to === 'chips') screen = <ChipsScreen store={store} onBack={toGame} onCalibrate={() => setRoute({ to: 'calib', id: route.id })} />
  else if (route.to === 'calib') screen = <CalibrationScreen store={store} onBack={() => setRoute({ to: 'chips', id: route.id })} toast={toast} />
  else if (!game) screen = <HomeScreen store={store} toast={toast} onChips={() => setRoute({ to: 'chips', id: 0 })} onOpen={id => setRoute({ to: 'game', id })} />
  else if (route.to === 'stack')
    screen = <StackScreen store={store} game={game} playerId={route.player} kind={route.kind} index={route.index} onDone={toGame} toast={toast} />
  else
    screen = (
      <GameScreen
        store={store}
        game={game}
        toast={toast}
        onBack={() => setRoute({ to: 'home' })}
        onChips={() => setRoute({ to: 'chips', id: game.id })}
        onStack={(player, kind, index) => setRoute({ to: 'stack', id: game.id, player, kind, index })}
      />
    )
  return (
    <>
      {screen}
      {toastText && <Toast text={toastText} onClose={() => setToast(null)} />}
    </>
  )
}

function HomeScreen({ store, toast, onChips, onOpen }: { store: Store; toast: (t: string) => void; onChips: () => void; onOpen: (id: number) => void }) {
  const [deleting, setDeleting] = useState<Game | null>(null)
  const [about, setAbout] = useState(false)
  const [sharing, setSharing] = useState<Game | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const importFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement
    const f = input.files?.[0]
    input.value = ''
    if (!f) return
    const games = parseExport(await f.text())
    if (!games) return toast('Это не файл игр PokerTools.')
    toast(importText(store.importGames(games)))
  }

  return (
    <>
      <Page title="PokerTools" onTitle={() => setAbout(true)}>
        <Felt>
          <h2 class="headline">Покерные партии</h2>
          <button class="btn" onClick={() => onOpen(store.create().id)}>
            + Новая игра
          </button>
        </Felt>
        <button class="btn outlined wide" onClick={onChips}>
          Фишки и калибровка
        </button>
        {store.games.length === 0 && <p>Сохранённых игр пока нет.</p>}
        {store.games.map(g => (
          <section class="card clickable" onClick={() => onOpen(g.id)}>
            <div class="label">{PHASE_TITLE[g.phase]}</div>
            <div class="game-title">{g.title}</div>
            <div>
              Игроков: {g.players.length} · депозит {rub(depositKop(g))}
            </div>
            <div class="row" onClick={e => e.stopPropagation()}>
              <button class="btn tonal" onClick={() => onOpen(g.id)}>
                Открыть
              </button>
              <span class="grow" />
              <button class="icon-btn" aria-label="Поделиться" onClick={() => setSharing(g)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z" />
                </svg>
              </button>
              <button class="icon-btn danger" aria-label="Удалить" onClick={() => setDeleting(g)}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                </svg>
              </button>
            </div>
          </section>
        ))}
        <div class="row">
          <button class="btn outlined grow" onClick={() => file.current?.click()}>
            Импорт игр
          </button>
          <button class="btn outlined grow" disabled={store.games.length === 0} onClick={() => shareGamesFile(store.games, 'все игры').catch(() => toast('Не удалось сохранить файл'))}>
            Экспорт всех
          </button>
          <input ref={file} type="file" accept=".json,application/json,text/plain" hidden onChange={importFile} />
        </div>
      </Page>
      {about && (
        <Dialog
          title="PokerTools"
          onClose={() => setAbout(false)}
          actions={
            <button class="text-btn" onClick={() => setAbout(false)}>
              Понятно
            </button>
          }
        >
          Версия V4 для iPhone (сборка {__APP_VERSION__})
        </Dialog>
      )}
      {sharing && <ShareDialog game={sharing} toast={toast} onClose={() => setSharing(null)} />}
      {deleting && (
        <Confirm
          text={`Удалить «${deleting.title}»?`}
          onYes={() => {
            store.delete(deleting.id)
            setDeleting(null)
          }}
          onNo={() => setDeleting(null)}
        />
      )}
    </>
  )
}

function GameScreen({ store, game, toast, onBack, onChips, onStack }: { store: Store; game: Game; toast: (t: string) => void; onBack: () => void; onChips: () => void; onStack: (p: number, kind: string, index: number) => void }) {
  const [name, setName] = useState('')
  const [title, setTitle] = useState(game.title)
  const [rate, setRate] = useState(kopToInput(game.rateKop))
  const [hands, setHands] = useState(false)
  const [removing, setRemoving] = useState<Player | null>(null)
  const [sharing, setSharing] = useState(false)
  const [removingRebuy, setRemovingRebuy] = useState<[number, number] | null>(null)
  const counting = game.phase === 'COUNTING' || game.phase === 'FINISHED'
  const money = (s: Player['start']) => rub(stackTotal(s, game.chips) * game.rateKop)
  const setPhase = (phase: Phase) => store.update(game.id, g => ({ ...g, phase }))

  const addPlayer = () => {
    const newName = name.trim()
    if (!newName) return
    store.update(game.id, g => ({ ...g, proportional: false, players: [...g.players, { id: Math.max(0, ...g.players.map(p => p.id)) + 1, name: newName, start: { counts: {}, extra: 0 }, rebuys: [], end: null }] }))
    setName('')
    ;(document.activeElement as HTMLElement | null)?.blur()
  }

  const ready = game.players.length >= 2 && game.players.every(p => stackTotal(p.start, game.chips) > 0)
  return (
    <>
      <Page title={PHASE_TITLE[game.phase]} onBack={onBack} onTitle={game.phase === 'PLAYING' ? () => setHands(true) : undefined}>
        <Felt>
          <div class="label gold">Общий депозит</div>
          <div class="headline">{rub(depositKop(game))}</div>
          <div>Фишек в игре на {investedUnits(game)} ед.</div>
        </Felt>
        <div class="row">
          <label class="setting grow">
            <span>Название</span>
            <input
              value={title}
              onInput={e => {
                const v = e.currentTarget.value
                setTitle(v)
                store.update(game.id, g => ({ ...g, title: v }))
              }}
            />
          </label>
          <label class={'setting rate' + (parseKop(rate) == null ? ' invalid' : '')}>
            <span>₽ за ед.</span>
            <input
              inputMode="decimal"
              value={rate}
              onInput={e => {
                const v = e.currentTarget.value
                setRate(v)
                const kop = parseKop(v)
                if (kop != null) store.update(game.id, g => ({ ...g, rateKop: kop }))
              }}
            />
          </label>
        </div>
        <button class="btn outlined wide" onClick={onChips}>
          Набор фишек: цвета и номиналы
        </button>
        {game.players.map(p => (
          <Panel>
            <div class="row">
              <div class="grow">
                <div class="player-name">{p.name}</div>
                <div class="muted">Всего внесено: {rub(invested(p, game.chips) * game.rateKop)}</div>
              </div>
              <button class="text-btn muted" onClick={() => setRemoving(p)}>
                Убрать
              </button>
            </div>
            <button class="btn container wide" onClick={() => onStack(p.id, 'start', 0)}>
              Начальный стек: {unbreakable(`${stackTotal(p.start, game.chips)} = ${money(p.start)}`)}
            </button>
            {p.rebuys.map((r, i) => (
              <div class="row">
                <button class="text-btn grow" onClick={() => onStack(p.id, 'rebuy', i)}>
                  Докуп {i + 1}: {money(r)}
                </button>
                <button class="text-btn" aria-label="Удалить докуп" onClick={() => setRemovingRebuy([p.id, i])}>
                  ✕
                </button>
              </div>
            ))}
            {game.phase !== 'SETUP' && (
              <button class="btn outlined" onClick={() => onStack(p.id, 'rebuy', -1)}>
                + Докупить фишки
              </button>
            )}
            {counting && (
              <button class="btn" onClick={() => onStack(p.id, 'end', 0)}>
                {p.end ? `Финальный стек: ${unbreakable(`${stackTotal(p.end, game.chips)} = ${money(p.end)}`)}` : 'Ввести финальный стек'}
              </button>
            )}
          </Panel>
        ))}
        <div class="row">
          <label class="field grow">
            <span>Новый игрок</span>
            <input value={name} enterKeyHint="done" onInput={e => setName(e.currentTarget.value)} onKeyDown={e => e.key === 'Enter' && addPlayer()} />
          </label>
          <button class="btn" disabled={!name.trim()} onClick={addPlayer}>
            Добавить
          </button>
        </div>
        {game.phase === 'SETUP' && (
          <>
            {!ready && <p>Для начала нужны минимум 2 игрока с непустыми стеками.</p>}
            <button class="btn wide" disabled={!ready} onClick={() => setPhase('PLAYING')}>
              Начать игру
            </button>
          </>
        )}
        {game.phase === 'PLAYING' && (
          <button class="btn wide" onClick={() => setPhase('COUNTING')}>
            Закончить игру и посчитать стеки
          </button>
        )}
        {counting && <Results store={store} game={game} />}
        {game.phase === 'COUNTING' && (
          <button class="text-btn" onClick={() => setPhase('PLAYING')}>
            Вернуться к игре
          </button>
        )}
        <div class="row">
          <button class="btn outlined grow" onClick={() => setSharing(true)}>
            Поделиться
          </button>
          <button class="btn outlined grow" onClick={() => shareGamesFile([game], game.title).catch(() => toast('Не удалось сохранить файл'))}>
            Файлом игры
          </button>
        </div>
      </Page>
      {sharing && <ShareDialog game={game} toast={toast} onClose={() => setSharing(false)} />}
      {hands && game.phase === 'PLAYING' && <PokerHands onClose={() => setHands(false)} />}
      {removing && (
        <Confirm
          text={`Убрать игрока «${removing.name}» вместе с его взносами?`}
          onYes={() => {
            store.update(game.id, g => ({ ...g, proportional: false, players: g.players.filter(p => p.id !== removing.id) }))
            setRemoving(null)
          }}
          onNo={() => setRemoving(null)}
        />
      )}
      {removingRebuy && (
        <Confirm
          text="Удалить этот докуп?"
          onYes={() => {
            const [pid, idx] = removingRebuy
            store.update(game.id, g => ({ ...g, proportional: false, players: g.players.map(p => (p.id === pid ? { ...p, rebuys: p.rebuys.filter((_, i) => i !== idx) } : p)) }))
            setRemovingRebuy(null)
          }}
          onNo={() => setRemovingRebuy(null)}
        />
      )}
    </>
  )
}

function Results({ store, game }: { store: Store; game: Game }) {
  if (!allCounted(game))
    return (
      <>
        <h2>Расчёт</h2>
        <p>Введите финальные стеки всех игроков (у проигравшего всё сохраните пустой стек).</p>
      </>
    )
  const result = settle(game)
  if (!result)
    return (
      <>
        <h2>Расчёт</h2>
        <p>Сумма финальных стеков равна нулю, расчёт невозможен.</p>
      </>
    )
  const diff = endUnits(game) - investedUnits(game)
  return (
    <>
      <h2>Расчёт</h2>
      {!balanced(game) && (
        <>
          <p class="error">
            Фишки не сходятся: выдано {investedUnits(game)}, посчитано {endUnits(game)} (разница {diff}). Проверьте стеки или подтвердите пропорциональный расчёт.
          </p>
          <label class="check">
            <input type="checkbox" checked={game.proportional} onChange={e => store.update(game.id, g => ({ ...g, proportional: e.currentTarget.checked }))} />
            Разделить депозит пропорционально стекам
          </label>
        </>
      )}
      {(balanced(game) || game.proportional) && (
        <>
          {result.map(it => (
            <section class="card">
              <div class="player-name">
                {it.player.name} получает {rub(it.payoutKop)}
              </div>
              <div>
                Внесено {rub(it.investedKop)} · итог {signedRub(it.payoutKop - it.investedKop)}
              </div>
            </section>
          ))}
          {game.phase === 'COUNTING' && (
            <button class="btn wide" onClick={() => store.update(game.id, g => ({ ...g, phase: 'FINISHED' }))}>
              Сохранить завершённую игру
            </button>
          )}
        </>
      )}
    </>
  )
}
