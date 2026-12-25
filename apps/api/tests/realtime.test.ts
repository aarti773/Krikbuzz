import { afterAll, beforeAll, test, expect, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import mongoose from "mongoose";
import { WebSocket } from "ws";
import { database } from "../local.mjs";
import { Match, initModels } from "../src/models";
import { attachHub } from "../src/realtime";
import { ensureDemo, advance } from "../src/cricket/simulator";
import * as history from "../src/matches";

const server = createServer();
let db, hub, base;
beforeAll(async () => {
  db = await database();
  await mongoose.connect(db.getUri());
  await initModels();
  await ensureDemo();
  hub = attachHub(server, "http://localhost:5173");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo";
}, 90000);
afterAll(async () => {
  hub?.close();
  server.close();
  await mongoose.disconnect();
  await db?.stop();
});
async function connect(since: number) {
  const socket = new WebSocket(base + "&since=" + since);
  const messages = [];
  socket.on("message", (data) =>
    messages.push({ ...JSON.parse(data.toString()), received: Date.now() }),
  );
  await once(socket, "open");
  return { socket, messages };
}
test("invalid subscriptions are closed", async () => {
  for (const url of [
    base + "&since=-1",
    base + "&since=0&since=1",
    base.replace("demo", "other"),
  ]) {
    const ws = new WebSocket(url);
    expect((await once(ws, "close"))[0]).toBe(1008);
  }
});
test("reconnect catches a new delivery committed during paused replay", async () => {
  const tick = (i: number) =>
    advance(new Date(i * 2500), { kind: "bat", runs: 1 });
  await tick(1);
  const first = await connect(0);
  await expect.poll(() => first.messages.length).toBe(1);
  first.socket.close();
  await once(first.socket, "close");
  await tick(2);
  await tick(3);
  const original = history.deliveries;
  const gate = Promise.withResolvers<void>();
  const spy = vi
    .spyOn(history, "deliveries")
    .mockImplementationOnce(async function* (...args) {
      for await (const ball of original(...args)) {
        yield ball;
        await gate.promise;
      }
    });
  try {
    const fan = await connect(1);
    await expect.poll(() => fan.messages.length).toBe(1);
    await tick(4);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(fan.messages.map((b) => b.seq)).toEqual([2]);
    gate.resolve();
    await expect.poll(() => fan.messages.length).toBe(3);
    await tick(5);
    await expect.poll(() => fan.messages.length).toBe(4);
    expect(fan.messages[3].committedAt).toBeTypeOf("string");
    const replay = await original("demo", 4, 5).next();
    expect(fan.messages[3]).toMatchObject(JSON.parse(JSON.stringify(replay.value)));
    expect(fan.messages.map((b) => b.seq)).toEqual([2, 3, 4, 5]);
    fan.socket.close();
    await expect.poll(() => hub.peers()).toBe(0);
  } finally {
    gate.resolve();
    spy.mockRestore();
  }
}, 15000);
test("50 simultaneous fans receive an ordered live ball within one second", async () => {
  const { lastSeq } = await Match.findById("demo").lean();
  const fans = await Promise.all(
    Array.from({ length: 50 }, () => connect(lastSeq)),
  );
  try {
    expect(hub.peers()).toBe(50);
    const start = Date.now();
    await advance(new Date(), { kind: "wide" });
    await expect
      .poll(() => fans.every((f) => f.messages.length >= 1), { timeout: 4000 })
      .toBe(true);
    const times = fans
      .map((f) => f.messages[0].received - start)
      .sort((a, b) => a - b);
    console.log("50 local clients, tick start to receive (ms)", {
      p95: times[47],
      max: times[49],
    });
    for (const fan of fans) {
      expect(fan.messages).toHaveLength(1);
      expect(fan.messages[0]).toMatchObject({
        type: "ball",
        seq: lastSeq + 1,
        matchId: "demo",
      });
    }
    expect(times[49]).toBeLessThan(1000);
  } finally {
    for (const f of fans) f.socket.close();
  }
  await expect.poll(() => hub.peers()).toBe(0);
}, 20000);
