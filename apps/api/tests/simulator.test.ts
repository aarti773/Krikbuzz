import mongoose from "mongoose";
import {unpackDelivery} from '../src/deliveryStorage'
import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { database } from "../local.mjs";
import { Ball, Match, initModels } from "../src/models";
import { advance, ensureDemo, startSimulator } from "../src/cricket/simulator";

let db;
beforeAll(async () => {
  db = await database();
  await mongoose.connect(db.getUri());
  await initModels();
}, 90000);
beforeEach(async () => {
  await Ball.deleteMany({});
  await Match.deleteMany({});
  await ensureDemo();
});
afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const at = (slot: number) => new Date(slot * 2500);
const four = { kind: "bat", runs: 4 } as const;

test("competing ticks commit once and reconnect resumes the scorecard", async () => {
  await Promise.all(Array.from({ length: 8 }, () => advance(at(1), four)));
  await mongoose.disconnect();
  await mongoose.connect(db.getUri());
  await ensureDemo();
  await advance(new Date(4999), four);
  await advance(at(2), { kind: "wide" });
  const balls = (await Ball.find().sort({ seq: 1 }).lean()).map(unpackDelivery);
  expect(balls.map((b) => b.seq)).toEqual([1, 2]);
  expect(balls[1].scoreAfter).toMatchObject({ runs: 5, legalBalls: 1 });
  const match = await Match.findById("demo").lean();
  expect(match).toMatchObject({ lastSeq: 2, totalRuns: 5, legalBalls: 1 });
  expect(match.scorecard.batters[0].runs).toBe(4);
}, 20000);

test("a conflicting ball insert rolls back the match update", async () => {
  await Ball.create({ matchId: "demo", seq: 1 });
  await expect(advance(at(1), four)).rejects.toMatchObject({ code: 11000 });
  expect(await Match.findById("demo").lean()).toMatchObject({
    lastSeq: 0,
    totalRuns: 0,
  });
});

test("all out, chase and cycle transition preserve sequence and final statistics", async () => {
  for (let i = 1; i <= 10; i++) await advance(at(i), { kind: "bowled" });
  await advance(at(11), four);
  await advance(at(12), { kind: "wide" });
  const balls = (await Ball.find().sort({ seq: 1 }).lean()).map(unpackDelivery);
  expect(balls.map((b) => b.seq)).toEqual(
    Array.from({ length: 12 }, (_, i) => i + 1),
  );
  expect(balls[9].finalScorecard.wickets).toBe(10);
  expect(balls[10]).toMatchObject({
    cycle: 1,
    innings: 2,
    inningsComplete: true,
    scoreAfter: { target: 1, runs: 4 },
  });
  expect(balls[11]).toMatchObject({
    cycle: 2,
    innings: 1,
    scoreAfter: { runs: 1, target: null, legalBalls: 0 },
  });
}, 20000);

test("the real timer persists deliveries without a browser", async () => {
  let errors = 0;
  const stop = startSimulator(() => errors++);
  try {
    await expect
      .poll(() => Ball.countDocuments(), { timeout: 9000, interval: 100 })
      .toBeGreaterThanOrEqual(3);
  } finally {
    await stop();
  }
  expect(errors).toBe(0);
  const balls = await Ball.find().sort({ seq: 1 }).lean();
  const gaps = balls
    .slice(1)
    .map((b, i) => b.createdAt.getTime() - balls[i].createdAt.getTime());
  console.info("Local delivery start intervals (ms)", gaps);
  for (const gap of gaps) {
    expect(gap).toBeGreaterThanOrEqual(2500);
    expect(gap).toBeLessThanOrEqual(3000);
  }
}, 15000);
