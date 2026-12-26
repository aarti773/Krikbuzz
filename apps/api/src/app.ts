import mongoose from "mongoose";
import { alerts, Subscription } from "./alerts.js";
import type { Writer } from "./ask.js";
import express, {
  type RequestHandler,
  type ErrorRequestHandler,
} from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import pino from "pino";
import { login, signup, type Session } from "@krikbuzz/shared";
import { User, Chat, Prediction } from "./models.js";
import { matchRoutes } from "./matches.js";
import type { Moderator } from "./chat.js";
export const log = pino();
const issuer = "krikbuzz";
const dummy = bcrypt.hashSync("unavailable", 12);
export function authenticate(secret: string): RequestHandler {
  return async (req, res, next) => {
    const token = req.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    let id;
    try {
      const claims = jwt.verify(token ?? "", secret, {
        algorithms: ["HS256"],
        issuer,
      });
      if (
        typeof claims === "object" &&
        claims.exp &&
        typeof claims.sub === "string" &&
        /^[a-f0-9]{24}$/.test(claims.sub)
      )
        id = claims.sub;
    } catch {
      /* reject invalid credentials below */
    }
    const user = id && (await User.findById(id));
    if (!user)
      return res.status(401).json({ error: "Authentication required" });
    res.locals.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };
    next();
  };
}
export const adminOnly: RequestHandler = (_req, res, next) => {
  if (res.locals.user?.role !== "admin")
    return res.status(403).json({ error: "Administrator required" });
  next();
};
export function createApp(
  secret: string,
  origin: string,
  moderate?: Moderator,
  writer?: Writer,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet(), cors({ origin }), express.json({ limit: "8kb" }));
  app.use("/api/alerts", alerts(authenticate(secret)));
  app.get("/api/health", (_req, res) =>
    res
      .set("Cache-Control", "no-store")
      .set("X-Krikbuzz-Time", String(Date.now()))
      .json({ status: "ok" }),
  );
  app.use(
    "/api/matches",
    matchRoutes(authenticate(secret), adminOnly, moderate, writer),
  );
  app.get("/api/auth/me", authenticate(secret), (_req, res) =>
    res.json({ user: res.locals.user }),
  );
  app.delete(
    "/api/auth/me",
    authenticate(secret),
    rateLimit({
      windowMs: 60000,
      limit: 5,
      keyGenerator: (_req, res) => res.locals.user.id,
    }),
    async (req, res) => {
      const parsed = login
        .pick({ password: true })
        .strict()
        .safeParse(req.body);
      if (!parsed.success)
        return res.status(400).json({ error: "Enter your current password." });
      const id = res.locals.user.id;
      const user = await User.findById(id).select("+passwordHash");
      if (
        !user ||
        !(await bcrypt.compare(parsed.data.password, user.passwordHash))
      )
        return res.status(403).json({ error: "Incorrect password." });
      const removed = await mongoose.connection.transaction(async (session) => {
        const result = await User.deleteOne(
          { _id: id, passwordHash: user.passwordHash },
          { session },
        );
        if (!result.deletedCount) return false;
        await Prediction.deleteMany({ userId: id }, { session });
        await Chat.deleteMany({ userId: id }, { session });
        await Subscription.deleteMany({ userId: id }, { session });
        return true;
      });
      if (!removed) return res.sendStatus(401);
      res.sendStatus(204);
    },
  );
  const limit = rateLimit({
    windowMs: 60000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Try again in a minute" },
  });
  for (const action of ["signup", "login"]) {
    app.post("/api/auth/" + action, limit, async (req, res) => {
      const parsed = (action === "signup" ? signup : login).safeParse(req.body);
      if (!parsed.success)
        return res.status(400).json({
          error:
            "Check email, name and password (8 characters minimum, 72 bytes maximum).",
        });
      const { email, password } = parsed.data;
      let account;
      if (action === "signup") {
        account = await User.create({
          email,
          name: req.body.name.trim(),
          passwordHash: await bcrypt.hash(password, 12),
          role: "fan",
        });
      } else {
        account = await User.findOne({ email }).select("+passwordHash");
        const ok = await bcrypt.compare(
          password,
          account?.passwordHash ?? dummy,
        );
        if (!ok || !account)
          return res.status(401).json({ error: "Incorrect email or password" });
      }
      const token = jwt.sign({}, secret, {
        subject: account.id,
        issuer,
        expiresIn: "12h",
        algorithm: "HS256",
      });
      const session: Session = {
        token,
        user: { id: account.id, email, name: account.name, role: account.role },
      };
      res.status(action === "signup" ? 201 : 200).json(session);
    });
  }
  const errors: ErrorRequestHandler = (err, _req, res, _next) => {
    if (res.headersSent || res.destroyed) return _next(err);
    if (err.code === 11000)
      return res.status(409).json({ error: "Email already registered" });
    if (err.status === 400 || err.status === 413)
      return res.status(err.status).json({ error: "Invalid request body" });
    log.error("Request failed");
    res.status(500).json({ error: "Service unavailable" });
  };
  app.use(errors);
  return app;
}
