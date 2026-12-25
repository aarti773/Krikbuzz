import { randomBytes } from "node:crypto";
import { beforeAll, afterAll, beforeEach, test, expect } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { database } from "../local.mjs";
import { createApp } from "../src/app";
import { Match, Ball, User, initModels } from "../src/models";
import { ensureDemo, advance } from "../src/cricket/simulator";
import { deliveries } from "../src/matches";

const client = request(
  createApp(randomBytes(32).toString("hex"), "http://localhost:5173"),
);
const path = "/api/matches/demo/balls";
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

test("public match snapshot and delivery totals agree after an extra", async () => {
  await client.get(path).expect(200, { balls: [] });
  await advance(new Date(2500), { kind: "wide" });
  await advance(new Date(5000), { kind: "bat", runs: 4 });
  const { body } = await client
    .get("/api/matches")
    .expect("Cache-Control", "no-store")
    .expect(200);
  expect(body.matches[0]).toMatchObject({
    id: "demo",
    status: "live",
    lastSeq: 2,
    totalRuns: 5,
    overs: "0.1",
    runRate: 30,
  });
  expect(body.matches[0]).not.toHaveProperty("nextAt");
  const response = await client.get(path + "?since=1").expect(200);
  expect(response.body.balls).toHaveLength(1);
  expect(response.body.balls[0]).toMatchObject({
    seq: 2,
    scoreAfter: { runs: 5, legalBalls: 1 },
  });
  await client.get(path + "?since=2").expect(200, { balls: [] });
  await client.get(path + "?since=99").expect(200, { balls: [] });
});
test("mixed delivery formats replay with the same public fields", async () => {
  await advance(new Date(2500), { kind: "wide" });
  await advance(new Date(5000), { kind: "noBall", runs: 4 });
  const original = (await client.get(path).expect(200)).body;
  expect(original.balls).toHaveLength(2);
  expect(original.balls[1]).not.toHaveProperty("v1");
  await Ball.replaceOne({ matchId: "demo", seq: 1 }, original.balls[0]);
  expect(await Ball.countDocuments({ v1: { $exists: true } })).toBe(1);
  await client.get(path + "?since=0").expect(200, original);
});
test("rejects invalid sequence values and missing matches", async () => {
  for (const value of [
    "",
    "-1",
    "1.5",
    "1e2",
    "abc",
    "9007199254740992",
    "0&since=1",
  ])
    await client.get(path + "?since=" + value).expect(400);
  await client.get("/api/matches/missing/balls").expect(404);
});
test("ordered history remains bounded across pages, innings and cycles", async () => {
  const rows = Array.from({ length: 260 }, (_, i) => ({
    matchId: "demo",
    seq: i + 1,
    cycle: i < 240 ? 1 : 2,
    innings: i < 120 || i >= 240 ? 1 : 2,
  }));
  await Ball.insertMany([...rows.reverse(), { matchId: "other", seq: 1 }]);
  await Match.updateOne({ _id: "demo" }, { lastSeq: 260 });
  const replay = deliveries("demo", 0, 260);
  expect((await replay.next()).value.seq).toBe(1);
  await Ball.create({ matchId: "demo", seq: 261 });
  const seen = [];
  for await (const ball of replay) seen.push(ball.seq);
  expect(seen).toHaveLength(259);
  expect(seen.at(-1)).toBe(260);
  const { body } = await client.get(path + "?since=0").expect(200);
  expect(body.balls.map((b) => b.seq)).toEqual(
    Array.from({ length: 260 }, (_, i) => i + 1),
  );
  expect(body.balls[240].cycle).toBe(2);
  expect(body.balls[0]).not.toHaveProperty("_id");
});
test("only an admin can trigger a due tick", async () => {
  const url = "/api/matches/demo/simulate";
  await client.post(url).expect(401);
  const { body } = await client
    .post("/api/auth/signup")
    .send({
      name: "Test",
      email: "test@example.org",
      password: randomBytes(16).toString("hex"),
    })
    .expect(201);
  const post = () =>
    client.post(url).set("Authorization", "Bearer " + body.token);
  await post().expect(403);
  expect(await Ball.countDocuments()).toBe(0);
  await User.updateOne({ _id: body.user.id }, { role: "admin" });
  await Promise.all([post().expect(200), post().expect(200)]);
  expect(await Ball.countDocuments()).toBe(1);
});

