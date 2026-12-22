import type { MinimalLogger } from "../observability/logger.js";
import { parseMediaInput } from "../media/media-input.js";
import { MAX_SONG_SECONDS, type SongCache } from "./song-cache.js";
import type { LibraryEntry } from "./song-library.js";

// One song at a time and far apart, so the bot asks YouTube no more often
// than a listener would.
const INTERVAL_MS = 3 * 60_000;
const MAX_CANDIDATES = 200;
// Each mix lists what YouTube plays after one of the server's songs.
const MAX_MIX_SEEDS = 20;
const MIX_TRACKS = 25;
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
  /** Songs people saved in favorites and playlists. */
  readonly saved?: () => readonly string[];
  readonly resolver: {
    expandPlaylist(
      resource: { readonly id: string; readonly type: "playlist" },
      limit: number,
    ): Promise<{ readonly tracks: readonly { readonly webpageUrl: string }[] }>;
    getAudioUrlFromUrl(url: string): Promise<string>;
    getTrackFromUrl(
      url: string,
    ): Promise<{ readonly durationSeconds?: number; readonly title: string }>;
  };
}

/**
 * While nothing plays, stores the songs people are likely to ask for: the
 * ones this server plays most, the ones saved in favorites and playlists,
 * and then what YouTube suggests after the most played. The last group is
 * what lets a song start from disk the first time it is ever requested.
 */
export class SongPreloader {
  readonly #options: SongPreloaderOptions;
  readonly #tried = new Set<string>();
  readonly #seeds = new Set<string>();
  readonly #suggested: string[] = [];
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
    const mostPlayed = library
      .mostPlayed(MAX_CANDIDATES)
      .flatMap((entry) => (entry.source === undefined ? [] : [entry.source]));
    this.#busy = true;
    try {
      const own = [...mostPlayed, ...(this.#options.saved?.() ?? [])];
      const source =
        this.#pick(own) ??
        this.#pick(this.#suggested) ??
        (await this.#suggest(mostPlayed));
      if (source === undefined) return;
      this.#tried.add(source);
      const { durationSeconds, title } = await resolver.getTrackFromUrl(source);
      if (durationSeconds === undefined || durationSeconds > MAX_SONG_SECONDS)
        return;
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

  #pick(sources: readonly string[]): string | undefined {
    return sources.find(
      (source) =>
        !this.#tried.has(source) &&
        !this.#options.cache.has(source) &&
        (videoId(source) !== undefined || mediaKind(source) === "soundcloud"),
    );
  }

  async #suggest(mostPlayed: readonly string[]): Promise<string | undefined> {
    const seed = mostPlayed
      .flatMap((source) => videoId(source) ?? [])
      .slice(0, MAX_MIX_SEEDS)
      .find((id) => !this.#seeds.has(id));
    if (seed === undefined) return undefined;
    this.#seeds.add(seed);
    const mix = await this.#options.resolver.expandPlaylist(
      { id: `RD${seed}`, type: "playlist" },
      MIX_TRACKS,
    );
    this.#suggested.push(...mix.tracks.map((track) => track.webpageUrl));
    return this.#pick(this.#suggested);
  }
}

function mediaKind(source: string): string | undefined {
  try {
    return parseMediaInput(source).kind;
  } catch {
    return undefined;
  }
}

function videoId(source: string): string | undefined {
  try {
    const media = parseMediaInput(source);
    return media.kind === "youtube" && media.resource.type === "video"
      ? media.resource.id
      : undefined;
  } catch {
    return undefined;
  }
}
