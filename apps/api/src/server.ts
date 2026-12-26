import { configurePush } from "./alerts.js";
import { enableSummaries } from "./summary.js";
import { groqAnswers } from "./ask.js";
import { calls } from "./commentary.js";
import mongoose from "mongoose";
import { env } from "./config.js";
import { groqModerator, chatEvents } from "./chat.js";
import { createApp, log } from "./app.js";
import { initModels } from "./models.js";
import { attachHub } from "./realtime.js";
import {
  ensureDemo,
  startSimulator,
  deliveryEvents,
} from "./cricket/simulator.js";
try {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  await initModels();
  await ensureDemo();
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY)
    configurePush(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.WEB_ORIGIN);
  const server = createApp(
    env.JWT_SECRET,
    env.WEB_ORIGIN,
    groqModerator(env.GROQ_API_KEY),
    env.AI_ANSWERS === "true" && env.GROQ_API_KEY
      ? groqAnswers(env.GROQ_API_KEY)
      : undefined,
  ).listen(
    env.PORT,
    process.argv.includes("--demo") ? "127.0.0.1" : "0.0.0.0",
    () => log.info({ port: env.PORT }, "API ready"),
  );
  const hub = attachHub(server, env.WEB_ORIGIN);
  const relay =
    env.REDIS_URL &&
    !process.argv.includes("--demo") &&
    !process.argv.includes("--local")
      ? import("./relay.js")
          .then(({ connectRelay }) =>
            connectRelay(
              env.REDIS_URL!,
              { balls: deliveryEvents, chat: chatEvents },
              hub,
            ),
          )
          .catch(() => {
            log.warn("Redis unavailable, using local delivery");
          })
      : undefined;
  if (env.GROQ_API_KEY && env.AI_COMMENTARY === "true")
    calls.enable(env.GROQ_API_KEY);
  if (env.AI_SUMMARIES === "true" && env.GROQ_API_KEY)
    enableSummaries(env.GROQ_API_KEY);
  const stop = startSimulator(() =>
    log.error(
      "Delivery failed. Check replica set connectivity and transaction support.",
    ),
  );
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => {
      hub.close();
      void relay?.then((close) => close?.());
      server.close(async () => {
        await stop();
        await mongoose.disconnect();
      });
    });
} catch {
  log.error("Database startup failed. Check MongoDB and indexes.");
  process.exit(1);
}
