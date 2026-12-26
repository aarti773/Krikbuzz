import type { Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { Ball, Match } from "./models.js";
import { unpackDelivery, withCall } from "./deliveryStorage.js";
import { deliveries, parseSince } from "./matches.js";
import { chatEvents } from "./chat.js";
import { deliveryEvents } from "./cricket/simulator.js";

type Peer = { cursor: number; through: number; busy: boolean; alive: boolean };
function send(ws: WebSocket, text: string) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > 512 * 1024) {
    ws.terminate();
    return false;
  }
  ws.send(text);
  return true;
}

// Only one reader per socket. While it runs, new commits extend the
// target sequence instead of accumulating an unbounded in-memory queue.
async function replay(ws: WebSocket, p: Peer) {
  p.busy = true;
  try {
    while (p.cursor < p.through && ws.readyState === WebSocket.OPEN) {
      for await (const ball of deliveries("demo", p.cursor, p.through)) {
        if (!send(ws, JSON.stringify({ type: "ball", ...ball }))) return;
        p.cursor = ball.seq;
      }
    }
  } catch {
    ws.close(1011, "Replay interrupted");
  } finally {
    p.busy = false;
  }
}

export function attachHub(
  server: Server,
  origin: string,
  events = { balls: deliveryEvents, chat: chatEvents },
) {
  const hub = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: 1024,
    perMessageDeflate: false,
  });
  const peers = new Map<WebSocket, Peer>();
  function broadcast(message: { matchId: string }) {
    if (message.matchId !== "demo") return;
    const text = JSON.stringify({ type: "chat", message });
    for (const ws of peers.keys()) send(ws, text);
  }
  events.chat.on("accepted", broadcast);
  hub.on("connection", (ws, req) => {
    ws.on("error", () => ws.terminate());
    ws.on("close", () => peers.delete(ws));
    ws.on("message", () => ws.close(1008, "Read only"));
    const q = new URL(req.url!, "http://localhost").searchParams;
    const since = parseSince(q.get("since") ?? undefined);
    if (
      (req.headers.origin && req.headers.origin !== origin) ||
      q.get("matchId") !== "demo" ||
      q.getAll("matchId").length !== 1 ||
      q.getAll("since").length > 1 ||
      since === null
    ) {
      ws.close(1008, "Invalid subscription");
      return;
    }
    const p: Peer = { cursor: since, through: 0, busy: true, alive: true };
    peers.set(ws, p);
    ws.on("pong", () => {
      p.alive = true;
    });
    void Match.findById("demo")
      .select("lastSeq")
      .lean()
      .then((match) => {
        if (!match || since > match.lastSeq) {
          ws.close(1008, "Invalid cursor");
          return;
        }
        if (!q.has("since")) p.cursor = match.lastSeq;
        p.through = Math.max(p.through, match.lastSeq);
        return replay(ws, p);
      })
      .catch(() => ws.close(1011, "Subscription failed"));
  });
  function publish(ball: { seq: number; batterRuns?: number | null }) {
    if (!peers.size) return;
    const text = JSON.stringify({ type: "ball", ...withCall(ball) });
    for (const [ws, p] of peers) {
      if (ball.seq <= p.through) continue;
      p.through = ball.seq;
      if (p.busy) continue;
      if (ball.seq === p.cursor + 1) {
        if (send(ws, text)) p.cursor = ball.seq;
      } else void replay(ws, p);
    }
  }
  events.balls.on("committed", publish);
  // One indexed read per notification regardless of the number of local viewers.
  function catchUp(seq: number) {
    if (!peers.size) return;
    void Ball.findOne({ matchId: "demo", seq })
      .select("-_id -finalScorecard -highlights")
      .lean()
      .then((ball) => {
        if (ball) publish(unpackDelivery(ball));
      })
      .catch(() => console.warn("Waiting for delivery recovery"));
  }
  // Recover missed process events through the same cursor checks.
  let reading = false;
  const poll = setInterval(async () => {
    if (reading || !peers.size) return;
    reading = true;
    try {
      const ball = await Ball.findOne({ matchId: "demo" })
        .sort({ seq: -1 })
        .select("-_id -finalScorecard -highlights")
        .lean();
      if (!ball) return;
      publish(unpackDelivery(ball));
    } catch {
      for (const ws of peers.keys()) ws.close(1011, "Feed interrupted");
    } finally {
      reading = false;
    }
  }, 2000);
  const heartbeat = setInterval(() => {
    for (const [ws, p] of peers) {
      if (!p.alive) {
        ws.terminate();
        continue;
      }
      p.alive = false;
      ws.ping();
    }
  }, 15000);
  function close() {
    events.balls.off("committed", publish);
    events.chat.off("accepted", broadcast);
    clearInterval(poll);
    clearInterval(heartbeat);
    for (const ws of hub.clients) ws.terminate();
    hub.close();
  }
  return { close, catchUp, broadcast, peers: () => peers.size };
}
