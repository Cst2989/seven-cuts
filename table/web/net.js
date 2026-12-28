// Owns the connection to the server. The Blood screen owns everything the player sees.
// Lines to the screen start with a letter: m = server message, o = socket open, x = socket closed,
// i = saved session, u = server unreachable, t = the time in milliseconds. Lines from the screen: s = send to server,
// c = copy the invite link, n = open a new table, a = play a sound (see sound.js). Back to the screen: y = the link was copied, f = it was not,
// k = enter pressed in a text box.
import { mount as mountSound, play as playSound } from './sound.js'

const link = location.pathname.match(/^\/t\/([A-Za-z0-9]{4,8})\/?$/)
let code = link ? link[1].toUpperCase() : ''
const slot = c => 'septica:' + c
const inviteLink = () => `${location.origin}/t/${code}`
// The seat token lives in two places. This tab's own copy (sessionStorage) survives a refresh and is
// never shared, so four tabs on one computer are four players. A copy filed under the player's name
// (localStorage) survives closing the browser: joining again with the same name takes the seat back.
const tabToken = c => sessionStorage.getItem(slot(c)) || ''
const nameToken = (c, name) => localStorage.getItem(`${slot(c)}:${name.trim()}`) || ''
let lastName = ''
let ws = null
let tries = 0
let replaced = false
let surface = null

function push(line) {
  if (!surface || surface.ui.dead) return
  surface.ui.netIn(line)
  surface.poke()
}

function drain() {
  if (!surface || surface.ui.dead) return
  for (let i = 0; i < 64; i++) {
    const line = surface.ui.netOut()
    if (line === null) return
    if (line[0] === 's') {
      const body = line.slice(1)
      let text = body
      try {
        const msg = JSON.parse(body)
        const name = msg?.Create?.name ?? msg?.Solo?.name ?? msg?.Join?.name
        if (name) {
          lastName = name
          sessionStorage.setItem('septica:name', name)
        }
        if (msg?.Join && !msg.Join.token) {
          msg.Join.token = nameToken(msg.Join.code.toUpperCase(), name)
          text = JSON.stringify(msg)
        }
      } catch {}
      if (ws?.readyState === WebSocket.OPEN) ws.send(text)
    } else if (line === 'c') {
      // the screen says "copied" only once the browser has really done it
      const done = navigator.clipboard?.writeText(inviteLink())
      if (done) done.then(() => push('y'), () => push('f'))
      else push('f')
    } else if (line === 'n') {
      location.href = '/play'
    } else if (line[0] === 'a') {
      playSound(line.slice(1))
    }
  }
}

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
  ws.onopen = () => {
    tries = 0
    push('i' + JSON.stringify({ code, token: code ? tabToken(code) : '', name: sessionStorage.getItem('septica:name') || '' }))
    push('o')
  }
  ws.onmessage = ev => {
    try {
      const msg = JSON.parse(ev.data)
      if (msg?.Welcome) {
        code = msg.Welcome.code
        sessionStorage.setItem(slot(code), msg.Welcome.token)
        if (lastName) localStorage.setItem(`${slot(code)}:${lastName.trim()}`, msg.Welcome.token)
        if (location.pathname !== `/t/${code}`) history.replaceState(null, '', `/t/${code}`)
      }
      if (msg?.Refused?.reason === 'no such table' && code) sessionStorage.removeItem(slot(code))
      if (msg === 'Replaced') replaced = true
    } catch {}
    // the time first, so what the message starts is timed from now
    push('t' + Date.now())
    push('m' + ev.data)
  }
  ws.onclose = () => {
    push('x')
    // another tab took this seat: fighting it for the seat would bounce both forever
    if (replaced) return
    tries++
    if (tries > 5) push('u')
    setTimeout(connect, Math.min(8000, 1000 * 2 ** Math.min(tries - 1, 3)))
  }
}

// The Blood screen cannot draw pictures in the browser, so it reserves rectangles and this
// script lays the logo over each one. One <img> per reserved place, reused between frames.
const art = new Map()
const LINK_SLOT = 2000
const SOUND_SLOT = 2001
function placeArt(frame) {
  const host = document.getElementById('surface')
  const seen = new Set()
  for (const s of frame?.surfaces ?? []) {
    if (!s.visible) continue
    seen.add(s.slotId)
    let img = art.get(s.slotId)
    if (!img && s.slotId === LINK_SLOT) {
      // the invite link, in a real text box so it can be selected and copied by hand
      img = document.createElement('input')
      img.readOnly = true
      img.className = 'link'
      img.setAttribute('aria-label', 'Invite link')
      img.onfocus = img.onclick = () => img.select()
      host.appendChild(img)
      art.set(s.slotId, img)
    } else if (!img) {
      img = document.createElement('img')
      img.src = 'logo-mark.svg'
      img.alt = ''
      img.className = 'art'
      host.appendChild(img)
      art.set(s.slotId, img)
    }
    if (s.slotId === LINK_SLOT && img.value !== inviteLink()) img.value = inviteLink()
    const [x, y, w, h] = s.rect
    img.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;display:block`
  }
  for (const [id, img] of art) if (!seen.has(id)) img.style.display = 'none'
}

const wait = setInterval(() => {
  if (!globalThis.bloodSurface) return
  clearInterval(wait)
  surface = globalThis.bloodSurface
  // the screen keeps a place for the sound switch on the table; it is hidden everywhere else
  art.set(SOUND_SLOT, mountSound(document.getElementById('surface')))
  // after every redraw, collect what the screen wants sent; not during it, so the frame is finished first
  surface.onStep = frame => { placeArt(frame); queueMicrotask(drain) }
  connect()
  // the screen's clock: animations and the turn timer run on these ticks
  setInterval(() => push('t' + Date.now()), 33)
  // enter in a text box: the host does not pass it on, and the chat box sends on it
  addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && e.target instanceof HTMLElement && e.target.matches('input, textarea')) push('k')
  }, true)
}, 30)
