# Septica, plan 2: a playable game in the browser

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four browser tabs can open an invite link, get random teams, and play Septica to 100 against a Blood server, on a Blood-drawn table.

**Architecture:** A native `server` package holds rooms in memory and speaks JSON over WebSockets, built on the pattern proven in `proofs/ws_echo`. All room logic is plain functions over a `Room` value, tested without sockets. A `table` package compiles to WebAssembly and draws four screens with Blood's `ui`; a short JavaScript shim owns the socket and passes messages in and out through two extra exports.

**Tech Stack:** Blood 0.0.23, `pkg/http`, `pkg/ui`, `pkg/ui/web`, `rules` (plan 1), Node 22 for end-to-end checks, headless Chrome for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-26-septica-design.md`. Findings this plan builds on: `docs/superpowers/notes/2026-12-26-proof-findings.md`.

**Out of this plan (owner's decisions):** video calling (deferred), phones (desktop first). **Still open:** court-card art and textures, which wait on finding an image path into Blood's browser renderer; cards here are drawn from shapes and text.

## Global Constraints

- Everything in plan 1's Global Constraints still holds.
- **Nothing reachable from a browser may trap.** A trap exits the server and drops every room. No unguarded `a - b` on unsigned values, no `v[i]` with an index that came from a message, a name, a seat number or a clock. Use `get_cloned`, range checks and saturating guards.
- Room logic takes the clock (`now_ms: u64`) and randomness (`seed: u64`) as arguments. It never needs a service.
- The server never sends a `PlayerView` built for one seat to another seat's connection.
- Names: trimmed, 1 to 20 characters, else refused. Room code: 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Seat token: 24 characters from the same alphabet.
- A room with no connected player for 2 hours (7,200,000 ms) is removed.
- `http` grants live in `workspace.blood`. Entries build by full name (`blood build server.main`).
- Server listens on `127.0.0.1:8787` unless `SEPTICA_ADDR=any` is set.
- Visible text is English, kept in one file (`table/text.blood`).

## Review Focus

1. A second browser tab opens the same link with the same token: the newer connection takes the seat, the older one is told and closed, the game is not disturbed. (Task 2)
2. A message arrives from a connection that is not seated, or for a game that has not started: refused with a reason, nothing traps. (Task 2)
3. Two players press "Next hand" or "Play again" at the same moment: the second press is refused quietly and deals nothing twice. (Task 2)
4. A player disconnects while it is their turn, then returns: they get the current view and can play. (Tasks 2 and 6)
5. The server restarts while a tab is open: the page shows that the table is gone and offers a new one, rather than spinning. (Task 5)

---

### Task 1: Messages for rooms

**Files:**
- Modify: `rules/wire.blood`
- Test: `rules/wire_tests.blood`

**Interfaces:**
- Produces (replacing plan 1's `ClientMsg`; it is no longer `Copy` because it carries text):
  - `pub enum ClientMsg { Create { name: str }, Join { code: str, name: str, token: str }, Play { card: Card }, EndTrick, NextHand, PlayAgain, Release { seat: u8 } }`
  - `pub struct Seat { pub name: str, pub connected: bool }` (`std.Eq, std.Show, std.Json`)
  - `pub enum ServerMsg { Welcome { code: str, token: str }, Lobby { code: str, players: Vec<Seat> }, Game { you: u8, seats: Vec<Seat>, view: PlayerView }, Refused { reason: str }, Replaced }`
  - `pub fn encode_server(m: ServerMsg) -> str`, `pub fn decode_server(text: str) -> ServerMsg fails { BadMessage }` (the browser side decodes; limit 65,536 bytes)
  - `decode_client` keeps its 4,096-byte limit.
- `Lobby.players` lists who has joined, in join order (0 to 4 entries). `Game.seats` has exactly four entries in seat order.

- [ ] **Step 1: Write the failing tests** in `rules/wire_tests.blood`: every `ClientMsg` and `ServerMsg` variant round trips through encode and decode; `decode_server` refuses `""`, `"x"` and text over the limit; a `Join` whose name holds `Ștefan` round trips unchanged.
- [ ] **Step 2: Run** `blood test rules/wire_tests.blood`. Expected: fails on the new names.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `blood test`, `blood check`, `blood lint`. Expected: pass, no findings in `rules`.
- [ ] **Step 5: Commit** `feat(rules): room and lobby messages`.

---

### Task 2: A room, without sockets

**Files:**
- Create: `server/package.blood`, `server/room.blood`
- Test: `server/room_tests.blood`
- Modify: `workspace.blood` (add `server`)

**Interfaces:**
- Consumes: `rules` (Match, view_for, ClientMsg, ServerMsg, Seat).
- Produces (namespace `server`):
  - `pub struct Out { pub conn: u64, pub msg: rules.ServerMsg }`: one message for one connection. `pub struct Outbox { pub msgs: Vec<Out>, pub close: Vec<u64> }`.
  - `pub struct Room` (private fields): code, up to four players (name, token, `Option<u64>` connection), whether the match has started, the `rules.Match`, a seat order, `last_active_ms`.
  - `pub fn Room.new(code: str, now_ms: u64) -> Room`
  - `pub fn Room.code(r: Room) -> str`, `Room.started(r) -> bool`, `Room.connected_count(r) -> u64`, `Room.last_active_ms(r) -> u64`
  - `pub fn Room.join(mut r: Room, conn: u64, name: str, token: str, new_token: str, seed: u64, now_ms: u64, mut out: Outbox)`
  - `pub fn Room.handle(mut r: Room, conn: u64, msg: rules.ClientMsg, seed: u64, now_ms: u64, mut out: Outbox)`: for `Play`, `EndTrick`, `NextHand`, `PlayAgain`, `Release`.
  - `pub fn Room.drop_conn(mut r: Room, conn: u64, now_ms: u64, mut out: Outbox)`
  - `pub fn clean_name(name: str) -> Option<str>`

**Behaviour the tests pin** (each line is at least one test):
- Join with an unknown or empty token takes the next free place, answers `Welcome { code, token: new_token }` to that connection, and sends `Lobby` to everyone connected.
- Join with a token that matches a player re-attaches that player. If that player already had a connection, the old one gets `Replaced` and is listed in `out.close`.
- A bad name is `Refused`. A fifth distinct player is `Refused` with reason `table is full`.
- Before the match starts, `drop_conn` removes the player and re-sends `Lobby`.
- The fourth join starts the match: seat order is a shuffle of the four players driven by `seed`, first leader is `seed % 4`, and every connection gets a `Game` whose `you` is its own seat and whose `view.seat == you`.
- Across seeds 0 to 49, the shuffle produces more than one team pairing (teams are random, not join order).
- After the start, `drop_conn` keeps the seat, marks it disconnected, and re-sends `Game` to the others. The match does not advance.
- `Play` and `EndTrick` from the seated connection go to `rules.Match`; on success everyone gets a fresh `Game`. A `MoveError` becomes `Refused` to the sender only, with reasons `not your turn`, `you do not hold that card`, `that card does not cut`, `not now`.
- `NextHand` works only in `HandOver`. `PlayAgain` works only in `Won`: it reshuffles seats with `seed`, resets scores, deals. A second press is `Refused`.
- `Release { seat }` works only after the start, only from a connected seated player, only on a disconnected seat: that seat's token is cleared so the next tokenless `Join` takes it (with the new name) instead of being refused as a fifth player.
- A message from a connection with no seat is `Refused` with `join first`. `Play` before the start is `Refused`.
- No `Game` message ever contains a card from another seat's hand (property over seeds, checking every `Out`).
- Every call sets `last_active_ms`.

- [ ] **Step 1: Write the failing tests** for the list above in `server/room_tests.blood`, with a helper that joins four named players and returns the room and outbox.
- [ ] **Step 2: Run** `blood test server/`. Expected: fails, `Room` undefined.
- [ ] **Step 3: Implement** `server/room.blood`.
- [ ] **Step 4: Run** `blood test`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(server): room logic for invites, seats, play and rejoin`.

