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
    await advance(new Date(width * 10000), { kind: "wide" });
    await page.getByText(width === 360 ? "Delivery 1" : "Delivery 2").waitFor();
    if (width === 1280) {
      hub.close();
      await page.getByText("Reconnecting").waitFor();
      await advance(new Date(width * 10000 + 2500), { kind: "wide" });
      hub = attachHub(api, "http://localhost:5173");
      await page.getByText("Delivery 3").waitFor();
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
