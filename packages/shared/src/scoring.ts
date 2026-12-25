export type Runs = 0 | 1 | 2 | 3 | 4 | 6;
export type BallEvent = ReturnType<typeof score>["delivery"] & {
  commentary?: {source:"ai-cache"|"ai-bundle"|"prepared"|"automatic";text:string};
  seq: number;
  cycle: number;
  innings: number;
  scoreAfter: {
    runs: number;
    wickets: number;
    legalBalls: number;
    target: number | null;
  };
};
export type Outcome =
  { kind: "bat" | "noBall"; runs: Runs } | { kind: "wide" | "bowled" };

export function newInnings(target: number | null = null) {
  if (target !== null && (!Number.isSafeInteger(target) || target < 1))
    throw new RangeError("Invalid target");
  return {
    target,
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    wides: 0,
    noBalls: 0,
    striker: 0,
    nonStriker: 1,
    freeHit: false,
    batters: Array.from({ length: 11 }, () => ({
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      out: false,
    })),
    bowlers: Array.from({ length: 5 }, () => ({
      runs: 0,
      legalBalls: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
    })),
  };
}
export type Innings = ReturnType<typeof newInnings>;

export function overDisplay(balls: number) {
  return Math.floor(balls / 6) + "." + (balls % 6);
}
export function runRate(s: Innings) {
  return s.legalBalls === 0 ? 0 : (s.totalRuns * 6) / s.legalBalls;
}
export function finished(s: Innings) {
  return (
    s.legalBalls >= 120 ||
    s.wickets >= 10 ||
    (s.target !== null && s.totalRuns >= s.target)
  );
}

// Player indices refer to the batting and bowling lineups for this innings.
export function score(before: Innings, outcome: Outcome) {
  if (finished(before)) throw Error("Innings complete");
  const s = structuredClone(before);
  const over = Math.floor(s.legalBalls / 6) + 1;
  const bowlerIndex = (over - 1) % s.bowlers.length;
  const bowler = s.bowlers[bowlerIndex];
  const batter = s.batters[s.striker];
  const wide = outcome.kind === "wide";
  const noBall = outcome.kind === "noBall";
  const legal = !wide && !noBall;
  const wicket = outcome.kind === "bowled" && !s.freeHit;
  // A winning no-ball penalty ends the chase before any bat runs.
  const penaltyWins = noBall && s.target === s.totalRuns + 1;
  const batterRuns = "runs" in outcome && !penaltyWins ? outcome.runs : 0;
  const totalRuns = batterRuns + Number(!legal);
  s.totalRuns += totalRuns;
  bowler.runs += totalRuns;
  if (wide) {
    s.wides++;
    bowler.wides++;
  }
  if (noBall) {
    s.noBalls++;
    bowler.noBalls++;
  }
  if (legal) {
    s.legalBalls++;
    bowler.legalBalls++;
  }
  if (!wide && !penaltyWins) batter.balls++;
  batter.runs += batterRuns;
  if (batterRuns === 4) batter.fours++;
  if (batterRuns === 6) batter.sixes++;
  if (wicket) {
    batter.out = true;
    bowler.wickets++;
    s.wickets++;
    if (s.wickets < 10) s.striker = s.wickets + 1;
  }
  s.freeHit = noBall || (wide && before.freeHit);
  const overComplete = legal && s.legalBalls % 6 === 0;
  // Odd bat runs and a change of ends cancel each other on the last ball.
  if (!finished(s) && Boolean(batterRuns % 2) !== overComplete) {
    [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  }
  return {
    state: s,
    delivery: {
      over,
      ballInOver: (before.legalBalls % 6) + 1,
      batterIndex: before.striker,
      bowlerIndex,
      legal,
      wide,
      noBall,
      wicket,
      freeHit: before.freeHit,
      batterRuns,
      totalRuns,
      overComplete,
      inningsComplete: finished(s),
    },
  };
}
