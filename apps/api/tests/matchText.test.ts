import { test, vi, expect } from "vitest";
import { groqAnswers, respond } from "../src/ask";
import { groqWriter } from "../src/commentary";
test("both features respect the shared model retry interval", async () => {
  vi.useFakeTimers();
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { "Retry-After": "864" } }),
    )
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ finish_reason: "stop", message: { content: "Four" } }],
      }),
    );
  vi.stubGlobal("fetch", request);
  try {
    const reply = await respond(["Score"], groqAnswers("mock"));
    expect(reply.source).toBe("scorecard");
    await vi.advanceTimersByTimeAsync(863000);
    await expect(groqWriter("mock")("Four")).rejects.toThrow("cooling down");
    expect(request).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await groqWriter("mock")("Four")).toBe("Four");
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
