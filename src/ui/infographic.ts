// Итоги игры картинкой (PNG 1080 px). Тот же макет, что Infographic.kt в Android-версии:
// сукно, гравированная фишка, цветные фишки игры силуэтами, депозит, игроки по итогу.
import { balanced, dateText, depositKop, invested, rub, settle, signedRub, type Game } from '../logic/model'

const W = 1080
const PAD = 64
const ROW = 150
const GAP = 18

const C = {
  bg: '#101713',
  felt1: '#183D33',
  felt2: '#215044',
  card: 'rgba(27,39,32,0.92)',
  cardLine: '#38493E',
  gold: '#E4C58C',
  ink: '#F4F1E8',
  muted: '#B9C8BE',
  dim: '#798B7E',
  plus: '#A9E3C3',
  minus: '#FFB7A8',
}
const SERIF = 'Georgia, "Times New Roman", serif'
const SANS = '-apple-system, "Segoe UI", Roboto, "DejaVu Sans", sans-serif'

const css = (argb: number) => '#' + ((argb >>> 0) & 0xffffff).toString(16).padStart(6, '0')

function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}

/** Гравировка, как на панели главного экрана: кольца и 12 насечек по краю. */
function engraved(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 3
  for (const k of [1, 0.94, 0.71, 0.65]) {
    ctx.beginPath()
    ctx.arc(x, y, r * k, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.lineWidth = r * 0.13
  const br = r * 0.826
  for (let i = 0; i < 12; i++) {
    const a = (i * 30 * Math.PI) / 180
    ctx.beginPath()
    ctx.arc(x, y, br, a, a + (13 * Math.PI) / 180)
    ctx.stroke()
  }
  ctx.restore()
}

/** Фишка сверху: цвет, белые насечки по краю, внутреннее кольцо. */
function chipTop(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha = 1) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
  ctx.lineWidth = r * 0.2
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 * Math.PI) / 180
    ctx.beginPath()
    ctx.arc(x, y, r * 0.88, a, a + (20 * Math.PI) / 180)
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'
  ctx.lineWidth = Math.max(2, r * 0.05)
  ctx.beginPath()
  ctx.arc(x, y, r * 0.62, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(x, y, r - 1, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

/** Стопка сбоку: n фишек снизу вверх, у каждой белые насечки на боковине. */
function chipStack(ctx: CanvasRenderingContext2D, x: number, base: number, rx: number, n: number, color: string) {
  const h = 16
  const ry = rx * 0.32
  for (let i = 0; i < n; i++) {
    const y = base - i * h
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI)
    ctx.lineTo(x - rx, y - h)
    ctx.ellipse(x, y - h, rx, ry, 0, Math.PI, 0, true)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    for (const k of [-0.7, -0.1, 0.5]) ctx.fillRect(x + rx * k, y - h + ry * 0.55, rx * 0.2, h - 3)
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI)
    ctx.stroke()
  }
  const top = base - n * h
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.ellipse(x, top, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.ellipse(x, top, rx * 0.62, ry * 0.62, 0, 0, Math.PI * 2)
  ctx.stroke()
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

export function drawInfographic(g: Game): HTMLCanvasElement {
  const result = settle(g)
  const rows = result
    ? [...result].sort((a, b) => b.payoutKop - b.investedKop - (a.payoutKop - a.investedKop)).map(p => ({ name: p.player.name, invested: p.investedKop, payout: p.payoutKop as number | null }))
    : g.players.map(p => ({ name: p.name, invested: invested(p, g.chips) * g.rateKop, payout: null as number | null }))
  const note = result && !balanced(g) ? 'Фишки не сошлись — депозит поделён пропорционально стекам' : null
  const listTop = 560
  const listEnd = listTop + Math.max(1, rows.length) * (ROW + GAP)
  const H = listEnd + (note ? 70 : 0) + 130

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // Сукно: тёмный фон, свет сверху, виньетка
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W * 0.35, 120, 40, W * 0.35, 120, W * 1.1)
  glow.addColorStop(0, 'rgba(33,80,68,0.95)')
  glow.addColorStop(0.55, 'rgba(24,61,51,0.55)')
  glow.addColorStop(1, 'rgba(16,23,19,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  // Силуэты фишек: гравированная справа сверху, цветные фишки игры внизу слева
  engraved(ctx, W - 40, 150, 230, 'rgba(231,207,153,0.13)')
  const colors = g.chips.map(c => css(c.color))
  const palette = colors.length ? colors : ['#C62828', '#2E7D32', '#1565C0']
  const deco = [
    [70, H - 90, 120],
    [205, H - 30, 95],
    [W - 110, H - 60, 80],
  ] as const
  deco.forEach(([x, y, r], i) => chipTop(ctx, x, y, r, palette[i % palette.length], 0.22))
  engraved(ctx, 60, H - 90, 150, 'rgba(231,207,153,0.08)')

  // Шапка
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = C.gold
  ctx.font = `600 30px ${SANS}`
  ctx.fillText('♠  POKERTOOLS · ИТОГИ ИГРЫ', PAD, 104)
  ctx.fillStyle = C.ink
  let size = 66
  ctx.font = `${size}px ${SERIF}`
  while (size > 44 && ctx.measureText(g.title).width > W - 2 * PAD) {
    size -= 2
    ctx.font = `${size}px ${SERIF}`
  }
  ctx.fillText(fit(ctx, g.title, W - 2 * PAD), PAD, 190)
  const date = dateText(g.id)
  const sub = (g.title.includes(date) ? '' : date + '  ·  ') + 'Игроков: ' + g.players.length
  ctx.fillStyle = C.muted
  ctx.font = `32px ${SANS}`
  ctx.fillText(sub, PAD, 246)

  // Депозит на зелёной панели со стопками фишек
  const py = 290
  const ph = 180
  ctx.save()
  roundRect(ctx, PAD, py, W - 2 * PAD, ph, 40)
  const felt = ctx.createLinearGradient(PAD, 0, W - PAD, 0)
  felt.addColorStop(0, C.felt1)
  felt.addColorStop(1, C.felt2)
  ctx.fillStyle = felt
  ctx.fill()
  ctx.clip()
  engraved(ctx, W - PAD - 20, py + ph * 0.55, 150, 'rgba(231,207,153,0.19)')
  const stackColors = palette.slice(-3)
  const heights = [7, 4, 5]
  stackColors.forEach((c, i) => chipStack(ctx, W - PAD - 300 + i * 105, py + ph - 30, 44, heights[i % 3], c))
  ctx.restore()
  ctx.fillStyle = C.muted
  ctx.font = `30px ${SANS}`
  ctx.fillText('Общий депозит', PAD + 40, py + 64)
  ctx.fillStyle = C.ink
  ctx.font = `72px ${SERIF}`
  ctx.fillText(rub(depositKop(g)), PAD + 40, py + 145)

  // Игроки
  ctx.fillStyle = C.gold
  ctx.font = `600 30px ${SANS}`
  ctx.fillText(result ? 'РЕЗУЛЬТАТЫ' : 'ИГРА ЕЩЁ НЕ РАССЧИТАНА', PAD, listTop - 22)
  const maxNet = Math.max(1, ...rows.map(r => (r.payout == null ? 0 : Math.abs(r.payout - r.invested))))
  rows.forEach((r, i) => {
    const y = listTop + i * (ROW + GAP)
    roundRect(ctx, PAD, y, W - 2 * PAD, ROW, 28)
    ctx.fillStyle = C.card
    ctx.fill()
    ctx.strokeStyle = C.cardLine
    ctx.lineWidth = 2
    ctx.stroke()

    const cx = PAD + 78
    const cy = y + ROW / 2
    const first = result != null && i === 0 && r.payout! > r.invested
    chipTop(ctx, cx, cy, 46, first ? '#C9A35A' : palette[i % palette.length])
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.beginPath()
    ctx.arc(cx, cy, 26, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#FFFFFF'
    ctx.font = `700 30px ${SANS}`
    ctx.textAlign = 'center'
    ctx.fillText(String(i + 1), cx, cy + 11)
    ctx.textAlign = 'left'

    const x = PAD + 150
    const right = W - PAD - 36
    let netW = 0
    if (r.payout != null) {
      const net = r.payout - r.invested
      ctx.font = `700 46px ${SANS}`
      ctx.fillStyle = net > 0 ? C.plus : net < 0 ? C.minus : C.muted
      ctx.textAlign = 'right'
      const t = signedRub(net)
      ctx.fillText(t, right, y + 62)
      ctx.textAlign = 'left'
      netW = ctx.measureText(t).width + 24
    }
    ctx.fillStyle = C.ink
    ctx.font = `600 40px ${SANS}`
    ctx.fillText(fit(ctx, r.name, right - x - netW), x, y + 60)
    ctx.fillStyle = C.muted
    ctx.font = `28px ${SANS}`
    const line = r.payout == null ? 'внесено ' + rub(r.invested) : 'внесено ' + rub(r.invested) + '  ·  получает ' + rub(r.payout)
    ctx.fillText(fit(ctx, line, right - x), x, y + 102)
    if (r.payout != null) {
      const net = r.payout - r.invested
      const full = right - x
      ctx.fillStyle = 'rgba(255,255,255,0.07)'
      roundRect(ctx, x, y + 120, full, 8, 4)
      ctx.fill()
      if (net !== 0) {
        ctx.fillStyle = net > 0 ? C.plus : C.minus
        roundRect(ctx, x, y + 120, Math.max(8, (full * Math.abs(net)) / maxNet), 8, 4)
        ctx.fill()
      }
    }
  })

  let y = listEnd
  if (note) {
    ctx.fillStyle = C.muted
    ctx.font = `26px ${SANS}`
    ctx.fillText(fit(ctx, note, W - 2 * PAD), PAD, y + 30)
    y += 70
  }
  ctx.fillStyle = C.dim
  ctx.font = `26px ${SANS}`
  ctx.textAlign = 'center'
  ctx.fillText('Посчитано в PokerTools', W / 2, H - 50)
  ctx.textAlign = 'left'
  return canvas
}

export function infographicFile(g: Game): Promise<File> {
  return new Promise((resolve, reject) =>
    drawInfographic(g).toBlob(b => {
      if (!b) return reject(new Error('png'))
      resolve(new File([b], ('PokerTools ' + g.title).replace(/[\\/:*?"<>|]+/g, '-').trim() + '.png', { type: 'image/png' }))
    }, 'image/png'),
  )
}
