import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import {
  ffmpegEgressArguments,
  ffmpegEnvironment,
} from "../audio/ffmpeg-pcm.js";
import { parseMediaInput } from "./media-input.js";
import type { YoutubeTrackMetadata } from "./youtube/yt-dlp.js";
import { isPublicHostname, safeFetch } from "../lib/ssrf.js";
import { rhapsodUserAgent } from "../lib/version.js";

const execFileAsync = promisify(execFile);

const DIRECT_AUDIO_EXTENSIONS = new Set([
  ".aac",
  ".flac",
  ".m4a",
  ".mp3",
  ".m3u8",
  ".oga",
  ".ogg",
  ".opus",
  ".wav",
]);

const DIRECT_AUDIO_CONTENT_TYPES = new Set([
  "application/mpegurl",
  "application/ogg",
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/aac",
  "audio/aacp",
  "audio/flac",
  "audio/mp4",
  "audio/mpeg",
  "audio/mpegurl",
  "audio/ogg",
  "audio/opus",
  "audio/wav",
  "audio/x-aac",
  "audio/x-aacp",
  "audio/x-flac",
  "audio/x-m4a",
  "audio/x-wav",
]);

const PROBE_TIMEOUT_MS = 20_000;
const HEAD_TIMEOUT_MS = 8_000;
const MAX_REDIRECT_HOPS = 5;
const MATCH_CACHE_MAX_ENTRIES = 200;

interface FfprobeFormat {
  readonly duration?: string;
  readonly tags?: { readonly artist?: string; readonly title?: string };
}

interface FfprobeJson {
  readonly format?: FfprobeFormat;
}

export interface DirectUrlResolver {
  readonly name: string;
  match(input: string): Promise<boolean>;
  getTrack(url: string): Promise<YoutubeTrackMetadata>;
  getAudioUrl(url: string): Promise<string>;
}

export interface DirectUrlResolverOptions {
  readonly fetch?: typeof fetch;
  readonly ffprobeBinary?: string;
  readonly timeoutMs?: number;
  /** Local egress guard; see lib/egress-guard.ts. */
  readonly egressProxyUrl?: string;
}

interface ValidatedUrl {
  readonly contentType?: string;
  readonly finalUrl: string;
}

export class DirectUrlClient implements DirectUrlResolver {
  readonly name = "direct-url";
  readonly #fetch: typeof fetch;
  readonly #ffprobeBinary: string;
  readonly #timeoutMs: number;
  readonly #egressProxyUrl: string | undefined;
  readonly #matchCache = new Map<string, boolean>();
  readonly #validatedUrls = new Map<string, ValidatedUrl>();
  #maxRedirectsSupport: Promise<boolean> | undefined;

  constructor(options: DirectUrlResolverOptions = {}) {
    this.#fetch = options.fetch ?? safeFetch;
    this.#ffprobeBinary = options.ffprobeBinary ?? "ffprobe";
    this.#timeoutMs = options.timeoutMs ?? PROBE_TIMEOUT_MS;
    this.#egressProxyUrl = options.egressProxyUrl;
  }

  async match(url: string): Promise<boolean> {
    // Playback asks this for every track before resolving its audio. A page
    // of a known platform is never an audio file, and finding that out with a
    // request to YouTube delayed the start of every song.
    if (parseMediaInput(url).kind !== "url") return false;
    const cached = this.#matchCache.get(url);
    if (cached !== undefined) return cached;
    const result = await this.#matchImpl(url);
    this.#matchCache.set(url, result);
    if (this.#matchCache.size > MATCH_CACHE_MAX_ENTRIES) {
      const oldest = this.#matchCache.keys().next().value;
      if (oldest !== undefined) this.#matchCache.delete(oldest);
    }
    return result;
  }

