import { calls } from "./commentary.js";
import type { BallEvent } from "@krikbuzz/shared";

// Keep fields used for indexed lookups, settlement and prediction locks queryable.
// The immutable v1 tuple stores display fields only. Never reorder it in place.
export function packDelivery(d: Omit<BallEvent, "seq" | "cycle" | "innings">) {
  const { runs, wickets, legalBalls, target } = d.scoreAfter;
  return {
    over: d.over,
    totalRuns: d.totalRuns,
    ...(d.overComplete ? { overComplete: true } : {}),
    ...(d.inningsComplete ? { inningsComplete: true } : {}),
    v1: JSON.stringify([
      d.ballInOver,
      d.batterIndex,
      d.bowlerIndex,
      d.batterRuns,
      Number(d.wide),
      Number(d.noBall),
      Number(d.wicket),
      Number(d.freeHit),
      runs,
      wickets,
      legalBalls,
      target,
    ]),
  };
}

export function unpackDelivery<
  T extends {
    v1?: string | null;
    overComplete?: boolean | null;
    inningsComplete?: boolean | null;
  },
>(row: T) {
  const { v1, ...fields } = row;
  if (v1 === undefined) return fields;
  if (!v1) throw Error("Missing delivery payload");
  const values = JSON.parse(v1);
  if (
    !Array.isArray(values) ||
    values.length !== 12 ||
    values.some((v, i) => !(i === 11 && v === null) && !Number.isSafeInteger(v))
  )
    throw Error("Invalid delivery payload");
  const [
    ballInOver,
    batterIndex,
    bowlerIndex,
    batterRuns,
    wide,
    noBall,
    wicket,
    freeHit,
    runs,
    wickets,
    legalBalls,
    target,
  ] = values;
  return {
    ...fields,
    ballInOver,
    batterIndex,
    bowlerIndex,
    batterRuns,
    legal: !wide && !noBall,
    wide: !!wide,
    noBall: !!noBall,
    wicket: !!wicket,
    freeHit: !!freeHit,
    overComplete: !!fields.overComplete,
    inningsComplete: !!fields.inningsComplete,
    scoreAfter: { runs, wickets, legalBalls, target },
  };
}

export function withCall<
  T extends {
    wide?: boolean | null;
    noBall?: boolean | null;
    wicket?: boolean | null;
    batterRuns?: number | null;
  },
>(ball: T) {
  const commentary = calls.describe(ball);
  return commentary.text ? { ...ball, commentary } : ball;
}
