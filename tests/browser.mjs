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
    "http://localhost:15173",
    async (text) => (text === "blocked fixture" ? "BLOCK" : "ALLOW"),
  ).listen(14000, "127.0.0.1");
  await once(api, "listening");
  hub = attachHub(api, "http://localhost:15173");
  web = await createServer({
    root: "apps/web",
    cacheDir: "../../.cache/vite-smoke",
    server: {
      port: 15173,
      proxy: {
        "/api": "http://127.0.0.1:14000",
        "/ws": { target: "ws://127.0.0.1:14000", ws: true },
      },
    },
  });
  await web.listen();
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER || "chrome",
  });
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.addInitScript((supported) => {
      Object.defineProperty(window, "webkitSpeechRecognition", {
        value: undefined,
      });
      Object.defineProperty(window, "SpeechRecognition", {
        value: supported
          ? class {
              start() {
                window.testSpeech = this;
              }
              abort() {
                this.cancelled = true;
              }
            }
          : undefined,
      });
    }, width === 1280);
    await page.goto("http://localhost:15173");
    await page.getByText("Connected").waitFor();
    const toggle = (mode) =>
      page.getByRole("button", { name: "Switch to " + mode + " mode" });
    const background = () =>
      page
        .locator("body")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    const light = await background();
    await toggle("dark").press("Enter");
    await page.reload();
    await page.getByText("Connected").waitFor();
    assert.notEqual(await background(), light);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await toggle("light").click();
    assert.equal(await background(), light);
    await toggle("dark").click();
    const score = page.getByTestId("score");
    const nav = page.getByRole("navigation", { name: "Match centre" });
    assert.equal(await nav.getByRole("link").count(), 6);
    assert(
      await nav.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom < innerHeight &&
          el.scrollWidth <= el.clientWidth,
      ),
    );
    assert.equal(await page.getByLabel("Password", { exact: true }).count(), 0);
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
    await page
      .getByRole("listitem")
      .first()
      .getByText("Automatic", { exact: true })
      .waitFor();
    hub.close();
    await page.getByText("Reconnecting", { exact: true }).waitFor();
    await page.getByText(/Last known score/).waitFor();
    await play("bat", 1);
    hub = attachHub(api, "http://localhost:15173");
    await page.getByText("Delivery " + (start + 2)).waitFor();
    assert.equal(await score.innerText(), start + 2 + "/0");
    assert.equal(await page.getByRole("listitem").count(), start + 2);
    await page.getByRole("link", { name: "Scorecard" }).click();
    await page.getByRole("table").first().waitFor();
    assert.equal(await page.getByRole("table").count(), 2);
    await page.goBack();
    await page.getByRole("list", { name: "Recent deliveries" }).waitFor();
    await page.goForward();
    await page.getByRole("table").first().waitFor();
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
    await page.getByRole("link", { name: "Ball by ball" }).click();
    if (width === 1280) {
      for (let i = 0; i < 10; i++) await play("bowled");
      await play("bat", 6);
      await page.getByText(/Delhi Kites won/).waitFor();
      assert.equal(await score.innerText(), "6/0");
      await play("bat", 4);
      await page.getByText(/Simulation #2/).waitFor();
      assert.equal(await score.innerText(), "4/0");
      assert.equal(await page.getByRole("listitem").count(), 1);
      await page.getByRole("link", { name: "Scorecard" }).click();
      const recap = page.getByRole("list", { name: "Innings highlights" });
      await recap.getByText(/Target reached/).waitFor();
      assert.equal(await recap.getByRole("listitem").count(), 3);
      await page.getByRole("link", { name: "Ball by ball" }).click();
    }
    await page.getByRole("link", { name: "Ask the Match" }).click();
    await page.getByText("Sign in to ask about the current innings.").waitFor();
    await page.getByRole("link", { name: "Fan account" }).click();
    await page.getByText("Create account").click();
    await page.getByLabel("Display name").fill("Fan");
    const email = width + "@example.org",
      password = randomBytes(12).toString("hex");
    for (const action of ["Create account", "Sign in"]) {
      await page.getByLabel("Email address").fill(email);
      const field = page.getByLabel("Password", { exact: true });
      assert.equal(await field.getAttribute("type"), "password");
      await field.fill(password);
      assert.equal(
        await page.getByRole("button", { name: "Show password" }).count(),
        1,
      );
      await page.getByRole("button", { name: "Show password" }).press("Space");
      assert.equal(await field.getAttribute("type"), "text");
      await page.getByRole("button", { name: "Hide password" }).click();
      assert.equal(await field.getAttribute("type"), "password");
      await field.press("Enter");
      await page.getByText("Welcome, Fan").waitFor();
      await page.getByRole("link", { name: "Ask the Match" }).click();
      const question = page.getByLabel("Ask about this innings");
      if (width === 360) {
        await page.getByText(/Voice input unavailable/).waitFor();
      } else {
        const voice = page.getByRole("button", { name: "Voice input" });
        await voice.click();
        await page.evaluate(() =>
          window.testSpeech.onerror({ error: "not-allowed" }),
        );
        await page.getByText(/Microphone access denied/).waitFor();
        await voice.click();
        await page.evaluate(() =>
          window.testSpeech.onresult({
            results: [[{ transcript: "How many sixes?" }]],
          }),
        );
        await page.getByText(/Check the wording/).waitFor();
        assert.equal(await question.inputValue(), "How many sixes?");
        await voice.click();
        await page.getByRole("link", { name: "Ball by ball" }).click();
        await page.waitForFunction(() => window.testSpeech.cancelled);
        await page.getByRole("link", { name: "Ask the Match" }).click();
      }
      if (width === 1280) {
        await page.setViewportSize({ width: 893, height: 594 });
        await question.waitFor({ state: "visible" });
        assert((await question.boundingBox()).width >= 150);
        await page.setViewportSize({ width, height: 800 });
      }
      assert((await question.boundingBox()).width >= 150);
      await question.fill("Who will win?");
      await question.press("Enter");
      await page.getByText(/I can't verify that/).waitFor();
      await page
        .getByRole("button", { name: "Current score", exact: true })
        .click();
      await page.getByText(/Mumbai Waves are /).waitFor();
      await page.getByRole("link", { name: "Ball by ball" }).click();
      await page.getByRole("link", { name: "Predictions" }).click();
      if (action === "Create account")
        await page.getByRole("button", { name: "6-10" }).click();
      await page.getByText(/Prediction saved/).waitFor();
      assert(await page.getByRole("button", { name: "11+" }).isDisabled());
      await page.getByRole("link", { name: "Predictions" }).click();
      await page.getByText("Pending", { exact: true }).waitFor();
      if (width === 1280 && action === "Sign in") {
        const second = await browser.newPage({
          viewport: { width: 360, height: 800 },
        });
        second.setDefaultTimeout(8000);
        await second.goto("http://localhost:15173");
        await second.getByText("Connected").waitFor();
        await second.getByRole("link", { name: "Fan account" }).click();
        await second.getByText("Create account").click();
        await second.getByLabel("Display name").fill("Visitor");
        await second.getByLabel("Email address").fill("visitor@example.org");
        const input = second.getByLabel("Password", { exact: true });
        await input.fill(randomBytes(16).toString("hex"));
        await input.press("Enter");
        await second.getByText("Welcome, Visitor").waitFor();
        await second.getByRole("link", { name: "Predictions" }).click();
        await second.getByRole("button", { name: "0-5" }).click();
        await second.getByText(/Prediction saved/).waitFor();
        for (let i = 0; i < 5; i++) await play("bat", 0);
        for (let i = 0; i < 6; i++) await play("bat", 1);
        await page.getByText("Pick 6-10 · Actual 6 runs").waitFor();
        await page.getByText("+10 pts", { exact: true }).waitFor();
        await page.getByRole("link", { name: "Leaderboard" }).click();
        await second.getByRole("link", { name: "Leaderboard" }).click();
        for (const tab of [page, second]) {
          await tab.getByText("10 pts", { exact: true }).waitFor();
          await tab.getByText("3 pts", { exact: true }).waitFor();
          assert.deepEqual(
            await tab.locator(".result-row b").allTextContents(),
            ["#1", "#2"],
          );
          assert(
            await tab.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
        }
        await second.getByRole("link", { name: "Predictions" }).click();
        await second.getByText("+3 pts", { exact: true }).waitFor();
        for (const tab of [page, second])
          await tab.getByRole("link", { name: "Fan chat" }).click();
        const composer = page.getByLabel("Chat message");
        await composer.fill("Great over!");
        await composer.press("Enter");
        for (const tab of [page, second])
          await tab.getByText("Great over!", { exact: true }).waitFor();
        await composer.fill("blocked fixture");
        await composer.press("Enter");
        await page.getByText("Message blocked by chat moderation.").waitFor();
        assert.equal(await second.getByText("blocked fixture").count(), 0);
        await second.reload();
        await second.getByRole("link", { name: "Fan chat" }).click();
        await second.getByText("Great over!", { exact: true }).waitFor();
        await second.close();
        await page.getByRole("link", { name: "Predictions" }).click();
        await page.getByRole("button", { name: "11+" }).click();
        await page.getByText(/Prediction saved · 11/).waitFor();
      }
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
      await page.getByRole("link", { name: "Fan account" }).click();
      if (action === "Create account") {
        await page.getByText("Sign out").click();
      } else {
        await page.getByText("Delete my account", { exact: true }).click();
        const current = page.getByLabel("Current password");
        const remove = page.getByRole("button", {
          name: "Review deletion",
        });
        await current.fill("wrong-password");
        const modal = page.getByRole("dialog", { name: "Delete account?" });
        const confirm = modal.getByRole("button", { name: "Delete account" });
        const keep = modal.getByRole("button", { name: "Keep account" });
        await remove.click();
        await confirm.click();
        await page.getByText("Incorrect password.", { exact: true }).waitFor();
        await current.fill(password);
        await remove.click();
        assert.ok(await keep.evaluate((el) => el === document.activeElement));
        await page.keyboard.press("Escape");
        await modal.waitFor({ state: "hidden" });
        await remove.click();
        await keep.click();
        await page.getByText("Sign out").waitFor();
        await remove.click();
        await confirm.click();
        await page.getByLabel("Email address").waitFor();
      }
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
