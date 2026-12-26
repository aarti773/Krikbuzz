import { Schema, model, type ClientSession } from "mongoose";
// Serialize user-owned writes with deletion, including after slow moderation.
export async function lockAccount(id: string, session: ClientSession) {
  const result = await User.updateOne(
    { _id: id },
    { $inc: { __v: 1 } },
    { session },
  );
  return result.matchedCount === 1;
}
export const User = model(
  "User",
  new Schema(
    {
      email: { type: String, required: true, unique: true },
      name: { type: String, required: true },
      passwordHash: { type: String, required: true, select: false },
      chatAttempts: { type: [Date], select: false, default: undefined },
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
      predictionRevision: { type: Number, default: 0 },
      currentOverRuns: Number,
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
    // New records store a versioned delivery payload. Older rows remain readable.
    v1: String,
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
    highlights: { type: [String], default: undefined },
    finalScorecard: Schema.Types.Mixed,
  },
  { versionKey: false },
);
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });
export const Ball = model("Ball", ballSchema);
export const buckets = ["0-5", "6-10", "11+"] as const;
const predictionSchema = new Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true, min: 1 },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 1, max: 20 },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    bucket: { type: String, enum: buckets, required: true },
    status: {
      type: String,
      enum: ["pending", "scored", "void"],
      default: "pending",
    },
    points: { type: Number, enum: [0, 3, 10], default: null },
    actualRuns: { type: Number, min: 0, default: null },
    actualBucket: { type: String, enum: buckets, default: null },
  },
  { timestamps: true, versionKey: false },
);
predictionSchema.index(
  { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 },
  { unique: true },
);
export const Prediction = model("Prediction", predictionSchema);
const chatSchema = new Schema(
  {
    matchId: { type: String, required: true },
    userId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: "User",
      select: false,
    },
    name: { type: String, required: true },
    text: { type: String, required: true, maxlength: 280 },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
);
chatSchema.index({ matchId: 1, createdAt: -1, _id: -1 });
export const Chat = model("Chat", chatSchema);
export async function initModels() {
  await Promise.all([
    Chat.init(),
    User.init(),
    Match.init(),
    Ball.init(),
    Prediction.init(),
  ]);
}
