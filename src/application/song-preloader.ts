import type { MinimalLogger } from "../observability/logger.js";
import type { SongCache } from "./song-cache.js";
import type { LibraryEntry } from "./song-library.js";

// One song at a time and far apart, so the bot asks YouTube no more often
// than a listener would.
const INTERVAL_MS = 3 * 60_000;
const MAX_CANDIDATES = 200;
// Leaves room for what people ask for: preloading must not evict it.
const MAX_SHARE = 0.5;
const MAX_FAILURES_IN_A_ROW = 3;
const BACKOFF_MS = 6 * 60 * 60_000;

export interface SongPreloaderOptions {
  readonly cache: Pick<SongCache, "has" | "save" | "usedBytes">;
  readonly isIdle: () => boolean;
  readonly library: {
    mostPlayed(limit: number): readonly LibraryEntry[];
  };
  readonly logger: MinimalLogger;
  readonly maxBytes: number;
  readonly now?: () => number;
  readonly resolver: {
    getAudioUrlFromUrl(url: string): Promise<string>;
    getTrackFromUrl(
      url: string,
    ): Promise<{ readonly durationSeconds?: number; readonly title: string }>;
  };
}

/**
 * While nothing plays, stores the songs this server plays most, so they
 * start from disk even the first time after turning the cache on.
 */
export class SongPreloader {
  readonly #options: SongPreloaderOptions;
  readonly #tried = new Set<string>();
  #failures = 0;
  #pausedUntil = 0;
  #busy = false;

  constructor(options: SongPreloaderOptions) {
    this.#options = options;
  }

  start(): NodeJS.Timeout {
    return setInterval(() => void this.tick(), INTERVAL_MS).unref();
  }

  async tick(): Promise<void> {
    const { cache, isIdle, library, logger, maxBytes, resolver } =
      this.#options;
    const now = (this.#options.now ?? Date.now)();
    if (this.#busy || !isIdle() || now < this.#pausedUntil) return;
    if (cache.usedBytes >= maxBytes * MAX_SHARE) return;
    const source = library
      .mostPlayed(MAX_CANDIDATES)
      .map((entry) => entry.source)
      .find(
        (candidate): candidate is string =>
          candidate !== undefined &&
          !this.#tried.has(candidate) &&
          !cache.has(candidate),
      );
    if (source === undefined) return;
    this.#tried.add(source);
    this.#busy = true;
    try {
      const { durationSeconds, title } = await resolver.getTrackFromUrl(source);
      if (durationSeconds === undefined) return;
      const url = await resolver.getAudioUrlFromUrl(source);
      if (!(await cache.save({ durationSeconds, source, title }, url)))
        throw new Error("The song could not be stored");
      this.#failures = 0;
    } catch (error) {
      logger.debug({ err: error }, "Song preload failed");
      this.#failures++;
      if (this.#failures >= MAX_FAILURES_IN_A_ROW) {
        this.#failures = 0;
        this.#pausedUntil = now + BACKOFF_MS;
      }
    } finally {
      this.#busy = false;
    }
  }
}
