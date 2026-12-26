// Plays a whole match against a running server with four sockets.
// Usage: node server/e2e.mjs [ws://127.0.0.1:8787/ws]
const url = process.argv[2] ?? 'ws://127.0.0.1:8787/ws'
const fail = why => { console.error('e2e FAIL: ' + why); process.exit(1) }
setTimeout(() => fail('timed out after 60 s'), 60000).unref()

const players = []
let code = ''
let hands = 0
let moves = 0
let finished = null
let lastStatus = 'Playing'

function open(name, token) {
  return new Promise((resolve, reject) => {
    const p = { name, token: token ?? '', you: -1, view: null, seats: null, refused: [], ws: new WebSocket(url) }
    p.ws.onerror = () => reject(new Error('cannot connect to ' + url))
    p.ws.onopen = () => resolve(p)
    p.ws.onmessage = ev => {
      const m = JSON.parse(ev.data)
      if (m.Welcome) { p.token = m.Welcome.token; code = m.Welcome.code }
      else if (m.Refused) p.refused.push(m.Refused.reason)
      else if (m.Game) {
        p.you = m.Game.you; p.view = m.Game.view; p.seats = m.Game.seats
        if (p.view.seat !== p.you) fail('view for another seat')
        if (p.view.hand.length > 4) fail('hand longer than 4')
        if (m.Game.seats.length !== 4) fail('seats is not four long')
        p.onGame?.()
      }
    }
  })
}
const send = (p, msg) => p.ws.send(JSON.stringify(msg))
const settle = ms => new Promise(r => setTimeout(r, ms))
async function until(what, test, tries = 400) {
  for (let i = 0; i < tries; i++) { if (test()) return; await settle(10) }
  fail('never happened: ' + what)
}

// Acts for whoever must act, judged from that player's own latest view.
function step() {
  if (finished) return
  const views = players.filter(p => p.view)
  if (views.length < 4) return
  const status = views[0].view.status
  if (!views.every(p => JSON.stringify(p.view.status) === JSON.stringify(status) && p.view.trick.length === views[0].view.trick.length && p.view.pile === views[0].view.pile && p.view.turn === views[0].view.turn)) return
  if (status.Won) { finished = views[0].view; return }
  if (status === 'HandOver') {
    if (lastStatus !== 'HandOver') {
      hands++
      const [a, b] = views[0].view.scores
      if (a + b !== 8 * hands) fail(`scores ${a}+${b} after ${hands} hands`)
      send(players[0], 'NextHand')
    }
    lastStatus = status
    return
  }
  lastStatus = status
  const mover = players.find(p => p.view.turn === p.you)
  if (!mover) fail('nobody to move')
  // the whole view: with an empty pile, two tricks in a row can look alike otherwise
  const key = JSON.stringify([mover.view, hands])
  if (mover.sentFor === key) return
  mover.sentFor = key
  moves++
  if (mover.view.phase === 'LeaderChoice' && moves % 3) send(mover, 'EndTrick')
  else send(mover, { Play: { card: mover.view.legal[0] } })
}

try {
  players.push(await open('Ana'))
} catch (e) { fail(e.message) }
send(players[0], { Create: { name: 'Ana' } })
await until('welcome', () => code)
for (const name of ['Ion', 'Mara', 'Ștefan']) {
  const p = await open(name)
  players.push(p)
  send(p, { Join: { code: code.toLowerCase(), name, token: '' } })
}
await until('four games', () => players.every(p => p.view))
if (new Set(players.map(p => p.you)).size !== 4) fail('seats are not distinct')
const all = players.flatMap(p => p.view.hand.map(c => c.rank + c.suit))
if (new Set(all).size !== 16) fail('hands overlap')
if (!players[0].seats.some(s => s.name === 'Ștefan')) fail('name with Romanian letters was changed')

// a wrong move is refused to its sender only
const idle = players.find(p => p.view.turn !== p.you)
send(idle, { Play: { card: idle.view.hand[0] } })
await until('refusal', () => idle.refused.includes('not your turn'))
send(idle, 'garbage')
await until('bad message refusal', () => idle.refused.includes('bad message'))

// drop the player to move, come back with the token, same seat and cards
const gone = players.find(p => p.view.turn === p.you)
const before = JSON.stringify(gone.view.hand)
gone.ws.close()
await until('others see the drop', () => players.some(p => p !== gone && p.seats[gone.you].connected === false))
const back = await open(gone.name, gone.token)
send(back, { Join: { code, name: 'ignored', token: gone.token } })
await until('rejoin', () => back.view)
if (back.you !== gone.you || JSON.stringify(back.view.hand) !== before) fail('rejoin gave a different seat or hand')
players[players.indexOf(gone)] = back

for (const p of players) p.onGame = step
step()
await until('a winner', () => { step(); return finished }, 5000)
const [a, b] = finished.scores
if (Math.max(a, b) < 100) fail(`won with ${a}:${b}`)
if (a + b !== 8 * (hands + 1)) fail(`final ${a}+${b} after ${hands + 1} hands`)
if (finished.status.Won.team !== (a > b ? 0 : 1)) fail('wrong team won')

// play again: fresh scores, and a second press is refused
send(players[1], 'PlayAgain')
await until('new match', () => players.every(p => p.view.status === 'Playing' && p.view.scores[0] + p.view.scores[1] === 0))
send(players[2], 'PlayAgain')
await until('second press refused', () => players[2].refused.includes('not now'))
for (const p of players) p.ws.close()
console.log(`e2e ok: ${hands + 1} hands, ${moves} moves, final ${a}:${b}`)
process.exit(0)