---

### Task 3: Many rooms

**Files:**
- Create: `server/rooms.blood`
- Test: `server/rooms_tests.blood`

**Interfaces:**
- Produces:
  - `pub struct Rooms` (private: rooms by code, which room each connection is in, a generator state).
  - `pub fn Rooms.new(seed: u64) -> Rooms`
  - `pub fn Rooms.on_text(mut rs: Rooms, conn: u64, text: str, now_ms: u64, mut out: Outbox)`: decodes with `rules.decode_client`; `Create` makes a room with a fresh code and joins the sender; `Join` finds the room (code compared in upper case) or answers `Refused` with `no such table`; everything else goes to the sender's room, or `Refused` with `join first`. Bad text answers `Refused` with `bad message`.
  - `pub fn Rooms.on_close(mut rs: Rooms, conn: u64, now_ms: u64, mut out: Outbox)`
  - `pub fn Rooms.expire(mut rs: Rooms, now_ms: u64) -> u64`: removes rooms with nobody connected whose `last_active_ms` is more than 7,200,000 ms old, guarding the subtraction. Returns how many.
  - `pub fn Rooms.len(rs: Rooms) -> u64`
  - `pub fn random_code(mut state: u64, len: u64) -> str`: from the alphabet in Global Constraints.
- Seeds and tokens come from the generator state, which `Rooms.new` seeds and every call advances.

