// Стенд: сверка переноса распознавания с Java (PokerTools/tests/v4).
// npm run bench -- <java.tsv> <каталог .bin>      — те же пиксели, что у Java: результат должен совпасть
// npm run bench -- --jpeg <tests/v4>              — снимки JPEG своим декодером (как на телефоне), счёт по cases.tsv
import fs from 'node:fs'
import path from 'node:path'
import jpeg from 'jpeg-js'
import { count } from '../src/vision/angleCounter'

const args = process.argv.slice(2)
const parseName = (f: string) => {
  const a = Number(f.replace(/.* a(-?\d+) .*/, '$1'))
  const fm = / f(\d+) /.exec(f)
  return { angle: a, focal: fm ? Number(fm[1]) : NaN }
}

if (args[0] === '--jpeg') {
  const root = args[1]
  const rows = fs.readFileSync(path.join(root, 'cases.tsv'), 'utf8').split('\n').slice(1).filter(r => r.trim())
  let stacks = 0, exact = 0, found = 0
  for (const row of rows) {
    const [f, , counts] = row.split('\t')
    const want = counts.trim() === '-' ? [] : counts.trim().split(/\s+/).map(Number)
    const img = jpeg.decode(fs.readFileSync(path.join(root, 'images', f)), { useTArray: true, formatAsRGBA: true })
    const argb = new Int32Array(img.width * img.height)
    for (let i = 0; i < argb.length; i++) argb[i] = (0xff << 24) | (img.data[4 * i] << 16) | (img.data[4 * i + 1] << 8) | img.data[4 * i + 2]
    const { angle, focal } = parseName(f)
    const got = count(argb, img.width, img.height, angle, focal).map(s => s.count)
    stacks += want.length
    const same = got.length === want.length
    if (same) found += want.length
    const ok = same ? want.filter((v, i) => v === got[i]).length : 0
    exact += ok
    console.log(f.replace(/ V4 .*/, ''), '·', angle + '°', '→', got.join(' '), same && ok === want.length ? '' : '  (верно ' + want.join(' ') + ')')
  }
  console.log(`\nстопок ${stacks}, найдено ${found}, точно ${exact}`)
} else {
  const [tsv, dir] = args
  let same = 0, diff = 0
  for (const line of fs.readFileSync(tsv, 'utf8').split('\n').filter(l => l.trim())) {
    const [f, a, fo, java = ''] = line.split('\t')
    const buf = fs.readFileSync(path.join(dir, f.replace('.jpg', '.bin')))
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const w = dv.getInt32(0, true), h = dv.getInt32(4, true)
    const argb = new Int32Array(w * h)
    for (let i = 0; i < argb.length; i++) argb[i] = dv.getInt32(8 + 4 * i, true)
    const t = Date.now()
    const got = count(argb, w, h, Number(a), fo === 'NaN' ? NaN : Number(fo))
    const ms = Date.now() - t
    const ts = got.map(s => `${s.count}:${s.chips.toFixed(6)}:${s.left.toFixed(1)}-${s.right.toFixed(1)}`).join(' ')
    const ok = ts === java.trim()
    ok ? same++ : diff++
    console.log(ok ? 'совпало ' : 'ОТЛИЧИЕ ', f.replace(/ V4 .*/, ''), ms + ' мс', ok ? '' : '\n   java: ' + java + '\n   ts:   ' + ts)
  }
  console.log(`\nсовпало ${same}, отличий ${diff}`)
}
