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
  expect(calls.describe({ noBall: true, batterRuns: 4 }).text).toBe(
    "No-ball plus Four",
  );
  expect(calls.describe({ wicket: true }).text).toBe("Bowled");
});
test("only one generation runs, and only matching events reuse the result", async () => {
  const write = vi.fn(async () => "That's a four!");
  const calls = new Calls(write);
  const ball = { batterRuns: 4 };
  const job = calls.learn(ball);
  expect(calls.describe(ball).source).toBe("ai-bundle");
  await calls.learn(ball);
  await job;
  expect(calls.describe(ball)).toEqual({
    source: "ai-cache",
    text: "That's a four!",
  });
  expect(calls.describe({ batterRuns: 6 }).source).toBe("ai-bundle");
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
  expect(calls.describe({ batterRuns: 6 }).source).toBe("ai-bundle");
});
test("all 14 outcomes have distinct, replayable calls before any model request", () => {
  const write = vi.fn(async () => "Wide");
  const calls = new Calls(write);
  const outcomes = [
    { wide: true },
    { wicket: true },
    ...[0, 1, 2, 3, 4, 6].flatMap((batterRuns) => [
      { batterRuns },
      { noBall: true, batterRuns },
    ]),
  ];
  const lines = outcomes.map((ball) => {
    const first = calls.describe({ ...ball, seq: 1 });
    expect(first.source).toBe("ai-bundle");
    expect(first.text).toMatch(/^[^\r\n]{3,64}$/);
    expect(calls.describe({ ...ball, seq: 1 })).toEqual(first);
    expect(calls.describe({ ...ball, seq: 2 }).text).not.toBe(first.text);
    return first.text;
  });
  expect(new Set(lines).size).toBe(14);
  expect(write).not.toHaveBeenCalled();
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
