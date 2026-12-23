import { afterAll, beforeAll, beforeEach, test, expect, vi } from "vitest";
import mongoose from "mongoose";
import { randomBytes } from "node:crypto";
import request from "supertest";
import { database } from "../local.mjs";
import { createApp } from "../src/app";
import { User, Match, Chat, initModels } from "../src/models";
import { groqModerator, chatEvents } from "../src/chat";

const path = "/api/matches/demo/chat";
const secret = randomBytes(32).toString("hex");
const moderator = vi.fn(async () => "ALLOW");
const client = request(createApp(secret, "http://localhost:5173", moderator));
let db, token;
beforeAll(async () => {
  db = await database();
  await mongoose.connect(db.getUri());
  await initModels();
  await Match.create({ _id: "demo" });
  await Match.create({ _id: "other" });
  const result = await client
    .post("/api/auth/signup")
    .send({
      name: "Test",
      email: "test@example.org",
      password: randomBytes(16).toString("hex"),
    })
    .expect(201);
  token = "Bearer " + result.body.token;
}, 90000);
beforeEach(async () => {
  await Chat.deleteMany({});
  await User.updateMany({}, { $unset: { chatAttempts: 1 } });
  moderator.mockClear();
});
afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const post = (text: string) =>
  client.post(path).set("Authorization", token).send({ text });

test("public history is match-specific, persisted and limited to public fields", async () => {
  await client.post(path).send({ text: "Hello" }).expect(401);
  await client.get("/api/matches/missing/chat").expect(404);
  const result = await post("  Great catch!  ").expect(201);
  expect(result.body.message).toEqual({
    id: expect.any(String),
    matchId: "demo",
    text: "Great catch!",
    name: "Test",
    createdAt: expect.any(String),
  });
  await mongoose.disconnect();
  await mongoose.connect(db.getUri());
  await client
    .get(path)
    .expect(200, { enabled: true, messages: [result.body.message] });
  await client
    .get("/api/matches/other/chat")
    .expect(200, { enabled: true, messages: [] });
}, 15000);
test("five attempts per rolling ten seconds across simultaneous requests", async () => {
  const results = await Promise.all(
    Array.from({ length: 9 }, (_, i) => post("Message " + i)),
  );
  expect(results.map((r) => r.status).sort()).toEqual([
    201, 201, 201, 201, 201, 429, 429, 429, 429,
  ]);
  expect(moderator).toHaveBeenCalledTimes(5);
  await User.updateMany(
    {},
    {
      $set: {
        chatAttempts: [
          new Date(Date.now() - 11000),
          ...Array(4).fill(new Date()),
        ],
      },
    },
  );
  await post("slot available").expect(201);
  await post("too soon").expect(429);
}, 15000);
test("malicious, blocked and unmoderated messages are never saved or published", async () => {
  const sent = vi.fn();
  chatEvents.on("accepted", sent);
  try {
    for (const text of [" ", "x".repeat(281), "\u200b"])
      await post(text).expect(400);
    await post("<img src=x onerror=alert(1)>").expect(422);
    moderator.mockResolvedValueOnce("BLOCK");
    await post("moderator fixture").expect(422);
    moderator.mockRejectedValueOnce(Error());
    await post("service failure").expect(503);
    await request(createApp(secret, "http://localhost:5173"))
      .post(path)
      .set("Authorization", token)
      .send({ text: "No key" })
      .expect(503);
    expect(await Chat.countDocuments()).toBe(0);
    expect(sent).not.toHaveBeenCalled();
  } finally {
    chatEvents.off("accepted", sent);
  }
});
test("Groq adapter requires a complete, explicit classification", async () => {
  const send = vi.spyOn(globalThis, "fetch");
  try {
    const check = groqModerator("test-only")!;
    for (const verdict of ["ALLOW", "BLOCK", "maybe"]) {
      send.mockResolvedValueOnce(
        Response.json({
          choices: [{ finish_reason: "stop", message: { content: verdict } }],
        }),
      );
      if (verdict === "maybe") await expect(check("example")).rejects.toThrow();
      else expect(await check("example")).toBe(verdict);
    }
    send.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(check("example")).rejects.toThrow();
  } finally {
    send.mockRestore();
  }
});