- [ ] **Step 1: Write the failing tests:** create then join by code in lower case reaches the same room; four joins through `on_text` yield four `Game` messages; unknown code, bad JSON and a message before joining are refused; two rooms do not see each other's messages; `expire` removes only empty old rooms and does not trap when `now_ms` is smaller than `last_active_ms`; 1,000 codes are all 6 characters from the alphabet and not all equal.
- [ ] **Step 2: Run** `blood test server/rooms_tests.blood`. Expected: fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `blood test`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 5: Commit** `feat(server): rooms, codes and expiry`.

---

### Task 4: The server program

**Files:**
- Create: `server/net.blood`, `server/main.blood`, `server/e2e.mjs`
- Modify: `server/package.blood` (http dep, `entry: "server.main"`)

**Interfaces:**
- Consumes: `Rooms`, `Outbox`; the socket pattern in `proofs/ws_echo/main.blood` (`WsConn`, frame handling, `read_ready`, `flush`, the `Exchange`, `Ticker` and state layers).
- Produces: a program serving
  - `GET /` and `GET /t/*code`: `web/index.html` from the static folder,
  - `GET /static/*path`: files from the folder named by `SEPTICA_WEB` (default `out/web`),
  - `GET /ws`: the game socket,
  - `GET /health`: `ok rooms=N conns=N`.
- `net.blood` holds connection I/O copied from the proof and adapted: each complete text message goes to `Rooms.on_text`; each dead socket to `Rooms.on_close`; every `Out` is queued as a text frame on its connection; connections in `Outbox.close` get close code 4000 after their queue flushes. `Rooms.expire` runs once a minute. The idle rule from the proof is replaced by a ping every 25 s and a drop after 60 s without any frame.
- `Rooms.new` is seeded from `std.sys.Random`.

- [ ] **Step 1: Write `server/e2e.mjs`** (Node 22): four sockets; the first sends `Create`, reads `Welcome` and the code; the other three `Join`; all four receive `Game`; then the script plays whole hands by always sending the first card of `view.legal` (or `EndTrick` in `LeaderChoice`) for whichever socket's turn it is, and `NextHand` when the hand is over, until some `Game` reports `Won`. It asserts that both scores sum to 8 times the hands played, that the winner has at least 100, that no `Game` ever showed a hand longer than 4, then closes one socket mid-turn, reconnects it with its token and checks that it receives `Game` with the same `you`. Prints `e2e ok` and exits 0, or exits 1 with the reason. 60 s timeout.
- [ ] **Step 2: Run** it with no server. Expected: fails to connect.
- [ ] **Step 3: Implement** `net.blood` and `main.blood`.
- [ ] **Step 4: Run** `blood build server.main -o out/septica-server`, start it, `node server/e2e.mjs`. Expected: `e2e ok`. Then `curl -s localhost:8787/health`. Expected: `ok rooms=1 conns=0` or similar.
- [ ] **Step 5: Run** `blood test`, `blood check`, `blood lint`. Expected: pass; lint findings in `server/` fixed, not waived.
- [ ] **Step 6: Commit** `feat(server): websocket game server`.

