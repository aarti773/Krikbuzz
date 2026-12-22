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
      nextAt: { type: Date, default: () => new Date(0) },
      scorecard: Schema.Types.Mixed,
      firstInnings: Schema.Types.Mixed,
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
const ballSchema = new Schema(
  {
    matchId: { type: String, required: true },
    seq: { type: Number, required: true, min: 1 },
    cycle: Number,
    innings: Number,
    createdAt: Date,
    over: Number,
    ballInOver: Number,
    batterIndex: Number,
    bowlerIndex: Number,
    legal: Boolean,
    wide: Boolean,
    noBall: Boolean,
    wicket: Boolean,
    freeHit: Boolean,
    batterRuns: Number,
    totalRuns: Number,
    overComplete: Boolean,
    inningsComplete: Boolean,
    scoreAfter: {
      runs: Number,
      wickets: Number,
      legalBalls: Number,
      target: Number,
    },
    finalScorecard: Schema.Types.Mixed,
  },
  { versionKey: false },
);
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
export const Ball = model("Ball", ballSchema);
export async function initModels() {
  await Promise.all([User.init(), Match.init(), Ball.init()]);
}
