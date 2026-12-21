import { describe, expect, it, vi } from "vitest";

import { firstUsable } from "../src/lib/first-usable.js";

const never = () => new Promise<string>(() => undefined);
const empty = () => Promise.resolve(undefined);
const fails = () => Promise.reject(new Error("no"));

describe("firstUsable", () => {
  it("runs one attempt when the first is usable", async () => {
    const second = vi.fn(never);
    await expect(
      firstUsable([() => Promise.resolve("a"), second], 1_000),
    ).resolves.toBe("a");
    expect(second).not.toHaveBeenCalled();
  });

  it("moves on at once after an empty or failed attempt", async () => {
    await expect(
      firstUsable([empty, fails, () => Promise.resolve("c")], 60_000),
    ).resolves.toBe("c");
  });

  it("resolves undefined when nothing is usable", async () => {
    await expect(firstUsable([empty, fails], 60_000)).resolves.toBeUndefined();
    await expect(firstUsable([], 60_000)).resolves.toBeUndefined();
  });

  it("waits for a running attempt after the last one comes back empty", async () => {
    vi.useFakeTimers();
    try {
      const pending = firstUsable(
        [
          () => new Promise<string>((done) => setTimeout(done, 500, "slow")),
          empty,
        ],
        100,
      );
      await vi.advanceTimersByTimeAsync(500);
      await expect(pending).resolves.toBe("slow");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not start an extra attempt when a replaced one fails late", async () => {
    vi.useFakeTimers();
    try {
      const third = vi.fn(never);
      void firstUsable(
        [
          () =>
            new Promise<string>((_done, fail) =>
              setTimeout(fail, 150, new Error("late")),
            ),
          never,
          third,
        ],
        100,
      );
      await vi.advanceTimersByTimeAsync(199);
      expect(third).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(third).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
