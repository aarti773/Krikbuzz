import { Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  start(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type Engine = new () => Recognition;
const speech = window as Window & {
  SpeechRecognition?: Engine;
  webkitSpeechRecognition?: Engine;
};
const Engine = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;

export function Voice({ onText }: { onText: (text: string) => void }) {
  const current = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    function cancel() {
      const session = current.current;
      current.current = null;
      session?.abort();
    }
    function hide() {
      if (document.hidden) {
        cancel();
        setListening(false);
      }
    }
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      cancel();
    };
  }, []);
  if (!Engine)
    return (
      <p className="mt-2 text-xs text-stone-600">
        Voice input unavailable. Type your question instead.
      </p>
    );
  function toggle() {
    if (current.current) {
      const active = current.current;
      current.current = null;
      active.abort();
      setListening(false);
      setMessage("");
      return;
    }
    try {
      const session = new Engine!();
      current.current = session;
      session.lang = "en-IN";
      function finish(message: string) {
        if (current.current !== session) return;
        current.current = null;
        setListening(false);
        setMessage(message);
      }
      session.onresult = (event) => {
        if (current.current !== session) return;
        const text = event.results[0]?.[0]?.transcript.trim();
        if (!text || text.length > 180)
          return finish("Try a shorter question or type it instead.");
        finish("");
        onText(text);
      };
      session.onerror = (event) =>
        finish(
          event.error === "not-allowed" || event.error === "service-not-allowed"
            ? "Microphone access denied. Type your question instead."
            : "Voice input failed. Try again or type your question.",
        );
      session.onend = () =>
        finish("No speech detected. Try again or type your question.");
      setMessage("");
      setListening(true);
      session.start();
    } catch {
      current.current = null;
      setListening(false);
      setMessage("Voice input unavailable. Type your question instead.");
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 text-xs">
      <button
        type="button"
        onClick={toggle}
        className="flex min-h-10 items-center gap-2 font-semibold text-[var(--ink-accent)]"
      >
        {listening ? <Square size={14} /> : <Mic size={16} />}
        {listening ? "Cancel listening" : "Voice input"}
      </button>
      <span role="status" className="text-stone-600">
        {listening ? "Listening..." : message}
      </span>
    </div>
  );
}
