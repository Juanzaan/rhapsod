import { describe, expect, it, vi } from "vitest";

import { SongPreloader } from "../src/application/song-preloader.js";
import { noopLogger } from "../src/observability/logger.js";

function make(options: {
  idle?: boolean;
  fails?: boolean;
  unsaved?: boolean;
  used?: number;
}) {
  const stored = new Set<string>();
  const save = vi.fn((track: { source: string }) => {
    if (options.unsaved === true) return Promise.resolve(false);
    stored.add(track.source);
    return Promise.resolve(true);
  });
  const getAudioUrlFromUrl = vi.fn(() =>
    options.fails === true
      ? Promise.reject(new Error("no"))
      : Promise.resolve("https://media.example/audio"),
  );
  let now = 0;
  const preloader = new SongPreloader({
    cache: {
      has: (source) => stored.has(source),
      save,
      usedBytes: options.used ?? 0,
    },
    isIdle: () => options.idle ?? true,
    library: {
      mostPlayed: () =>
        ["a", "b", "c", "d", "e"].map((source) => ({
          firstHeardAt: 0,
          lastHeardAt: 0,
          plays: 1,
          source,
          title: source,
        })),
    },
    logger: noopLogger,
    maxBytes: 100,
    now: () => now,
    resolver: {
      getAudioUrlFromUrl,
      getTrackFromUrl: () =>
        Promise.resolve({ durationSeconds: 200, title: "Song" }),
    },
  });
  return {
    advance: (ms: number) => (now += ms),
    getAudioUrlFromUrl,
    preloader,
    save,
  };
}

describe("SongPreloader", () => {
  it("stores one song per tick, most played first", async () => {
    const { preloader, save } = make({});
    await preloader.tick();
    await preloader.tick();
    expect(save.mock.calls.map(([track]) => track.source)).toEqual(["a", "b"]);
  });

  it("stays out of the way while music plays or half the space is used", async () => {
    for (const options of [{ idle: false }, { used: 50 }]) {
      const { getAudioUrlFromUrl, preloader } = make(options);
      await preloader.tick();
      expect(getAudioUrlFromUrl).not.toHaveBeenCalled();
    }
  });

  it.each([{ fails: true }, { unsaved: true }])(
    "backs off for hours after repeated failures: %o",
    async (options) => {
      const { advance, getAudioUrlFromUrl, preloader } = make(options);
      for (let i = 0; i < 5; i++) await preloader.tick();
      expect(getAudioUrlFromUrl).toHaveBeenCalledTimes(3);
      advance(6 * 60 * 60_000);
      await preloader.tick();
      expect(getAudioUrlFromUrl).toHaveBeenCalledTimes(4);
    },
  );
});
