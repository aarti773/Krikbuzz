export function subscribe(
  api: string,
  status: (value: string) => void,
  onBall: (seq: number) => void,
) {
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
        const seq = matches.find(
          (m: { id: string }) => m.id === "demo",
        )?.lastSeq;
        if (!Number.isSafeInteger(seq)) throw Error("Missing snapshot");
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
          if (ball.type !== "ball" || ball.seq <= cursor!) return;
          if (ball.seq !== cursor! + 1) {
            ws.close();
            return;
          }
          onBall(ball.seq);
          cursor = ball.seq;
          attempt = 0;
        } catch {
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
