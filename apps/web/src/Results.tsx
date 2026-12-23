import { useEffect, useState } from "react";
import type { Session } from "@krikbuzz/shared";
import type { Board } from "./feed";

type PickResult = {
  innings: number;
  over: number;
  bucket: string;
  status: "pending" | "scored" | "void";
  actualRuns: number | null;
  points: number | null;
};
type Row = {
  userId: string;
  name: string;
  rank: number;
  points: number;
  correct: number;
  played: number;
};

export function Results({
  api,
  session,
  board,
  saved,
  connected,
}: {
  api: string;
  session?: Session;
  board: Board;
  saved: number;
  connected: boolean;
}) {
  const [mine, setMine] = useState(false);
  const [results, setResults] = useState<{
    rows: Row[];
    picks: PickResult[];
  }>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const { cycle, innings } = board;
  const last = board.recent[0];
  // The final ball and results commit together. Replay can cross several overs.
  const closed = board.recent.find(
    (b) => b.overComplete || b.inningsComplete,
  )?.seq;
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(7000),
    ]);
    async function get(path: string, token?: string) {
      const response = await fetch(api + "/api/matches/demo/" + path, {
        signal,
        headers: token ? { Authorization: "Bearer " + token } : {},
      });
      if (!response.ok)
        throw Error(
          response.status === 401
            ? "Sign in again to see your picks."
            : "Results unavailable.",
        );
      const data = await response.json();
      if (data.cycle !== cycle) throw Error("Match changed.");
      return data;
    }
    Promise.all([
      get("leaderboard"),
      session ? get("predictions", session.token) : { predictions: [] },
    ])
      .then(([ranking, history]) => {
        if (controller.signal.aborted) return;
        setResults({ rows: ranking.leaderboard, picks: history.predictions });
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(
            e.message === "Sign in again to see your picks."
              ? e.message
              : "Results unavailable.",
          );
      });
    return () => controller.abort();
  }, [api, session, cycle, innings, closed, saved, connected, retry]);
  const own = results?.rows.find((row) => row.userId === session?.user.id);
  return (
    <section className="panel standings" aria-label="Prediction results">
      <div className="flex gap-4 border-b border-stone-200">
        <button
          className="switch"
          aria-pressed={!mine}
          onClick={() => setMine(false)}
        >
          Leaderboard
        </button>
        <button
          className="switch"
          aria-pressed={mine}
          onClick={() => setMine(true)}
        >
          My Predictions
        </button>
      </div>
      <p className="py-3 text-xs text-stone-600" role="status">
        {!connected
          ? "Last known results"
          : own
            ? "Your rank #" + own.rank + " · " + own.points + " points"
            : "Match " + cycle + " · Both innings"}
      </p>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="underline" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : !results ? (
        <p>Loading results…</p>
      ) : mine ? (
        !session ? (
          <a className="underline" href="#account">
            Sign in to view predictions
          </a>
        ) : !results.picks.length ? (
          <p>No predictions this match.</p>
        ) : (
          <div className="results-list" tabIndex={0} aria-label="Your picks">
            {results.picks.map((p) => (
              <div key={p.innings + "-" + p.over} className="result-row">
                <div>
                  <b>Over {p.over}</b> · Innings {p.innings}
                  <small>
                    Pick {p.bucket}
                    {p.status === "scored"
                      ? " · Actual " + p.actualRuns + " runs"
                      : ""}
                  </small>
                </div>
                <strong>
                  {p.status === "void"
                    ? "Void"
                    : p.status === "scored"
                      ? "+" + p.points + " pts"
                      : p.innings === innings && p.over === last?.over
                        ? "In play"
                        : "Pending"}
                </strong>
              </div>
            ))}
          </div>
        )
      ) : !results.rows.length ? (
        <p>Rankings appear after the first predicted over finishes.</p>
      ) : (
        <div className="results-list" tabIndex={0} aria-label="Rankings">
          {results.rows.map((row) => (
            <div className="result-row" key={row.userId}>
              <b>#{row.rank}</b>
              <div className="flex-1 break-all">
                {row.name}
                {row.userId === session?.user.id ? " (you)" : ""}
                <small>
                  {row.correct} exact of {row.played}
                </small>
              </div>
              <strong>{row.points} pts</strong>
            </div>
          ))}
        </div>
      )}
      <details className="mt-4 text-xs text-stone-600">
        <summary className="cursor-pointer">How scoring works</summary>
        <p className="mt-2 leading-5">
          Exact range +10, adjacent +3, otherwise 0. Extras count. An incomplete
          final over scores on runs made. Unstarted overs are void. Rankings
          reset each match.
        </p>
      </details>
    </section>
  );
}
