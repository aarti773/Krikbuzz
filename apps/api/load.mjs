import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import mongoose from "mongoose";
import { WebSocket } from "ws";
import { database } from "./local.mjs";
import { initModels } from "./dist/models.js";
import { ensureDemo, startSimulator } from "./dist/cricket/simulator.js";
import { attachHub } from "./dist/realtime.js";

const rounds = 25;
const fans = Array.from({ length: 60 }, () => ({
  seen: [],
  live: [],
  pings: 0,
}));
const reconnecting = fans.slice(0, 10);
const server = createServer();
const db = await database();
let hub,
  stop,
  errors = 0;
async function waitFor(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > deadline) throw Error("Timeout: " + String(check));
    await sleep(20);
  }
}
async function connect(fan) {
  const since = fan.seen.at(-1) ?? 0;
  const ws = (fan.ws = new WebSocket(
    "ws://127.0.0.1:" +
      server.address().port +
      "/ws?matchId=demo&since=" +
      since,
  ));
  ws.on("error", () => errors++);
  ws.on("ping", () => fan.pings++);
  ws.on("message", (raw) => {
    const received = Date.now();
    const b = JSON.parse(raw.toString());
    if (
      b.type !== "ball" ||
      b.matchId !== "demo" ||
      !Number.isSafeInteger(b.seq)
    ) {
      errors++;
      return;
    }
    fan.seen.push(b.seq);
    if (!since || b.seq > 10) fan.live.push(received - Date.parse(b.createdAt));
  });
  await once(ws, "open");
}
try {
  await mongoose.connect(db.getUri());
  await initModels();
  await ensureDemo();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  hub = attachHub(server, "http://localhost:5173");
  await Promise.all(fans.map(connect));
  await waitFor(() => hub.peers() === 60);
  const start = Date.now();
  stop = startSimulator(() => errors++);
  await waitFor(() => fans.every((f) => f.seen.includes(6)), 25000);
  for (const f of reconnecting) f.ws.terminate();
  await waitFor(() => hub.peers() === 50);
  await waitFor(() => fans.slice(10).every((f) => f.seen.includes(10)));
  const retry = Date.now();
  await Promise.all(reconnecting.map(connect));
  await waitFor(() => reconnecting.every((f) => f.seen.includes(10)));
  const recoveryMs = Date.now() - retry;
  await waitFor(() => fans.every((f) => f.seen.includes(rounds)), 50000);
  await stop();
  await sleep(350);
  const times = fans.flatMap((f) => f.live).sort((a, b) => a - b);
  const pct = (p) => times[Math.ceil(times.length * p) - 1];
  const expected = Array.from({ length: rounds }, (_, i) => i + 1);
  let missing = 0,
    duplicates = 0,
    outOfOrder = 0;
  for (const { seen } of fans) {
    missing += expected.filter((i) => !seen.includes(i)).length;
    duplicates += seen.length - new Set(seen).size;
    outOfOrder += seen.filter((n, i) => i > 0 && n < seen[i - 1]).length;
  }
  console.log({
    elapsedMs: Date.now() - start,
    received: fans.flatMap((f) => f.seen).length,
    missing,
    duplicates,
    outOfOrder,
    errors,
    live: times.length,
    median: pct(0.5),
    p95: pct(0.95),
    p99: pct(0.99),
    max: times.at(-1),
    recoveryMs,
  });
  assert.equal(errors, 0);
  for (const f of fans) {
    assert.deepEqual(f.seen, expected);
    assert(f.pings >= 2);
  }
  assert.equal(times.length, 1460);
  assert(times.at(-1) < 1000);
  for (const f of fans) f.ws.close();
  await waitFor(() => hub.peers() === 0);
  console.log("Heartbeat and cleanup passed");
} finally {
  await stop?.();
  hub?.close();
  server.close();
  await mongoose.disconnect();
  await db.stop();
}
