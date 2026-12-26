// Node 22: two WebSockets against the Blood server.
const URL = process.env.WS_URL ?? "ws://127.0.0.1:8787/ws";
const want = ["echo: salut", "echo: Ștefan", "echo: again"];
const got = [];

const timer = setTimeout(() => {
  console.error(`timeout after 10s; received ${JSON.stringify(got)}`);
  process.exit(2);
}, 10_000);

function open(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    ws.addEventListener("open", () => resolve(ws));
    ws.addEventListener("error", () => reject(new Error(`${name}: socket error`)));
  });
}

function next(ws) {
  return new Promise((resolve, reject) => {
    ws.addEventListener("message", (e) => resolve(e.data), { once: true });
    ws.addEventListener("close", () => reject(new Error("closed before a reply")), { once: true });
  });
}

function closed(ws) {
  return new Promise((resolve) => {
    ws.addEventListener("close", (e) => resolve(e), { once: true });
  });
}

try {
  const [a, b] = await Promise.all([open("a"), open("b")]);

  let t = performance.now();
  a.send("salut");
  got.push(await next(a));
  console.log(`a <- ${got.at(-1)}  (${(performance.now() - t).toFixed(1)} ms)`);

  t = performance.now();
  b.send("Ștefan");
  got.push(await next(b));
  console.log(`b <- ${got.at(-1)}  (${(performance.now() - t).toFixed(1)} ms)`);

  const aClosed = closed(a);
  a.close(1000, "bye");
  const ev = await aClosed;
  console.log(`a closed: code=${ev.code} clean=${ev.wasClean}`);

  t = performance.now();
  b.send("again");
  got.push(await next(b));
  console.log(`b <- ${got.at(-1)}  (${(performance.now() - t).toFixed(1)} ms)`);

  const bClosed = closed(b);
  b.close(1000);
  await bClosed;

  const hits = want.filter((w, i) => got[i] === w).length;
  clearTimeout(timer);
  if (hits === want.length && got.length === want.length) {
    console.log(`ok ${hits}/${want.length}`);
    process.exit(0);
  }
  console.error(`FAIL ${hits}/${want.length}: ${JSON.stringify(got)}`);
  process.exit(1);
} catch (err) {
  clearTimeout(timer);
  console.error(`FAIL: ${err.message}; received ${JSON.stringify(got)}`);
  process.exit(1);
}
