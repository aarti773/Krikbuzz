import { useState } from "react";
import { Voice } from "./Voice";
const api = import.meta.env.VITE_API_URL ?? "";
type Reply = {
  answer: string;
  source: string;
  cycle: number;
  innings: number;
  seq: number;
};
export function Ask({ token, active }: { token?: string; active: boolean }) {
  const [question, setQuestion] = useState("");
  const [reply, setReply] = useState<Reply>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!token)
    return (
      <p className="py-5 text-sm">
        <a className="underline" href="#account">
          Sign in to ask about the current innings.
        </a>
      </p>
    );
  async function submit(text: string) {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    setReply(undefined);
    setQuestion(text);
    try {
      const r = await fetch(api + "/api/matches/demo/ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify({ question: text.trim() }),
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) {
        setError(
          r.status === 429
            ? "Too many questions. Try again in a minute."
            : r.status === 401
              ? "Please sign in again."
              : "Scorecard unavailable. Try again.",
        );
        return;
      }
      setReply(await r.json());
    } catch {
      setError("Could not reach the match. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="pt-5 text-sm">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit(question);
        }}
      >
        <label htmlFor="match-question" className="font-semibold">
          Ask about this innings
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="match-question"
            className="min-w-0 flex-1"
            placeholder="How many sixes?"
            maxLength={180}
            value={question}
            disabled={busy}
            onChange={(e) => {
              setQuestion(e.target.value);
              setReply(undefined);
              setError("");
            }}
          />
          <button
            className="shrink-0 rounded-lg bg-[var(--accent)] px-4 font-semibold text-white"
            disabled={busy || !question.trim()}
          >
            Ask
          </button>
        </div>
        {active && !busy && (
          <Voice
            key={question}
            onText={(text) => {
              setQuestion(text);
              setReply(undefined);
              setError("Check the wording, then press Ask.");
            }}
          />
        )}
      </form>
      <div className="my-3 flex flex-wrap gap-2">
        {[
          "Current score",
          "Top scorer",
          "Run rate",
          "Runs needed",
          "Extras",
        ].map((q) => (
          <button
            key={q}
            disabled={busy}
            className="rounded-full border border-stone-300 px-3 py-2 text-xs hover:bg-stone-100"
            onClick={() => void submit(q)}
          >
            {q}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {busy
          ? "Checking the scorecard..."
          : error ||
            (reply && (
              <div className="border-l-2 border-[#81354a] pl-3 my-4">
                <p className="font-medium">{reply.answer}</p>
                <p className="text-xs text-stone-600 mt-1">
                  Match {reply.cycle} / Innings {reply.innings} / Delivery{" "}
                  {reply.seq} /{" "}
                  {reply.source === "ai-selected"
                    ? "AI-selected wording"
                    : reply.source === "scorecard"
                      ? "Scorecard"
                      : "Unavailable"}
                </p>
              </div>
            ))}
      </div>
    </section>
  );
}
