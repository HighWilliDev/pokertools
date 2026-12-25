import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import type { Chip } from '../logic/model'

export const argbCss = (c: number) => '#' + ((c >>> 0) & 0xffffff).toString(16).padStart(6, '0')

function luminance(c: number) {
  const ch = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map(v => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

/** Кружок-фишка цвета color (ARGB) или css. */
export function ChipDot({ color, css, size = 24 }: { color?: number; css?: string; size?: number }) {
  const face = css ?? argbCss(color ?? 0)
  const light = color != null ? luminance(color) > 0.52 : false
  const ink = light ? '#39362D' : '#FFF1D5'
  const arcs = []
  for (let i = 0; i < 6; i++) {
    const a0 = ((60 * i - 10) * Math.PI) / 180, a1 = ((60 * i + 10) * Math.PI) / 180, r = 10.3
    arcs.push(<path d={`M${12 + r * Math.cos(a0)} ${12 + r * Math.sin(a0)} A${r} ${r} 0 0 1 ${12 + r * Math.cos(a1)} ${12 + r * Math.sin(a1)}`} stroke={ink} stroke-width="3" fill="none" />)
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" class="chipdot">
      <circle cx="12" cy="12" r="12" fill={face} />
      <circle cx="12" cy="12" r="7.6" stroke={ink} stroke-opacity=".65" stroke-width=".85" fill="none" />
      {arcs}
    </svg>
  )
}

export function Page({ title, onBack, onTitle, actions, bottom, children }: { title: string; onBack?: () => void; onTitle?: () => void; actions?: ComponentChildren; bottom?: ComponentChildren; children: ComponentChildren }) {
  return (
    <div class="page">
      <header class="topbar">
        {onBack ? (
          <button class="icon-btn" aria-label="Назад" onClick={onBack}>
            ←
          </button>
        ) : (
          <span class="icon-btn">
            <ChipDot color={0xffba9d68 | 0} />
          </span>
        )}
        <h1 class="title" onClick={onTitle}>
          {title}
        </h1>
        {actions}
      </header>
      <main class="content">{children}</main>
      {bottom && <footer class="bottombar">{bottom}</footer>}
    </div>
  )
}

export const Panel = ({ children }: { children: ComponentChildren }) => <section class="panel">{children}</section>

export function Felt({ children }: { children: ComponentChildren }) {
  return (
    <section class="felt">
      <svg class="felt-art" viewBox="0 0 160 160" aria-hidden="true">
        {[1, 0.94, 0.71, 0.65].map(r => (
          <circle cx="80" cy="80" r={72 * r} />
        ))}
        <circle cx="80" cy="80" r={72 * 0.826} stroke-width={72 * 0.13} stroke-dasharray={`${(2 * Math.PI * 72 * 0.826 * 13) / 360} ${(2 * Math.PI * 72 * 0.826 * 17) / 360}`} />
      </svg>
      <div class="felt-body">{children}</div>
    </section>
  )
}

export function Dialog({ title, children, actions, onClose }: { title?: string; children: ComponentChildren; actions: ComponentChildren; onClose: () => void }) {
  return (
    <div class="scrim" onClick={onClose}>
      <div class="dialog" onClick={e => e.stopPropagation()}>
        {title && <h2>{title}</h2>}
        <div class="dialog-text">{children}</div>
        <div class="dialog-actions">{actions}</div>
      </div>
    </div>
  )
}

export function Confirm({ text, yes = 'Удалить', onYes, onNo }: { text: string; yes?: string; onYes: () => void; onNo: () => void }) {
  return (
    <Dialog
      onClose={onNo}
      actions={
        <>
          <button class="text-btn" onClick={onNo}>
            Отмена
          </button>
          <button class="text-btn" onClick={onYes}>
            {yes}
          </button>
        </>
      }
    >
      {text}
    </Dialog>
  )
}

/** Строка фишки: кружок и название слева, справа номинал и счётчик. Нажатие на название — полное название. */
export function ChipRow({ chip, denomination, children }: { chip: Chip; denomination?: ComponentChildren; children: ComponentChildren }) {
  const [full, setFull] = useState(false)
  return (
    <div class="chiprow">
      <button class={'chipname' + (full ? ' full' : '')} onClick={() => setFull(!full)}>
        <ChipDot color={chip.color} />
        <span>{chip.name}</span>
      </button>
      <div class="chipcontrols">
        {denomination ?? <span class="denom">{chip.value}</span>}
        {children}
      </div>
    </div>
  )
}

export const Step = ({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) => (
  <button class="step" disabled={disabled} onClick={onClick}>
    {label}
  </button>
)

export function Toast({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div class="toast" onClick={onClose}>
      {text}
    </div>
  )
}
