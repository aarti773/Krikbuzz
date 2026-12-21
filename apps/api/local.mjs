import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
const cached = join(
  homedir(),
  ".cache/mongodb-binaries/mongod-x64-win32-8.3.16.exe",
);
export async function database(persistent = false) {
  const dbPath = resolve("../../.cache/local-db");
  if (persistent) mkdirSync(dbPath, { recursive: true });
  return MongoMemoryReplSet.create({
    binary: {
      version: "8.3.16",
      systemBinary:
        process.env.MONGOMS_SYSTEM_BINARY ||
        (existsSync(cached) ? cached : undefined),
    },
    replSet: { count: 1 },
    instanceOpts: persistent ? [{ dbPath, port: 27171 }] : [],
  });
}
if (process.argv.includes("--local")) {
  const db = await database(true);
  process.env.MONGODB_URI = db.getUri("krikbuzz");
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => void db.stop({ doCleanup: false }));
  await import("./dist/server.js");
}
