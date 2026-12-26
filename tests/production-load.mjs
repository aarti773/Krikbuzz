import { WebSocket } from "ws";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const origin = "https://krikbuzz-arena.netlify.app";
const host = "krikbuzz-api.de.deplexo.com";
// Bound clock offset without assuming symmetric network delays.
let lower = -Infinity,
  upper = Infinity;
async function sampleClock() {
  for (let i = 0; i < 4; i++) {
    const sent = Date.now();
    const response = await fetch("https://" + host + "/api/health", {
      headers: { origin },
      signal: AbortSignal.timeout(10000),
    });
    const received = Date.now();
    const stamp = response.headers.get("x-krikbuzz-time");
    await response.text();
    if (!response.ok || !stamp || !Number.isSafeInteger(Number(stamp))) return;
    lower = Math.max(lower, sent - Number(stamp));
    upper = Math.min(upper, received - Number(stamp));
  }
}
await sampleClock();
const fans = Array.from({ length: 50 }, () => ({ seen: [], rtt: [] }));
const group = fans.slice(0, 5);
let errors = 0;
async function waitFor(check) {
  const end = performance.now() + 30000;
  while (!check()) {
    if (errors || performance.now() > end)
      throw Error("Connection failure or timeout");
    await sleep(25);
  }
}
async function connect(f) {
  const since = f.seen.at(-1)?.seq ?? initial;
  const ws = (f.ws = new WebSocket(
    "wss://" + host + "/ws?matchId=demo&since=" + since,
    { origin, handshakeTimeout: 12000 },
  ));
  ws.on("error", () => errors++);
  ws.on("message", (raw) => {
    const b = JSON.parse(raw.toString());
    if (b.type === "ball")
      f.seen.push({
        seq: b.seq,
        t: performance.now(),
        age: Date.now() - Date.parse(b.createdAt),
        afterCommit: Date.now() - Date.parse(b.committedAt),
      });
  });
  await once(ws, "open");
  const start = performance.now();
  ws.once("pong", () => f.rtt.push(performance.now() - start));
  ws.ping();
}
const response = await fetch("https://" + host + "/api/matches", {
  headers: { origin },
  signal: AbortSignal.timeout(10000),
});
const initial = (await response.json()).matches.find(
  (m) => m.id === "demo",
).lastSeq;
assert(Number.isSafeInteger(initial) && initial > 0);
const last = (f) => f.seen.at(-1)?.seq ?? initial;
const allOpen = () => fans.every((f) => f.ws.readyState === WebSocket.OPEN);
const pct = (a, p) =>
  Math.round([...a].sort((a, b) => a - b)[Math.ceil(a.length * p) - 1]);
try {
  for (let i = 0; i < 50; i += 5)
    await Promise.all(fans.slice(i, i + 5).map(connect));
  assert(allOpen());
  const start = Math.max(...fans.map(last)) + 1;
  await waitFor(() => fans.every((f) => last(f) >= start + 5));
  assert(allOpen());
  const gap = last(fans[5]) + 3;
  await Promise.all(
    group.map((f) => {
      const closed = once(f.ws, "close");
      f.ws.close();
      return closed;
    }),
  );
  await waitFor(() => last(fans[5]) >= gap);
  const recovery = performance.now();
  await Promise.all(group.map(connect));
  await waitFor(() => group.every((f) => last(f) >= gap));
  const recoveryMs = Math.round(performance.now() - recovery);
  const end = Math.max(...fans.map(last)) + 6;
  await waitFor(() => fans.every((f) => last(f) >= end));
  assert(allOpen());
  let missing = 0,
    duplicates = 0,
    unordered = 0;
  for (const f of fans) {
    const ids = f.seen.filter((e) => e.seq <= end).map((e) => e.seq);
    const unique = new Set(ids);
    duplicates += ids.length - unique.size;
    unordered += ids.filter((n, i) => i && n < ids[i - 1]).length;
    for (let i = initial + 1; i <= end; i++) if (!unique.has(i)) missing++;
  }
  const spread = [],
    ages = [],
    direct = [];
  for (const seq of [start, end - 5])
    for (let i = 0; i < 6; i++) {
      const events = fans.map((f) => f.seen.find((e) => e.seq === seq + i));
      const times = events.map((e) => e.t);
      ages.push(...events.map((e) => e.age));
      direct.push(...events.map((e) => e.afterCommit).filter(Number.isFinite));
      spread.push(Math.max(...times) - Math.min(...times));
    }
  const rtt = fans.flatMap((f) => f.rtt);
  await sampleClock();
  const bounded =
    Number.isFinite(lower) && Number.isFinite(upper) && lower <= upper;
  console.log({
    clockOffsetBoundsMs: bounded ? [lower, upper] : null,
    maxTickLatencyBoundsMs: bounded
      ? [Math.max(...ages) - upper, Math.max(...ages) - lower]
      : null,
    maxCommitLatencyBoundsMs:
      bounded && direct.length
        ? [Math.max(...direct) - upper, Math.max(...direct) - lower]
        : null,
    initial,
    start,
    gap,
    end,
    expected: (end - initial) * 50,
    missing,
    duplicates,
    unordered,
    errors,
    recoveryMs,
    pongs: rtt.length,
    medianRTT: pct(rtt, 0.5),
    p95RTT: pct(rtt, 0.95),
    medianSpread: pct(spread, 0.5),
    maxSpread: Math.round(Math.max(...spread)),
    // Cross-machine wall clocks. Includes the transaction, excludes rendering.
    liveSamples: ages.length,
    directSamples: direct.length,
    maxAfterCommitMs: direct.length ? Math.max(...direct) : null,
    p95AfterCommitMs: direct.length ? pct(direct, 0.95) : null,
    minAgeMs: Math.min(...ages),
    medianAgeMs: pct(ages, 0.5),
    p95AgeMs: pct(ages, 0.95),
    maxAgeMs: Math.max(...ages),
    atLeastOneSecond: ages.filter((age) => age >= 1000).length,
  });
  assert.equal(missing + duplicates + unordered + errors, 0);
  assert.equal(rtt.length, 55);
  assert(
    ages.every((age) => Number.isFinite(age) && age >= 0),
    "Check timestamps and clock skew",
  );
} finally {
  for (const f of fans) f.ws?.terminate();
}
