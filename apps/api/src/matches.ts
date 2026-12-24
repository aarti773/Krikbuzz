import {summary} from "./summary.js";
import {ask, type Writer} from "./ask.js";
import { Router, type RequestHandler } from "express";
import { pipeline } from "node:stream/promises";
import { Match, Ball } from "./models.js";
import {unpackDelivery, withCall} from './deliveryStorage.js'
import { overDisplay, runRate } from "@krikbuzz/shared";
import { advance } from "./cricket/simulator.js";
import { predict, myPicks } from "./predictions.js";
import { leaderboard } from "./standings.js";
import { chatRoutes, type Moderator } from "./chat.js";

export function parseSince(value: unknown) {
  if (value === undefined) return 0;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const seq = Number(value);
  return Number.isSafeInteger(seq) ? seq : null;
}

// Fix the upper bound before reading so active play cannot extend a replay.
export async function* deliveries(
  matchId: string,
  since: number,
  through: number,
) {
  let cursor = since;
  while (cursor < through) {
    const page = await Ball.find({
      matchId,
      seq: { $gt: cursor, $lte: through },
    })
      .select("-_id -finalScorecard -highlights")
      .sort({ seq: 1 })
      .limit(128)
      .lean();
    if (!page.length) throw Error("Missing delivery history");
    for (const ball of page) {
      if (ball.seq !== cursor + 1) throw Error("Delivery sequence gap");
      cursor = ball.seq;
      yield withCall(unpackDelivery(ball));
    }
  }
}

async function* history(matchId: string, since: number, through: number) {
  let prefix = '{"balls":[';
  for await (const ball of deliveries(matchId, since, through)) {
    yield prefix + JSON.stringify(ball);
    prefix = ",";
  }
  yield prefix === "," ? "]}" : '{"balls":[]}';
}

export function matchRoutes(
  auth: RequestHandler,
  admin: RequestHandler,
  moderate?: Moderator, writer?:Writer,
) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/:id/summary/:cycle/:innings",summary);
  router.use("/:id/chat", chatRoutes(auth, moderate));
  router.get("/", async (_req, res) => {
    const matches = await Match.find().sort({ _id: 1 }).lean();
    res.json({
      matches: matches.map((m) => ({
        id: m._id,
        status: m.status,
        cycle: m.cycle,
        innings: m.innings,
        lastSeq: m.lastSeq,
        totalRuns: m.totalRuns,
        wickets: m.wickets,
        legalBalls: m.legalBalls,
        overs: overDisplay(m.legalBalls),
        runRate: m.scorecard ? runRate(m.scorecard) : 0,
        target: m.scorecard?.target ?? null,
        scorecard: m.scorecard ?? null,
        firstInnings: m.firstInnings ?? null,
      })),
    });
  });
  router.get("/:id/balls", async (req, res) => {
    const since = parseSince(req.query.since);
    if (since === null)
      return res
        .status(400)
        .json({ error: "Expected a non-negative integer since" });
    const match = await Match.findById(req.params.id).select("lastSeq").lean();
    if (!match) return res.status(404).json({ error: "Match not found" });
    res.type("application/json");
    await pipeline(history(match._id, since, match.lastSeq), res);
  });
  router.post("/:id/ask",auth,...ask(writer));
  router.post("/:id/predictions", auth, predict);
  router.get("/:id/predictions", auth, myPicks);
  router.get("/:id/leaderboard", leaderboard);
  router.post("/:id/simulate", auth, admin, async (req, res) => {
    if (req.params.id !== "demo")
      return res.status(404).json({ error: "Match not found" });
    // Reuse the scheduler's deadline and transaction, never spawn a second timer.
    const nextAt = await advance();
    res.json({ matchId: "demo", nextAt });
  });
  return router;
}
