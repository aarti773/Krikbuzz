import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
const url = (import.meta.env.VITE_API_URL ?? "") + "/api/alerts";
const storage = "krikbuzz.alerts.until";

export function Alerts({ token }: { token: string }) {
  const [key, setKey] = useState("");
  const [until, setUntil] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const supported =
    import.meta.env.PROD &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  useEffect(() => {
    if (!supported) return;
    const controller = new AbortController();
    fetch(url, {
      headers: { Authorization: "Bearer " + token },
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) return;
        const data = await r.json();
        if (data.publicKey) setKey(data.publicKey);
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub && !controller.signal.aborted)
          setUntil(Number(localStorage.getItem(storage)) || 0);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [token, supported]);
  useEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(
      () => setUntil(0),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);
  async function toggle() {
    setBusy(true);
    setNote("");
    try {
      const headers = {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      };
      if (!until && (await Notification.requestPermission()) !== "granted") {
        setNote(
          "Allow notifications in your browser settings to receive alerts.",
        );
        return;
      }
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(reject, 8000)),
      ]);
      if (until) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe();
          await fetch(url, {
            method: "DELETE",
            headers,
            body: JSON.stringify({ endpoint: sub.endpoint }),
            signal: AbortSignal.timeout(8000),
          }).catch(() => {});
        }
        setUntil(0);
        localStorage.removeItem(storage);
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      const r = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(sub),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw Error();
      const expires = Date.parse((await r.json()).expires);
      setUntil(expires);
      localStorage.setItem(storage, String(expires));
    } catch {
      setNote(
        "Could not update alerts. Check your connection and browser settings.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!supported)
    return (
      <p className="mt-3 text-xs">
        Wicket alerts require a supported browser on the installed or hosted
        app.
      </p>
    );
  if (!key && !until) return null;
  return (
    <div className="mt-4 text-sm">
      <button
        className="flex items-center gap-2 font-semibold text-[var(--ink-accent)]"
        disabled={busy}
        onClick={toggle}
      >
        <Bell size={16} />
        {until ? "Turn off wicket alerts" : "Wicket alerts for 30 minutes"}
      </button>
      <p role="status" className="mt-1 text-xs text-stone-600">
        {note ||
          (until
            ? "On until " +
              new Date(until).toLocaleTimeString() +
              ", even after sign-out."
            : "Get a notification when a wicket falls, even with the tab closed.")}
      </p>
    </div>
  );
}
