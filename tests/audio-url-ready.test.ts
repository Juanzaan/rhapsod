import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { waitUntilServed } from "../src/media/youtube/audio-url-ready.js";

const URL_UNDER_TEST = "https://media.example/audio";
const answering = (status: () => number) =>
  vi.fn(() =>
    Promise.resolve(new Response(null, { status: status() })),
  ) as unknown as typeof fetch;

describe("waitUntilServed", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("returns as soon as the URL stops answering 403", async () => {
    const servedAt = Date.now() + 2_000;
    const fetchImpl = answering(() => (Date.now() < servedAt ? 403 : 206));
    const pending = waitUntilServed(URL_UNDER_TEST, Date.now() + 5_000, {
      fetchImpl,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toBe(2_000);
    // Once at the start, then only near the moment it can succeed.
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("gives up shortly after the announced time", async () => {
    const pending = waitUntilServed(URL_UNDER_TEST, Date.now() + 1_000, {
      fetchImpl: answering(() => 403),
    });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pending).toBe(2_000);
  });

  it("does not wait on a failure that is not a 403", async () => {
    const fetchImpl = (() =>
      Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(
      await waitUntilServed(URL_UNDER_TEST, Date.now() + 5_000, { fetchImpl }),
    ).toBe(0);
  });

  it("stops when the track is skipped", async () => {
    const abort = new AbortController();
    const fetchImpl = answering(() => 403);
    const pending = waitUntilServed(URL_UNDER_TEST, Date.now() + 60_000, {
      fetchImpl,
      signal: abort.signal,
    });
    await vi.advanceTimersByTimeAsync(300);
    abort.abort();
    await pending;
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
