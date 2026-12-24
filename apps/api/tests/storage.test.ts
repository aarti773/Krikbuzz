import { expect, test } from "vitest";
import { score, newInnings, finished, type Outcome } from "@krikbuzz/shared";
import { packDelivery, unpackDelivery } from "../src/deliveryStorage";
import { Ball } from "../src/models";
import mongoose from "mongoose";

test("delivery storage preserves every public field over a full match", () => {
  const outcomes: Outcome[] = [
    { kind: "wide" },
    { kind: "noBall", runs: 4 },
    { kind: "bowled" },
    { kind: "bat", runs: 6 },
    { kind: "bat", runs: 2 },
    { kind: "bat", runs: 0 },
    { kind: "bat", runs: 1 },
    { kind: "bat", runs: 3 },
  ];
  let seq = 0,
    oldBytes = 0,
    newBytes = 0;
  for (const innings of [1, 2]) {
    let state = newInnings(innings === 1 ? null : 35);
    while (!finished(state)) {
      const result = score(state, outcomes[seq % outcomes.length]);
      state = result.state;
      const common = {
        matchId: "demo",
        seq: ++seq,
        cycle: 1,
        innings,
        createdAt: new Date(),
        ...(finished(state) ? { finalScorecard: state } : {}),
      };
      const event = {
        ...result.delivery,
        scoreAfter: {
          runs: state.totalRuns,
          wickets: state.wickets,
          legalBalls: state.legalBalls,
          target: state.target,
        },
      };
      const legacy = { ...common, ...event };
      const compact = { ...common, ...packDelivery(event) };
      expect(unpackDelivery(compact)).toEqual(legacy);
      expect(unpackDelivery(legacy)).toEqual(legacy);
      oldBytes += mongoose.mongo.BSON.calculateObjectSize(
        new Ball(legacy).toObject(),
      );
      newBytes += mongoose.mongo.BSON.calculateObjectSize(
        new Ball(compact).toObject(),
      );
    }
  }
  console.log("BSON sample including innings summaries", {
    seq,
    oldBytes,
    newBytes,
  });
  expect(newBytes).toBeLessThan(oldBytes * 0.7);
});

test("invalid payloads fail instead of supplying a fabricated score", () => {
  expect(() => unpackDelivery({ v1: "[1]" })).toThrow();
});
