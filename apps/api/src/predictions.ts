import type { RequestHandler } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Ball, Match, Prediction, buckets, lockAccount } from "./models.js";

const input = z
  .object({
    innings: z.number().int().min(1).max(2),
    over: z.number().int().min(1).max(20),
    bucket: z.enum(buckets),
    cycle: z.number().int().positive().optional(),
  })
  .strict();

export const myPicks: RequestHandler = async (req, res) => {
  const match = await Match.findById(req.params.id).select("cycle").lean();
  if (!match) return res.status(404).json({ error: "Match not found" });
  const predictions = await Prediction.find({
    matchId: match._id,
    cycle: match.cycle,
    userId: res.locals.user.id,
  })
    .sort({ innings: -1, over: -1 })
    .select(
      "cycle innings over bucket status points actualRuns actualBucket -_id",
    )
    .lean();
  res.json({ predictions, cycle: match.cycle });
};
export const predict: RequestHandler = async (req, res) => {
  const parsed = input.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: "Invalid prediction" });
  const { innings, over, bucket, cycle } = parsed.data;
  const userId = res.locals.user.id;
  const matchId = String(req.params.id);
  try {
    const result = await mongoose.connection.transaction(
      async (session) => {
        const match = await Match.findById(matchId).session(session).lean();
        if (!match) return { code: 404, body: { error: "Match not found" } };
        const last = match.lastSeq
          ? await Ball.findOne({ matchId, seq: match.lastSeq })
              .session(session)
              .lean()
          : null;
        if (match.lastSeq && !last) throw Error("Missing last delivery");
        // An over starts even if its first delivery is illegal.
        const next = last ? (last.over ?? 0) + 1 : 1;
        if (
          match.status !== "live" ||
          (cycle !== undefined && cycle !== match.cycle) ||
          innings !== match.innings ||
          over !== next ||
          last?.inningsComplete
        )
          return { code: 409, body: { error: "Prediction window closed" } };

        // Both the simulator and the prediction write the same match document.
        // MongoDB retries a conflicting transaction against the new delivery.
        const guard = await Match.updateOne(
          { _id: matchId, lastSeq: match.lastSeq },
          { $inc: { predictionRevision: 1 } },
          { session },
        );
        if (!guard.modifiedCount)
          return { code: 409, body: { error: "Match advanced" } };
        if (!(await lockAccount(userId, session)))
          return { code: 401, body: { error: "Account unavailable" } };
        const entry = {
          matchId,
          cycle: match.cycle,
          innings,
          over,
          bucket,
          userId,
        };
        await new Prediction(entry).save({ session });
        return {
          code: 201,
          body: {
            prediction: {
              matchId,
              cycle: match.cycle,
              innings,
              over,
              bucket,
              status: "pending",
            },
          },
        };
      },
      { writeConcern: { w: "majority" } },
    );
    res.status(result.code).json(result.body);
  } catch (error) {
    if (
      error instanceof mongoose.mongo.MongoServerError &&
      error.code === 11000
    )
      return res.status(409).json({ error: "Already predicted this over" });
    throw error;
  }
};
