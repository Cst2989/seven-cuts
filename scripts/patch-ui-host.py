#!/usr/bin/env python3
"""Patches the staged copy of Blood's browser host so a page script can reach the screen.

Blood's host (web/host/, fetched unmodified at tag v0.0.23) keeps the WebAssembly
instance private. A game needs to pass server messages in and collect messages out.
This makes four small changes to the STAGED copies only; web/host/ stays pristine:

  window.js  two methods on the window object, netIn(text) and netOut(), calling the
             package's own exports net_in / net_out through the host's input buffer.
  host.js    after the window opens: globalThis.bloodSurface = { ui, poke, onStep }.
             poke runs one step; net_in has already marked the screen for a rebuild.
  host.js    at the end of every step: call bloodSurface.onStep(frame), if set. The frame lists the
             rectangles the screen reserved for pictures, which the page script fills with the logo.
  render.js  Safari's engine is sent down the Canvas 2D path instead of WebGPU.

Each anchor must match exactly once, so a new Blood version fails loudly here
instead of silently shipping an unpatched host.

usage: scripts/patch-ui-host.py OUTDIR
"""
import pathlib
import sys

out = pathlib.Path(sys.argv[1])


def patch(name, anchor, addition, before=False):
    path = out / name
    text = path.read_text()
    if text.count(anchor) != 1:
        sys.exit(f"patch-ui-host: expected one match in {name} for: {anchor!r}")
    path.write_text(text.replace(anchor, addition + anchor if before else anchor + addition))


patch("window.js", "    get dead() { return dead },\n", """\
    netIn(text) {
      const payload = encoder.encode(text)
      return guard(() => {
        ensurePlane(planes.input, Math.max(payload.length, 1))
        if (payload.length > 0) new Uint8Array(e.memory.buffer, planes.input.ptr, payload.length).set(payload)
        return !!e.net_in(handle, planes.input.ptr, payload.length)
      })
    },
    netOut() {
      return guard(() => {
        ensurePlane(planes.input, 65536)
        const n = e.net_out(handle, planes.input.ptr, planes.input.cap) >>> 0
        if (!n) return null
        return new TextDecoder().decode(new Uint8Array(e.memory.buffer, planes.input.ptr, n).slice())
      })
    },
""")

text = (out / "host.js").read_text()
lines = [l for l in text.split("\n") if l.strip().startswith("ui = await openWindow(")]
if len(lines) != 1:
    sys.exit("patch-ui-host: expected one openWindow line in host.js")
patch("host.js", lines[0] + "\n", "    globalThis.bloodSurface = { ui, poke: () => send(), onStep: null }\n")
patch("host.js", "      timer = setTimeout(() => { timer = 0; send() }, waitMs)\n    }\n",
      "    globalThis.bloodSurface?.onStep?.(frame)\n")
# Safari's engine (every browser on an iPhone, and Safari on a Mac) offers WebGPU but draws this
# host's frames wrongly with it: text and buttons go missing and old frames show through. Those
# browsers get the Canvas 2D path, which draws the same picture.
anchor = "  if (typeof navigator !== 'undefined' && navigator.gpu) {\n"
path = out / "render.js"
text = path.read_text()
if text.count(anchor) != 1:
    sys.exit("patch-ui-host: expected one WebGPU check in render.js")
path.write_text(text.replace(anchor, """\
  const appleEngine = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent)
    && !/Chrome\\/|Chromium\\/|Edg\\/|Android/.test(navigator.userAgent)
  if (typeof navigator !== 'undefined' && navigator.gpu && !appleEngine) {
"""))
print(f"patched host in {out}")
