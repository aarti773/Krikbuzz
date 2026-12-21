import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { signup } from "@krikbuzz/shared";
import { env } from "./config.js";
import { User } from "./models.js";
try {
  const { email, password, name } = signup.parse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    name: "Match admin",
  });
  await mongoose.connect(env.MONGODB_URI);
  await User.init();
  await User.create({
    email,
    name,
    passwordHash: await bcrypt.hash(password, 12),
    role: "admin",
  });
  console.info("Admin created");
} catch {
  console.error("Check admin credentials, database and duplicate email");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
