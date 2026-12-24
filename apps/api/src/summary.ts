import {
  finished,
  overDisplay,
  players,
  teams,
  type Innings,
} from "@krikbuzz/shared";
import type { RequestHandler } from "express";
import { requestMatchText } from "./matchText.js";
import { Ball } from "./models.js";

export function facts(s: Innings, side: number) {
  if (!finished(s)) throw Error("Innings in progress");
  const team = teams[side],
    score = s.totalRuns + "/" + s.wickets,
    overs = overDisplay(s.legalBalls);
  const result =
    s.target === null
      ? "Target: " + (s.totalRuns + 1)
      : s.totalRuns >= s.target
        ? "Target reached"
        : s.totalRuns === s.target - 1
          ? "Match tied"
          : "Mumbai Waves won by " +
            (s.target - 1 - s.totalRuns) +
            (s.target - s.totalRuns === 2 ? " run" : " runs");
  const best = Math.max(...s.batters.map((b) => b.runs));
  const leaders = players[side]
    .filter((_, i) => s.batters[i].runs === best)
    .join(", ");
  const boundaries = s.batters.reduce((n, b) => n + b.fours + b.sixes, 0);
  const extras = s.wides + s.noBalls;
  const wickets = Math.max(...s.bowlers.map((b) => b.wickets));
  const bowlers = s.bowlers
    .flatMap((b, i) =>
      b.wickets === wickets ? [players[1 - side][6 + i]] : [],
    )
    .join(", ");
  return [
    [
      team +
        " finished on " +
        score +
        " after " +
        overs +
        " overs. " +
        result +
        ".",
      team + " closed at " + score + " in " + overs + " overs. " + result + ".",
    ],
    best
      ? [
          "Top score: " + best + " by " + leaders + ".",
          "Leading the batting: " + leaders + " with " + best + ".",
        ]
      : ["No runs came off the bat.", "The batters finished without a run."],
    [
      "Boundaries: " + boundaries + ". Extras: " + extras + ".",
      "The innings included " +
        boundaries +
        " boundaries and " +
        extras +
        " extras.",
      ...(wickets ? ["Most wickets: " + bowlers + " (" + wickets + ")."] : []),
    ],
  ];
}
export type Generate = (groups: string[][]) => Promise<unknown>;
export function groqSummary(key: string): Generate {
  return async (groups) => {
    const r = await requestMatchText({
      method: "POST",
      signal: AbortSignal.timeout(6000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "openai/gpt-oss-20b",
        reasoning_effort: "low",
        max_completion_tokens: 768,
        messages: [
          {
            role: "system",
            content:
              "Compose a concise cricket innings recap. Choose the most informative line from each of the three groups, in order. Copy each verbatim. Return only a JSON array of three strings.",
          },
          { role: "user", content: JSON.stringify(groups) },
        ],
      }),
    });
    if (!r.ok) throw Error("Summary unavailable");
    const c = (await r.json()).choices?.[0];
    if (c?.finish_reason !== "stop") throw Error("Incomplete summary");
    return JSON.parse(c.message.content);
  };
}
export async function compose(groups: string[][], generate: Generate) {
  const lines = await generate(groups);
  if (
    !Array.isArray(lines) ||
    lines.length !== 3 ||
    !groups.every((g, i) => g.includes(lines[i]))
  )
    throw Error("Unverified highlights");
  return lines as string[];
}
let writer: Generate | undefined;
export function enableSummaries(key: string) {
  writer = groqSummary(key);
}
export async function enrich(seq: number, generate = writer) {
  if (!generate) return;
  const filter = { matchId: "demo", seq, inningsComplete: true };
  const row = await Ball.findOne(filter)
    .select("finalScorecard innings highlights")
    .lean();
  if (!row?.finalScorecard || row.highlights?.length) return;
  const lines = await compose(
    facts(row.finalScorecard, row.innings! - 1),
    generate,
  );
  await Ball.updateOne(filter, { $set: { highlights: lines } });
}
export const summary: RequestHandler = async (req, res) => {
  const { cycle, innings } = req.params;
  if (
    !/^[1-9]\d{0,8}$/.test(String(cycle)) ||
    !["1", "2"].includes(String(innings))
  )
    return res.sendStatus(400);
  const row = await Ball.findOne({
    matchId: req.params.id,
    cycle: Number(cycle),
    innings: Number(innings),
    inningsComplete: true,
  })
    .select("finalScorecard highlights seq")
    .lean();
  if (!row?.finalScorecard)
    return res.status(404).json({ error: "No completed innings" });
  const groups = facts(row.finalScorecard, Number(innings) - 1);
  const ai =
    row.highlights?.length === 3 &&
    groups.every((g, i) => g.includes(row.highlights![i]));
  res.json({
    seq: row.seq,
    source: ai ? "ai-selected" : "scorecard",
    highlights: ai ? row.highlights : groups.map((g) => g[0]),
  });
};
