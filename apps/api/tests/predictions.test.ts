import { beforeAll, beforeEach, afterAll, expect, test, vi } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { database } from "../local.mjs";
import { createApp } from "../src/app";
import { Ball, Match, Prediction, initModels } from "../src/models";
import { ensureDemo, advance } from "../src/cricket/simulator";
import { pointsFor, settle } from "../src/standings";
import { buckets } from "../src/models";

const client = request(
  createApp(randomBytes(32).toString("hex"), "http://localhost:5173"),
);
const url = "/api/matches/demo/predictions";
const pick = { innings: 1, over: 2, bucket: "6-10" };
const standings = "/api/matches/demo/leaderboard";
let db, fan, other;
async function signup(name: string) {
  const result = await client
    .post("/api/auth/signup")
    .send({
      name,
      email: name + "@example.org",
      password: randomBytes(16).toString("hex"),
    })
    .expect(201);
  return "Bearer " + result.body.token;
}
beforeAll(async () => {
  db = await database();
  await mongoose.connect(db.getUri());
  await initModels();
  fan = await signup("first");
  other = await signup("second");
}, 90000);
beforeEach(async () => {
  await Promise.all([
    Match.deleteMany({}),
    Ball.deleteMany({}),
    Prediction.deleteMany({}),
  ]);
  await ensureDemo();
});
afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const post = (body = pick, token = fan) =>
  client.post(url).set("Authorization", token).send(body);
const tick = (i: number, kind = "bat") =>
  advance(new Date(2500 * i), kind === "bat" ? { kind, runs: 0 } : { kind });

test("an upgrade after a wide preserves extras and starts the next over at zero", async () => {
  await post({ ...pick, over: 1 }).expect(201);
  await tick(1, "wide");
  expect((await Match.findById("demo")).currentOverRuns).toBe(1);
  await Match.updateOne({ _id: "demo" }, { $unset: { currentOverRuns: 1 } });
  await advance(new Date(5000), { kind: "noBall", runs: 4 });
  for (let i = 3; i <= 8; i++) await tick(i);
  expect(await Prediction.findOne().lean()).toMatchObject({ actualRuns: 6, points: 10 });
  expect((await Match.findById("demo")).currentOverRuns).toBe(0);
  await advance(new Date(22500), { kind: "bat", runs: 2 });
  expect((await Match.findById("demo")).currentOverRuns).toBe(2);
});

test("authentication, schema, match and window checks", async () => {
  await client.get("/api/matches/unknown/leaderboard").expect(404);
  await client.get(url).expect(401);
  await client.post(url).send(pick).expect(401);
  await client
    .post("/api/matches/unknown/predictions")
    .set("Authorization", fan)
    .send(pick)
    .expect(404);
  for (const invalid of [
    { bucket: "11" },
    { over: 0 },
    { over: 21 },
    { innings: 3 },
    { over: "2" },
    { userId: "other" },
  ])
    await post({ ...pick, ...invalid }).expect(400);
  await tick(1);
  for (const closed of [{ over: 1 }, { over: 3 }, { innings: 2 }, { cycle: 2 }])
    await post({ ...pick, ...closed }).expect(409);
  expect(await Prediction.countDocuments()).toBe(0);
});
test("concurrent requests accept one pick per fan and over", async () => {
  await tick(1);
  const results = await Promise.all(Array.from({ length: 8 }, () => post()));
  expect(results.map((r) => r.status).sort()).toEqual([
    201, 409, 409, 409, 409, 409, 409, 409,
  ]);
  await post({ ...pick, bucket: "11+" }, other).expect(201);
  expect(await Prediction.countDocuments()).toBe(2);
}, 15000);
test.each(["wide", "noBall"])(
  "first %s locks an over before the legal count changes",
  async (kind) => {
    for (let i = 1; i <= 6; i++) await tick(i);
    await post().expect(201);
    await advance(
      new Date(17500),
      kind === "wide" ? { kind } : { kind, runs: 0 },
    );
    await post(pick, other).expect(409);
    await post({ ...pick, over: 3, bucket: "0-5" }, other).expect(201);
  },
);
test("a delivery committed between eligibility read and guard write forces revalidation", async () => {
  for (let i = 1; i <= 6; i++) await tick(i);
  const original = Match.updateOne.bind(Match);
  const spy = vi
    .spyOn(Match, "updateOne")
    .mockImplementationOnce(async (...args) => {
      await tick(7, "wide");
      return original(...args);
    });
  try {
    await post().expect(409);
    expect(await Prediction.countDocuments()).toBe(0);
  } finally {
    spy.mockRestore();
  }
}, 15000);
test("the same fan may predict again in a new cycle", async () => {
  await post({ ...pick, over: 1 }).expect(201);
  for (let i = 1; i <= 10; i++) await tick(i, "bowled");
  await post().expect(409);
  await advance(new Date(27500), { kind: "bat", runs: 1 });
  await tick(12);
  await post({ ...pick, cycle: 1 }).expect(409);
  await post().expect(201);
  expect(await Prediction.distinct("cycle")).toEqual([1, 2]);
}, 15000);

