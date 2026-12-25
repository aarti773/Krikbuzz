import { coolingDown, requestMatchText } from "./matchText.js";
import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  type Innings,
  players,
  teams,
  finished,
  overDisplay,
  runRate,
} from "@krikbuzz/shared";
import { Match } from "./models.js";

export function answers(
  question: string,
  s: Innings,
  side: number,
  first?: Innings | null,
): string[] {
  const q = question
    .trim()
    .toLowerCase()
    .replace(/[?!.]+$/, "")
    .replace(/\s+/g, " ")
    .replace(
      /^(?:what is|what's|show me|tell me|how many|who is|who's) (?:the )?/,
      "",
    );
  const team = teams[side];
  const score = (i: Innings) =>
    i.totalRuns +
    "/" +
    i.wickets +
    " after " +
    overDisplay(i.legalBalls) +
    " overs";
  if (/^(current |live )?score( now)?$/.test(q))
    return [
      team + " are " + score(s) + ".",
      "The score is " + score(s) + " for " + team + ".",
    ];
  if (/^first innings score$/.test(q) && first)
    return [
      "Mumbai Waves finished on " + score(first) + ".",
      "The first innings ended at " + score(first) + ".",
    ];
  if (/^(current )?(run rate|crr)$/.test(q) && s.legalBalls) {
    const rate = runRate(s).toFixed(2);
    return [
      "The current run rate is " + rate + ".",
      team + " are scoring at " + rate + " runs per over.",
    ];
  }
  if (q === "target" && s.target !== null)
    return [
      "The target is " + s.target + ".",
      team + " need " + s.target + " to win the chase.",
    ];
  if (
    /^(runs (are )?(needed|required)( to win)?|chase|required run rate|rrr)$/.test(
      q,
    ) &&
    s.target !== null &&
    !finished(s)
  ) {
    const runs = s.target - s.totalRuns,
      balls = 120 - s.legalBalls,
      rate = ((6 * runs) / balls).toFixed(2);
    const need =
      runs +
      " " +
      (runs === 1 ? "run" : "runs") +
      " from " +
      balls +
      " " +
      (balls === 1 ? "ball" : "balls");
    return [
      team + " need " + need + ". Required rate: " + rate + ".",
      "The chase requires " + need + " at " + rate + " runs per over.",
    ];
  }
  const scorer = /^(?:top scorer|highest scorer|leading scorer|(?:who )?(?:scored|has scored|has) the most runs)(?: (?:in |for |of )?(?:this |the |current )?(match|innings))?(?: so far)?$/.exec(q);
  if (scorer?.[1] === "match") {
    if (side === 1 && !first) return [];
    const cards = side === 1 && first ? [first, s] : [s];
    const batters = cards.flatMap((card, i) =>
      card.batters.map((b, j) => ({ name: players[i][j], runs: b.runs })),
    );
    const best = Math.max(...batters.map(b => b.runs));
    if (!best) return ["No batter has scored yet in this match."];
    const names = batters.filter(b => b.runs === best).map(b => b.name);
    return ["Top score this match: " + best + " by " + names.join(" and ") + "."];
  }
  if (scorer) {
    const best = Math.max(...s.batters.map((b) => b.runs));
    if (!best) return ["No batter has scored yet in this innings."];
    const names = players[side]
      .filter((_, i) => s.batters[i].runs === best)
      .join(" and ");
    return [
      "Top score this innings: " + best + " by " + names + ".",
      names +
        " " +
        (names.includes(" and ") ? "share" : "holds") +
        " the top score of " +
        best +
        ".",
    ];
  }
  const counts: Record<string, number> = {
    wickets: s.wickets,
    "wickets lost": s.wickets,
    wides: s.wides,
    "no balls": s.noBalls,
    "no-balls": s.noBalls,
    extras: s.wides + s.noBalls,
    fours: s.batters.reduce((n, b) => n + b.fours, 0),
    sixes: s.batters.reduce((n, b) => n + b.sixes, 0),
  };
  if (Object.hasOwn(counts, q))
    return [
      q[0].toUpperCase() + q.slice(1) + " this innings: " + counts[q] + ".",
      "This innings: " + counts[q] + " " + q + ".",
    ];
  return [];
}
export type Writer = (options: string[]) => Promise<string>;
export function groqAnswers(key: string): Writer {
  let pending = false,
    next = 0;
  return async (options) => {
    if (coolingDown() || pending || Date.now() < next) throw Error("Busy");
    pending = true;
    next = Date.now() + 7000;
    try {
      const r = await requestMatchText({
        method: "POST",
        signal: AbortSignal.timeout(5000),
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "openai/gpt-oss-20b",
          reasoning_effort: "low",
          max_completion_tokens: 512,
          messages: [
            {
              role: "system",
              content:
                "Select the most natural cricket answer. Return exactly one supplied sentence option verbatim without quotes.",
            },
            { role: "user", content: JSON.stringify(options) },
          ],
        }),
      });
      if (!r.ok) throw Error("Unavailable");
      const choice = (await r.json()).choices?.[0];
      if (choice?.finish_reason !== "stop") throw Error("Incomplete");
      return choice.message.content.trim();
    } finally {
      pending = false;
    }
  };
}
export async function respond(options: string[], writer?: Writer) {
  if (!options.length)
    return {
      source: "unavailable",
      answer:
        "I can't verify that from this scorecard. Try the current score, top scorer or extras.",
    };
  if (writer)
    try {
      const line = await writer(options);
      if (options.includes(line))
        return { answer: line, source: "ai-selected" };
    } catch {
      /* Use the verified scorecard response. */
    }
  return { answer: options[0], source: "scorecard" };
}
export function ask(writer?: Writer): RequestHandler[] {
  return [
    rateLimit({
      windowMs: 60000,
      limit: 10,
      keyGenerator: (_req, res) => res.locals.user.id,
    }),
    async (req, res) => {
      const parsed = z
        .object({ question: z.string().trim().min(1).max(180) })
        .strict()
        .safeParse(req.body);
      if (!parsed.success)
        return res
          .status(400)
          .json({ error: "Enter a question up to 180 characters." });
      const m = await Match.findById(req.params.id).lean();
      if (!m?.scorecard)
        return res.status(404).json({ error: "No scorecard available." });
      const reply = await respond(
        answers(
          parsed.data.question,
          m.scorecard,
          m.innings - 1,
          m.firstInnings,
        ),
        writer,
      );
      res.json({
        ...reply,
        cycle: m.cycle,
        innings: m.innings,
        seq: m.lastSeq,
      });
    },
  ];
}
