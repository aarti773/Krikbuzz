import { Schema, model } from "mongoose";
export const User = model(
  "User",
  new Schema(
    {
      email: { type: String, required: true, unique: true },
      name: { type: String, required: true },
      passwordHash: { type: String, required: true, select: false },
      role: {
        type: String,
        enum: ["fan", "admin"],
        default: "fan",
        required: true,
      },
    },
    { timestamps: true },
  ),
);
export const Match = model(
  "Match",
  new Schema(
    {
      _id: { type: String, required: true },
      cycle: { type: Number, default: 1 },
      innings: { type: Number, default: 1 },
      lastSeq: { type: Number, default: 0 },
      totalRuns: { type: Number, default: 0 },
      wickets: { type: Number, default: 0 },
      legalBalls: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["scheduled", "live", "finished"],
        default: "scheduled",
      },
    },
    { timestamps: true, optimisticConcurrency: true },
  ),
);
export async function initModels() {
  await Promise.all([User.init(), Match.init()]);
}
