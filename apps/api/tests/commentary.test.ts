import { afterEach, expect, test, vi } from "vitest";
import { Calls, groqWriter } from "../src/commentary";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
test("local calls cover all outcomes including extras and wickets", () => {
  const calls = new Calls();
  const labels = [0, 1, 2, 3, 4, 6].map(
    (batterRuns) => calls.describe({ batterRuns }).text,
  );
  expect(labels).toEqual([
    "Dot ball",
    "Single",
    "Two runs",
    "Three runs",
    "Four",
    "Six",
  ]);
  expect(calls.describe({ wide: true }).text).toBe("Wide");
  expect(calls.describe({ noBall: true, batterRuns: 4 }).text).toBe("No-ball");
  expect(calls.describe({ wicket: true }).text).toBe("Bowled");
});
test("only one generation runs, and only matching events reuse the result", async () => {
  const write = vi.fn(async () => "That's a four!");
  const calls = new Calls(write);
  const ball = { batterRuns: 4 };
  const job = calls.learn(ball);
  expect(calls.describe(ball).source).toBe("automatic");
  await calls.learn(ball);
  await job;
  expect(calls.describe(ball)).toEqual({
    source: "ai-cache",
    text: "That's a four!",
  });
  expect(calls.describe({ batterRuns: 6 }).source).toBe("automatic");
  expect(write).toHaveBeenCalledTimes(1);
});
test("a failed request and invented retry leave the local call intact", async () => {
  vi.useFakeTimers();
  const write = vi
    .fn()
    .mockRejectedValueOnce(Error())
    .mockResolvedValue("Six over cover off Sharma!");
  const calls = new Calls(write);
  const job = calls.learn({ batterRuns: 6 });
  await vi.advanceTimersByTimeAsync(8000);
  await job;
  expect(write).toHaveBeenCalledTimes(2);
  expect(calls.describe({ batterRuns: 6 }).source).toBe("automatic");
});
test("the provider receives only the outcome and incomplete calls are rejected", async () => {
  const request = vi.fn(async () =>
    Response.json({ choices: [{ finish_reason: "length" }] }),
  );
  vi.stubGlobal("fetch", request);
  await expect(groqWriter("mock")("Wide")).rejects.toThrow("Incomplete");
  expect(JSON.parse(request.mock.calls[0][1].body).messages[1].content).toBe(
    "Wide",
  );
});
