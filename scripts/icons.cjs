// Иконки PWA из той же векторной иконки, что у Android (холст 108×108, иконка Android в центре).
// Запуск: node scripts/icons.cjs <путь к node_modules с @resvg/resvg-js>
const fs = require('fs'), path = require('path')
const { Resvg } = require(process.argv[2] || '@resvg/resvg-js')
const src = fs.readFileSync(path.join(__dirname, 'icon-source.svg'), 'utf8')
const out = path.join(__dirname, '..', 'public')
// Обычная иконка: видимая часть adaptive icon (центр 76×76); maskable — весь холст 108×108
const crop = s => s.replace('viewBox="0 0 108 108"', 'viewBox="16 16 76 76"')
const render = (svg, size, file) => fs.writeFileSync(path.join(out, file), new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng())
render(crop(src), 180, 'apple-touch-icon.png')
render(crop(src), 192, 'icon-192.png')
render(crop(src), 512, 'icon-512.png')
render(src, 512, 'icon-maskable-512.png')
fs.writeFileSync(path.join(out, 'favicon.svg'), crop(src))
console.log('icons ok')
