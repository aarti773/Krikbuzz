import { coolingDown, requestMatchText } from "./matchText.js";
type Facts = {
  seq?: number;
  wide?: boolean | null;
  noBall?: boolean | null;
  wicket?: boolean | null;
  batterRuns?: number | null;
};

// Pre-generated calls use only the scored outcome, including bat runs on a no-ball.
const prepared: Record<string, readonly string[]> = {
  "Dot ball": [
    "Dot ball. The score holds.",
    "No run this time.",
    "Nothing added off that delivery.",
  ],
  Single: [
    "One run off the bat.",
    "A single keeps the score moving.",
    "One more for the batting side.",
  ],
  "Two runs": [
    "Two more on the board.",
    "A pair of runs off the bat.",
    "Two runs from that delivery.",
  ],
  "Three runs": [
    "Three off the bat.",
    "Three more for the batting side.",
    "That adds three to the total.",
  ],
  Four: [
    "Four off the bat!",
    "A boundary for four.",
    "Four more on the board.",
  ],
  Six: [
    "Six off the bat!",
    "Over the rope for six.",
    "Six more for the batting side.",
  ],
  Bowled: [
    "Bowled! A wicket falls.",
    "Through to the stumps. Bowled!",
    "The bowler strikes. Bowled!",
  ],
  Wide: [
    "Wide. One extra.",
    "A wide adds one to the total.",
    "Wide called. The ball won't count.",
  ],
  "No-ball": ["No-ball. One extra.", "Just the penalty off that no-ball."],
  "No-ball plus Single": [
    "No-ball and a single off the bat.",
    "Two in all, including the no-ball.",
  ],
  "No-ball plus Two runs": [
    "No-ball and two off the bat.",
    "Three in all, including the no-ball.",
  ],
  "No-ball plus Three runs": [
    "No-ball and three off the bat.",
    "Four in all, including the no-ball.",
  ],
  "No-ball plus Four": [
    "No-ball and four off the bat!",
    "Five in all, including the no-ball.",
  ],
  "No-ball plus Six": [
    "No-ball and six off the bat!",
    "Seven in all, including the no-ball.",
  ],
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
    const options = this.write && prepared[fact];
    if (options && !phrase)
      return {
        source: "prepared" as const,
        text: options[(b.seq ?? 0) % options.length],
      };
    return {
      source: phrase ? ("ai-cache" as const) : ("automatic" as const),
      text: phrase ?? fact,
    };
  }
}
export const calls = new Calls();
