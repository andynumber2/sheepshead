import { expect } from '@playwright/test'

export const SIZES = [
  { width: 360, height: 600 }, { width: 375, height: 667 }, { width: 390, height: 760 }, { width: 430, height: 840 },
  { width: 768, height: 1024 }, { width: 1024, height: 700 }, { width: 1280, height: 800 }, { width: 1600, height: 950 },
]
export const sizeName = s => `${s.width}x${s.height}`

// The page never scrolls sideways, and no visible text is cut off except names
// that are meant to end in an ellipsis (data-may-truncate).
export async function expectNoOverflow(page) {
  const problems = await page.evaluate(() => {
    const out = []
    const doc = document.documentElement
    if (doc.scrollWidth > doc.clientWidth) out.push(`page is ${doc.scrollWidth - doc.clientWidth}px too wide`)
    for (const el of document.querySelectorAll('body *')) {
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      if (box.width === 0 || style.visibility === 'hidden' || style.clipPath !== 'none' || el.closest('[data-may-truncate], .visually-hidden, svg')) continue
      const text = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
      if (!text) continue
      if (el.scrollWidth > el.clientWidth + 1 && style.display !== 'inline') out.push(`"${el.textContent.trim().slice(0, 40)}" is ${el.scrollWidth - el.clientWidth}px too wide`)
      if (box.right > innerWidth + 1 || box.left < -1) out.push(`"${el.textContent.trim().slice(0, 40)}" is off screen`)
      if (parseFloat(style.fontSize) < 13) out.push(`"${el.textContent.trim().slice(0, 40)}" is ${style.fontSize}`)
    }
    return out
  })
  expect.soft(problems).toEqual([])
}

// Elements matching the selectors must not cover each other.
export async function expectNoOverlap(page, selectors) {
  const boxes = await page.evaluate(list => list.flatMap(sel => [...document.querySelectorAll(sel)].map((el, i) => {
    const r = el.getBoundingClientRect()
    return { name: `${sel}[${i}] ${el.textContent.trim().slice(0, 20)}`, l: r.left, t: r.top, r: r.right, b: r.bottom }
  })).filter(b => b.r > b.l && b.b > b.t), selectors)
  const hits = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j]
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l)
      const h = Math.min(a.b, b.b) - Math.max(a.t, b.t)
      if (w > 1 && h > 1) hits.push(`${a.name} covers ${b.name} by ${Math.round(w)}x${Math.round(h)}`)
    }
  }
  expect.soft(hits).toEqual([])
}

// Positions and sizes, rounded, for the "nothing moves" check.
export async function rects(page, selectors) {
  return page.evaluate(list => Object.fromEntries(list.flatMap(sel => [...document.querySelectorAll(sel)].map((el, i) => {
    const r = el.getBoundingClientRect()
    return [`${sel}[${i}]`, [r.left, r.top, r.width, r.height].map(Math.round).join(',')]
  }))), selectors)
}
