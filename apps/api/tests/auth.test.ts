import { beforeAll, afterAll, test, expect } from "vitest";
import mongoose from "mongoose";
import request from "supertest";
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { createApp, authenticate, adminOnly } from "../src/app";
import { User, initModels } from "../src/models";
import { database } from "../local.mjs";
const secret = randomBytes(32).toString("hex");
const app = createApp(secret, "http://localhost:5173");
app.get("/restricted", authenticate(secret), adminOnly, (_, res) =>
  res.sendStatus(200),
);
const client = request(app);
let db;
beforeAll(async () => {
  db = await database();
  await mongoose.connect(db.getUri());
  await initModels();
}, 90000);
afterAll(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const credentials = {
  email: "Fan@example.org",
  password: randomBytes(18).toString("hex"),
};
const fan = { ...credentials, name: "Captain" };
const register = (data) => client.post("/api/auth/signup").send(data);
test("health contract", async () => {
  await client.get("/api/health").expect(200, { status: "ok" });
});
test("rejects injected role and malformed data", async () => {
  for (const data of [
    { ...fan, role: "admin" },
    { ...fan, email: { $ne: null } },
    { ...fan, password: "short" },
    { ...fan, password: "अ".repeat(25) },
  ])
    await register(data).expect(400);
});
test("concurrent signup, bcrypt and login", async () => {
  const results = await Promise.all([register(fan), register(fan)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  const { user, token } = results.find((r) => r.status === 201).body;
  expect(user).toEqual({
    id: expect.any(String),
    email: "fan@example.org",
    role: "fan",
    name: "Captain",
  });
  const saved = await User.findById(user.id).select("+passwordHash");
  expect(await bcrypt.compare(fan.password, saved.passwordHash)).toBe(true);
  await client
    .get("/api/auth/me")
    .set("Authorization", "Bearer " + token)
    .expect(200, { user });
  await client
    .get("/restricted")
    .set("Authorization", "Bearer " + token)
    .expect(403);
  await client
    .post("/api/auth/login")
    .send({ ...credentials, password: "incorrect" })
    .expect(401);
  const login = await client
    .post("/api/auth/login")
    .send(credentials)
    .expect(200);
  expect(login.body.user).toEqual(user);
  await User.updateOne({ _id: user.id }, { role: "admin" });
  await client
    .get("/restricted")
    .set("Authorization", "Bearer " + login.body.token)
    .expect(200);
});
test("invalid, forged and expired tokens", async () => {
  const id = new mongoose.Types.ObjectId().toString();
  await User.create({
    _id: id,
    name: "Test",
    email: "test@example.org",
    passwordHash: "unused",
  });
  for (const token of [
    "bad",
    jwt.sign({ sub: id }, secret, { issuer: "krikbuzz", expiresIn: -1 }),
    jwt.sign({ sub: id }, secret + "x", { issuer: "krikbuzz", expiresIn: 60 }),
  ])
    await client
      .get("/api/auth/me")
      .set("Authorization", "Bearer " + token)
      .expect(401);
  await client.get("/restricted").expect(401);
});
