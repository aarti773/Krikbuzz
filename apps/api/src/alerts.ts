import * as webpush from "web-push";
import mongoose, { Schema, model } from "mongoose";
import { lockAccount } from "./models.js";
import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { teams, players, overDisplay } from "@krikbuzz/shared";

const schema = new Schema({
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  expires: { type: Date, required: true, expires: 0 },
  userId: { type: String, required: true },
});
export const Subscription = model("WicketSubscription", schema);
const endpoint = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.hash &&
      ([
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(url.hostname) ||
        url.hostname.endsWith(".notify.windows.com")) &&
      url.pathname.length > 1
    );
  });
const subscription = z.object({
  endpoint,
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z.string().regex(/^B[\w-]{86}$/),
  }),
});
type Send = (
  sub: webpush.PushSubscription,
  payload: string,
) => Promise<unknown>;
let send: Send | undefined;
let key: string | undefined;
export function configurePush(
  publicKey: string,
  privateKey: string,
  subject: string,
) {
  const vapidDetails = { publicKey, privateKey, subject };
  webpush.setVapidDetails(subject, publicKey, privateKey);
  key = publicKey;
  send = (sub, payload) =>
    webpush.sendNotification(sub, payload, {
      vapidDetails,
      TTL: 30,
      timeout: 5000,
    });
}
export function alerts(auth: RequestHandler) {
  const router = Router();
  router.use(
    auth,
    rateLimit({
      windowMs: 60000,
      limit: 15,
      keyGenerator: (_req, res) => res.locals.user.id,
    }),
  );
  router.get("/", (_req, res) => res.json({ publicKey: key ?? null }));
  router.post("/", async (req, res) => {
    if (!key) return res.sendStatus(503);
    const data = subscription.safeParse(req.body);
    if (!data.success) return res.sendStatus(400);
    const expires = new Date(Date.now() + 30 * 60000);
    const saved = await mongoose.connection.transaction(async (session) => {
      if (!(await lockAccount(res.locals.user.id, session))) return false;
      await Subscription.updateOne(
        { endpoint: data.data.endpoint },
        { $set: { ...data.data, userId: res.locals.user.id, expires } },
        { upsert: true, session },
      );
      return true;
    });
    if (!saved) return res.sendStatus(401);
    res.json({ expires });
  });
  router.delete("/", async (req, res) => {
    const value = endpoint.safeParse(req.body?.endpoint);
    if (!value.success) return res.sendStatus(400);
    await Subscription.deleteOne({
      endpoint: value.data,
      userId: res.locals.user.id,
    });
    res.sendStatus(204);
  });
  return router;
}
export type Wicket = {
  seq: number;
  innings: number;
  batterIndex: number;
  runs: number;
  wickets: number;
  legalBalls: number;
};
export async function notifyWicket(w: Wicket, dispatch = send) {
  if (!dispatch) return;
  const side = w.innings - 1;
  const payload = JSON.stringify({
    seq: w.seq,
    body:
      players[side][w.batterIndex] +
      " bowled. " +
      teams[side] +
      " " +
      w.runs +
      "/" +
      w.wickets +
      " after " +
      overDisplay(w.legalBalls) +
      " overs.",
  });
  const cursor = Subscription.find({ expires: { $gt: new Date() } })
    .lean()
    .cursor();
  await cursor.eachAsync(
    async (sub) => {
      try {
        await dispatch(
          {
            endpoint: sub.endpoint,
            keys: { auth: sub.keys!.auth, p256dh: sub.keys!.p256dh },
          },
          payload,
        );
      } catch (error) {
        const status = (error as { statusCode?: number })?.statusCode;
        if (status === 410 || status === 404)
          await Subscription.deleteOne({ _id: sub._id, expires: sub.expires });
        else console.warn("Wicket push failed");
      }
    },
    { parallel: 4 },
  );
}
