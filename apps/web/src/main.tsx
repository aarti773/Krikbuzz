import { createRoot } from "react-dom/client";
import { subscribe } from "./feed";
import { Eye, EyeOff } from "lucide-react";
import { useState, useEffect, type FormEvent } from "react";
import { ArrowRight, Radio, RefreshCw, UserRound, Clock3 } from "lucide-react";
import type { Session } from "@krikbuzz/shared";
import "./style.css";
const api = import.meta.env.VITE_API_URL ?? "";
function Account() {
  const [visible, setVisible] = useState(false);
  const [join, setJoin] = useState(false);
  const [session, setSession] = useState<Session>();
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
    <section className="panel p-6 sm:p-8">
      <div className="tag">
        <UserRound size={16} /> Fan account
      </div>
      {session ? (
        <>
          <h2 className="break-all">Welcome, {session.user.name}</h2>
          <p role="status">Signed in for this page session.</p>
          <button
            className="primary"
            onClick={() => {
              setJoin(false);
              setSession(undefined);
            }}
          >
            Sign out
          </button>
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
function Connection() {
  const [state, set] = useState("Connecting");
  const [seq, setSeq] = useState(0);
  const [retry, setRetry] = useState(0);
  useEffect(() => subscribe(api, set, setSeq), [retry]);
  return (
    <div className="flex items-center gap-2 text-sm">
      <span
        className={
          "size-2 rounded-full " +
          (state === "Connected" ? "bg-lime-300" : "bg-amber-300")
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
  );
}
function App() {
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between py-5">
          <strong className="italic text-3xl tracking-tighter">
            krik<span className="text-lime-300">buzz</span>
          </strong>
          <Connection />
        </div>
      </header>
      <main className="wrap py-8 sm:py-14">
        <h1 className="text-3xl font-extrabold tracking-tight mb-6 sm:text-4xl">
          Match centre
        </h1>
        <div className="grid gap-6 lg:grid-cols-[1fr_360px] items-start">
          <div className="grid gap-6">
            <section className="pitch p-6 sm:p-9">
              <div className="tag text-lime-300">
                <Clock3 size={16} /> T20 · Demo match
              </div>
              <h2 className="mt-10">Demo match</h2>
              <p>Live scorecard coming soon.</p>
            </section>
            <section className="panel p-6 sm:p-8">
              <h2 className="flex gap-3 items-center text-xl! mt-0!">
                <Radio aria-hidden />
                Ball by ball
              </h2>
              <p className="border-t border-slate-200 pt-5 text-slate-600">
                The delivery timeline is in development.
              </p>
            </section>
          </div>
          <Account />
        </div>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
