// Throwaway check: screenshots plus full playthroughs of the mock-up over the DevTools protocol.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'

const only = process.argv[2]
const part = process.argv[3]
const PARTS = { screens: [], play1: ['pick', 'pass', 'alone', 'under', 'under-small'], play2: ['test', 'test-desk', 'test-1024', 'test-1600', 'round', 'round-small'], extra: [] }
const port = 9333 + Object.keys(PARTS).indexOf(part)
const here = new URL('./', import.meta.url)
const exe = homedir() + '/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell'
const chrome = spawn(exe, ['--remote-debugging-port=' + port, '--user-data-dir=' + new URL('shots/profile-' + part, import.meta.url).pathname, '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
mkdirSync(new URL('shots/', here), { recursive: true })

try {
  let targets
  for (let i = 0; i < 40 && !targets; i++) {
    await sleep(150)
    targets = await fetch('http://127.0.0.1:' + port + '/json').then(r => r.json()).catch(() => null)
  }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl)
  await new Promise(r => { ws.onopen = r })
  let id = 0
  const waiting = new Map()
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', d.params.exceptionDetails.exception?.description)
    if (waiting.has(d.id)) waiting.get(d.id)(d.result)
  }
  const send = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const run = async expression => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) console.log('CHECK ERROR', r.exceptionDetails.exception?.description?.slice(0, 200))
    return r.result?.value
  }
  await send('Runtime.enable')
  await send('Page.enable')

  const open = async (w, h, hash) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'about:blank' })
    await send('Page.navigate', { url: new URL('index.html', here).href + '#' + hash })
    for (let i = 0; i < 100; i++) {
      await sleep(30)
      if (await run(`document.readyState === 'complete' && !!document.querySelector('#stage .app') && document.fonts.status === 'loaded' && [...document.images].every(i => i.complete)`)) break
    }
    await sleep(60)
  }
  // Everything visible must sit inside the stage; text must not be cut off by its own box.
  const problems = `(() => {
    const s = document.getElementById('stage').getBoundingClientRect(), out = []
    for (const e of document.querySelectorAll('#stage .card, #stage .name, #stage .tag, #stage .pts, #stage button, #stage .status span, #stage .mini, #stage .scores span, #stage .res, #stage .side > *')) {
      const r = e.getBoundingClientRect()
      if (!r.width) continue
      if (r.left < s.left - 1 || r.right > s.right + 1 || r.top < s.top - 1 || r.bottom > s.bottom + 1) out.push('outside ' + e.className + ' ' + e.textContent.slice(0, 20))
      if (e.matches('.name,.tag,.pts,.scores span') && e.scrollWidth > e.clientWidth + 1) out.push('clipped ' + e.textContent)
    }
    const box = q => { const e = document.querySelector('#stage ' + q); return e && e.getBoundingClientRect() }
    const t = box('.table'), p = box('.prompt'), st = box('.status')
    if (p && t && (p.bottom > t.bottom + 1)) out.push('prompt past table')
    const kids = [...document.querySelectorAll('#stage .prompt > *')].map(e => e.getBoundingClientRect())
    for (const k of kids) if (k.bottom > st.top + 1) out.push('prompt content over status')
    for (const n of document.querySelectorAll('#stage .p .card, #stage .p .tag, #stage .p .pts')) {
      const r = n.getBoundingClientRect()
      if (n.textContent || n.className.includes('card')) for (const k of kids) if (r.bottom > k.top + 1 && r.top < k.bottom - 1 && r.right > k.left + 1 && r.left < k.right - 1) out.push('prompt overlaps seat ' + n.textContent)
    }
    const seats = [...document.querySelectorAll('#stage .p')].map(e => [...e.children].filter(k => k.textContent || !k.matches('.tag')).map(k => k.getBoundingClientRect()))
    seats.forEach((a, i) => seats.slice(i + 1).forEach(b => { for (const x of a) for (const y of b) if (x.right > y.left + 1 && x.left < y.right - 1 && x.bottom > y.top + 1 && x.top < y.bottom - 1) out.push('seats overlap') }))
    return [...new Set(out)]
  })()`

  const sizes = { phone: [390, 760], small: [360, 600], desk: [1280, 800], laptop: [1024, 700] }
  for (const v of [only]) {
    for (const [name, [w, h]] of part === 'screens' ? Object.entries(sizes) : []) {
      for (const scene of ['pick', 'bury', 'call', 'play', 'done']) {
        await open(w, h, `${v}-${scene}`)
        const bad = await run(problems)
        if (bad.length) console.log(v, name, scene, bad)
        const shot = await send('Page.captureScreenshot', { format: 'png' })
        writeFileSync(new URL(`shots/${v}-${name}-${scene}.png`, here), Buffer.from(shot.data, 'base64'))
      }
    }
  }
  // Full hands through real clicks, tracking whether hand slots or fixed regions move during play.
  for (const v of [only]) {
    for (const path of PARTS[part]) {
      const big = { 'test-desk': [1280, 800], 'test-1024': [1024, 700], 'test-1600': [1600, 950] }[path]
      if (path === 'under-small') await open(360, 600, 'b-under')
      else if (path === 'round-small') await open(360, 600, 'round-pick')
      else if (big) await open(...big, v + '-pick')
      else await open(390, 760, (path === 'round' ? 'round' : v) + (path === 'under' ? '-under' : '-pick'))
      const res = await run(`(async () => {
        const q = s => document.querySelector('#stage ' + s), wait = ms => new Promise(r => setTimeout(r, ms))
        const real = window.setTimeout
        window.setTimeout = (f, ms) => real(f, Math.min(ms, 15))
        const seen = new Set(), out = new Set()
        const click = s => q(s) && q(s).click()
        if ('${path}'.startsWith('test')) document.getElementById('test').click()
        if ('${path}' === 'pass') click('#pass')
        else if ('${path}'.startsWith('under')) {
          for (const x of ${problems}) out.add('suit: ' + x)
          click('[data-under="C"]'); click('[data-c="9D"]')
          for (const x of ${problems}) out.add('card: ' + x)
          click('#place')
        } else {
          click('#pick'); click('[data-c="10S"]'); click('[data-c="KS"]'); click('#bury')
          if ('${path}' === 'alone') { click('#alone'); click('#solo') } else click('.ace')
        }
        for (let i = 0; i < 900; i++) {
          await wait(5)
          if (q('#again')) return { moved: seen.size - 1, end: q('.prompt').innerText.replace(/\\n+/g, ' | '), problems: [...out] }
          if (!q('.slot') && !q('.lane') && !q('.youc') && !q('.p0')) continue
          for (const x of ${problems}) out.add(x)
          seen.add(['.table', '.status', '.hand', '.p1 .name', '.p4 .name'].filter(s => !('${v}' === 'c' && s.startsWith('.p'))).map(s => { const r = q(s).getBoundingClientRect(); return [r.left, r.top, r.height, s.startsWith('.p') ? 0 : r.width].map(Math.round) }).join(';'))
          if (q('.status.me')) { const at = q('.turn .held') ? '.turn .held' : '.hand'; click(at + ' [data-c]:not(.no)'); if ('${v}' === 'b') click(at + ' .sel'); if ('${v}' === 'c') click('#go') }
        }
        return 'STUCK: ' + q('.status').innerText
      })()`)
      console.log(v, path, JSON.stringify(res))
    }
  }
  if (part === 'extra') {
  for (const [name, w, h] of [['phone', 390, 760], ['desk', 1280, 800]]) {
    await open(w, h, only + '-play')
    await run(`document.getElementById('test').click(); document.querySelector('.hand [data-c]').click(); document.querySelector('.hand .sel').click()`)
    await sleep(300)
    let shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(new URL(`shots/${only}-${name}-test.png`, here), Buffer.from(shot.data, 'base64'))
    if (name === 'desk') {
      await run(`document.querySelector('.turn .held [data-c]:not(.no)').click(); document.querySelector('.turn .held .sel').click(); document.querySelector('.turn .held [data-c]:not(.no)').click()`)
      await sleep(300)
      shot = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(new URL(`shots/${only}-desk-seats.png`, here), Buffer.from(shot.data, 'base64'))
      console.log('mid trick', await run(problems))
      await run(`document.getElementById('undo').click()`)
    }
    await run(`document.getElementById('undo') && document.querySelectorAll('#stage #undo')[0].click()`)
    console.log(name, 'undo returns to', await run(`document.querySelector('.status').innerText`), await run(problems))
    await run(`document.querySelector('.hand [data-c]').click(); document.querySelector('.hand .sel').click(); document.getElementById('menu').click()`)
    await sleep(300)
    shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(new URL(`shots/${only}-${name}-menu.png`, here), Buffer.from(shot.data, 'base64'))
  }
  for (const scene of ['mid', 'short']) {
    await open(900, 905, 'both-play')
    if (scene === 'short') await run(`document.getElementById('ph').click()`)
    { await run(`document.querySelector('.hand [data-c]').click(); document.querySelector('.hand .sel').click()`); await sleep(3300) }
    const q = "['stage','stage2'].map(i => { const r = s => { const e = document.querySelector('#' + i + ' ' + s); return e ? [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)].join('x') : '-' }; return i + ' hand ' + r('.hand .card') + ' table ' + r('.felt') + ' played ' + r('.p .card') })"
    console.log(scene, await run(q), await run(problems), await run(problems.replaceAll('#stage ', '#stage2 ').replace("getElementById('stage')", "getElementById('stage2')")))
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(new URL(`shots/compare-${scene}.png`, here), Buffer.from(shot.data, 'base64'))
  }
  const img = (n, w) => `<img src="${only}-${n}.png" width="${w}" style="margin:4px">`
  const scenes = ['pick', 'bury', 'call', 'play', 'done']
  writeFileSync(new URL(`shots/sheet-${only}.html`, here), `<body style="margin:0;background:#777;width:1500px">${scenes.map(x => img('phone-' + x, 290)).join('')}<br>${img('desk-bury', 485)}${img('desk-play', 485)}${img('desk-done', 485)}`)
  await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 890, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: new URL(`shots/sheet-${only}.html`, here).href })
  await sleep(500)
  const sheet = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(new URL(`shots/sheet-${only}.png`, here), Buffer.from(sheet.data, 'base64'))
  for (const step of ['suit', 'card', 'play', 'last', 'menu', 'edit']) {
    await open(390, 760, ['last', 'menu', 'edit'].includes(step) ? 'b-play' : 'b-under')
    if (['card', 'play'].includes(step)) await run(`document.querySelector('[data-under="C"]').click(); document.querySelector('[data-c="9D"]').click()`)
    if (step === 'play') await run(`document.getElementById('place').click()`)
    if (step === 'menu' || step === 'edit') await run(`document.getElementById('menu').click()`)
    if (step === 'edit') await run(`document.querySelector('.sheet [data-opt="0"]').click()`)
    if (step === 'last') await run(`document.getElementById('peek').click()`)
    await sleep(300)
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(new URL(`shots/under-${step}.png`, here), Buffer.from(shot.data, 'base64'))
  }
  }
  ws.close()
} finally {
  chrome.kill()
}
