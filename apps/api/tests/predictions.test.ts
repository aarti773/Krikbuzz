import { beforeAll, beforeEach, afterAll, expect, test, vi } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { database } from "../local.mjs";
import { createApp } from "../src/app";
import { Ball, Match, Prediction, initModels } from "../src/models";
import { ensureDemo, advance } from "../src/cricket/simulator";

const client = request(
  createApp(randomBytes(32).toString("hex"), "http://localhost:5173"),
);
const url = "/api/matches/demo/predictions";
const pick = { innings: 1, over: 2, bucket: "6-10" };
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

test("authentication, schema, match and window checks", async () => {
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
