import { coolingDown, requestMatchText } from "./matchText.js";
type Facts = {
  seq?: number;
  wide?: boolean | null;
  noBall?: boolean | null;
  wicket?: boolean | null;
  batterRuns?: number | null;
};

// Reviewed Groq GPT-OSS 120B output, indexed by scored outcome.
const bundled: Record<string, readonly string[]> = {
  "Dot ball": ["No run, dot ball.", "Nothing there, dot ball."],
  Single: ["A single to the total.", "One run added.", "Just a single."],
  "Two runs": [
    "Two more on the board.",
    "A couple of runs.",
    "Two added to the total.",
  ],
  "Three runs": ["Three runs added.", "Three more to the tally."],
  Four: ["Four runs on the board.", "Four added."],
  Six: ["Six added to the total.", "Six runs in one hit."],
  Wide: ["Wide, one extra.", "Extra run, wide ball."],
  Bowled: ["Clean bowled.", "Out, bowled."],
  "No-ball": [
    "No-ball, one penalty run.",
    "Penalty run for no-ball.",
    "One extra, no-ball.",
  ],
  "No-ball plus Single": ["One run, plus no-ball.", "No-ball and a single."],
  "No-ball plus Two runs": [
    "Two runs, plus no-ball.",
    "No-ball with a couple.",
  ],
  "No-ball plus Three runs": [
    "Three runs, plus no-ball.",
    "No-ball and a three.",
  ],
  "No-ball plus Four": ["Four runs, plus no-ball.", "No-ball and a four."],
  "No-ball plus Six": ["Six runs, plus no-ball.", "No-ball and a six."],
};

function outcome(b: Facts) {
  if (b.wicket) return "Bowled";
  if (b.wide) return "Wide";
  const runs = [
    "Dot ball",
    "Single",
    "Two runs",
    "Three runs",
    "Four",
    "",
    "Six",
  ][b.batterRuns ?? -1];
  if (!b.noBall) return runs;
  return b.batterRuns ? "No-ball plus " + runs : "No-ball";
}

function validCall(fact: string, line: string) {
  // Limit generated wording to a single outcome with neutral framing.
  const normalized = line.toLowerCase().replace(/[.!]$/, "");
  const parts = normalized.split(fact.toLowerCase());
  return (
    parts.length === 2 &&
    /^(?:(?:and |there it is, |what a delivery, )?(?:that's |it's |there's |here's |the umpire calls |the call is )?(?:a |an )?)$/.test(
      parts[0],
    ) &&
    /^(?: here| there| on this delivery| for the batting side| for the team| on the board| from this delivery| this time)?$/.test(
      parts[1],
    ) &&
    /^[a-z ,.!'-]{3,64}$/i.test(line)
  );
}
type Writer = (fact: string) => Promise<string>;
export function groqWriter(key: string): Writer {
  return async (fact) => {
    const response = await requestMatchText({
      method: "POST",
      signal: AbortSignal.timeout(6000),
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
              "Write one brief cricket radio call. Keep the supplied outcome verbatim, once. Frame it only with neutral words such as 'And', 'there it is,', 'that’s', 'a', 'here', 'this time' or 'on this delivery'. Use straight ASCII punctuation. No names, numbers, shot details, other events or explanation. Return only the call.",
          },
          { role: "user", content: fact },
        ],
      }),
    });
    if (!response.ok) throw Error("Commentary unavailable");
    const choice = (await response.json()).choices?.[0];
    if (choice?.finish_reason !== "stop") throw Error("Incomplete call");
    return choice.message.content.trim();
  };
}

// Only the outcome phrase is reusable. Score, chase and extras stay local.
export class Calls {
  private phrases = new Map<string, string>();
  private busy = false;
  private nextAt = 0;
  private attempts = 0;
  constructor(private write?: Writer) {}
  enable(key: string) {
    this.write = groqWriter(key);
  }
  async learn(ball: Facts) {
    const fact = outcome(ball);
    if (
      !this.write ||
      coolingDown() ||
      !fact ||
      fact.startsWith("No-ball plus ") ||
      this.busy ||
      this.phrases.has(fact) ||
      Date.now() < this.nextAt ||
      this.attempts >= 30
    )
      return;
    this.busy = true;
    try {
      for (let i = 0; i < 2 && this.attempts < 30; i++) {
        if (coolingDown()) return;
        this.attempts++;
        try {
          const line = await this.write(fact);
          if (validCall(fact, line)) {
            this.phrases.set(fact, line);
            return;
          }
        } catch {
          /* The score feed always has a local call. */
        }
        if (i === 0) await new Promise((resolve) => setTimeout(resolve, 7000));
      }
    } finally {
      this.busy = false;
      this.nextAt = Date.now() + 7000;
    }
  }
  describe(b: Facts) {
    const fact = outcome(b);
    const phrase = this.phrases.get(fact);
    const options = this.write && bundled[fact];
    if (options && !phrase)
      return {
        source: "ai-bundle" as const,
        text: options[(b.seq ?? 0) % options.length],
      };
    return {
      source: phrase ? ("ai-cache" as const) : ("automatic" as const),
      text: phrase ?? fact,
    };
  }
}
export const calls = new Calls();
