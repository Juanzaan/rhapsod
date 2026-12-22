import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SongCache,
  withSongCache,
  type SongCacheOptions,
} from "../src/application/song-cache.js";
import type { YoutubeTrackMetadata } from "../src/media/youtube/yt-dlp.js";

const link = (id: string) =>
  `https://www.youtube.com/watch?v=${id.padEnd(11, "_")}`;
const track = (id: string) => ({
  durationSeconds: 200,
  source: link(id),
  title: `Song ${id}`,
});
const STREAM = "https://media.example/audio";

let directory: string;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "rhapsod-songs-"));
});
afterEach(() => rmSync(directory, { force: true, recursive: true }));

function open(overrides: Partial<SongCacheOptions> = {}) {
  const execFile = vi.fn((_file: string, args: readonly string[]) => {
    writeFileSync(args.at(-1)!, "x".repeat(100));
    return Promise.resolve();
  });
  const cache = new SongCache({
    directory,
    execFile,
    freeBytes: () => Promise.resolve(Number.MAX_SAFE_INTEGER),
    maxBytes: 1_000,
    measureFile: () => Promise.resolve({ seconds: 200 }),
    saveDelayMs: 0,
    ...overrides,
  });
  return { cache, execFile };
}

describe("SongCache", () => {
  it("finds a stored song by any link to the same video", async () => {
    const { cache } = open();
    expect(await cache.save(track("a"), STREAM)).toBe(true);
    for (const source of [
      link("a"),
      "https://youtu.be/a__________?si=x",
      "https://music.youtube.com/watch?list=RD&v=a__________",
    ]) {
      expect(cache.find(source)?.path, source).toMatch(/\.mka$/);
    }
    expect(cache.find(link("b"))).toBeUndefined();
  });

  it("survives a restart, and clears files it does not know", async () => {
    const first = open().cache;
    await first.save(track("a"), STREAM);
    await first.flush();
    writeFileSync(join(directory, `${"0".repeat(32)}.part`), "cut");
    writeFileSync(join(directory, "notes.txt"), "mine");

    const second = open().cache;
    expect(second.has(link("a"))).toBe(true);
    expect(second.metadata(link("a"))?.title).toBe("Song a");
    expect(readdirSync(directory)).not.toContain(`${"0".repeat(32)}.part`);
    expect(readdirSync(directory)).toContain("notes.txt");
  });

  it("drops the least recently played songs over the limit", async () => {
    let now = 1;
    const { cache } = open({ maxBytes: 250, now: () => now++ });
    await cache.save(track("a"), STREAM);
    await cache.save(track("b"), STREAM);
    cache.find(link("a"));
    await cache.save(track("c"), STREAM);
    expect(["a", "b", "c"].map((id) => cache.has(link(id)))).toEqual([
      true,
      false,
      true,
    ]);
    expect(cache.usedBytes).toBe(200);
  });

  it("rejects a copy that ends early", async () => {
    const { cache } = open({
      measureFile: () => Promise.resolve({ seconds: 90 }),
    });
    expect(await cache.save(track("a"), STREAM)).toBe(false);
    expect(readdirSync(directory)).toEqual([]);
  });

  it("does not store radio, long mixes, loose files or without disk space", async () => {
    const { cache, execFile } = open({ freeBytes: () => Promise.resolve(10) });
    const live = { source: link("a"), title: "Radio" };
    expect(await cache.save(live, STREAM)).toBe(false);
    expect(
      await cache.save({ ...track("a"), durationSeconds: 7_200 }, STREAM),
    ).toBe(false);
    expect(
      await cache.save(
        { ...track("a"), source: "https://cdn.example/song.mp3" },
        STREAM,
      ),
    ).toBe(false);
    expect(await cache.save(track("a"), STREAM)).toBe(false);
    expect(execFile).not.toHaveBeenCalled();
  });

  it("downloads through the egress guard", async () => {
    const { cache, execFile } = open({
      egressProxyUrl: "http://127.0.0.1:9",
    });
    await cache.save(track("a"), STREAM);
    const args = execFile.mock.calls[0]![1];
    expect(args[args.indexOf("-http_proxy") + 1]).toBe("http://127.0.0.1:9");
  });

  it("forgets a song whose file was deleted by hand", async () => {
    const { cache } = open();
    await cache.save(track("a"), STREAM);
    rmSync(cache.find(link("a"))!.path);
    expect(cache.find(link("a"))).toBeUndefined();
    expect(cache.has(link("a"))).toBe(false);
  });
});

describe("withSongCache", () => {
  class Resolver {
    readonly #title = "Song a";
    readonly search = vi.fn<(query: string) => Promise<YoutubeTrackMetadata>>(
      () =>
        Promise.resolve({
          audioUrl: STREAM,
          id: "a__________",
          title: this.#title,
          webpageUrl: link("a"),
        }),
    );
    readonly getTrack = vi.fn<
      (resource: { id: string; type: string }) => Promise<YoutubeTrackMetadata>
    >(() => this.search(""));
    other(): string {
      return this.#title;
    }
  }

  it("answers a repeated search and link only while the song is stored", async () => {
    const { cache } = open();
    const inner = new Resolver();
    const resolver = withSongCache(inner, cache);
    await resolver.search("Song A");
    await resolver.search("song a");
    expect(inner.search).toHaveBeenCalledTimes(2);

    await cache.save(track("a"), STREAM);
    const repeated = await resolver.search("  song   A ");
    expect(repeated).toMatchObject({ id: "a__________", title: "Song a" });
    expect(repeated).not.toHaveProperty("audioUrl");
    await resolver.getTrack({ id: "a__________", type: "video" });
    expect(inner.search).toHaveBeenCalledTimes(2);
    expect(inner.getTrack).not.toHaveBeenCalled();
    expect(resolver.other()).toBe("Song a");

    cache.discard(link("a"));
    await resolver.search("song a");
    expect(inner.search).toHaveBeenCalledTimes(3);
  });
});
