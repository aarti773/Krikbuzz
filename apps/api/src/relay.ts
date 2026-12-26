import { createClient } from "@redis/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { EventEmitter } from "node:events";

const event = z.discriminatedUnion("type", [
  z.object({
    source: z.string(),
    type: z.literal("ball"),
    seq: z.number().int().positive(),
  }),
  z.object({
    source: z.string(),
    type: z.literal("chat"),
    message: z.object({
      id: z.string(),
      matchId: z.literal("demo"),
      name: z.string().max(60),
      text: z.string().max(280),
      createdAt: z.string(),
    }),
  }),
]);

export async function connectRelay(
  url: string,
  events: { balls: EventEmitter; chat: EventEmitter },
  hub: {
    catchUp: (seq: number) => void;
    broadcast: (message: { matchId: string }) => void;
  },
  channel = "krikbuzz:demo:v1",
) {
  const source = randomUUID();
  const publisher = createClient({
    url,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 128,
  });
  const subscriber = publisher.duplicate();
  for (const client of [publisher, subscriber])
    client.on("error", () => console.warn("Redis connection interrupted"));
  function send(payload: object) {
    if (publisher.isReady)
      void publisher
        .publish(channel, JSON.stringify({ source, ...payload }))
        .catch(() => console.warn("Redis event unavailable"));
  }
  const ball = ({ seq }: { seq: number }) => send({ type: "ball", seq });
  const chat = (message: object) => send({ type: "chat", message });
  function close() {
    events.balls.off("committed", ball);
    events.chat.off("accepted", chat);
    for (const client of [publisher, subscriber])
      if (client.isOpen) client.destroy();
  }
  try {
    await Promise.all([publisher.connect(), subscriber.connect()]);
    await subscriber.subscribe(channel, (raw) => {
      if (raw.length > 4096) return;
      try {
        const parsed = event.safeParse(JSON.parse(raw));
        if (!parsed.success || parsed.data.source === source) return;
        const data = parsed.data;
        if (data.type === "ball") hub.catchUp(data.seq);
        else hub.broadcast(data.message);
      } catch {
        console.warn("Invalid Redis event");
      }
    });
    events.balls.on("committed", ball);
    events.chat.on("accepted", chat);
    return close;
  } catch (error) {
    close();
    throw error;
  }
}
