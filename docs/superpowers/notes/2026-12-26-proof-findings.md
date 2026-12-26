# Proof findings, 2026-12-26

Both proofs passed on desktop. Blood 0.0.23, macOS arm64.

## WebSocket: works (no fallback needed)

Program: `proofs/ws_echo`. Run from that folder: `blood build ws_echo.main -o out/ws_echo_bin`, start it, then `node proofs/ws_echo/check.mjs` (prints `ok 3/3`) and `node proofs/ws_echo/extra.mjs` (prints `extra 9/9`). Both were re-run inside this repository after the helper's report.

How it is built:

- `http.serve_exchange(port, http.ServeOptions { tick_ms: .Some(5) })`, with a layer implementing `http.Exchange` (`routes`, `handle`, `on_upgrade`).
- `handle` returns `http.Outcome.Upgrade { head }` with a 101 head and the value from `http.websocket_accept_key`.
- `on_upgrade` receives `http.DetachedConn`. `DetachedConn.into_fd` gives the socket and any early bytes. After that the HTTP server forgets the socket: there is no message callback, we own reading and writing.
- A `Hub` struct inside a `std.sync.Mutex`, held by a `Table.Live` layer, owns every connection. `std.os.Fd` is linear, so the hub stores the raw `i32` and re-wraps it per call.
- An `http.Ticker` layer pumps all sockets every 5 ms: read, decode frames, run the rule with the whole hub mutable, flush, drop dead sockets. Echo round trip printed by `check.mjs` was 3.5 to 5 ms. Idle cost of 0.3% CPU is the helper's report, not scripted. The proof also closes any socket quiet for 30 s; the real server must not copy that rule, because a player may think for longer.
- Frames: `http.ws_decode_frame`, `http.ws_encode_frame_into`. The proof handles split frames, fragments, ping, close, oversize and unmasked frames.

Answers for the real server:

- **One state object writing to any connection:** yes, tried (`@all` message reaches both sockets).
- **Static files on the same port:** yes, tried by hand with curl (the `.wasm` content type was re-checked in this repository; the other cases are the helper's report and no committed script covers them). `http.serve_file` gives `application/wasm` for `.wasm` and refuses `..` paths. Its root is relative to the working directory, and it buffers the whole file (16 MiB cap).
- **Timer tick:** yes, tried. Idle expiry code runs each tick but was never watched firing.

Things to carry into plan 2:

- **A trap kills the whole server.** Checked arithmetic (`a - b` underflow) and `v[i]` out of range exit the process and drop every table. Every value derived from a client or a clock needs a guard. This is the main robustness rule for the server.
- `serve_exchange` needs `http.WorkerLane.None, http.PipeLane.None, http.SseHub.None` listed in `provide`.
- `Grant` lines for `http` must live in the root `workspace.blood`, not in the package.
- Build an entry with its full name: `blood build ws_echo.main`.
- Binds `127.0.0.1` by default; `ServeOptions { addr: http.ANY_ADDR }` for other machines (read, not tried).
- **No TLS on this path.** An upgrade on a TLS session answers 501 (read in source). HTTPS must come from a proxy or tunnel in front. Video calling needs HTTPS for the camera, so the tunnel is required for friends, not optional.
- Not done in the proof: `Origin` check, signal handling, backpressure test, Linux run (it prefers io_uring there), any browser client (only Node and raw TCP).

## Card screen: works on desktop (Canvas 2D)

Program: `proofs/cards_ui`. Build: `scripts/build-web.sh cards_ui proofs/cards_ui out/cards_ui`, serve `out/cards_ui` on localhost. Module size 772 KB.

Seen in headless Chrome at 900x620:

- A felt table (vertical gradient, wood border, rounded corners, drop shadow) and four cards with rank, suit symbol and a large centre pip. Hearts and diamonds red.
- `Ștefan Țăran, în mână:` drew every Romanian letter. Suit symbols ♣ ♦ ♥ ♠ drew.
- A click on a card (sent through the DevTools protocol) selected it: the card lifted, grew, its shadow deepened, and the text changed to `10♦`.

How it is built: layout boxes with `ui.Style` (`gradient`, `radius`, `border`, `shadow_*`, `scale`, `animate`), `v.text`, and `v.on_click` inside the card's box. No canvas calls and no images.

Things to carry into plan 3:

- **Suit symbols are measured too narrow** and get clipped in a plain `v.text`. Use `v.text_box` with a fixed width.
- **`rotation` had no visible effect** in the Canvas 2D renderer. Fanned or tilted cards need checking in the WebGPU renderer, or another approach.
- **The WebGPU renderer was not seen.** Headless Chrome with WebGPU flags never finished loading. A real Chrome window will likely use WebGPU, so the owner's own browser is the real test of the look.
- **No image path found for the browser.** `ui.Window.upload_image` needs the desktop window host. Court-card art (J, Q, K), card backs and table texture would need images, so how to get them into `ui.web` is the open question for a "professional poker" look. Until answered, cards are drawn from shapes and text.
- Not tried: a phone, touch input, dealing or trick animation, passing a network message into the Blood screen. The plan for the last one is an extra exported function beside `step_surface` that the JavaScript socket shim calls with each message.
- The host page needs elements with ids `surface`, `back`, `labels`, `access`; `status`, `error`, `renderer`, `stats` are optional.

## Recommendations

- **Plan 2 (server):** build on the WebSocket path exactly as in `proofs/ws_echo`. Keep game and table logic in plain functions over a `Hub`-like struct so it is testable without sockets.
- **Plan 3 (screens):** Blood's UI is good enough to continue. Settle two things first with the owner looking at a real browser: whether shape-drawn cards meet the "professional poker" standard, and how images reach the browser renderer. Video tiles are HTML `video` elements placed over the Blood surface.
