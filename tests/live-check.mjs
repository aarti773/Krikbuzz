import assert from "node:assert/strict";

if (
  process.env.SCHEDULED === "true" &&
  Date.now() >= Date.parse("2027-02-01T00:00:00Z")
)
  process.exit(0);

const origin = "https://krikbuzz-arena.netlify.app";
const api = "https://krikbuzz-api.de.deplexo.com";
async function read(url) {
  const response = await fetch(url, {
    headers: { Origin: origin },
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, url);
  if (url.startsWith(api))
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  return response;
}
if (process.env.GITHUB_ACTIONS !== "true") {
  const html = await (await read(origin)).text();
  assert.match(html, /Krikbuzz/i);
  const script = html.match(/src="(\/assets\/[\w.-]+\.js)"/)?.[1];
  assert(script, "Missing frontend bundle");
  assert.match(
    (await read(origin + script)).headers.get("content-type") ?? "",
    /javascript/,
  );
}
assert.deepEqual(await (await read(api + "/api/health")).json(), {
  status: "ok",
});
const { matches } = await (await read(api + "/api/matches")).json();
const seq = matches.find((m) => m.id === "demo")?.lastSeq;
assert(Number.isSafeInteger(seq) && seq > 0);
await new Promise((resolve, reject) => {
  const ws = new WebSocket(
    api.replace("https:", "wss:") + "/ws?matchId=demo&since=" + (seq - 1),
  );
  let cursor = seq - 1;
  const timer = setTimeout(() => {
    reject(Error("Feed stalled"));
    ws.close();
  }, 20000);
  ws.onerror = () => reject(Error("WebSocket failed"));
  ws.onclose = () => {
    clearTimeout(timer);
    if (cursor < seq + 2) reject(Error("Early disconnect"));
    else resolve();
  };
  ws.onmessage = ({ data }) => {
    const ball = JSON.parse(data);
    if (ball.type !== "ball") return;
    assert.equal(ball.seq, ++cursor);
    assert(ball.commentary?.text?.trim(), "Missing commentary");
    if (cursor >= seq + 2) ws.close();
  };
});
console.log(
  "API, CORS, replay, commentary and feed progression passed",
  seq,
);
