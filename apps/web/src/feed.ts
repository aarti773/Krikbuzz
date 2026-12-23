import {
  score,
  newInnings,
  type Innings,
  type BallEvent,
} from "@krikbuzz/shared";
import type { Message } from "./Chat";
export type Board = {
  cycle: number;
  innings: number;
  scorecard: Innings;
  firstInnings: Innings | null;
  lastSeq: number;
  recent: BallEvent[];
};

function applyBall(board: Board, ball: BallEvent): Board {
  const changed = board.cycle !== ball.cycle || board.innings !== ball.innings;
  const before = changed ? newInnings(ball.scoreAfter.target) : board.scorecard;
  const { state } = score(
    before,
    ball.wide
      ? { kind: "wide" }
      : ball.wicket
        ? { kind: "bowled" }
        : { kind: ball.noBall ? "noBall" : "bat", runs: ball.batterRuns },
  );
  const after = ball.scoreAfter;
  if (
    state.totalRuns !== after.runs ||
    state.wickets !== after.wickets ||
    state.legalBalls !== after.legalBalls
  )
    throw Error("Score mismatch");
  return {
    cycle: ball.cycle,
    innings: ball.innings,
    lastSeq: ball.seq,
    scorecard: state,
    firstInnings: changed
      ? ball.innings === 2
        ? board.scorecard
        : null
      : board.firstInnings,
    recent: changed ? [ball] : [ball, ...board.recent.slice(0, 29)],
  };
}

export function subscribe(
  api: string,
  status: (value: string) => void,
  update: (board: Board) => void,
  onChat: (message: Message) => void,
) {
  let board: Board | undefined;
  let socket: WebSocket | undefined, timer: number | undefined;
  let cursor: number | undefined,
    attempt = 0,
    stopped = false;
  function retry() {
    if (stopped) return;
    status("Reconnecting");
    timer = window.setTimeout(
      connect,
      Math.min(15000, 500 * 2 ** attempt++) * (0.75 + Math.random() * 0.25),
    );
  }
  async function connect() {
    try {
      if (cursor === undefined) {
        const response = await fetch(api + "/api/matches", {
          signal: AbortSignal.timeout(5000),
        });
        const { matches } = await response.json();
        const snapshot = matches.find((m: { id: string }) => m.id === "demo");
        const seq = snapshot?.lastSeq;
        if (!Number.isSafeInteger(seq)) throw Error("Missing snapshot");
        const responseHistory = await fetch(
          api + "/api/matches/demo/balls?since=" + Math.max(0, seq - 30),
          { signal: AbortSignal.timeout(5000) },
        );
        const { balls } = await responseHistory.json();
        if (stopped) return;
        const recent = balls
          .filter(
            (b: BallEvent) =>
              b.seq <= seq &&
              b.cycle === snapshot.cycle &&
              b.innings === snapshot.innings,
          )
          .reverse();
        board = { ...snapshot, recent } as Board;
        update(board);
        cursor = seq;
      }
      if (stopped) return;
      const url = new URL("/ws", api || location.origin);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("matchId", "demo");
      url.searchParams.set("since", String(cursor));
      const ws = (socket = new WebSocket(url));
      ws.onopen = () => {
        if (!stopped) status("Connected");
      };
      ws.onclose = (event) => {
        if (event.code === 1008) cursor = undefined;
        retry();
      };
      ws.onmessage = (event) => {
        if (stopped || ws.readyState !== WebSocket.OPEN) return;
        try {
          const ball = JSON.parse(event.data);
          if (ball.type === "chat") {
            onChat(ball.message);
            return;
          }
          if (ball.type !== "ball" || ball.seq <= cursor!) return;
          if (ball.seq !== cursor! + 1) {
            ws.close();
            return;
          }
          board = applyBall(board!, ball);
          update(board);
          cursor = ball.seq;
          attempt = 0;
        } catch {
          cursor = undefined;
          ws.close();
        }
      };
    } catch {
      retry();
    }
  }
  void connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
