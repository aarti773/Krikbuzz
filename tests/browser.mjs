import { chromium } from "playwright";
import { createServer } from "vite";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { database } from "../apps/api/local.mjs";
import { createApp } from "../apps/api/dist/app.js";
import { initModels } from "../apps/api/dist/models.js";
import { ensureDemo, advance } from "../apps/api/dist/cricket/simulator.js";
import { attachHub } from "../apps/api/dist/realtime.js";
const db = await database();
let api, web, browser, hub;
try {
  await mongoose.connect(db.getUri());
  await initModels();
  await ensureDemo();
  api = createApp(
    randomBytes(32).toString("hex"),
    "http://localhost:5173",
  ).listen(4000, "127.0.0.1");
  await once(api, "listening");
  hub = attachHub(api, "http://localhost:5173");
  web = await createServer({ root: "apps/web" });
  await web.listen();
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.goto("http://localhost:5173");
    await page.getByText("Connected").waitFor();
    const score = page.getByTestId("score");
    const start = width === 360 ? 0 : 2;
    assert.equal(await score.innerText(), start + "/0");
    if (!start)
      await page.getByText("Waiting for the first delivery.").waitFor();
    let now = width * 10000;
    const play = (kind, runs = 0) =>
      advance(new Date((now += 2500)), { kind, runs });
    await play("wide");
    await page.getByText("Delivery " + (start + 1)).waitFor();
    assert.equal(await score.innerText(), start + 1 + "/0");
    hub.close();
    await page.getByText("Reconnecting").waitFor();
    await page.getByText(/Last known score/).waitFor();
    await play("bat", 1);
    hub = attachHub(api, "http://localhost:5173");
    await page.getByText("Delivery " + (start + 2)).waitFor();
    assert.equal(await score.innerText(), start + 2 + "/0");
    assert.equal(await page.getByRole("listitem").count(), start + 2);
    await page.getByRole("button", { name: "Scorecard" }).click();
    assert.equal(await page.getByRole("table").count(), 2);
    assert.equal(
      await page
        .locator("table")
        .first()
        .locator("tbody td")
        .first()
        .innerText(),
      "1",
    );
    assert.equal(
      await page.locator("table").last().locator("tbody td").nth(1).innerText(),
      String(start + 2),
    );
    assert(
      await page.evaluate(() =>
        [...document.querySelectorAll(".panel")].every(
          (p) => p.scrollWidth <= p.clientWidth,
        ),
      ),
    );
    if (process.env.SCREENSHOT)
      await page.screenshot({ path: process.env.SCREENSHOT + width + ".png" });
    await page.getByRole("button", { name: "Ball by ball" }).click();
    if (width === 1280) {
      for (let i = 0; i < 10; i++) await play("bowled");
      await play("bat", 6);
      await page.getByText(/Delhi Kites won/).waitFor();
      assert.equal(await score.innerText(), "6/0");
      await play("bat", 4);
      await page.getByText(/Simulation #2/).waitFor();
      assert.equal(await score.innerText(), "4/0");
      assert.equal(await page.getByRole("listitem").count(), 1);
    }
    await page.getByText("Create account").click();
    await page.getByLabel("Display name").fill("Fan");
    const email = width + "@example.org",
      password = randomBytes(12).toString("hex");
    for (const action of ["Create account", "Sign in"]) {
      await page.getByLabel("Email address").fill(email);
      const field = page.getByLabel("Password", { exact: true });
      assert.equal(await field.getAttribute("type"), "password");
      await field.fill(password);
      await page.getByRole("button", { name: "Show password" }).press("Space");
      assert.equal(await field.getAttribute("type"), "text");
      await page.getByRole("button", { name: "Hide password" }).click();
      assert.equal(await field.getAttribute("type"), "password");
      await field.press("Enter");
      await page.getByText("Welcome, Fan").waitFor();
      if (action === "Create account")
        await page.getByRole("button", { name: "6-10" }).click();
      await page.getByText(/Prediction saved/).waitFor();
      assert(await page.getByRole("button", { name: "11+" }).isDisabled());
      if (process.env.SCREENSHOT) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: process.env.SCREENSHOT + "pick" + width + ".png",
        });
      }
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.getByText("Sign out").click();
    }
    console.log(width, "passed");
    await page.close();
  }
} finally {
  await browser?.close();
  await web?.close();
  hub?.close();
  api?.close();
  await mongoose.disconnect();
  await db.stop();
}
