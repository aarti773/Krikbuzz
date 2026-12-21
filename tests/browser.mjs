import { chromium } from "playwright";
import { createServer } from "vite";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { database } from "../apps/api/local.mjs";
import { createApp } from "../apps/api/dist/app.js";
import { initModels } from "../apps/api/dist/models.js";
const db = await database();
let api, web, browser;
try {
  await mongoose.connect(db.getUri());
  await initModels();
  api = createApp(
    randomBytes(32).toString("hex"),
    "http://localhost:5173",
  ).listen(4000, "127.0.0.1");
  await once(api, "listening");
  web = await createServer({ root: "apps/web" });
  await web.listen();
  browser = await chromium.launch({ channel: "chrome" });
  for (const width of [360, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.goto("http://localhost:5173");
    await page.getByText("API online").waitFor();
    await page.getByText("Create account").click();
    await page.getByLabel("Display name").fill("Fan");
    const email = width + "@example.org",
      password = randomBytes(12).toString("hex");
    for (const action of ["Create account", "Sign in"]) {
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByLabel("Password").press("Enter");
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
  api?.close();
  await mongoose.disconnect();
  await db.stop();
}
