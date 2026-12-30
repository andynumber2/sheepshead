// Puts screenshots side by side for a quick look:
//   node scripts/contact-sheet.mjs out.png 390x760/bury.png 390x760/middle.png ...
import sharp from 'sharp'
const [out, ...files] = process.argv.slice(2)
const H = 760
const images = await Promise.all(files.map(f => sharp(`e2e/shots/${f}`).resize({ height: H, withoutEnlargement: true }).toBuffer({ resolveWithObject: true })))
const width = images.reduce((w, i) => w + i.info.width + 12, 0)
let left = 0
const parts = images.map(i => { const part = { input: i.data, left, top: 0 }; left += i.info.width + 12; return part })
await sharp({ create: { width, height: H, channels: 3, background: '#888' } }).composite(parts).png().toFile(out)
