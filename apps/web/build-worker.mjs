import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
const assets = [
  "/",
  "/manifest.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  ...readdirSync("dist/assets")
    .filter((name) => !name.endsWith(".map"))
    .map((name) => "/assets/" + name),
];
const worker = readFileSync("sw.js", "utf8");
const hash = createHash("sha256").update(worker);
for (const path of assets)
  hash.update(readFileSync(path === "/" ? "dist/index.html" : "dist" + path));
writeFileSync(
  "dist/sw.js",
  worker
    .replace("__ASSETS__", JSON.stringify(assets))
    .replace("__VERSION__", hash.digest("hex").slice(0, 16)),
);
