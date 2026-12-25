import type { Board } from "./feed";

const key = "krikbuzz.demo.v1";
export function restoreScore() {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      value &&
      Number.isFinite(value.savedAt) &&
      Number.isSafeInteger(value.board?.lastSeq) &&
      Array.isArray(value.board.recent) &&
      Array.isArray(value.board.scorecard?.batters)
    )
      return value as { board: Board; savedAt: number };
  } catch {
    /* A blocked or corrupted cache must not prevent startup. */
  }
}
export function saveScore(board: Board) {
  const { cycle, innings, scorecard, firstInnings, lastSeq, recent } = board;
  const record = {
    board: { cycle, innings, scorecard, firstInnings, lastSeq, recent },
    savedAt: Date.now(),
  };
  try {
    localStorage.setItem(key, JSON.stringify(record));
  } catch {
    /* Persistence is optional. */
  }
  return record;
}
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker
    .register("/sw.js")
    .catch(() => console.warn("Offline access unavailable"));
}
