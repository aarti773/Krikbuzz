import type { RequestHandler } from "express";
import type { ClientSession } from "mongoose";
import mongoose from "mongoose";
import { Ball, Match, Prediction, User, buckets } from "./models.js";

type Over = { matchId: string; cycle: number; innings: number; over: number };
export function pointsFor(bucket: (typeof buckets)[number], runs: number) {
  const actual = runs <= 5 ? 0 : runs <= 10 ? 1 : 2;
  return {
    actualBucket: buckets[actual],
    points: [10, 3, 0][Math.abs(buckets.indexOf(bucket) - actual)],
  };
}

// Runs include penalties and the closing delivery, visible in this transaction.
export async function settle(
  key: Over,
  ended: boolean,
  session: ClientSession,
  runningTotal?: number,
) {
  // Recovery and the first partial over after an upgrade use persisted deliveries.
  const actualRuns =
    runningTotal ??
    (await Ball.find(key).select("totalRuns").session(session).lean()).reduce(
      (sum, b) => sum + (b.totalRuns ?? 0),
      0,
    );
  const filter = { ...key, status: "pending" as const };
  await Prediction.bulkWrite(
    buckets.map((bucket) => ({
      updateMany: {
        filter: { ...filter, bucket },
        update: {
          $set: {
            status: "scored",
            actualRuns,
            ...pointsFor(bucket, actualRuns),
          },
        },
      },
    })),
    { session },
  );
  if (ended)
    await Prediction.updateMany(
      { ...filter, over: { $gt: key.over } },
      { $set: { status: "void" } },
      { session },
    );
}

// Recover picks saved before scoring was installed, without reopening historic cycles.
export async function recoverCurrentPicks() {
  const match = await Match.findById("demo").select("cycle").lean();
  if (!match) return;
  const key = { matchId: "demo", cycle: match.cycle };
  const pending = await Prediction.aggregate<{
    _id: { innings: number; over: number };
  }>([
    { $match: { ...key, status: "pending" } },
    { $group: { _id: { innings: "$innings", over: "$over" } } },
  ]);
  for (const { _id } of pending) {
    await mongoose.connection.transaction(async (session) => {
      const innings = { ...key, innings: _id.innings };
      const last = await Ball.findOne(innings)
        .sort({ seq: -1 })
        .session(session)
        .lean();
      if (!last) return;
      if (last.inningsComplete && last.over! < _id.over) {
        await Prediction.updateMany(
          { ...innings, over: _id.over, status: "pending" },
          { $set: { status: "void" } },
          { session },
        );
        return;
      }
      const target = { ...innings, over: _id.over };
      const end = await Ball.findOne(target)
        .sort({ seq: -1 })
        .session(session)
        .lean();
      if (end?.overComplete || end?.inningsComplete)
        await settle(target, !!end.inningsComplete, session);
    });
  }
}

// Derive points from unique settled picks, so replay cannot increment a counter twice.
export const leaderboard: RequestHandler = async (req, res) => {
  const match = await Match.findById(req.params.id).select("cycle").lean();
  if (!match) return res.status(404).json({ error: "Match not found" });
  const rows = await Prediction.aggregate<{
    userId: string;
    name: string;
    points: number;
    correct: number;
    played: number;
  }>([
    { $match: { matchId: match._id, cycle: match.cycle, status: "scored" } },
    {
      $group: {
        _id: "$userId",
        points: { $sum: "$points" },
        played: { $sum: 1 },
        correct: { $sum: { $cond: [{ $eq: ["$points", 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, _id: 1 } },
    {
      $lookup: {
        from: User.collection.name,
        localField: "_id",
        foreignField: "_id",
        as: "fan",
        pipeline: [{ $project: { name: 1 } }],
      },
    },
    {
      $project: {
        _id: 0,
        userId: { $toString: "$_id" },
        name: { $ifNull: [{ $first: "$fan.name" }, "Fan"] },
        points: 1,
        played: 1,
        correct: 1,
      },
    },
  ]);
  let rank = 0;
  res.json({
    cycle: match.cycle,
    leaderboard: rows.map((row, i) => {
      if (rows[i - 1]?.points !== row.points) rank = i + 1;
      return { ...row, rank };
    }),
  });
};
