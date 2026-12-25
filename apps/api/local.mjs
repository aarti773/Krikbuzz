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
const demo = process.argv.includes("--demo");
if (demo || process.argv.includes("--local")) {
  const db = await database(!demo);
  process.env.MONGODB_URI = db.getUri("krikbuzz");
  process.env.JWT_SECRET = randomBytes(48).toString("hex");
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => void db.stop({ doCleanup: demo }));
  if (demo) {
    Object.assign(process.env, {
      PORT: "4000", WEB_ORIGIN: "http://localhost:5173", GROQ_API_KEY: "",
      VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "",
    });
    const { default: mongoose } = await import("mongoose");
    const { default: bcrypt } = await import("bcrypt");
    const { User } = await import("./dist/models.js");
    const connection = await mongoose.createConnection(process.env.MONGODB_URI).asPromise();
    try {
      const users = connection.model("User", User.schema);
      for (const role of ["fan", "admin"]) {
        await users.create({
          role, name: role === "fan" ? "Demo Fan" : "Match Admin",
          email: role + "@example.test",
          passwordHash: await bcrypt.hash("local-demo-" + role, 12),
        });
      }
    } finally {
      await connection.close();
    }
  }
  await import("./dist/server.js");
}
