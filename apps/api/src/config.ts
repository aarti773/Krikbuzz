import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";
config({
  path: fileURLToPath(new URL("../../../.env", import.meta.url)),
  quiet: true,
});
const parsed = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    REDIS_URL: z.string().regex(/^rediss?:\/\//).optional(),
    WEB_ORIGIN: z.string().url().default("http://localhost:5173"),
    MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
    JWT_SECRET: z.string().min(32),
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    GROQ_API_KEY: z.string().trim().optional(),
    AI_SUMMARIES: z.enum(["true", "false"]).default("false"),
    AI_ANSWERS: z.enum(["true", "false"]).default("false"),
    AI_COMMENTARY: z.enum(["true", "false"]).default("false"),
  })
  .safeParse(process.env);
if (!parsed.success)
  throw Error(
    "Invalid configuration: " +
      parsed.error.issues.map((i) => i.path.join(".")).join(", "),
  );
export const env = parsed.data;
