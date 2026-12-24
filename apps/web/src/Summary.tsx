import { useEffect, useState } from "react";
import { teams } from "@krikbuzz/shared";
type Recap = { source: "scorecard" | "ai-selected"; highlights: string[] };
export function Summary({
  cycle,
  innings,
}: {
  cycle: number;
  innings: number;
}) {
  const [data, setData] = useState<Recap>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function load(recheck: boolean) {
      try {
        const response = await fetch(
          (import.meta.env.VITE_API_URL ?? "") +
            "/api/matches/demo/summary/" +
            cycle +
            "/" +
            innings,
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const reply: Recap = await response.json();
        if (controller.signal.aborted) return;
        setData(reply);
        if (recheck && reply.source === "scorecard")
          timer = window.setTimeout(() => void load(false), 8000);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load(true);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [cycle, innings]);
  if (!data)
    return (
      <p className="pt-4 text-sm">
        {failed ? "Innings recap unavailable." : "Loading innings recap..."}
      </p>
    );
  return (
    <section className="my-5 border-l-2 border-[var(--accent)] pl-4">
      <h3 className="font-semibold">{teams[innings - 1]} innings</h3>
      <p className="mb-2 text-xs text-stone-600">
        Match {cycle} /{" "}
        {data.source === "ai-selected"
          ? "AI-selected highlights"
          : "Scorecard highlights"}
      </p>
      <ul aria-label="Innings highlights" className="space-y-1 text-sm">
        {data.highlights.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
