// Commentary and Q&A share a model quota. Moderation uses another model.
let resumeAt = 0;
export function coolingDown() {
  return Date.now() < resumeAt;
}
export async function requestMatchText(init: RequestInit) {
  if (coolingDown()) throw Error("Model cooling down");
  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    init,
  );
  if (response.status === 429) {
    const retry = response.headers.get("retry-after");
    const seconds = Number(retry);
    const until =
      seconds > 0 ? Date.now() + seconds * 1000 : Date.parse(retry ?? "");
    resumeAt = Math.max(
      resumeAt,
      until > Date.now() ? until : Date.now() + 60000,
    );
  }
  return response;
}
