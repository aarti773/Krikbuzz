import { expect, test } from "vitest";
import {
  newInnings,
  score,
  finished,
  overDisplay,
  runRate,
  type Outcome,
} from "../src/cricket/scoring";

const dot = { kind: "bat", runs: 0 } as const;
const single = { kind: "bat", runs: 1 } as const;
const wicket = { kind: "bowled" } as const;
const wide = { kind: "wide" } as const;
function play(...events: Outcome[]) {
  return events.reduce(
    (state, event) => score(state, event).state,
    newInnings(),
  );
}

test("extras do not advance the over and only bat runs change strike", () => {
  const initial = newInnings();
  const first = score(initial, wide);
  expect(initial).toEqual(newInnings());
  expect(runRate(first.state)).toBe(0);
  const s = score(first.state, { kind: "noBall", runs: 1 }).state;
  expect(s).toMatchObject({
    totalRuns: 3,
    striker: 1,
    legalBalls: 0,
    wides: 1,
    noBalls: 1,
  });
  expect(s.batters[0]).toMatchObject({ balls: 1, runs: 1 });
  expect(s.bowlers[0]).toMatchObject({
    runs: 3,
    wides: 1,
    noBalls: 1,
    legalBalls: 0,
  });
});
test("free hit survives illegal balls and prevents a bowled dismissal once", () => {
  const s = play({ kind: "noBall", runs: 0 }, wide, wicket);
  expect(s).toMatchObject({ wickets: 0, freeHit: false, legalBalls: 1 });
  const next = score(s, wicket);
  expect(next.state).toMatchObject({ wickets: 1, striker: 2 });
  expect(next.state.batters[0].out).toBe(true);
  expect(next.state.bowlers[0].wickets).toBe(1);
});
test("only the sixth legal ball closes an over", () => {
  const s = play(dot, dot, dot, dot, dot, wide);
  expect(overDisplay(s.legalBalls)).toBe("0.5");
  expect(score(s, dot).state.striker).toBe(1);
  const end = score(s, single);
  expect(end.delivery).toMatchObject({
    over: 1,
    ballInOver: 6,
    overComplete: true,
  });
  expect(end.state.striker).toBe(0);
  const next = score(end.state, { kind: "bat", runs: 4 });
  expect(next.delivery).toMatchObject({
    over: 2,
    ballInOver: 1,
    bowlerIndex: 1,
  });
  expect(next.state.batters[0].fours).toBe(1);
  expect(runRate(next.state)).toBeCloseTo(36 / 7);
});
test("all out stops play without creating a twelfth batter", () => {
  const s = play(...Array(10).fill(wicket));
  expect(s.wickets).toBe(10);
  expect(s.batters.filter((b) => b.out)).toHaveLength(10);
  expect(() => score(s, dot)).toThrow("Innings complete");
});
test("a chase can end on an extra or a full boundary", () => {
  expect(score(newInnings(1), wide).delivery.inningsComplete).toBe(true);
  const win = score(newInnings(1), { kind: "noBall", runs: 6 });
  expect(win.state.totalRuns).toBe(1);
  expect(win.state.batters[0].balls).toBe(0);
  const six = score(newInnings(2), { kind: "bat", runs: 6 });
  expect(six.state.totalRuns).toBe(6);
  expect(six.state.batters[0].sixes).toBe(1);
  expect(finished(six.state)).toBe(true);
});
test("20 overs reconcile team, batting and bowling totals", () => {
  let s = newInnings();
  for (let i = 0; i < 20; i++) {
    for (const event of [
      wide,
      { kind: "noBall", runs: 4 },
      dot,
      single,
      dot,
      dot,
      dot,
      single,
    ] as const)
      s = score(s, event).state;
  }
  expect(finished(s)).toBe(true);
  expect(overDisplay(s.legalBalls)).toBe("20.0");
  expect(s.totalRuns).toBe(160);
  expect(
    s.batters.reduce((total, b) => total + b.runs, 0) + s.wides + s.noBalls,
  ).toBe(s.totalRuns);
  for (const bowler of s.bowlers)
    expect(bowler).toMatchObject({ legalBalls: 24, runs: 32 });
  expect(() => score(s, wide)).toThrow();
});
