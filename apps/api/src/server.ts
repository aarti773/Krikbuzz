import mongoose from "mongoose";
import { env } from "./config.js";
import { createApp, log } from "./app.js";
import { initModels } from "./models.js";
import { ensureDemo, startSimulator } from "./cricket/simulator.js";
try {
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
  await initModels();
  await ensureDemo();
  const server = createApp(env.JWT_SECRET, env.WEB_ORIGIN).listen(
    env.PORT,
    () => log.info({ port: env.PORT }, "API ready"),
  );
  const stop = startSimulator(() =>
    log.error(
      "Delivery failed. Check replica set connectivity and transaction support.",
    ),
  );
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () =>
      server.close(async () => {
        await stop();
        await mongoose.disconnect();
      }),
    );
} catch {
  log.error("Database startup failed. Check MongoDB and indexes.");
  process.exit(1);
}