---

### Task 5: The browser bridge

**Files:**
- Create: `table/package.blood`, `table/frame.blood`, `table/model.blood`, `table/web/index.html`, `table/web/net.js`
- Create: `web/host-patch/` (a patched copy of the two host files that need it) and `scripts/patch-ui-host.sh`
- Test: `table/model_tests.blood`
- Modify: `workspace.blood`, `scripts/build-web.sh` (copy patched host files over the vendored ones)

**Interfaces:**
- Produces (namespace `table`):
  - `pub enum Screen { Start, Lobby, Game, Gone }`
  - `pub struct Model` holding: screen, name field text, room code, token, lobby players, seats, `you`, the latest `rules.PlayerView`, a notice line, and an outbox `Vec<str>`.
  - `pub fn Model.on_server(mut m: Model, text: str)`: decodes `rules.ServerMsg` and updates the model. `Refused` sets the notice. Bad text sets the notice `bad message from server` and changes nothing else.
  - `pub fn Model.on_socket(mut m: Model, open: bool)`: on open, if a code and token are known, queues `Join`. On close, sets the notice `connection lost, retrying`.
  - `pub fn Model.send(mut m: Model, msg: rules.ClientMsg)`: appends the encoded message to the outbox.
  - `pub fn Model.take_out(mut m: Model) -> Vec<str>`
  - Exports beside the surface exports: `net_in(handle, bytes: [u8]) -> bool`, `net_state(handle, open: bool)`, `net_out(handle, mut out: [u8]) -> u32` (copies the next queued message, 0 when none), `set_session(handle, code: [u8], token: [u8], name: [u8])`.
- `net.js`: reads the code from `/t/CODE`, the token and name from `localStorage` (key `septica:CODE`), opens `ws(s)://HOST/ws`, calls `set_session` then `net_state(true)`, forwards messages to `net_in`, drains `net_out` after every step and every message, stores the token when a `Welcome` passes through, rewrites the address bar to `/t/CODE`, and reconnects with backoff of 1, 2, 4, then 8 s. After 5 failed attempts it calls `net_in` with a synthetic `Refused` whose reason is `server unreachable`.
- The host patch is the smallest change that lets `net.js` reach the WebAssembly exports and the surface handle, and request a redraw. Record exactly what was changed in a comment at the top of `scripts/patch-ui-host.sh`.

- [ ] **Step 1: Write the failing tests** in `table/model_tests.blood`: a `Welcome` then `Lobby` moves `Start` to `Lobby` and records code and token; a `Game` moves to `Game` and stores the view; `Refused` sets the notice and keeps the screen; `Refused` with `no such table` moves to `Gone`; bad text leaves the model unchanged apart from the notice; `send` then `take_out` returns the encoded message once; `on_socket(true)` with a known code and token queues exactly one `Join`.
- [ ] **Step 2: Run** `blood test table/`. Expected: fails.
- [ ] **Step 3: Implement** the model, the exports, the host patch, `net.js` and a placeholder `draw` that shows the screen name and notice as text.
- [ ] **Step 4: Run** the server with `SEPTICA_WEB=out/web`, build with `scripts/build-web.sh table table out/web`, open `http://127.0.0.1:8787/` in headless Chrome through the DevTools script, and confirm the placeholder text changes from `Start` after a `Create` is injected with `net_in`'s counterpart (call `Model.send` through a test hook button). Expected: screenshot shows `Lobby` and a code.
- [ ] **Step 5: Run** `blood test`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 6: Commit** `feat(table): browser bridge between the socket and the Blood screen`.

