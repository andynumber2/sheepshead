// Makes the card images the app ships from full-size PNGs:
//   node scripts/resize-cards.mjs <folder with AS.png ... and blue_back.png>
// 480px high stays sharp for the largest card on a high-density screen.
import { readdirSync, mkdirSync } from 'node:fs'
import sharp from 'sharp'

const source = process.argv[2]
const target = 'frontend/public/cards/small'
mkdirSync(target, { recursive: true })
for (const file of readdirSync(source).filter(f => f.endsWith('.png'))) {
  let name = file.replace('.png', '')
  if (name === 'blue_back') name = 'back'
  await sharp(`${source}/${file}`).resize({ height: 480 }).webp({ quality: 84 }).toFile(`${target}/${name}.webp`)
}
