import { notifyWicket } from "../alerts.js";
import { EventEmitter } from "node:events";
import { enrich } from "../summary.js";
import { calls } from "../commentary.js";
import mongoose from "mongoose";
import { packDelivery } from "../deliveryStorage.js";
import { settle, recoverCurrentPicks } from "../standings.js";
import { Ball, Match } from "../models.js";
import {
  finished,
  newInnings,
  score,
  type Outcome,
  type Innings,
} from "@krikbuzz/shared";

const interval = 2500;
export const deliveryEvents = new EventEmitter();
function draw(): Outcome {
  const p = Math.random();
  if (p < 0.035) return { kind: "wide" };
  if (p < 0.055) return { kind: "noBall", runs: Math.random() < 0.7 ? 0 : 1 };
  if (p < 0.11) return { kind: "bowled" };
  return {
    kind: "bat",
    runs:
      p < 0.39
        ? 0
        : p < 0.72
          ? 1
          : p < 0.84
            ? 2
            : p < 0.85
              ? 3
              : p < 0.95
                ? 4
                : 6,
  };
}

export async function ensureDemo() {
  await Match.updateOne(
    { _id: "demo" },
    { $setOnInsert: { scorecard: newInnings(), status: "live" } },
    { upsert: true },
  );
  await recoverCurrentPicks();
}

// Capture time and outcome once so transaction retries compete for the same tick.
export async function advance(now = new Date(), outcome = draw()) {
  const result = await mongoose.connection.transaction(
    async (session) => {
      const current = await Match.findById("demo").session(session).lean();
      if (!current) throw Error("Missing demo match");
      if (current.nextAt > now) return current.nextAt;
      let { cycle, innings, firstInnings } = current;
      let before: Innings = current.scorecard;
      // Keep the completed score visible until the next delivery.
      if (finished(before)) {
        if (innings === 1) {
          firstInnings = before;
          before = newInnings(before.totalRuns + 1);
          innings = 2;
        } else {
          cycle++;
          innings = 1;
          firstInnings = null;
          before = newInnings();
        }
      }
      const { state, delivery } = score(before, outcome);
      // An older snapshot can be mid-over, including extras before its first legal ball.
      const previous = finished(current.scorecard) || current.lastSeq === 0
        ? 0 : current.currentOverRuns;
      const overRuns = previous == null ? undefined : previous + delivery.totalRuns;
      const { totalRuns, wickets, legalBalls, target } = state;
      const seq = current.lastSeq + 1;
      const nextAt = new Date(now.getTime() + interval);
      const update = await Match.updateOne(
        { _id: "demo", lastSeq: current.lastSeq },
        {
          $set: {
            cycle,
            innings,
            firstInnings,
            scorecard: state,
            currentOverRuns: delivery.overComplete || delivery.inningsComplete ? 0 : overRuns,
            lastSeq: seq,
            totalRuns,
            wickets,
            legalBalls,
            nextAt,
            status: "live",
          },
        },
        { session },
      );
      if (update.modifiedCount !== 1) throw Error("Stale match state");
      await new Ball({
        matchId: "demo",
        cycle,
        innings,
        seq,
        createdAt: now,
        ...packDelivery({
          ...delivery,
          scoreAfter: { runs: totalRuns, wickets, legalBalls, target },
        }),
        finalScorecard: delivery.inningsComplete ? state : undefined,
      }).save({ session });
      if (delivery.overComplete || delivery.inningsComplete) {
        await settle(
          { matchId: "demo", cycle, innings, over: delivery.over },
          delivery.inningsComplete,
          session,
          overRuns,
        );
      }
      return { nextAt, delivery, seq, innings, totalRuns, wickets, legalBalls, cycle, target };
    },
    { writeConcern: { w: "majority" } },
  );
  if (result instanceof Date) return result;
  // Publish only after the transaction succeeds, never from a retried callback.
  deliveryEvents.emit("committed", {
    matchId: "demo", seq: result.seq, cycle: result.cycle, innings: result.innings,
    createdAt: now, committedAt: new Date(), ...result.delivery,
    scoreAfter: { runs: result.totalRuns, wickets: result.wickets,
      legalBalls: result.legalBalls, target: result.target },
  });
  if (result.delivery.inningsComplete)
    void enrich(result.seq).catch(() =>
      console.warn("Using scorecard highlights"),
    );
  if (result.delivery.wicket)
    void notifyWicket({
      seq: result.seq,
      innings: result.innings,
      batterIndex: result.delivery.batterIndex,
      runs: result.totalRuns,
      wickets: result.wickets,
      legalBalls: result.legalBalls,
    }).catch(() => console.warn("Wicket alerts unavailable"));
  void calls.learn(result.delivery);
  return result.nextAt;
}

export function startSimulator(onError: () => void) {
  let stopped = false;
  let timer: NodeJS.Timeout;
  let pending: Promise<void>;
  async function tick() {
    let delay = 500;
    try {
      const next = await advance();
      delay = Math.max(1, next.getTime() - Date.now());
    } catch {
      onError();
    }
    if (!stopped)
      timer = setTimeout(() => {
        pending = tick();
      }, delay);
  }
  pending = tick();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await pending;
  };
}
