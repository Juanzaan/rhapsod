import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { rename, rm, stat, statfs } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  ffmpegEgressArguments,
  ffmpegEnvironment,
  ffmpegRangeArguments,
  resolveFfmpegBinary,
} from "../audio/ffmpeg-pcm.js";
import type {
  FileMeasurement,
  LoudnessProfile,
} from "../audio/loudness-profiler.js";
import type { Track } from "../domain/track.js";
import {
  DebouncedWriter,
  readJsonFile,
  writeFileAtomic,
} from "../lib/json-file-store.js";
import type { MusicBounds } from "../media/youtube/non-music-segments.js";
import type { YoutubeTrackMetadata } from "../media/youtube/yt-dlp.js";
import type { MinimalLogger } from "../observability/logger.js";
import { noopLogger } from "../observability/logger.js";

const execFileAsync = promisify(execFile);

const YOUTUBE_ID_RE =
  /^https:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/;
// A link to a loose audio file can change its content; these pages name one
// recording each.
const STABLE_SOURCE_RE =
  /^https:\/\/(?:(?:www|m)\.)?(?:soundcloud\.com|open\.spotify\.com\/track)\//;
export const MAX_SONG_SECONDS = 15 * 60;
const DOWNLOAD_TIMEOUT_MS = 180_000;
// The first seconds of a play belong to the player: a second download of the
// same audio would compete with it.
const SAVE_DELAY_MS = 5_000;
const MIN_FREE_DISK_BYTES = 1024 ** 3;
const MAX_REMEMBERED_SEARCHES = 5_000;
const SEARCH_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
const OWN_FILE_RE = /^[0-9a-f]{32}\.(?:mka|part)$/;

interface StoredSong {
  readonly bytes: number;
  readonly durationSeconds: number;
  readonly file: string;
  readonly title: string;
  bounds?: MusicBounds;
  lastUsedAt: number;
  readonly profile?: LoudnessProfile;
}

interface RememberedSearch {
  readonly at: number;
  readonly metadata: YoutubeTrackMetadata;
}

interface SongIndex {
  readonly searches: Record<string, RememberedSearch>;
  readonly songs: Record<string, StoredSong>;
}

export interface CachedSong {
  readonly bounds?: MusicBounds;
  readonly path: string;
  readonly profile?: LoudnessProfile;
}

export interface SongCacheOptions {
  readonly binary?: string;
  readonly directory: string;
  readonly egressProxyUrl?: string;
  readonly execFile?: (
    file: string,
    args: readonly string[],
    options: {
      env?: NodeJS.ProcessEnv;
      timeout: number;
      windowsHide: boolean;
    },
  ) => Promise<unknown>;
  readonly freeBytes?: (path: string) => Promise<number>;
  readonly logger?: MinimalLogger;
  readonly maxBytes: number;
  readonly measureFile: (
    path: string,
    startSeconds?: number,
  ) => Promise<FileMeasurement | undefined>;
  readonly now?: () => number;
  readonly saveDelayMs?: number;
  readonly userAgent?: string;
}

/** The part of the cache the playback driver uses. */
export type PlaybackSongCache = Pick<
  SongCache,
  "discard" | "find" | "has" | "save" | "setBounds"
>;

/**
 * Copies of the songs the bot already played, so a repeat starts from disk
 * instead of asking YouTube again. Each copy keeps what a start needs (music
 * bounds, measured loudness, title), and the searches that led to it are
 * remembered, so a repeated request makes no network call at all.
 */
