import { database } from "../apps/api/local.mjs";
import { chromium } from "playwright";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import express from "express";
import { WebSocket } from "ws";

const origin = "http://127.0.0.1:15174",
  base = "http://127.0.0.1:14001";
const db = await database();
const env = {
  ...process.env,
  PORT: "14001",
  WEB_ORIGIN: origin,
  MONGODB_URI: db.getUri(),
  JWT_SECRET: randomBytes(48).toString("hex"),
  GROQ_API_KEY: "",
  AI_SUMMARIES: "false",
  AI_ANSWERS: "false",
  AI_COMMENTARY: "false",
  NODE_ENV: "production",
};
const api = fork("apps/api/dist/server.js", [], {
  env,
  execArgv: [
    "--import",
    "data:text/javascript," +
      encodeURIComponent(
        "setInterval(()=>process.send(process.resourceUsage().maxRSS),250).unref()",
      ),
  ],
});
let peak = 0,
  browser,
  web;
api.on("message", (n) => (peak = Math.max(peak, n)));
const sockets = [];
try {
  for (let i = 0; i < 100 && api.exitCode === null; i++) {
    if (
      await fetch(base + "/api/health")
        .then((r) => r.ok)
        .catch(() => false)
    )
      break;
    await wait(250);
  }
  assert.equal(api.exitCode, null);
  const probe = fork("tests/deployment.mjs", [base, origin, "12"]);
  assert.equal((await once(probe, "exit"))[0], 0);
  const ws = "ws://127.0.0.1:14001/ws?matchId=demo";
  const bad = new WebSocket(ws, { origin: "https://untrusted.invalid" });
  assert.equal((await once(bad, "close"))[0], 1008);
  web = express()
    .use(express.static("apps/web/dist"))
    .listen(15174, "127.0.0.1");
  await once(web, "listening");
  browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  const connected = page.waitForEvent("websocket", { timeout: 15000 });
  await page.goto(origin);
  assert((await connected).url().startsWith(ws));
  await page
    .getByText("Connected", { exact: true })
    .waitFor({ timeout: 15000 });
  console.log("Chrome cross-origin static bundle and socket passed");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const cdp = await page.context().newCDPSession(page);
  const manifest = await cdp.send("Page.getAppManifest");
  assert.deepEqual(manifest.errors, []);
  assert.equal(JSON.parse(manifest.data).display, "standalone");
  await cdp.detach();
  await page.context().setOffline(true);
  await page.getByText("Offline / Saved scorecard").waitFor();
  const score = await page.getByTestId("score").innerText();
  const reload = await page.reload();
  assert(reload.fromServiceWorker());
  await page.getByText(/Scores may be out of date/).waitFor();
  assert.equal(await page.getByTestId("score").innerText(), score);
  await page.getByRole("button", { name: "Scorecard", exact: true }).click();
  await page.getByRole("table").first().waitFor();
  await page.context().setOffline(false);
  await page.getByText("Connected", { exact: true }).waitFor();
  console.log("Manifest, offline reload, scorecard and reconnection passed");
  await browser.close();
  const received = Array(50).fill(0);
  for (let i = 0; i < 50; i++) {
    const socket = new WebSocket(ws, { origin });
    sockets.push(socket);
    socket.on("message", (raw) => {
      if (JSON.parse(raw.toString()).type === "ball") received[i]++;
    });
  }
  await Promise.all(sockets.map((s) => once(s, "open")));
  await wait(16000);
  assert(sockets.every((s) => s.readyState === WebSocket.OPEN));
  assert(Math.min(...received) >= 5);
  console.log({
    clients: sockets.length,
    minimumDeliveries: Math.min(...received),
    peakMiB: peak / 1024,
  });
} finally {
  sockets.forEach((s) => s.terminate());
  await browser?.close();
  web?.close();
  api.kill();
  await db.stop();
}