  async #matchImpl(url: string): Promise<boolean> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== "https:") return false;
    if (!(await isPublicHostname(parsed.hostname))) return false;
    const lastSegment =
      parsed.pathname.split("/").filter(Boolean).pop()?.toLowerCase() ?? "";
    const dot = lastSegment.lastIndexOf(".");
    if (dot > 0) {
      return DIRECT_AUDIO_EXTENSIONS.has(lastSegment.slice(dot));
    }
    const validated = await this.#validateRedirectChain(parsed.toString());
    if (validated === undefined) return false;
    return (
      validated.contentType !== undefined &&
      DIRECT_AUDIO_CONTENT_TYPES.has(validated.contentType)
    );
  }

  async getTrack(url: string): Promise<YoutubeTrackMetadata> {
    const validated = await this.#validateRedirectChain(url, false);
    if (validated === undefined) {
      throw new Error("No se pudo validar la URL de audio");
    }
    const probe = await this.#probe(validated.finalUrl);
    const duration = Number.parseFloat(probe.duration ?? "");
    const hasDuration = Number.isFinite(duration) && duration > 0;
    const title =
      probe.tags?.artist !== undefined && probe.tags.title !== undefined
        ? `${probe.tags.artist} - ${probe.tags.title}`
        : (probe.tags?.title ?? this.#fallbackTitle(url, hasDuration));
    return {
      ...(hasDuration ? { durationSeconds: Math.round(duration) } : {}),
      id: createHash("sha1").update(url).digest("hex").slice(0, 12),
      title,
      webpageUrl: url,
    };
  }

  async getAudioUrl(url: string): Promise<string> {
    const validated = await this.#validateRedirectChain(url, false);
    if (validated === undefined) {
      throw new Error("No se pudo validar la URL de audio");
    }
    return validated.finalUrl;
  }

  async #validateRedirectChain(
    url: string,
    useCache = true,
  ): Promise<ValidatedUrl | undefined> {
    if (useCache) {
      const cached = this.#validatedUrls.get(url);
      if (cached !== undefined) return cached;
    }
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      let parsed: URL;
      try {
        parsed = new URL(current);
      } catch {
        return undefined;
      }
      if (parsed.protocol !== "https:") return undefined;
      if (!(await isPublicHostname(parsed.hostname))) return undefined;
      const response = await this.#probeUrl(current);
      if (response === undefined) return undefined;
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (location === null) return undefined;
        try {
          current = new URL(location, current).toString();
        } catch {
          return undefined;
        }
        continue;
      }
      if (response.status >= 200 && response.status < 300) {
        const contentType = response.headers
          .get("content-type")
          ?.split(";", 1)[0]
          ?.trim()
          .toLowerCase();
        const validated: ValidatedUrl = {
          ...(contentType === undefined ? {} : { contentType }),
          finalUrl: current,
        };
        this.#validatedUrls.set(url, validated);
        if (this.#validatedUrls.size > MATCH_CACHE_MAX_ENTRIES) {
          const oldest = this.#validatedUrls.keys().next().value;
          if (oldest !== undefined) this.#validatedUrls.delete(oldest);
        }
        return validated;
      }
      return undefined;
    }
    return undefined;
  }

  async #head(url: string): Promise<Response | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEAD_TIMEOUT_MS);
    try {
      return await this.#fetch(url, {
        headers: { "user-agent": rhapsodUserAgent("audio-probe") },
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
      });
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  // Icecast and Shoutcast stations commonly answer HEAD with an error page
  // (400 text/html) while serving the stream itself fine. A one-byte ranged
  // GET confirms those streams; without it whole radio directories look
  // unplayable.
  async #rangedGet(url: string): Promise<Response | undefined> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), HEAD_TIMEOUT_MS);
    try {
      return await this.#fetch(url, {
        headers: {
          range: "bytes=0-1",
          "user-agent": rhapsodUserAgent("audio-probe"),
        },
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }

  async #probeUrl(url: string): Promise<Response | undefined> {
    const head = await this.#head(url);
    if (head !== undefined && head.status < 400) return head;
    return (await this.#rangedGet(url)) ?? head;
  }

  async #probe(url: string): Promise<FfprobeFormat> {
    const env = ffmpegEnvironment(this.#egressProxyUrl);
    const { stdout } = await execFileAsync(
      this.#ffprobeBinary,
      [
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_entries",
        "format=duration:format_tags=title,artist",
        ...ffmpegEgressArguments(this.#egressProxyUrl),
        ...((await this.#supportsMaxRedirects())
          ? ["-max_redirects", "0"]
          : []),
        url,
      ],
      {
        maxBuffer: 1024 * 1024,
        timeout: this.#timeoutMs,
        windowsHide: true,
        ...(env === undefined ? {} : { env }),
      },
    );
    try {
      const parsed = JSON.parse(stdout) as FfprobeJson;
      if (parsed.format === undefined) {
        throw new Error("No se pudo analizar el archivo de audio.");
      }
      return parsed.format;
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error("No se pudo analizar el archivo de audio.", {
          cause: error,
        });
      }
      throw error;
    }
  }

  // -max_redirects keeps ffprobe from following redirects past the
  // validated URL, but older static builds (7.0.x) reject the option and
  // fail every probe. Detect once per process and pass it only when the
  // binary accepts it; without the flag those builds follow redirects,
  // which the hop-by-hop validation already resolved.
  async #supportsMaxRedirects(): Promise<boolean> {
    this.#maxRedirectsSupport ??= (async () => {
      try {
        await execFileAsync(
          this.#ffprobeBinary,
          ["-v", "error", "-max_redirects", "0", "-version"],
          { timeout: 10_000, windowsHide: true },
        );
        return true;
      } catch {
        return false;
      }
    })();
    return this.#maxRedirectsSupport;
  }

  #fallbackTitle(url: string, hasDuration: boolean): string {
    if (hasDuration) {
      let filename = "Audio";
      try {
        filename =
          decodeURIComponent(url.split("/").pop() ?? "").replace(
            /\.[^.]+$/,
            "",
          ) || "Audio";
      } catch {
        // Malformed percent-encoding in the filename; fall back to "Audio".
      }
      return filename.replace(/[_-]+/g, " ").trim() || "Audio";
    }
    try {
      return `Radio: ${new URL(url).hostname}`;
    } catch {
      return "Radio";
    }
  }
}