test("Ask the Match authenticates and returns the persisted score at a sequence", async () => {
  const url = "/api/matches/demo/ask";
  await client.post(url).expect(401);
  const { body } = await client
    .post("/api/auth/signup")
    .send({
      name: "Reader",
      email: "reader@example.org",
      password: randomBytes(16).toString("hex"),
    })
    .expect(201);
  const ask = (question: string) =>
    client
      .post(url)
      .set("Authorization", "Bearer " + body.token)
      .send({ question });
  await ask(" ").expect(400);
  await advance(new Date(2500), { kind: "bat", runs: 4 });
  const result = await ask("What's the current score?").expect(200);
  expect(result.body).toMatchObject({
    source: "scorecard",
    seq: 1,
    innings: 1,
    cycle: 1,
  });
  expect(result.body.answer).toContain("4/0");
  expect((await ask("Predict the winner")).body.source).toBe("unavailable");
});

test("completed innings keep three grounded highlights across cycles", async () => {
  const { enrich } = await import("../src/summary");
  const url = "/api/matches/demo/summary/1/";
  await client.get(url + "1").expect(404);
  await client.get(url + "3").expect(400);
  for (let i = 1; i <= 10; i++)
    await advance(new Date(i * 2500), { kind: "bowled" });
  const first = (await client.get(url + "1").expect(200)).body;
  expect(first.source).toBe("scorecard");
  expect(first.highlights).toHaveLength(3);
  expect(first.highlights[0]).toContain("Target: 1");
  expect(first.highlights[1]).toContain("No runs");
  await advance(new Date(27500), { kind: "bat", runs: 4 });
  await advance(new Date(30000), { kind: "wide" });
  await expect(enrich(11, async () => ["999", "999", "999"])).rejects.toThrow(
    "Unverified",
  );
  expect((await client.get(url + "2")).body.source).toBe("scorecard");
  await enrich(11, async (groups) => groups.map((g) => g[1]));
  const second = (await client.get(url + "2").expect(200)).body;
  expect(second.source).toBe("ai-selected");
  expect(second.highlights).toHaveLength(3);
  expect(second.highlights[0]).toContain("Target reached");
  expect(second.highlights[1]).toContain("S. Bedi");
  await client.get(url + "1").expect(200, first);
  expect(
    (await client.get(path + "?since=10")).body.balls[0],
  ).not.toHaveProperty("highlights");
});

test("recap distinguishes a tie from a one-run win", async () => {
  const { facts } = await import("../src/summary");
  const { newInnings } = await import("@krikbuzz/shared");
  const chase = { ...newInnings(2), legalBalls: 120 };
  expect(facts(chase, 1)[0][0]).toContain("won by 1 run.");
  expect(facts({ ...chase, totalRuns: 1 }, 1)[0][0]).toContain("Match tied.");
});

test("wicket alerts require sign-in, validate destinations and expire", async () => {
  const { configurePush, Subscription, notifyWicket } =
    await import("../src/alerts");
  const push = await import("web-push");
  const keys = push.generateVAPIDKeys();
  configurePush(keys.publicKey, keys.privateKey, "https://example.org");
  const path = "/api/alerts";
  await client.get(path).expect(401);
  const { body } = await client
    .post("/api/auth/signup")
    .send({
      name: "Fan",
      email: "alerts@example.org",
      password: randomBytes(20).toString("hex"),
    })
    .expect(201);
  const auth = "Bearer " + body.token;
  const data = {
    endpoint: "https://fcm.googleapis.com/fcm/send/example",
    keys: {
      p256dh: push.generateVAPIDKeys().publicKey,
      auth: randomBytes(16).toString("base64url"),
    },
  };
  await client
    .get(path)
    .set("Authorization", auth)
    .expect(200, { publicKey: keys.publicKey });
  await client
    .post(path)
    .set("Authorization", auth)
    .send({ ...data, endpoint: "https://example.org/invalid" })
    .expect(400);
  const subscribe = () =>
    client.post(path).set("Authorization", auth).send(data).expect(200);
  await subscribe();
  await subscribe();
  expect(await Subscription.countDocuments()).toBe(1);
  const event = {
    seq: 2,
    innings: 1,
    batterIndex: 0,
    runs: 4,
    wickets: 1,
    legalBalls: 2,
  };
  const messages: string[] = [];
  const collect = async (_sub: unknown, payload: string) =>
    messages.push(JSON.parse(payload).body);
  await notifyWicket(event, collect);
  expect(messages).toEqual([
    "A. Mehra bowled. Mumbai Waves 4/1 after 0.2 overs.",
  ]);
  await Subscription.updateMany({}, { $set: { expires: new Date(0) } });
  await notifyWicket(event, collect);
  expect(messages).toHaveLength(1);
  await subscribe();
  await notifyWicket(event, async () => {
    throw { statusCode: 410 };
  });
  expect(await Subscription.countDocuments()).toBe(0);
  await subscribe();
  await client
    .delete(path)
    .set("Authorization", auth)
    .send({ endpoint: data.endpoint })
    .expect(204);
  expect(await Subscription.countDocuments()).toBe(0);
});
