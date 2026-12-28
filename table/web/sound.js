// The table's sounds, made in the browser from filtered noise and short tones: no audio files.
// The Blood screen says when (a line starting with `a`), this script says how it sounds.
const KEY = 'septica:muted'
let muted = false
try { muted = localStorage.getItem(KEY) === '1' } catch {}
let ctx = null
let out = null
let noise = null

// Browsers only let a page make sound after a tap or a key press, so this runs on the first one.
function wake() {
  if (!ctx) {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext
    if (!Audio) return
    try {
      ctx = new Audio()
      out = ctx.createGain()
      out.gain.value = 0.7
      out.connect(ctx.destination)
      const n = Math.floor(ctx.sampleRate * 0.5)
      noise = ctx.createBuffer(1, n, ctx.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1
    } catch { ctx = null; return }
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
}

// A burst of noise through a moving filter: the paper and felt in every card sound.
function hiss(at, dur, { from, to = from, q = 1, vol = 0.2, type = 'bandpass' }) {
  const t = ctx.currentTime + at
  const src = ctx.createBufferSource()
  const filter = ctx.createBiquadFilter()
  const env = ctx.createGain()
  src.buffer = noise
  filter.type = type
  filter.Q.value = q
  filter.frequency.setValueAtTime(from, t)
  filter.frequency.exponentialRampToValueAtTime(to, t + dur)
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(vol, t + 0.004)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(filter).connect(env).connect(out)
  src.start(t, Math.random() * 0.3)
  src.stop(t + dur + 0.02)
}

// A short tone that can slide in pitch: the thud of a card or a pack, or a bright note.
function tone(at, dur, { from, to = from, vol = 0.2, type = 'sine' }) {
  const t = ctx.currentTime + at
  const osc = ctx.createOscillator()
  const env = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, t)
  osc.frequency.exponentialRampToValueAtTime(to, t + dur)
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(vol, t + 0.006)
  env.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(env).connect(out)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}

const near = (x, spread) => x * (1 + (Math.random() * 2 - 1) * spread)

const sounds = {
  // two riffles and the cards squared up; fits inside the second the shuffle is on screen
  shuffle() {
    for (const start of [0, 0.4]) {
      for (let i = 0; i < 20; i++) {
        const at = start + 0.3 * (i / 20) ** 0.8 + Math.random() * 0.006
        hiss(at, 0.014, { from: near(4200, 0.3), q: 2, vol: 0.07 + 0.006 * i })
      }
    }
    hiss(0.8, 0.14, { from: 900, to: 2600, q: 0.7, vol: 0.16 })
    tone(0.92, 0.07, { from: 140, to: 80, vol: 0.2 })
  },
  // one card flicked off the deck
  deal() {
    hiss(0, 0.07, { from: near(2600, 0.15), to: near(5200, 0.15), q: 1.2, vol: 0.2 })
  },
  // a card laid on the felt
  play() {
    hiss(0, 0.06, { from: near(1900, 0.1), to: 800, q: 0.8, vol: 0.32 })
    tone(0, 0.09, { from: near(150, 0.1), to: 70, vol: 0.3 })
  },
  // a cut is slapped down harder and rings, so nobody misses that the trick changed hands
  cut() {
    hiss(0, 0.05, { from: 5200, to: 2400, q: 0.6, vol: 0.34, type: 'highpass' })
    hiss(0, 0.08, { from: 1500, to: 600, q: 0.8, vol: 0.4 })
    tone(0, 0.12, { from: 190, to: 60, vol: 0.42 })
    tone(0.03, 0.14, { from: 880, vol: 0.07, type: 'triangle' })
    tone(0.11, 0.26, { from: 1318.5, vol: 0.08, type: 'triangle' })
  },
  // the trick slides to its winner and lands on their pack
  sweep() {
    hiss(0, 0.46, { from: 600, to: 2800, q: 0.7, vol: 0.17 })
    hiss(0.55, 0.05, { from: 1300, to: 700, q: 0.8, vol: 0.3 })
    tone(0.55, 0.12, { from: 115, to: 55, vol: 0.36 })
  },
}

export function play(name) {
  // a hidden tab gets its clock ticks late and all at once: silence beats a burst
  if (muted || document.hidden || !ctx || ctx.state !== 'running') return
  try { sounds[name]?.() } catch {}
}

const ICON_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
const ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'

// The sound switch: a real button over the table, remembered on this device. Hidden until the
// screen gives it a place.
export function mount(host) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'sound'
  const show = () => {
    button.innerHTML = muted ? ICON_OFF : ICON_ON
    button.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off')
    button.title = muted ? 'Sound is off' : 'Sound is on'
    button.setAttribute('aria-pressed', String(!muted))
  }
  button.onclick = () => {
    muted = !muted
    try { localStorage.setItem(KEY, muted ? '1' : '0') } catch {}
    show()
    wake()
    play('play')
  }
  show()
  button.style.display = 'none'
  host.appendChild(button)
  for (const kind of ['pointerdown', 'keydown', 'touchend']) addEventListener(kind, wake, { capture: true, passive: true })
  return button
}
