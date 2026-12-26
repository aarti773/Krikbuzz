import { test, expect, vi } from "vitest";
import { createServer } from "node:http";
import { EventEmitter, once } from "node:events";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import mongoose from "mongoose";
import { database } from "../local.mjs";
import { connectRelay } from "../src/relay";
import { attachHub } from "../src/realtime";
import { deliveryEvents, ensureDemo, advance } from "../src/cricket/simulator";
import { initModels } from "../src/models";

const url = process.env.TEST_REDIS_URL;
test.skipIf(!url)(
  "two independent hubs relay committed balls and chat without echoing",
  async () => {
    const db = await database();
    const channel = "test:" + randomUUID();
    const cleanup: (() => void)[] = [];
    try {
      await mongoose.connect(db.getUri());
      await initModels();
      await ensureDemo();
      async function start(balls: EventEmitter) {
        const events = { balls, chat: new EventEmitter() };
        const server = createServer();
        const hub = attachHub(server, "http://localhost:5173", events);
        cleanup.push(() => {
          hub.close();
          server.close();
        });
        const received = vi.spyOn(hub, "catchUp");
        cleanup.push(await connectRelay(url!, events, hub, channel));
        server.listen(0, "127.0.0.1");
        await once(server, "listening");
        const address = server.address();
        if (!address || typeof address === "string")
          throw Error("Missing bound port");
        const ws = new WebSocket(
          "ws://127.0.0.1:" + address.port + "/ws?matchId=demo&since=0",
        );
        const messages: string[] = [];
        ws.on("message", (raw) => {
          const data = JSON.parse(raw.toString());
          messages.push(
            data.type === "ball" ? "ball:" + data.seq : data.message.id,
          );
        });
        cleanup.push(() => ws.terminate());
        await once(ws, "open");
        return { messages, events, received };
      }
      const first = await start(deliveryEvents);
      const second = await start(new EventEmitter());
      await advance(new Date(), { kind: "bat", runs: 4 });
      await expect.poll(() => second.received.mock.calls.length).toBe(1);
      await expect.poll(() => second.messages).toEqual(["ball:1"]);
      expect(first.received).not.toHaveBeenCalled();
      second.events.chat.emit("accepted", {
        matchId: "demo",
        id: "chat:1",
        name: "Fan",
        text: "Four!",
        createdAt: new Date().toISOString(),
      });
      await expect.poll(() => first.messages).toEqual(["ball:1", "chat:1"]);
      expect(second.messages).toEqual(first.messages);
    } finally {
      for (const close of cleanup.reverse()) close();
      await mongoose.disconnect();
      await db.stop();
    }
  },
  60000,
);
