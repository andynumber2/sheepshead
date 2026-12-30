// Throwaway: table size in each view at several window sizes.
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
const chrome = spawn(homedir() + '/Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell', ['--remote-debugging-port=9340', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
try {
  let t
  for (let i = 0; i < 40 && !t; i++) { await sleep(150); t = await fetch('http://127.0.0.1:9340/json').then(r => r.json()).catch(() => null) }
  const ws = new WebSocket(t.find(x => x.type === 'page').webSocketDebuggerUrl)
  await new Promise(r => { ws.onopen = r })
  let id = 0; const w8 = new Map()
  ws.onmessage = m => { const d = JSON.parse(m.data); if (w8.has(d.id)) w8.get(d.id)(d.result) }
  const send = (method, params = {}) => new Promise(r => { w8.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const run = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result?.value
  const size = `[...document.querySelectorAll('.stage')].filter(s => s.clientWidth).map(s => { const f = s.querySelector('.felt').getBoundingClientRect(); return 'screen ' + s.clientWidth + 'x' + s.clientHeight + ' table ' + Math.round(f.width) + 'x' + Math.round(f.height) }).join(' | ')`
  const open = async (w, h, hash) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'about:blank' })
    await send('Page.navigate', { url: new URL('index.html', import.meta.url).href + '#' + hash })
    await sleep(350)
  }
  for (const h of [700, 800, 900, 1100]) {
    await open(1400, h, 'both-play'); console.log('window', h, 'side by side:', await run(size))
    await open(1400, h, 'b-play'); await run(`document.getElementById('size').click()`); console.log('window', h, 'show phone:  ', await run(size))
  }
  for (const [n, w, h] of [['small', 360, 600], ['iPhone SE', 375, 667], ['iPhone 15 in Safari', 393, 660], ['iPhone 15 full', 393, 760], ['Pro Max', 430, 840]]) { await open(w, h, 'b-play'); console.log(n, 'oval  ', await run(size)); await open(w, h, 'round-play'); console.log(n, 'circle', await run(size)) }
  ws.close()
} finally { chrome.kill() }
