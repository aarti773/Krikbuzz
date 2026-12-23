import { useCallback, useState, useEffect, type FormEvent } from "react";
import type { Session } from "@krikbuzz/shared";
import { Send } from "lucide-react";
export type Message = {
  id: string;
  matchId: string;
  createdAt: string;
  name: string;
  text: string;
};

export function useChat(api: string, connected: boolean) {
  const url = api + "/api/matches/demo/chat";
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<
    "loading" | "offline" | "ready" | "failed"
  >("loading");
  const [retry, setRetry] = useState(0);
  const merge = useCallback((incoming: Message[]) => {
    setMessages((prev) =>
      Array.from(new Map([...prev, ...incoming].map((m) => [m.id, m])).values())
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
        )
        .slice(0, 50),
    );
  }, []);
  const receive = useCallback(
    (m: Message) => {
      if (m.matchId === "demo") merge([m]);
    },
    [merge],
  );
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    fetch(url, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        merge(data.messages);
        setStatus(data.enabled ? "ready" : "offline");
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus("failed");
      });
    return () => controller.abort();
  }, [url, connected, merge, retry]);
  return {
    messages,
    status,
    receive,
    url,
    connected,
    reload: () => setRetry((n) => n + 1),
  };
}

export function Chat({
  chat,
  session,
}: {
  chat: ReturnType<typeof useChat>;
  session?: Session;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!session || !text.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(chat.url, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(9000),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(res.status === 401 ? "Sign in again to post." : data.error);
        return;
      }
      chat.receive(data.message);
      setText("");
    } catch {
      setError("Could not confirm delivery. Check the chat before retrying.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="py-4" aria-label="Fan chat">
      {!chat.connected ? (
        <p>Reconnecting to chat…</p>
      ) : chat.status === "failed" ? (
        <button className="underline" onClick={chat.reload}>
          Reload chat
        </button>
      ) : chat.status === "loading" ? (
        <p>Loading messages…</p>
      ) : chat.status === "offline" ? (
        <p>Chat is read-only while moderation is unavailable.</p>
      ) : !session ? (
        <a href="#account" className="underline">
          Sign in to join the conversation
        </a>
      ) : (
        <form onSubmit={send}>
          <div className="flex items-end gap-2">
            <input
              className="min-w-0"
              aria-label="Chat message"
              placeholder="Share your take…"
              required
              maxLength={280}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
            />
            <button
              type="submit"
              className="rounded-md p-3 text-white bg-[var(--accent)]"
              aria-label="Send message"
              disabled={busy || !text.trim()}
            >
              <Send size={20} />
            </button>
          </div>
          <p className="text-xs text-stone-600 mt-2">
            Public chat · AI moderated · {text.length}/280
          </p>
          {error && (
            <p className="mt-2 text-red-800" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="max-h-96 overflow-y-auto mt-3"
      >
        {chat.messages.length === 0 && chat.status === "ready" && (
          <p>No messages yet.</p>
        )}
        {chat.messages.map((m) => (
          <article
            key={m.id}
            className="py-3 border-t border-stone-200 break-words"
          >
            <div className="flex justify-between gap-2">
              <strong className="break-all">{m.name}</strong>
              <time
                className="text-xs text-stone-500 shrink-0"
                dateTime={m.createdAt}
              >
                {new Date(m.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>
            <p className="mt-1 break-all">{m.text}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