---

### Task 6: The four screens

**Files:**
- Create: `table/text.blood`, `table/theme.blood`, `table/cards.blood`, `table/screens.blood`
- Modify: `table/model.blood` (`Msg`, `on`), `table/frame.blood`
- Test: `table/screens_tests.blood`

**Interfaces:**
- Consumes: Task 5's `Model`; the card drawing proven in `proofs/cards_ui/view.blood` (use `v.text_box` with a fixed width for suit symbols).
- Produces:
  - `pub enum Msg { NameChanged { text: str }, Create, JoinTable, PlayCard { card: rules.Card }, EndTrick, NextHand, PlayAgain, Release { seat: u8 }, CopyLink }`
  - `pub fn draw(m: Model, mut v: ui.View<Msg>)` and `pub fn on(mut m: Model, move msg: Msg, move cmds: ui.Cmds<Msg>) -> ui.Cmds<Msg>`
  - `pub fn seat_at(you: u8, place: u8) -> u8`: which seat sits at screen place 0 (bottom, you), 1 (left), 2 (top, partner), 3 (right), going clockwise.
- Screens:
  - **Start:** game title, a name field, "New table". With a code in the address, the button reads "Join table".
  - **Lobby:** the four places filling with names, the link to share, "waiting for N more".
  - **Game:** felt table. Your hand at the bottom, face up, legal cards bright and the rest dimmed; partner at the top and opponents left and right as name, card backs for their count, and a dot when disconnected; the trick in the centre laid out by who played each card, with the winning card ringed; "Us" and "Them" totals, this hand's points and the pile count; whose turn it is in words; "Continue" is implied by playing a cut and "End trick" is a button in `LeaderChoice`; after a trick ends, the last trick stays visible in the centre until the next card is played; a "Release seat" button beside a disconnected player; at `HandOver` a panel with this hand's result and "Next hand".
  - **Result:** winning team's names, final score, "Play again".
  - **Gone:** "This table no longer exists" and "New table".
- The notice line shows at the bottom of every screen and clears on the next successful message.

- [ ] **Step 1: Write the failing tests:** `seat_at` for every `you` puts the partner at place 2 and keeps clockwise order; `on(PlayCard)` queues exactly one `Play` message and only when the card is in `view.legal`; `on(Create)` with an empty name sets a notice and queues nothing; `on(EndTrick)` queues `EndTrick`; a headless draw of each screen (using `ui.Window.headless` as `blood guide ui` describes) completes without trapping for: empty model, lobby with 1 and 4 players, a game view at the first move, in `LeaderChoice`, at `HandOver`, at `Won`, and with a 20-character name containing `ȘȚăâî`.
- [ ] **Step 2: Run** `blood test table/`. Expected: fails.
- [ ] **Step 3: Implement** the screens.
- [ ] **Step 4: Run** the server and open four headless tabs through the DevTools script: create in one, join in three, screenshot each. Expected: four table screens, each showing its own four cards face up and three opponents face down. Play one full trick by clicking and screenshot again.
- [ ] **Step 5: Run** `blood test`, `blood check`, `blood lint`. Expected: pass.
- [ ] **Step 6: Commit** `feat(table): start, lobby, game and result screens`.

---

### Task 7: One command, and the owner's playtest

**Files:**
- Create: `scripts/dev.sh`, `README.md`

- [ ] **Step 1: `scripts/dev.sh`** builds the server and the web folder, starts the server with `SEPTICA_WEB=out/web`, and prints the address. `README.md` says how to run it, how to invite friends through a tunnel, and what is not built yet (video, phones, card art).
- [ ] **Step 2: Run** `scripts/dev.sh`, then `node server/e2e.mjs` against it. Expected: `e2e ok`.
- [ ] **Step 3: Ask the owner** to open the address in four tabs and play a hand. Record what they report in `docs/superpowers/notes/`.
- [ ] **Step 4: Commit** `chore: dev script and readme`.
