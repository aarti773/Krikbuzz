import { Alerts } from "./Alerts";
import { restoreScore, saveScore } from "./offline";
import { createRoot } from "react-dom/client";
import { Chat, useChat } from "./Chat";
import { Results } from "./Results";
import { Scoreboard } from "./Scoreboard";
import { subscribe, type Board } from "./feed";
import { Eye, EyeOff, Moon, Sun } from "lucide-react";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { ArrowRight, RefreshCw, UserRound } from "lucide-react";
import type { Session } from "@krikbuzz/shared";
import "./style.css";
const api = import.meta.env.VITE_API_URL ?? "";
function ThemeToggle() {
  const root = document.documentElement;
  const [dark, setDark] = useState(root.dataset.theme === "dark");
  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button
      className="theme-toggle"
      aria-label={label}
      title={label}
      onClick={() => {
        const theme = dark ? "light" : "dark";
        root.dataset.theme = theme;
        setDark(!dark);
        try {
          localStorage.setItem("krikbuzz.theme", theme);
        } catch {
          // Keep the selected theme for this page session.
        }
      }}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}

function MatchAdmin({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function simulate() {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(api + "/api/matches/demo/simulate", {
        method: "POST",
        headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw Error();
      const { nextAt } = await response.json();
      setStatus(
        "Request accepted. Next scheduled delivery at " +
          new Date(nextAt).toLocaleTimeString() +
          ".",
      );
    } catch {
      setStatus(
        "Could not run the simulator. Check your connection and admin session.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="my-4 border-y border-stone-400 py-4">
      <h3 className="font-semibold">Match simulation</h3>
      <p className="text-sm">
        The match runs automatically. This action advances play only when a
        delivery is due.
      </p>
      <button
        className="my-2 rounded-md border px-4 py-2 font-semibold"
        disabled={busy}
        onClick={simulate}
      >
        {busy ? "Checking…" : "Run due delivery"}
      </button>
      <div role="status" className="text-sm">
        {status}
      </div>
    </section>
  );
}

function DeleteAccount({ session }: { session: Session }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirmation = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  async function remove() {
    if (busy || !form.current || !confirmation.current?.open) return;
    const password = new FormData(form.current).get("password");
    confirmation.current.close();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(api + "/api/auth/me", {
        method: "DELETE",
        headers: {
          Authorization: "Bearer " + session.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ password }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 204) {
        try {
          localStorage.removeItem("krikbuzz.alerts.until");
        } catch {
          /* Storage may be disabled. */
        }
        location.reload();
        return;
      }
      setError(
        response.status === 403
          ? "Incorrect password."
          : response.status === 401
            ? "Sign in again to delete your account."
            : response.status === 429
              ? "Too many attempts. Wait one minute."
              : "Could not delete your account. Please try again.",
      );
    } catch {
      setError(
        "Deletion could not be confirmed. Refresh and check your account.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-5 border-t border-stone-400 pt-4">
      {!open ? (
        <button
          className="min-h-11 font-semibold text-[var(--ink-accent)] underline"
          onClick={() => setOpen(true)}
        >
          Delete my account
        </button>
      ) : (
        <form
          ref={form}
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) confirmation.current?.showModal();
          }}
        >
          <h3 className="font-semibold">Delete my account</h3>
          <p className="break-words text-sm">
            Enter your password to review the deletion of {session.user.email}.
          </p>
          <label>
            Current password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              minLength={8}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? "Deleting…" : "Review deletion"}
          </button>
          <button
            type="button"
            className="min-h-11 underline"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setError("");
            }}
          >
            Cancel
          </button>
        </form>
      )}
      <dialog
        ref={confirmation}
        aria-labelledby="delete-title"
        aria-describedby="delete-details"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 text-inherit shadow-xl backdrop:bg-black/55"
      >
        <h2 id="delete-title" className="font-serif text-2xl font-bold">
          Delete account?
        </h2>
        <div id="delete-details" className="mt-3 text-sm leading-relaxed">
          <p className="break-words font-semibold">{session.user.email}</p>
          <p className="mt-2">
            Your messages, predictions, rankings and wicket alerts will be
            permanently deleted. You’ll be signed out on every device.
          </p>
          <p className="mt-2 font-semibold text-[var(--ink-accent)]">
            This action cannot be undone.
          </p>
        </div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-[var(--line)] font-semibold"
            onClick={() => confirmation.current?.close()}
          >
            Keep account
          </button>
          <button
            type="button"
            className="min-h-11 rounded-lg bg-[var(--accent)] font-semibold text-white"
            onClick={remove}
          >
            Delete account
          </button>
        </div>
      </dialog>
    </div>
  );
}

