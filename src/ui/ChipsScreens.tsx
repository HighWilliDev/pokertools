import { useState } from 'preact/hooks'
import type { Chip } from '../logic/model'
import type { Store } from '../logic/store'
import { countStacks, markup } from '../vision/photo'
import { angleOf, calibrate, labToCss, type Calibration } from '../vision/v4'
import { ChipDot, Confirm, Page, Panel } from './components'
import { usePhotoSource } from './PhotoSource'

const PALETTE = [0xffc62828, 0xff2e7d32, 0xff1565c0, 0xff212121, 0xffb96e9b, 0xfff9a825, 0xff6a1b9a, 0xffef6c00, 0xffe8e8e8, 0xff757575].map(c => c | 0)

/** Общий набор фишек: редактирование и переход к калибровке. */
export function ChipsScreen({ store, onBack, onCalibrate }: { store: Store; onBack: () => void; onCalibrate: () => void }) {
  const [removing, setRemoving] = useState<Chip | null>(null)
  const [reset, setReset] = useState(0)
  const items = store.library
  const calibrated = items.filter(it => it.side != null).length
  return (
    <>
      <Page title="Фишки и калибровка" onBack={onBack}>
        <p class="muted">
          Набор общий для всех игр. Изменения применяются к новым и незавершённым играм; номиналы завершённых игр не меняются. Нажатие на кружок меняет цвет из палитры.
        </p>
        <p>
          {calibrated === items.length
            ? 'Набор откалиброван.'
            : calibrated === 0
              ? 'Набор не откалиброван: номинал на фото определяется по цвету палитры, это менее надёжно.'
              : `Откалибровано: ${calibrated} из ${items.length} фишек.`}
        </p>
        <button class="btn wide" onClick={onCalibrate}>
          Калибровка набора
        </button>
        {items.map(it => (
          <ChipCard key={`${it.chip.id}-${reset}`} store={store} chip={it.chip} side={it.side} canRemove={items.length > 1} onRemove={() => setRemoving(it.chip)} />
        ))}
        <button class="btn outlined wide" onClick={() => store.addChip()}>
          + Добавить фишку
        </button>
        <button
          class="text-btn"
          onClick={() => {
            store.resetLibrary()
            setReset(reset + 1)
          }}
        >
          Вернуть стандартный набор
        </button>
      </Page>
      {removing && (
        <Confirm
          text={`Удалить фишку «${removing.name} ${removing.value}» из набора?`}
          onYes={() => {
            store.removeChip(removing.id)
            setRemoving(null)
          }}
          onNo={() => setRemoving(null)}
        />
      )}
    </>
  )
}

function ChipCard({ store, chip, side, canRemove, onRemove }: { store: Store; chip: Chip; side: number[] | null; canRemove: boolean; onRemove: () => void }) {
  const [name, setName] = useState(chip.name)
  const [value, setValue] = useState(String(chip.value))
  const edit = (e: (c: Chip) => Chip) => store.changeChip(chip.id, it => ({ ...it, chip: e(it.chip) }))
  return (
    <section class="card">
      <div class="row">
        <button class="dot-btn" aria-label="Сменить цвет" onClick={() => edit(c => ({ ...c, color: PALETTE[(PALETTE.indexOf(c.color) + 1) % PALETTE.length] }))}>
          <ChipDot color={chip.color} />
        </button>
        <label class="field grow">
          <span>Цвет</span>
          <input
            value={name}
            onInput={e => {
              const v = e.currentTarget.value
              setName(v)
              edit(c => ({ ...c, name: v }))
            }}
          />
        </label>
        <label class="field narrow">
          <span>Номинал</span>
          <input
            inputMode="numeric"
            value={value}
            onInput={e => {
              const v = (e.currentTarget.value.match(/\d/g) ?? []).join('').slice(0, 7)
              setValue(v)
              const n = Number(v)
              if (n > 0) edit(c => ({ ...c, value: n }))
            }}
          />
        </label>
      </div>
      <div class="row">
        {side && <ChipDot css={labToCss(side)} />}
        <span class="small grow">{side ? 'Цвет записан' : 'Цвет не записан'}</span>
        <button class="text-btn" disabled={!canRemove} onClick={onRemove}>
          Удалить
        </button>
      </div>
    </section>
  )
}

/** Калибровка набора по снимку под углом 20–25°: по стопке каждой фишки слева направо. */
export function CalibrationScreen({ store, onBack, toast }: { store: Store; onBack: () => void; toast: (t: string) => void }) {
  const chips = store.chips()
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<{ cal: Calibration; preview: string } | null>(null)
  const [message, setMessage] = useState('')
  const photo = usePhotoSource(async (canvas, shot) => {
    setBusy(true)
    setFound(null)
    setMessage('')
    try {
      const stacks = await countStacks(canvas, angleOf(shot))
      const cal = calibrate(stacks, chips)
      const labels = cal.problem ? stacks.map((_, i) => String(i + 1)) : chips.map(c => String(c.value))
      setFound({ cal, preview: markup(canvas, stacks, labels) })
    } catch {
      toast('Не удалось распознать снимок')
    } finally {
      setBusy(false)
    }
  }, toast)
  return (
    <>
      <Page title="Калибровка набора" onBack={onBack}>
        <p>Приложение запомнит цвет каждой фишки набора и по нему будет определять номинал стопки.</p>
        <h2>Как снимать:</h2>
        <ol class="steps">
          <li>
            Поставьте на сукно по одной ровной стопке из 3–5 фишек каждого номинала — всего {chips.length} стопок — в один ряд, слева направо в порядке списка:{' '}
            {chips.map(c => c.value).join(', ')}.
          </li>
          <li>Между стопками оставьте промежуток в палец.</li>
          <li>Снимайте камерой приложения под углом 20–25° к столу, держа телефон горизонтально, с того места и при том свете, где обычно считаете стеки. Все стопки в кадре целиком и не у самого края.</li>
          <li>Свет ровный, без вспышки, без бликов на боковинах и без резких теней от стопок.</li>
        </ol>
        {photo.buttons(!busy)}
        {busy && <div class="progress" />}
        {found && (
          <Panel>
            <img class="preview" src={found.preview} alt="Эталонный снимок набора" />
            {found.cal.problem ? (
              <p class="error">{found.cal.problem}</p>
            ) : (
              <>
                <p>Проверьте, что подписи над стопками совпадают с номиналами слева направо.</p>
                {chips.map(c => (
                  <div class="row">
                    {found.cal.sides[c.id] ? <ChipDot css={labToCss(found.cal.sides[c.id])} /> : <ChipDot color={c.color} />}
                    <span>
                      {c.name} · {c.value}
                    </span>
                  </div>
                ))}
                <button
                  class="btn wide"
                  onClick={() => {
                    store.calibrateSides(found.cal.sides)
                    setFound(null)
                    setMessage('Калибровка сохранена.')
                  }}
                >
                  Сохранить калибровку
                </button>
              </>
            )}
          </Panel>
        )}
        <button
          class="btn outlined"
          disabled={!store.library.some(it => it.side != null)}
          onClick={() => {
            store.resetSides()
            setFound(null)
            setMessage('Калибровка сброшена.')
          }}
        >
          Сбросить калибровку
        </button>
        {message && <p>{message}</p>}
      </Page>
      {photo.overlay}
    </>
  )
}