export class SongCache {
  readonly #options: SongCacheOptions;
  readonly #logger: MinimalLogger;
  readonly #now: () => number;
  readonly #indexPath: string;
  readonly #songs = new Map<string, StoredSong>();
  readonly #searches = new Map<string, RememberedSearch>();
  readonly #saving = new Map<string, Promise<boolean>>();
  readonly #writer = new DebouncedWriter(() => this.#persist());
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: SongCacheOptions) {
    this.#options = options;
    this.#logger = options.logger ?? noopLogger;
    this.#now = options.now ?? Date.now;
    this.#indexPath = join(options.directory, "index.json");
    mkdirSync(options.directory, { recursive: true });
    this.#load();
  }

  get usedBytes(): number {
    let total = 0;
    for (const song of this.#songs.values()) total += song.bytes;
    return total;
  }

  has(source: string): boolean {
    const key = songKey(source);
    return key !== undefined && this.#songs.has(key);
  }

  find(source: string): CachedSong | undefined {
    const key = songKey(source);
    const song = key === undefined ? undefined : this.#songs.get(key);
    if (key === undefined || song === undefined) return undefined;
    const path = join(this.#options.directory, song.file);
    if (!existsSync(path)) {
      this.#forget(key);
      return undefined;
    }
    song.lastUsedAt = this.#now();
    this.#writer.schedule();
    return {
      path,
      ...(song.bounds === undefined ? {} : { bounds: song.bounds }),
      ...(song.profile === undefined ? {} : { profile: song.profile }),
    };
  }

  setBounds(source: string, bounds: MusicBounds): void {
    const song = this.#songs.get(songKey(source) ?? "");
    if (song === undefined) return;
    song.bounds = bounds;
    this.#writer.schedule();
  }

  /** Drops a copy that did not play, so the next start uses the network. */
  discard(source: string): void {
    const key = songKey(source);
    const song = key === undefined ? undefined : this.#songs.get(key);
    if (key === undefined || song === undefined) return;
    this.#forget(key);
    void rm(join(this.#options.directory, song.file), { force: true }).catch(
      () => undefined,
    );
  }

  /** Title and length of a stored YouTube video, without asking YouTube. */
  metadata(source: string): YoutubeTrackMetadata | undefined {
    const id = YOUTUBE_ID_RE.exec(source)?.[1];
    const song = id === undefined ? undefined : this.#songs.get(id);
    if (id === undefined || song === undefined) return undefined;
    return {
      durationSeconds: song.durationSeconds,
      id,
      title: song.title,
      webpageUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  remember(search: string, metadata: YoutubeTrackMetadata): void {
    // The signed stream URL expires within hours; the copy replaces it.
    const kept: {
      -readonly [K in keyof YoutubeTrackMetadata]: YoutubeTrackMetadata[K];
    } = { ...metadata };
    delete kept.audioUrl;
    this.#searches.delete(search);
    this.#searches.set(search, { at: this.#now(), metadata: kept });
    if (this.#searches.size > MAX_REMEMBERED_SEARCHES) {
      const oldest = this.#searches.keys().next().value;
      if (oldest !== undefined) this.#searches.delete(oldest);
    }
    this.#writer.schedule();
  }

  /** The answer to an earlier search, only while its song is stored. */
  recall(search: string): YoutubeTrackMetadata | undefined {
    const found = this.#searches.get(search);
    if (found === undefined || !this.has(found.metadata.webpageUrl))
      return undefined;
    if (found.at + SEARCH_TTL_MS <= this.#now()) {
      this.#searches.delete(search);
      return undefined;
    }
    return found.metadata;
  }

  /**
   * Copies a song in the background, one at a time. Resolves whether it is
   * stored; never rejects, because playback must not depend on it.
   */
  save(
    track: Pick<Track, "durationSeconds" | "source" | "title">,
    url: string,
    bounds: () => Promise<MusicBounds | undefined> = () =>
      Promise.resolve(undefined),
  ): Promise<boolean> {
    const key = songKey(track.source);
    const durationSeconds = track.durationSeconds;
    if (
      key === undefined ||
      durationSeconds === undefined ||
      durationSeconds <= 0 ||
      durationSeconds > MAX_SONG_SECONDS ||
      !url.startsWith("https://")
    ) {
      return Promise.resolve(false);
    }
    if (this.#songs.has(key)) return Promise.resolve(true);
    const running = this.#saving.get(key);
    if (running !== undefined) return running;
    const saved = this.#queue
      .then(() => delay(this.#options.saveDelayMs ?? SAVE_DELAY_MS))
      .then(async () =>
        this.#download(key, track.title, durationSeconds, url, await bounds()),
      )
      .catch((error: unknown) => {
        this.#logger.debug({ err: error }, "Song copy failed");
        return false;
      })
      .finally(() => this.#saving.delete(key));
    this.#saving.set(key, saved);
    this.#queue = saved;
    return saved;
  }

  flush(): Promise<void> {
    return this.#writer.flush();
  }

  async #download(
    key: string,
    title: string,
    durationSeconds: number,
    url: string,
    bounds: MusicBounds | undefined,
  ): Promise<boolean> {
    const { directory, egressProxyUrl, userAgent } = this.#options;
    const free = await (this.#options.freeBytes ?? freeBytes)(directory);
    if (free < MIN_FREE_DISK_BYTES) {
      this.#logger.warn({}, "Song copies paused: less than 1 GB of free disk");
      return false;
    }
    const name = createHash("sha256").update(key).digest("hex").slice(0, 32);
    const partial = join(directory, `${name}.part`);
    const env = ffmpegEnvironment(egressProxyUrl);
    try {
      await (this.#options.execFile ?? execFileAsync)(
        resolveFfmpegBinary(this.#options.binary),
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-nostdin",
          "-y",
          "-rw_timeout",
          "15000000",
          ...(userAgent === undefined || userAgent.length === 0
            ? []
            : ["-user_agent", userAgent]),
          ...ffmpegEgressArguments(egressProxyUrl),
          ...ffmpegRangeArguments(url),
          "-i",
          url,
          "-map",
          "0:a:0",
          "-c",
          "copy",
          "-f",
          "matroska",
          partial,
        ],
        {
          timeout: DOWNLOAD_TIMEOUT_MS,
          windowsHide: true,
          ...(env === undefined ? {} : { env }),
        },
      );
      const measured = await this.#options.measureFile(
        partial,
        bounds?.startSeconds,
      );
      // ffmpeg exits cleanly when a server closes the connection early, and
      // a short copy would cut the song on every repeat.
      const expected = durationSeconds - (bounds?.startSeconds ?? 0);
      if (measured === undefined || measured.seconds < expected * 0.97 - 2) {
        await rm(partial, { force: true });
        return false;
      }
      const { size } = await stat(partial);
      const file = `${name}.mka`;
      await rename(partial, join(directory, file));
      this.#songs.set(key, {
        ...(bounds === undefined ? {} : { bounds }),
        bytes: size,
        durationSeconds,
        file,
        lastUsedAt: this.#now(),
        ...(measured.profile === undefined
          ? {}
          : { profile: measured.profile }),
        title,
      });
      await this.#evict(key);
      this.#writer.schedule();
      return this.#songs.has(key);
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  }

  async #evict(newest: string): Promise<void> {
    let used = this.usedBytes;
    const oldestFirst = [...this.#songs]
      .filter(([key]) => key !== newest)
      .sort(([, a], [, b]) => a.lastUsedAt - b.lastUsedAt);
    for (const [key, song] of oldestFirst) {
      if (used <= this.#options.maxBytes) return;
      this.#forget(key);
      used -= song.bytes;
      await rm(join(this.#options.directory, song.file), { force: true });
    }
  }

  #forget(key: string): void {
    this.#songs.delete(key);
    this.#writer.schedule();
  }

  #load(): void {
    const { directory } = this.#options;
    const index = readJsonFile<SongIndex>(
      this.#indexPath,
      (raw) => {
        const value = raw as Partial<SongIndex> | null;
        return typeof value?.songs === "object" &&
          typeof value.searches === "object"
          ? (value as SongIndex)
          : undefined;
      },
      this.#logger,
    );
    for (const [key, song] of Object.entries(index?.songs ?? {})) {
      if (!OWN_FILE_RE.test(song.file)) continue;
      try {
        if (statSync(join(directory, song.file)).size === song.bytes)
          this.#songs.set(key, song);
      } catch {
        // The file is gone; so is the song.
      }
    }
    for (const [search, found] of Object.entries(index?.searches ?? {})) {
      this.#searches.set(search, found);
    }
    // Downloads cut by a restart, and copies the index does not know.
    const known = new Set([...this.#songs.values()].map(({ file }) => file));
    for (const file of readdirSync(directory)) {
      if (OWN_FILE_RE.test(file) && !known.has(file))
        rmSync(join(directory, file), { force: true });
    }
  }

  async #persist(): Promise<void> {
    const searches = [...this.#searches].filter(([, { metadata }]) =>
      this.has(metadata.webpageUrl),
    );
    await writeFileAtomic(
      this.#indexPath,
      JSON.stringify({
        searches: Object.fromEntries(searches),
        songs: Object.fromEntries(this.#songs),
      }),
    );
  }
}

function songKey(source: string): string | undefined {
  const id = YOUTUBE_ID_RE.exec(source)?.[1];
  if (id !== undefined) return id;
  return STABLE_SOURCE_RE.test(source) ? source : undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms).unref());
}

async function freeBytes(path: string): Promise<number> {
  const { bavail, bsize } = await statfs(path);
  return bavail * bsize;
}

interface SearchingResolver {
  getTrack(resource: {
    readonly id: string;
    readonly type: string;
  }): Promise<YoutubeTrackMetadata>;
  search(
    query: string,
    expectedDurationSeconds?: number,
    expectedTitle?: string,
  ): Promise<YoutubeTrackMetadata>;
}

/** Answers searches and links for stored songs before asking YouTube. */
export function withSongCache<R extends SearchingResolver>(
  resolver: R,
  cache: SongCache,
): R {
  const search: SearchingResolver["search"] = async (
    query,
    expectedDurationSeconds,
    expectedTitle,
  ) => {
    const key = JSON.stringify([
      query.trim().toLowerCase().replace(/\s+/g, " "),
      expectedDurationSeconds ?? 0,
      expectedTitle?.toLowerCase() ?? "",
    ]);
    const known = cache.recall(key);
    if (known !== undefined) return known;
    const metadata = await resolver.search(
      query,
      expectedDurationSeconds,
      expectedTitle,
    );
    cache.remember(key, metadata);
    return metadata;
  };
  const getTrack: SearchingResolver["getTrack"] = (resource) => {
    const known =
      resource.type === "video"
        ? cache.metadata(`https://www.youtube.com/watch?v=${resource.id}`)
        : undefined;
    return known === undefined
      ? resolver.getTrack(resource)
      : Promise.resolve(known);
  };
  // A proxy, because the resolver keeps private fields that a copy of its
  // methods could not reach.
  return new Proxy(resolver, {
    get(target, property) {
      if (property === "search") return search;
      if (property === "getTrack") return getTrack;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function"
        ? (value.bind(target) as unknown)
        : value;
    },
  });
}