test("all buckets score correctly at both boundaries", () => {
  for (const [runs, expected] of [
    [0, [10, 3, 0]],
    [5, [10, 3, 0]],
    [6, [3, 10, 3]],
    [10, [3, 10, 3]],
    [11, [0, 3, 10]],
  ] as const)
    expect(buckets.map((b) => pointsFor(b, runs).points)).toEqual(expected);
});
test("extras count, repeat settlement is harmless, and private results match public ranks", async () => {
  await post({ ...pick, over: 1 }).expect(201);
  await post({ ...pick, over: 1, bucket: "11+" }, other).expect(201);
  await tick(1, "wide");
  await advance(new Date(5000), { kind: "noBall", runs: 0 });
  await advance(new Date(7500), { kind: "bat", runs: 4 });
  for (let i = 4; i <= 7; i++) await tick(i);
  await client.get(standings).expect(200, { cycle: 1, leaderboard: [] });
  await Promise.all([tick(8), tick(8)]);
  const read = async () =>
    (await client.get(standings).expect(200)).body.leaderboard;
  const rows = await read();
  expect(rows).toMatchObject([
    { name: "first", points: 10, rank: 1, correct: 1, played: 1 },
    { name: "second", points: 3, rank: 2, correct: 0, played: 1 },
  ]);
  expect(Object.keys(rows[0]).sort()).toEqual([
    "correct",
    "name",
    "played",
    "points",
    "rank",
    "userId",
  ]);
  const mine = await client.get(url).set("Authorization", fan).expect(200);
  expect(mine.body.predictions).toMatchObject([
    { actualRuns: 6, actualBucket: "6-10", points: 10, status: "scored" },
  ]);
  await mongoose.connection.transaction((session) =>
    settle({ matchId: "demo", cycle: 1, innings: 1, over: 1 }, false, session),
  );
  expect(await read()).toEqual(rows);
  await post({ ...pick, bucket: "11+" }).expect(201);
  await post({ ...pick, bucket: "0-5" }, other).expect(201);
  for (let i = 9; i <= 14; i++) await tick(i);
  expect(await read()).toMatchObject([
    { name: "second", points: 13, played: 2 },
    { name: "first", points: 10, played: 2 },
  ]);
}, 20000);
test("partial over scores, unstarted picks are void, ties share rank and cycles reset", async () => {
  await tick(1, "bowled");
  for (const token of [fan, other]) await post(pick, token).expect(201);
  for (let i = 2; i <= 7; i++) await tick(i, "bowled");
  await post({ ...pick, over: 3 }).expect(201);
  for (let i = 8; i <= 10; i++) await tick(i, "bowled");
  const mine = await client.get(url).set("Authorization", fan);
  expect(mine.body.predictions).toMatchObject([
    { over: 3, status: "void", points: null },
    { over: 2, status: "scored", actualRuns: 0, points: 3 },
  ]);
  const tied = await client.get(standings);
  expect(tied.body.leaderboard.map((r) => r.rank)).toEqual([1, 1]);
  await advance(new Date(27500), { kind: "wide" });
  await tick(12);
  await client.get(standings).expect(200, { cycle: 2, leaderboard: [] });
}, 20000);

test("restart recovers a previously unscored over but leaves the next prediction pending", async () => {
  for (let i = 1; i <= 6; i++) await tick(i);
  await post().expect(201);
  const saved = await Prediction.findOne().lean();
  await Prediction.create({
    matchId: "demo",
    cycle: 1,
    innings: 1,
    over: 1,
    userId: saved.userId,
    bucket: "0-5",
  });
  await ensureDemo();
  await ensureDemo();
  const result = await client.get(url).set("Authorization", fan);
  expect(result.body.predictions).toMatchObject([
    { over: 2, status: "pending" },
    { over: 1, status: "scored", points: 10 },
  ]);
});
