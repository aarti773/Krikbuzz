import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { WebSocket } from "ws";

const [base, origin, seconds = "12"] = process.argv.slice(2);
for (const value of [base, origin]) {
  const url = new URL(value);
  assert.equal(
    url.origin,
    value,
    "Use an origin without credentials, path or trailing slash",
  );
  assert(
    url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)),
  );
}
assert(Number.isInteger(+seconds) && +seconds >= 10 && +seconds <= 3600);
async function snapshot() {
  const response = await fetch(base + "/api/matches", {
    headers: { Origin: origin },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  const demo = (await response.json()).matches.find((m) => m.id === "demo");
  assert(Number.isSafeInteger(demo?.lastSeq));
  return demo.lastSeq;
}
const preflight = await fetch(base + "/api/auth/login", {
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type",
  },
  signal: AbortSignal.timeout(10000),
});
assert(preflight.ok);
assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
assert.match(preflight.headers.get("access-control-allow-methods"), /POST/);
for (const name of ["authorization", "content-type"])
  assert(
    preflight.headers
      .get("access-control-allow-headers")
      .toLowerCase()
      .split(/,\s*/)
      .includes(name),
  );
const blocked = await fetch(base + "/api/health", {
  headers: { Origin: "https://untrusted.invalid" },
  signal: AbortSignal.timeout(10000),
});
assert(
  !["*", "https://untrusted.invalid"].includes(
    blocked.headers.get("access-control-allow-origin"),
  ),
);
const before = await snapshot();
const start = Date.now();
await wait(+seconds * 1000);
const after = await snapshot();
const elapsed = (Date.now() - start) / 1000;
console.log(
  "No requests from this probe for",
  seconds,
  "seconds. Sequence",
  before,
  "to",
  after,
);
assert(
  after - before >= Math.floor(elapsed / 3),
  "Insufficient progress during idle interval",
);
const url = new URL("/ws", base);
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
url.search = new URLSearchParams({ matchId: "demo", since: String(after - 2) });
await new Promise((resolve, reject) => {
  const socket = new WebSocket(url, { origin });
  let cursor = after - 2;
  const timeout = setTimeout(() => socket.terminate(), 20000);
  socket.on("error", reject);
  socket.on("close", () => {
    clearTimeout(timeout);
    if (cursor < after + 2) reject(Error("Feed closed before live delivery"));
    else resolve();
  });
  socket.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString());
      if (message.type !== "ball") return;
      assert.equal(message.seq, cursor + 1);
      cursor++;
      if (cursor >= after + 2) socket.close();
    } catch (error) {
      reject(error);
      socket.terminate();
    }
  });
});
console.log("Ordered replay and two subsequent deliveries passed.");
