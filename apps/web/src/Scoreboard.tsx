import { Summary } from "./Summary";
import { useState } from "react";
import { Ask } from "./Ask";
import type { Session } from "@krikbuzz/shared";
import {
  teams,
  players,
  finished,
  overDisplay,
  runRate,
  type BallEvent,
  type Innings,
} from "@krikbuzz/shared";
import type { Board } from "./feed";

function contextFor(b: BallEvent) {
  const { runs, target, legalBalls } = b.scoreAfter;
  if (b.inningsComplete)
    return target !== null && runs >= target
      ? " - Target reached"
      : " - Innings over";
  if (target !== null)
    return " - " + (target - runs) + " needed off " + (120 - legalBalls);
  if (b.overComplete) return " - End of over " + b.over;
  return null;
}

function Chip({ ball: b }: { ball: BallEvent }) {
  const text = b.wicket
    ? "W"
    : b.wide
      ? "Wd"
      : b.noBall
        ? "Nb" + (b.batterRuns ? "+" + b.batterRuns : "")
        : b.totalRuns || "•";
  return (
    <span
      className={
        "chip " +
        (b.wicket
          ? "out"
          : !b.legal
            ? "extra"
            : b.totalRuns >= 4
              ? "boundary"
              : "")
      }
    >
      {text}
    </span>
  );
}
function summary(s: Innings) {
  if (s.target === null)
    return finished(s)
      ? "Innings complete · Target " + (s.totalRuns + 1)
      : "First innings";
  const need = s.target - s.totalRuns;
  if (need <= 0)
    return (
      teams[1] +
      " won by " +
      (10 - s.wickets) +
      " wicket" +
      (s.wickets === 9 ? "" : "s")
    );
  if (finished(s))
    return need === 1
      ? "Match tied"
      : teams[0] + " won by " + (need - 1) + " run" + (need === 2 ? "" : "s");
  return "Need " + need + " from " + (120 - s.legalBalls) + " balls";
}
function Figures({ s, side }: { s: Innings; side: number }) {
  return (
    <div className="figures">
      <table>
        <caption>{teams[side]} · Batting</caption>
        <thead>
          <tr>
            <th>Batter</th>
            <th>R</th>
            <th>B</th>
            <th>4s</th>
            <th>6s</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {s.batters.map((b, i) => {
            const active = !finished(s) && s.striker === i;
            if (!b.out && !b.balls && i !== s.striker && i !== s.nonStriker)
              return null;
            return (
              <tr key={i}>
                <th scope="row">
                  {players[side][i]}
                  {active ? " *" : ""}
                  {b.out && <small> bowled</small>}
                </th>
                <td>{b.runs}</td>
                <td>{b.balls}</td>
                <td>{b.fours}</td>
                <td>{b.sixes}</td>
                <td>{b.balls ? ((100 * b.runs) / b.balls).toFixed(1) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-xs py-3">
        * On strike · Extras {s.wides + s.noBalls} ({s.wides} wides, {s.noBalls}{" "}
        no-balls)
      </p>
      <table>
        <caption>{teams[1 - side]} · Bowling</caption>
        <thead>
          <tr>
            <th>Bowler</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {s.bowlers.map((b, i) =>
            b.legalBalls || b.runs || i === 0 ? (
              <tr key={i}>
                <th scope="row">{players[1 - side][6 + i]}</th>
                <td>{overDisplay(b.legalBalls)}</td>
                <td>{b.runs}</td>
                <td>{b.wickets}</td>
                <td>
                  {b.legalBalls
                    ? ((6 * b.runs) / b.legalBalls).toFixed(2)
                    : "–"}
                </td>
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Scoreboard({
  board,
  connected,
  chat,
  session,
}: {
  session?: Session;
  chat: React.ReactNode;
  board: Board;
  connected: boolean;
}) {
  const [tab, setTab] = useState(0);
  const { scorecard: s, firstInnings: first, innings, cycle, recent } = board;
  const side = innings - 1;
  const last = recent[0];
  const over = recent.filter((b) => b.over === last.over).reverse();
  return (
    <>
      <section className="pitch p-4 sm:p-6">
        <div className="tag">
          {connected ? "Live" : "Last known score"} · T20 · Simulation #{cycle}
        </div>
        <div className="flex flex-wrap justify-between items-start gap-2 mt-4">
          <div>
            <h2 className="m-0!">{teams[side]}</h2>
            <div className="flex items-baseline gap-3">
              <strong
                data-testid="score"
                className="text-4xl sm:text-5xl tracking-tighter"
              >
                {s.totalRuns}/{s.wickets}
              </strong>
              <span>{overDisplay(s.legalBalls)} ov</span>
            </div>
            <div className="mt-1 text-stone-600">
              CRR {runRate(s).toFixed(2)}
            </div>
          </div>
          <div className="text-right">
            <h2 className="m-0!">{teams[1 - side]}</h2>
            {first && (
              <b>
                {first.totalRuns}/{first.wickets} ·{" "}
                {overDisplay(first.legalBalls)} ov
              </b>
            )}
            {!first && <span className="text-stone-600">Bowling</span>}
          </div>
        </div>
        <p className="font-bold mt-2" aria-live="polite" aria-atomic="true">
          <span className="sr-only">
            {teams[side]} {s.totalRuns} for {s.wickets}.{" "}
          </span>
          {summary(s)}
          {s.freeHit && !finished(s) ? " · Free hit" : ""}
        </p>
        <div className="flex items-center flex-wrap gap-2 mt-4 border-t border-stone-200 pt-4">
          <span className="text-sm w-full sm:w-auto sm:mr-1">
            Over {last?.over ?? 1}
          </span>
          {over.map((b) => (
            <Chip key={b.seq} ball={b} />
          ))}
          {!finished(s) &&
            Array.from(
              { length: 6 - over.filter((b) => b.legal).length },
              (_, i) => <span key={"slot" + i} className="chip empty" />,
            )}
        </div>
      </section>
      <section className="panel timeline px-4 sm:px-6 pb-4">
        <div className="flex gap-4 sm:gap-6 flex-wrap border-b border-stone-200">
          {["Ball by ball", "Scorecard", "Fan chat", "Ask the Match"].map(
            (name, i) => (
              <button
                key={name}
                className="switch"
                aria-pressed={tab === i}
                onClick={() => setTab(i)}
              >
                {name}
              </button>
            ),
          )}
        </div>
        <div hidden={tab !== 2}>{chat}</div>
        <div hidden={tab !== 3}>
          <Ask key={session?.user.id} active={tab === 3} token={session?.token} />
        </div>
        {tab >= 2 ? null : tab === 1 ? (
          <>
            {finished(s) && (
              <Summary
                key={cycle + "-" + innings}
                cycle={cycle}
                innings={innings}
              />
            )}
            {innings === 2 && (
              <Summary key={cycle + "-1"} cycle={cycle} innings={1} />
            )}
            {innings === 1 && !finished(s) && cycle > 1 && (
              <Summary key={cycle - 1 + "-2"} cycle={cycle - 1} innings={2} />
            )}
            <Figures s={s} side={side} />
            {first && (
              <details className="mt-5">
                <summary className="cursor-pointer font-bold">
                  First innings · {teams[0]}
                </summary>
                <Figures s={first} side={0} />
              </details>
            )}
          </>
        ) : (
          <>
            {!last && <p className="pt-4">Waiting for the first delivery.</p>}
            <ol aria-label="Recent deliveries">
              {recent.map((b) => (
                <li
                  key={b.seq}
                  className="flex items-center gap-3 border-b last:border-none border-slate-100 py-4 text-sm"
                >
                  <span className="w-8 text-slate-500">
                    {b.over - 1}.{b.ballInOver}
                  </span>
                  <Chip ball={b} />
                  <div className="flex-1">
                    <b>
                      {b.commentary?.text ??
                        (b.wicket
                          ? "Bowled"
                          : b.wide
                            ? "Wide"
                            : b.noBall
                              ? "No-ball"
                              : b.totalRuns + " runs")}
                    </b>
                    {b.noBall && " · " + b.totalRuns + " total"}
                    {b.freeHit && " · Free hit"}
                    {contextFor(b)}
                    <span className="ml-2 text-xs text-stone-500">
                      {b.commentary?.source === "ai-cache"
                        ? "AI · cached"
                        : "Automatic"}
                    </span>
                    <div className="text-slate-600 text-xs">
                      {players[1 - side][6 + b.bowlerIndex]} to{" "}
                      {players[side][b.batterIndex]}
                    </div>
                  </div>
                  <b>
                    {b.scoreAfter.runs}/{b.scoreAfter.wickets}
                  </b>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </>
  );
}