function Account({
  session,
  setSession,
}: {
  session?: Session;
  setSession: (s?: Session) => void;
}) {
  const [visible, setVisible] = useState(false);
  const [join, setJoin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setVisible(false);
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        api + "/api/auth/" + (join ? "signup" : "login"),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(fields),
          signal: AbortSignal.timeout(12000),
        },
      );
      const result = await response.json();
      if (!response.ok) setError(result.error || "Please try again.");
      else setSession(result);
    } catch {
      setError("Unable to reach Krikbuzz. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel account p-5">
      <div className="tag">
        <UserRound size={16} />{" "}
        {session?.user.role === "admin" ? "Admin account" : "Fan account"}
      </div>
      {session ? (
        <>
          <h2 className="break-all">Welcome, {session.user.name}</h2>
          <p role="status">Signed in for this page session.</p>
          <Alerts token={session.token} />
          {session.user.role === "admin" && (
            <MatchAdmin token={session.token} />
          )}
          <button
            className="primary"
            onClick={() => {
              setJoin(false);
              setSession(undefined);
            }}
          >
            Sign out
          </button>
          <DeleteAccount session={session} />
        </>
      ) : (
        <>
          <h2>{join ? "Create account" : "Sign in"}</h2>
          <form onSubmit={submit}>
            {join && (
              <label>
                Display name
                <input
                  name="name"
                  autoComplete="nickname"
                  required
                  maxLength={60}
                />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </label>
            <label htmlFor="password">Password</label>
            <div className="relative">
              <input
                id="password"
                className="pr-12!"
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={join ? "new-password" : "current-password"}
                required
                minLength={8}
                maxLength={72}
              />
              <button
                type="button"
                className="absolute inset-y-0 right-0 grid w-12 place-items-center text-slate-600"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            {join && <small>Use 8 or more characters, up to 72 bytes.</small>}
            {error && (
              <p role="alert" className="text-red-700 mt-3">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy ? "Please wait…" : join ? "Create account" : "Sign in"}{" "}
              <ArrowRight size={18} />
            </button>
          </form>
          <div className="text-center mt-5 text-sm">
            {join ? "Already registered?" : "New to Krikbuzz?"}{" "}
            <button
              disabled={busy}
              className="underline font-bold"
              onClick={() => {
                setJoin(!join);
                setVisible(false);
                setError("");
              }}
            >
              {join ? "Sign in" : "Create account"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
function PredictionBox({
  board,
  session,
  connected,
  onSaved,
}: {
  onSaved: () => void;
  board: Board;
  session?: Session;
  connected: boolean;
}) {
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const last = board.recent[0];
  const over = (last?.over ?? 0) + 1;
  const { cycle, innings } = board;
  const [loading, setLoading] = useState(!!session);
  useEffect(() => {
    if (!session) return;
    let active = true;
    fetch(api + "/api/matches/demo/predictions", {
      headers: { Authorization: "Bearer " + session.token },
      signal: AbortSignal.timeout(5000),
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const { predictions } = await r.json();
        const saved = predictions.find(
          (p: { cycle: number; innings: number; over: number }) =>
            p.cycle === cycle && p.innings === innings && p.over === over,
        );
        if (active && saved) setPick(saved.bucket);
      })
      .catch(() => {
        if (active) setMessage("Could not check saved picks.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, cycle, innings, over]);
  async function choose(bucket: string) {
    if (!session || busy || pick) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(api + "/api/matches/demo/predictions", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          cycle: board.cycle,
          innings: board.innings,
          over,
          bucket,
        }),
        signal: AbortSignal.timeout(6000),
      });
      if (response.ok) {
        setPick(bucket);
        onSaved();
      } else
        setMessage(
          response.status === 401
            ? "Sign in again to predict."
            : (await response.json()).error,
        );
    } catch {
      setMessage("Unable to confirm your pick. Please retry.");
    } finally {
      setBusy(false);
    }
  }
  if (last?.inningsComplete || over > 20)
    return (
      <section className="panel picks">
        Predictions closed for this innings.
      </section>
    );
  return (
    <section className="panel picks">
      <div className="tag">Predict over {over}</div>
      <h2>How many runs?</h2>
      <p role="status">
        {message ||
          (pick
            ? "Prediction saved · " + pick + " runs"
            : !connected
              ? "Waiting for connection"
              : busy
                ? "Saving…"
                : "Locks on the first ball of over " + over + ".")}
      </p>
      {session ? (
        <div className="options">
          {["0-5", "6-10", "11+"].map((b) => (
            <button
              key={b}
              disabled={loading || !connected || busy || !!pick}
              aria-pressed={pick === b}
              onClick={() => choose(b)}
            >
              {b}
            </button>
          ))}
        </div>
      ) : (
        <a href="#account">Sign in to predict →</a>
      )}
    </section>
  );
}
const pages = [
  ["live", "Ball by ball"],
  ["scorecard", "Scorecard"],
  ["predictions", "Predictions"],
  ["leaderboard", "Leaderboard"],
  ["chat", "Fan chat"],
  ["ask", "Ask the Match"],
] as const;
function currentPage() {
  const id = location.hash.slice(1);
  return id === "account" || pages.some(([slug]) => slug === id) ? id : "live";
}
function App() {
  const [page, setPage] = useState(currentPage);
  const title = pages.find(([slug]) => slug === page)?.[1] ?? "Fan account";
  useEffect(() => {
    function navigate() {
      setPage(currentPage());
      window.scrollTo(0, 0);
    }
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, []);
  useEffect(() => {
    document.title = title + " | Krikbuzz";
  }, [title]);
  const [saved, refresh] = useState(0);
  const [session, setSession] = useState<Session>();
  const [state, set] = useState("Connecting");
  const [snapshot, update] = useState(restoreScore);
  const board = snapshot?.board;
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    window.addEventListener("offline", sync);
    window.addEventListener("online", sync);
    return () => {
      window.removeEventListener("offline", sync);
      window.removeEventListener("online", sync);
    };
  }, []);
  const seq = board?.lastSeq ?? 0;
  const [retry, setRetry] = useState(0);
  const chat = useChat(api, state === "Connected");
  useEffect(() => {
    if (offline) {
      set("Offline");
      return;
    }
    set("Connecting");
    return subscribe(
      api,
      set,
      (value) => update(saveScore(value)),
      chat.receive,
    );
  }, [retry, chat.receive, offline]);
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between py-3">
          <a className="wordmark" href="#live">
            krikbuzz
          </a>
          <a
            aria-label="Fan account"
            aria-current={page === "account" ? "page" : undefined}
            className="account-link ml-auto mr-3 sm:mr-5 text-sm"
            href="#account"
          >
            <UserRound size={17} />
            <span className="truncate max-w-32">
              {session?.user.name ?? "Sign in"}
            </span>
          </a>
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <span
              className={
                "size-2 rounded-full " +
                (state === "Connected" ? "bg-stone-200" : "bg-amber-300")
              }
            />
            <div>
              <span role="status">{state}</span>
              {seq > 0 && (
                <small className="block text-right text-slate-300">
                  Delivery {seq}
                </small>
              )}
            </div>
            {state === "Reconnecting" && (
              <button
                aria-label="Retry connection"
                onClick={() => {
                  set("Connecting");
                  setRetry(retry + 1);
                }}
              >
                <RefreshCw size={17} />
              </button>
            )}
          </div>
          <ThemeToggle />
        </div>
      </header>
      <nav aria-label="Match centre" className="match-nav">
        <div className="wrap">
          {pages.map(([slug, label]) => (
            <a
              key={slug}
              href={"#" + slug}
              aria-current={page === slug ? "page" : undefined}
            >
              {label}
            </a>
          ))}
        </div>
      </nav>
      <main className="wrap py-4 sm:py-7">
        <h1 className="sr-only">{title}</h1>
        {snapshot && state !== "Connected" && (
          <p className="panel mb-3 px-4 py-3 text-sm" role="status">
            <strong>
              {offline ? "Offline" : "Reconnecting"} / Saved scorecard
            </strong>
            {" - Last updated "}
            {new Date(snapshot.savedAt).toLocaleString()}. Scores may be out of
            date.
          </p>
        )}
        <div className={"centre view-" + page}>
          {page === "account" ? (
            <Account session={session} setSession={setSession} />
          ) : board ? (
            <Scoreboard
              page={page}
              board={board}
              connected={state === "Connected"}
              session={session}
              chat={
                <Chat key={session?.user.id} chat={chat} session={session} />
              }
            />
          ) : (
            <p role="status">
              {state === "Reconnecting"
                ? "Score unavailable. Retrying…"
                : "Loading scorecard…"}
            </p>
          )}
          {board && page === "predictions" && (
            <PredictionBox
              onSaved={() => refresh((n) => n + 1)}
              board={board}
              session={session}
              connected={state === "Connected"}
              key={[
                session?.user.id,
                board.cycle,
                board.innings,
                board.recent[0]?.over,
              ].join("-")}
            />
          )}
          {board && (page === "predictions" || page === "leaderboard") && (
            <Results
              mine={page === "predictions"}
              key={board.cycle + "-" + session?.user.id}
              board={board}
              session={session}
              saved={saved}
              api={api}
              connected={state === "Connected"}
            />
          )}
        </div>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
