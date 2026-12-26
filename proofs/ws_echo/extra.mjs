// Raw-socket checks the browser-style WebSocket API cannot express:
// split frames, ping/pong, fragmented messages, 16-bit lengths, abrupt drops, broadcast.
import net from "node:net";
import crypto from "node:crypto";

const HOST = "127.0.0.1", PORT = 8787;
const timer = setTimeout(() => { console.error("timeout"); process.exit(2); }, 10_000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function frame(opcode, payload, fin = true) {
  const p = Buffer.from(payload);
  const key = crypto.randomBytes(4);
  let head;
  if (p.length < 126) head = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | p.length]);
  else { head = Buffer.alloc(4); head[0] = (fin ? 0x80 : 0) | opcode; head[1] = 0x80 | 126; head.writeUInt16BE(p.length, 2); }
  const masked = Buffer.from(p);
  for (let i = 0; i < masked.length; i++) masked[i] ^= key[i & 3];
  return Buffer.concat([head, key, masked]);
}

async function connect() {
  const sock = net.connect(PORT, HOST);
  await new Promise((r) => sock.once("connect", r));
  let buf = Buffer.alloc(0);
  const waiters = [];
  sock.on("data", (d) => { buf = Buffer.concat([buf, d]); waiters.splice(0).forEach((w) => w()); });
  sock.on("close", () => { sock.ended = true; waiters.splice(0).forEach((w) => w()); });
  const more = () => new Promise((r) => waiters.push(r));
  const key = crypto.randomBytes(16).toString("base64");
  sock.write(`GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  while (buf.indexOf("\r\n\r\n") < 0) await more();
  const end = buf.indexOf("\r\n\r\n");
  const head = buf.subarray(0, end).toString();
  buf = buf.subarray(end + 4);
  const accept = crypto.createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  if (!head.startsWith("HTTP/1.1 101") || !head.includes(accept)) throw new Error("bad handshake: " + head);
  async function read() {            // one server frame: { opcode, text }
    for (;;) {
      if (buf.length >= 2) {
        let len = buf[1] & 0x7f, at = 2;
        if (buf[1] & 0x80) throw new Error("server frame is masked");
        if (len === 126) { if (buf.length < 4) { await more(); continue; } len = buf.readUInt16BE(2); at = 4; }
        if (buf.length >= at + len) {
          const f = { opcode: buf[0] & 0x0f, payload: buf.subarray(at, at + len) };
          buf = buf.subarray(at + len);
          f.text = f.payload.toString();
          return f;
        }
      }
      if (sock.ended) return { opcode: -1, text: "<eof>" };
      await more();
    }
  }
  return { sock, read };
}

let pass = 0, total = 0;
function check(name, ok, detail = "") { total++; if (ok) pass++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? "  " + detail : ""}`); }

const a = await connect();
const b = await connect();

// 1. one text frame delivered in three TCP writes, 30 ms apart
const f = frame(1, "split across reads");
a.sock.write(f.subarray(0, 1)); await sleep(30);
a.sock.write(f.subarray(1, 9)); await sleep(30);
a.sock.write(f.subarray(9));
let r = await a.read();
check("frame split across three reads", r.opcode === 1 && r.text === "echo: split across reads", r.text);

// 2. ping -> pong with the same payload
a.sock.write(frame(9, "p1"));
r = await a.read();
check("ping answered with pong", r.opcode === 10 && r.text === "p1");

// 3. two frames in one TCP write
a.sock.write(Buffer.concat([frame(1, "one"), frame(1, "two")]));
const r1 = await a.read(), r2 = await a.read();
check("two frames in one write", r1.text === "echo: one" && r2.text === "echo: two");

// 4. fragmented message with a ping in the middle
a.sock.write(frame(1, "frag", false)); await sleep(20);
a.sock.write(frame(9, "mid"));
a.sock.write(frame(0, "mented"));
const g1 = await a.read(), g2 = await a.read();
check("fragmented message, ping interleaved", g1.opcode === 10 && g2.text === "echo: fragmented", `${g1.opcode}/${g2.text}`);

// 5. 16-bit length (300 bytes) both ways
const big = "x".repeat(300);
a.sock.write(frame(1, big));
r = await a.read();
check("300-byte message (16-bit length)", r.text === "echo: " + big);

// 6. a message on A is pushed to B as well
a.sock.write(frame(1, "@all cărți"));
const ba = await a.read(), bb = await b.read();
check("message on A pushed to B", /^from \d+: cărți$/.test(bb.text) && ba.text === bb.text, bb.text);

// 7. A drops without a close frame; B keeps working
a.sock.destroy(); await sleep(50);
b.sock.write(frame(1, "still here"));
r = await b.read();
check("B survives A dropping abruptly", r.text === "echo: still here");

// 8. close handshake: server echoes the close frame, then closes the socket
b.sock.write(frame(8, Buffer.from([0x03, 0xe8])));
r = await b.read();
const tail = await b.read();
check("close frame echoed, then EOF", r.opcode === 8 && r.payload.readUInt16BE(0) === 1000 && tail.opcode === -1);

// 9. an unmasked client frame is refused with close 1002
const c = await connect();
c.sock.write(Buffer.from([0x81, 0x02, 0x68, 0x69]));
r = await c.read();
check("unmasked client frame -> close 1002", r.opcode === 8 && r.payload.readUInt16BE(0) === 1002);
c.sock.destroy();

clearTimeout(timer);
console.log(`extra ${pass}/${total}`);
process.exit(pass === total ? 0 : 1);
