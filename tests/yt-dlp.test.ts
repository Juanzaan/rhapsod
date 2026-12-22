import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";

import {
  fetchInnertubePlayerAudioUrl,
  fetchInnertubePlayerTrack,
} from "../src/media/youtube/innertube-player.js";
import { findInnertubeCandidates } from "../src/media/youtube/innertube-search.js";
import {
  buildYtDlpArguments,
  usableCookiesPath,
  buildYtDlpCommand,
  runYtDlpCommand,
  YTDLP_ABORT_ERROR,
  YtDlpJobQueue,
  YoutubeResolver,
  type YtDlpExecutor,
  type YtDlpJobPriority,
  type YoutubePlayerClient,
} from "../src/media/youtube/yt-dlp.js";
import type * as InnertubeSearch from "../src/media/youtube/innertube-search.js";

vi.mock("../src/media/youtube/innertube-player.js", () => ({
  fetchInnertubePlayerAudioUrl: vi.fn(() => Promise.resolve(undefined)),
  fetchInnertubePlayerTrack: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("../src/media/youtube/innertube-search.js", async (importOriginal) => ({
  ...(await importOriginal<typeof InnertubeSearch>()),
  // Covered in innertube-search.test.ts; here only what the resolver does
  // with the candidates matters.
  findInnertubeCandidates: vi.fn(() => Promise.resolve(undefined)),
}));

class FakeExecutor implements YtDlpExecutor {
  readonly calls: string[][] = [];
  readonly players: Array<string | undefined> = [];

  constructor(private readonly output: string) {}

  run(
    argumentsList: readonly string[],
    _timeoutMs?: number,
    _priority?: YtDlpJobPriority,
    _signal?: AbortSignal,
    playerClient?: YoutubePlayerClient,
  ): Promise<string> {
    this.calls.push([...argumentsList]);
    this.players.push(playerClient);
    return Promise.resolve(this.output);
  }
}

class SequencedExecutor implements YtDlpExecutor {
  readonly calls: string[][] = [];

  constructor(private readonly outputs: readonly string[]) {}

  run(argumentsList: readonly string[]): Promise<string> {
    this.calls.push([...argumentsList]);
    const output = this.outputs[this.calls.length - 1] ?? "";
    return Promise.resolve(output);
  }
}

describe("usableCookiesPath", () => {
  it("skips a cookies file that is missing or empty", () => {
    const dir = mkdtempSync(join(tmpdir(), "rhapsod-cookies-"));
    try {
      const path = join(dir, "youtube-cookies.txt");
      expect(usableCookiesPath(path)).toBeUndefined();
      writeFileSync(path, "");
      expect(usableCookiesPath(path)).toBeUndefined();
      writeFileSync(path, "# Netscape HTTP Cookie File\n");
      expect(usableCookiesPath(path)).toBe(path);
      expect(usableCookiesPath(undefined)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

beforeEach(() => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 206 })),
  );
});
afterEach(() => void vi.unstubAllGlobals());

describe("YoutubeResolver", () => {
  it("passes a private cookies file to yt-dlp when configured", () => {
    expect(
      buildYtDlpArguments(["--version"], "/run/rhapsod/cookies.txt"),
    ).toEqual([
      "--cookies",
      "/run/rhapsod/cookies.txt",
      "--js-runtimes",
      "node",
      "--remote-components",
      "ejs:github",
      "--extractor-retries",
      "1",
      "--extractor-args",
      "youtube:player_client=web_safari",
      "--version",
    ]);
  });

  it("overrides the YouTube player client when requested", () => {
    expect(
      buildYtDlpArguments(["--version"], undefined, "web_embedded"),
    ).toContain("youtube:player_client=web_embedded");
  });

  it("appends extra extractor args when provided", () => {
    expect(
      buildYtDlpArguments(
        ["--version"],
        undefined,
        "web_safari",
        "youtube:po_token_uri=http://localhost:4416",
      ),
    ).toEqual([
      "--js-runtimes",
      "node",
      "--remote-components",
      "ejs:github",
      "--extractor-retries",
      "1",
      "--extractor-args",
      "youtube:player_client=web_safari youtube:po_token_uri=http://localhost:4416",
      "--version",
    ]);
  });

  it("does not add extra extractor args when not provided", () => {
    const args = buildYtDlpArguments(["--version"]);
    expect(args).toContain("youtube:player_client=web_safari");
    expect(args.join(" ")).not.toContain("po_token_uri");
  });

  it("lowers yt-dlp priority on Linux so playback wins the CPU", () => {
    expect(
      buildYtDlpCommand("/usr/local/bin/yt-dlp", ["--version"], "linux"),
    ).toEqual({
      file: "nice",
      args: ["-n", "10", "/usr/local/bin/yt-dlp", "--version"],
    });
  });

  it("runs yt-dlp directly on non-Linux platforms", () => {
    expect(
      buildYtDlpCommand("/usr/local/bin/yt-dlp", ["--version"], "win32"),
    ).toEqual({ file: "/usr/local/bin/yt-dlp", args: ["--version"] });
  });

  it("uses a generated YouTube URL for metadata", async () => {
    const executor = new FakeExecutor(
      '{"id":"abc_123","title":"Example","duration":120,"url":"https://media.example/audio"}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(
      resolver.getTrack({ id: "abc_123", type: "video" }),
    ).resolves.toEqual({
      audioUrl: "https://media.example/audio",
      durationSeconds: 120,
      id: "abc_123",
      title: "Example",
      webpageUrl: "https://www.youtube.com/watch?v=abc_123",
    });
    expect(executor.calls[0]).toContain("--no-playlist");
    expect(executor.calls[0]).toContain("--ignore-no-formats");
    expect(executor.calls[0]).not.toContain("--format");
  });

  it("reads link metadata from Innertube without starting yt-dlp", async () => {
    (fetchInnertubePlayerTrack as Mock).mockResolvedValueOnce({
      audioUrl: "https://fast.example/audio",
      client: "android-vr",
      durationSeconds: 215,
      title: "Fast title",
    });
    const executor = new FakeExecutor("{}");
    await expect(
      new YoutubeResolver(executor).getTrack({ id: "abc_123", type: "video" }),
    ).resolves.toEqual({
      audioUrl: "https://fast.example/audio",
      durationSeconds: 215,
      id: "abc_123",
      title: "Fast title",
      webpageUrl: "https://www.youtube.com/watch?v=abc_123",
    });
    expect(executor.calls).toHaveLength(0);
  });

  it("selects a relevant result from multiple YouTube candidates", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"wrong","title":"Unrelated podcast","webpage_url":"https://www.youtube.com/watch?v=wrong"},{"id":"search_1","title":"Duki Rockstar official video","webpage_url":"https://www.youtube.com/watch?v=search_1"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("duki rockstar")).resolves.toEqual({
      id: "search_1",
      title: "Duki Rockstar official video",
      webpageUrl: "https://www.youtube.com/watch?v=search_1",
    });
    expect(executor.calls[0]).toContain("ytsearch5:duki rockstar");
    expect(executor.calls[0]).toContain("--flat-playlist");
    expect(executor.calls[0]).not.toContain("--format");
    expect(executor.calls[0]).toEqual(
      expect.arrayContaining(["--playlist-end", "5"]),
    );
  });

  it("keeps ranked runner-up candidates as audio fallbacks", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"best","title":"The Weeknd - Starboy (Official Audio)","webpage_url":"https://www.youtube.com/watch?v=best"},{"id":"topic","title":"The Weeknd - Starboy","webpage_url":"https://www.youtube.com/watch?v=topic"},{"id":"cover","title":"Starboy Cover Remix","webpage_url":"https://www.youtube.com/watch?v=cover"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("the weeknd starboy")).resolves.toEqual({
      fallbackSources: ["https://www.youtube.com/watch?v=best"],
      id: "topic",
      title: "The Weeknd - Starboy",
      webpageUrl: "https://www.youtube.com/watch?v=topic",
    });
  });

  it("prefers the studio version when the expected duration is known", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"live","title":"Duki Rockstar Live en Estadio","duration":320,"webpage_url":"https://www.youtube.com/watch?v=live"},{"id":"studio","title":"Duki Rockstar Official Video","duration":182,"webpage_url":"https://www.youtube.com/watch?v=studio"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("duki rockstar", 180)).resolves.toEqual({
      durationSeconds: 182,
      id: "studio",
      title: "Duki Rockstar Official Video",
      webpageUrl: "https://www.youtube.com/watch?v=studio",
    });
  });

  it("does not treat flat search URLs as playable audio", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"flat_1","title":"Artist - Song","url":"https://www.youtube.com/watch?v=flat_1"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("artist song")).resolves.toEqual({
      id: "flat_1",
      title: "Artist - Song",
      webpageUrl: "https://www.youtube.com/watch?v=flat_1",
    });
  });

  it("rejects an empty search result", async () => {
    await expect(
      new YoutubeResolver(new FakeExecutor('{"entries":[]}')).search("missing"),
    ).rejects.toThrow("No encontré una coincidencia confiable");
  });

  it("retries with a shorter query when no candidate is reliable", async () => {
    const executor = new SequencedExecutor([
      '{"entries":[{"id":"wrong","title":"Unrelated podcast","webpage_url":"https://www.youtube.com/watch?v=wrong"}]}',
      '{"entries":[{"id":"search_1","title":"Duki Rockstar official video","webpage_url":"https://www.youtube.com/watch?v=search_1"}]}',
    ]);
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("duki rockstar")).resolves.toEqual({
      id: "search_1",
      title: "Duki Rockstar official video",
      webpageUrl: "https://www.youtube.com/watch?v=search_1",
    });
    expect(executor.calls).toHaveLength(2);
    expect(executor.calls[0]).toContain("ytsearch5:duki rockstar");
    expect(executor.calls[1]).toContain("ytsearch5:duki");
  });

  it("caches search results so repeated queries skip yt-dlp", async () => {
    const executor = new FakeExecutor(
      JSON.stringify({
        entries: [{ id: "a", title: "Duki Rockstar", duration: 180 }],
      }),
    );
    const resolver = new YoutubeResolver(executor);

    const first = await resolver.search("duki rockstar");
    const second = await resolver.search("duki rockstar");

    expect(second).toEqual(first);
    expect(executor.calls).toHaveLength(1);
  });

  it("does not cache empty search results", async () => {
    // A transient innertube/yt-dlp failure returns no candidates — caching
    // that for a full hour would keep failing the query long after the
    // network recovered. The next identical query must retry the executor.
    // (The first search() consumes two outputs: the full query and its
    // shortened retry, both failing while the network is down.)
    const outputs = [
      JSON.stringify({ entries: [] }),
      JSON.stringify({ entries: [] }),
      JSON.stringify({
        entries: [{ id: "a", title: "Duki Rockstar", duration: 180 }],
      }),
    ];
    let call = 0;
    const run = vi.fn((): Promise<string> => {
      const output = outputs[call];
      call++;
      return Promise.resolve(output as string);
    }) as unknown as YtDlpExecutor["run"];
    const resolver = new YoutubeResolver({ run });

    await expect(resolver.search("duki rockstar")).rejects.toThrow(
      "No encontré una coincidencia confiable en YouTube",
    );
    expect(run).toHaveBeenCalledTimes(2);

    await expect(resolver.search("duki rockstar")).resolves.toMatchObject({
      id: "a",
    });
    expect(run).toHaveBeenCalledTimes(3);
  });

  it("shares an in-flight search between concurrent callers", async () => {
    let resolveOutput!: (output: string) => void;
    const runMock = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveOutput = resolve;
        }),
    );
    const executor: YtDlpExecutor = {
      run: runMock,
    };
    const resolver = new YoutubeResolver(executor);

    const first = resolver.search("duki rockstar");
    const second = resolver.search("duki rockstar");
    await new Promise((resolve) => setImmediate(resolve));
    expect(runMock.mock.calls).toHaveLength(1);

    resolveOutput(
      JSON.stringify({
        entries: [{ id: "a", title: "Duki Rockstar", duration: 180 }],
      }),
    );
    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
  });

  it("refreshes cached searches after the TTL expires", async () => {
    vi.useFakeTimers();
    try {
      const executor = new FakeExecutor(
        JSON.stringify({
          entries: [{ id: "a", title: "Duki Rockstar", duration: 180 }],
        }),
      );
      const resolver = new YoutubeResolver(executor);

      await resolver.search("duki rockstar");
      vi.advanceTimersByTime(60 * 60 * 1000 + 1);
      await resolver.search("duki rockstar");

      expect(executor.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("resolves metadata and audio from a provider URL", async () => {
    const metadataExecutor = new FakeExecutor(
      '{"id":"sc-1","title":"SoundCloud Track","webpage_url":"https://soundcloud.com/artist/track"}',
    );
    await expect(
      new YoutubeResolver(metadataExecutor).getTrackFromUrl(
        "https://soundcloud.com/artist/track",
      ),
    ).resolves.toMatchObject({ id: "sc-1", title: "SoundCloud Track" });
    expect(metadataExecutor.calls[0]).toContain(
      "https://soundcloud.com/artist/track",
    );

    await expect(
      new YoutubeResolver(
        new FakeExecutor("https://media.example/soundcloud\n"),
      ).getAudioUrlFromUrl("https://soundcloud.com/artist/track"),
    ).resolves.toBe("https://media.example/soundcloud");
  });

  it("retries the audio URL with another player client when the first fails", async () => {
    const players: Array<string | undefined> = [];
    let calls = 0;
    const executor: YtDlpExecutor = {
      run: (
        _argumentsList: readonly string[],
        _timeoutMs?: number,
        _priority?: YtDlpJobPriority,
        _signal?: AbortSignal,
        playerClient?: YoutubePlayerClient,
      ) => {
        calls++;
        players.push(playerClient);
        return calls === 1
          ? Promise.reject(
              new Error(
                "yt-dlp exited with code 1: Requested format is not available",
              ),
            )
          : Promise.resolve("https://media.example/audio\n");
      },
    };

    await expect(
      new YoutubeResolver(executor).getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      ),
    ).resolves.toBe("https://media.example/audio");
    expect(players).toEqual(["web_embedded", "web_safari"]);
  });

  it("prefers the Innertube fast path and skips yt-dlp for YouTube URLs", async () => {
    (fetchInnertubePlayerAudioUrl as Mock).mockResolvedValueOnce({
      audioUrl: "https://fast.example/audio",
      client: "visionos",
    });
    const executor = new FakeExecutor("https://media.example/audio");
    await expect(
      new YoutubeResolver(executor).getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      ),
    ).resolves.toBe("https://fast.example/audio");
    expect(executor.calls).toHaveLength(0);
  });

  it("falls back to yt-dlp when the fast path returns no URL", async () => {
    const executor = new FakeExecutor("https://media.example/audio");
    await expect(
      new YoutubeResolver(executor).getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      ),
    ).resolves.toBe("https://media.example/audio");
    expect(executor.calls.length).toBeGreaterThan(0);
  });

  it("prefers the yt-dlp daemon when configured and returns its URL", async () => {
    const daemonFetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => ({ url: "https://daemon.example/audio" }),
      } as unknown as Response),
    );
    const executor = new FakeExecutor("https://media.example/audio");
    const resolver = new YoutubeResolver(executor, undefined, {
      daemonFetch: daemonFetch as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });

    await expect(
      resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc"),
    ).resolves.toBe("https://daemon.example/audio");
    expect(daemonFetch).toHaveBeenCalledWith(
      "http://127.0.0.1:8765/resolve?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3Dabc",
      expect.anything(),
    );
    expect(executor.calls).toHaveLength(0);
  });

  it("falls back to yt-dlp when the daemon reports an error", async () => {
    const daemonFetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        json: () => ({ error: "no playable audio format found" }),
      } as unknown as Response),
    );
    const executor = new FakeExecutor("https://media.example/audio\n");
    const resolver = new YoutubeResolver(executor, undefined, {
      daemonFetch: daemonFetch as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });

    await expect(
      resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc"),
    ).resolves.toBe("https://media.example/audio");
    expect(executor.calls.length).toBeGreaterThan(0);
  });

  it("falls back to yt-dlp when the daemon returns an HTTP error", async () => {
    const daemonFetch = vi.fn(() =>
      Promise.resolve({ ok: false, status: 500 } as unknown as Response),
    );
    const executor = new FakeExecutor("https://media.example/audio\n");
    const resolver = new YoutubeResolver(executor, undefined, {
      daemonFetch: daemonFetch as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });

    await expect(
      resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc"),
    ).resolves.toBe("https://media.example/audio");
    expect(executor.calls.length).toBeGreaterThan(0);
  });

  it("falls back to yt-dlp when the daemon is unreachable", async () => {
    const daemonFetch = vi.fn(() => Promise.reject(new Error("ECONNREFUSED")));
    const executor = new FakeExecutor("https://media.example/audio\n");
    const resolver = new YoutubeResolver(executor, undefined, {
      daemonFetch: daemonFetch as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });

    await expect(
      resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc"),
    ).resolves.toBe("https://media.example/audio");
    expect(executor.calls.length).toBeGreaterThan(0);
  });

  it("logs and reports a daemon fallback instead of hiding it", async () => {
    const daemonFetch = vi.fn(() => Promise.reject(new Error("ECONNREFUSED")));
    const warn = vi.fn();
    const logger = { debug: vi.fn(), error: vi.fn(), info: vi.fn(), warn };
    const resolver = new YoutubeResolver(
      new FakeExecutor("https://media.example/audio\n"),
      logger,
      {
        daemonFetch: daemonFetch as unknown as typeof fetch,
        daemonUrl: "http://127.0.0.1:8765",
      },
    );

    await resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc");

    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        reason: "unreachable",
        detail: "ECONNREFUSED",
      }),
      "yt-dlp daemon failed; falling back to spawning yt-dlp",
    );
    expect(resolver.daemonHealth()).toMatchObject({
      state: "failing",
      consecutiveFailures: 1,
      fallbacksTotal: 1,
      lastFailureReason: "unreachable",
    });
  });

  it("reports the daemon's own error message", async () => {
    const daemonFetch = vi.fn(() =>
      Promise.resolve({
        ok: false,
        status: 500,
        json: () => ({ error: "Sign in to confirm you're not a bot" }),
      } as unknown as Response),
    );
    const resolver = new YoutubeResolver(
      new FakeExecutor("https://media.example/audio\n"),
      undefined,
      {
        daemonFetch: daemonFetch as unknown as typeof fetch,
        daemonUrl: "http://127.0.0.1:8765",
      },
    );

    await resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc");

    expect(resolver.daemonHealth()).toMatchObject({
      lastFailureReason: "daemon-error",
      lastFailureDetail: "Sign in to confirm you're not a bot",
    });
  });

  it("does not count a request the caller aborted as a daemon failure", async () => {
    const controller = new AbortController();
    const daemonFetch = vi.fn(() => {
      controller.abort();
      return Promise.reject(new Error("aborted"));
    });
    const resolver = new YoutubeResolver(
      new FakeExecutor("https://media.example/audio\n"),
      undefined,
      {
        daemonFetch: daemonFetch as unknown as typeof fetch,
        daemonUrl: "http://127.0.0.1:8765",
      },
    );

    await resolver
      .getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
        controller.signal,
      )
      .catch(() => undefined);

    expect(resolver.daemonHealth()).toMatchObject({
      state: "unknown",
      fallbacksTotal: 0,
    });
  });

  it("has no daemon health without a daemon", () => {
    const resolver = new YoutubeResolver(new FakeExecutor(""));
    expect(resolver.daemonHealth()).toBeUndefined();
  });

  it("uses the Innertube search fast path and skips yt-dlp", async () => {
    (findInnertubeCandidates as Mock).mockResolvedValueOnce([
      {
        durationSeconds: 180,
        id: "fast1",
        title: "Duki Rockstar official video",
        webpageUrl: "https://www.youtube.com/watch?v=fast1",
      },
      {
        id: "fast2",
        title: "Unrelated podcast",
        webpageUrl: "https://www.youtube.com/watch?v=fast2",
      },
    ]);
    const executor = new FakeExecutor("{}");
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("duki rockstar")).resolves.toMatchObject({
      id: "fast1",
      title: "Duki Rockstar official video",
    });
    expect(executor.calls).toHaveLength(0);
  });

  it("falls back to yt-dlp search when the fast path yields nothing", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"yt1","title":"Duki Rockstar official video","webpage_url":"https://www.youtube.com/watch?v=yt1"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(resolver.search("duki rockstar")).resolves.toMatchObject({
      id: "yt1",
    });
    expect(executor.calls[0]).toContain("ytsearch5:duki rockstar");
  });

  it("does not wait out a slow fast path before asking the daemon", async () => {
    vi.useFakeTimers();
    try {
      let fastSignal: AbortSignal | undefined;
      (fetchInnertubePlayerAudioUrl as Mock).mockImplementationOnce(
        (_id: string, options: { signal: AbortSignal }) => {
          fastSignal = options.signal;
          return new Promise(() => undefined);
        },
      );
      const executor = new FakeExecutor("https://media.example/local");
      const resolver = new YoutubeResolver(executor, undefined, {
        daemonFetch: (() =>
          Promise.resolve(
            Response.json({ url: "https://daemon.example/audio" }),
          )) as unknown as typeof fetch,
        daemonUrl: "http://127.0.0.1:8765",
      });

      const pending = resolver.getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      );
      await vi.advanceTimersByTimeAsync(1_200);

      await expect(pending).resolves.toBe("https://daemon.example/audio");
      expect(fastSignal?.aborted).toBe(true);
      expect(executor.calls).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads a link's title and audio from the daemon in one request", async () => {
    const daemonFetch = vi.fn(() =>
      Promise.resolve(
        Response.json({
          duration: 212.4,
          title: "Artist - Song",
          url: "https://daemon.example/audio",
        }),
      ),
    );
    const executor = new FakeExecutor("{}");
    const resolver = new YoutubeResolver(executor, undefined, {
      daemonFetch: daemonFetch as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });

    await expect(
      resolver.getTrack({ id: "dQw4w9WgXcQ", type: "video" }),
    ).resolves.toEqual({
      audioUrl: "https://daemon.example/audio",
      durationSeconds: 212,
      id: "dQw4w9WgXcQ",
      title: "Artist - Song",
      webpageUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
    expect(executor.calls).toHaveLength(0);
  });

  it("waits for the audio address without starting a local yt-dlp", async () => {
    vi.useFakeTimers();
    try {
      const servedAt = Date.now() + 8_000;
      const executor = new FakeExecutor("https://media.example/local");
      const resolver = new YoutubeResolver(executor, undefined, {
        audioFetch: (() =>
          Promise.resolve(
            new Response(null, { status: Date.now() < servedAt ? 403 : 206 }),
          )) as unknown as typeof fetch,
        daemonFetch: (() =>
          Promise.resolve(
            Response.json({
              available_at: Date.now() / 1_000 + 10,
              url: "https://daemon.example/audio",
            }),
          )) as unknown as typeof fetch,
        daemonUrl: "http://127.0.0.1:8765",
      });
      let done = false;
      const pending = resolver
        .getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc")
        .finally(() => (done = true));
      await vi.advanceTimersByTimeAsync(7_900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(400);
      await expect(pending).resolves.toBe("https://daemon.example/audio");
      expect(executor.calls).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a refused fast-path URL for the daemon at once", async () => {
    (fetchInnertubePlayerAudioUrl as Mock).mockResolvedValueOnce({
      audioUrl: "https://media.example/refused",
      client: "visionos",
    });
    const audioFetch = vi.fn(() =>
      Promise.resolve(new Response(null, { status: 403 })),
    );
    const resolver = new YoutubeResolver(new FakeExecutor(""), undefined, {
      audioFetch: audioFetch as unknown as typeof fetch,
      daemonFetch: (() =>
        Promise.resolve(
          Response.json({ url: "https://daemon.example/audio" }),
        )) as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });
    await expect(
      resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc"),
    ).resolves.toBe("https://daemon.example/audio");
    expect(audioFetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "RDXFkzRNyygfk",
      "https://www.youtube.com/watch?v=XFkzRNyygfk&list=RDXFkzRNyygfk",
    ],
    ["PL123", "https://www.youtube.com/playlist?list=PL123"],
  ])("opens playlist %s at the address YouTube lists it", async (id, url) => {
    const run = vi.fn((args: readonly string[]) =>
      Promise.resolve(args.length > 0 ? '{"entries":[]}' : ""),
    );
    await new YoutubeResolver({ run }).expandPlaylist(
      { id, type: "playlist" },
      5,
    );
    expect(run.mock.calls[0]?.[0].at(-1)).toBe(url);
  });

  it("asks the daemon at once while the fast path keeps failing", async () => {
    (fetchInnertubePlayerAudioUrl as Mock)
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(new Promise(() => {}));
    const resolver = new YoutubeResolver(new FakeExecutor(""), undefined, {
      daemonFetch: (() =>
        Promise.resolve(
          Response.json({ url: "https://daemon.example/audio" }),
        )) as unknown as typeof fetch,
      daemonUrl: "http://127.0.0.1:8765",
    });
    await resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abc");
    const startedAt = Date.now();
    await resolver.getAudioUrlFromUrl("https://www.youtube.com/watch?v=abd");
    expect(Date.now() - startedAt).toBeLessThan(600);
  });

  it("accepts a format with picture when there is no audio-only one", async () => {
    const executor = new FakeExecutor("https://media.example/audio");
    await new YoutubeResolver(executor).getAudioUrlFromUrl(
      "https://www.youtube.com/watch?v=abc",
    );
    const call = executor.calls[0]!;
    expect(call[call.indexOf("--format") + 1]).toMatch(
      /^251\/bestaudio.*\/18\//,
    );
  });

  it("skips web_safari when web_embedded succeeds on first try", async () => {
    const players: Array<string | undefined> = [];
    const executor: YtDlpExecutor = {
      run: (
        _argumentsList: readonly string[],
        _timeoutMs?: number,
        _priority?: YtDlpJobPriority,
        _signal?: AbortSignal,
        playerClient?: YoutubePlayerClient,
      ) => {
        players.push(playerClient);
        return Promise.resolve("https://media.example/audio\n");
      },
    };

    await expect(
      new YoutubeResolver(executor).getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      ),
    ).resolves.toBe("https://media.example/audio");
    expect(players).toEqual(["web_embedded"]);
  });

  it("throws the last error when every player client fails", async () => {
    const executor: YtDlpExecutor = {
      run: (
        _argumentsList: readonly string[],
        _timeoutMs?: number,
        _priority?: YtDlpJobPriority,
        _signal?: AbortSignal,
        playerClient?: YoutubePlayerClient,
      ) =>
        playerClient === "web_safari"
          ? Promise.reject(new Error("yt-dlp exited with code 2: nope"))
          : Promise.reject(new Error("yt-dlp exited with code 1: boom")),
    };

    await expect(
      new YoutubeResolver(executor).getAudioUrlFromUrl(
        "https://www.youtube.com/watch?v=abc",
      ),
    ).rejects.toThrow("yt-dlp exited with code 2: nope");
  });

  it("logs the resolved client with durationMs and attemptCount", async () => {
    const executor: YtDlpExecutor = {
      run: (
        _argumentsList: readonly string[],
        _timeoutMs?: number,
        _priority?: YtDlpJobPriority,
        _signal?: AbortSignal,
        playerClient?: YoutubePlayerClient,
      ) =>
        playerClient === "web_embedded"
          ? Promise.resolve("https://media.example/audio\n")
          : Promise.reject(new Error("nope")),
    };
    const logger = {
      error: vi.fn(),
      warn: vi.fn(),
      info: vi.fn(),
      debug: vi.fn(),
    };

    await new YoutubeResolver(executor, logger).getAudioUrlFromUrl(
      "https://www.youtube.com/watch?v=abc",
    );

    expect(logger.info).toHaveBeenCalledTimes(1);
    const call = logger.info.mock.calls[0] as [
      { winner: string; durationMs: number; attemptCount: number },
      string,
    ];
    expect(call[1]).toBe("Audio URL resolved");
    expect(call[0].winner).toBe("web_embedded");
    expect(typeof call[0].durationMs).toBe("number");
    expect(call[0].attemptCount).toBe(1);
  });

  it("expands a YouTube playlist without resolving audio", async () => {
    const executor = new FakeExecutor(
      '{"playlist_count":3,"entries":[{"id":"p1","title":"Track One","url":"https://www.youtube.com/watch?v=p1"},{"id":"p2","title":"Track Two","url":"https://www.youtube.com/watch?v=p2"}]}',
    );
    const resolver = new YoutubeResolver(executor);

    await expect(
      resolver.expandPlaylist({ id: "PL123", type: "playlist" }, 100),
    ).resolves.toEqual({
      total: 3,
      tracks: [
        {
          id: "p1",
          title: "Track One",
          webpageUrl: "https://www.youtube.com/watch?v=p1",
        },
        {
          id: "p2",
          title: "Track Two",
          webpageUrl: "https://www.youtube.com/watch?v=p2",
        },
      ],
    });
    expect(executor.calls[0]).toContain("--flat-playlist");
    expect(executor.calls[0]).not.toContain("--format");
    expect(executor.calls[0]).toEqual(
      expect.arrayContaining([
        "--playlist-end",
        "100",
        "https://www.youtube.com/playlist?list=PL123",
      ]),
    );
  });

  it("rejects expanding a video as a playlist", async () => {
    await expect(
      new YoutubeResolver(new FakeExecutor("{}")).expandPlaylist(
        { id: "v1", type: "video" },
        100,
      ),
    ).rejects.toThrow("video cannot be expanded");
  });

  it("calls onSearchMetrics with scores and candidate counts", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"w1","title":"Song Official Video","webpage_url":"https://www.youtube.com/watch?v=w1"},{"id":"w2","title":"Song Live Cover","webpage_url":"https://www.youtube.com/watch?v=w2"}]}',
    );
    const onSearchMetrics = vi.fn();
    const resolver = new YoutubeResolver(executor, undefined, {
      onSearchMetrics,
    });

    await resolver.search("song");

    expect(onSearchMetrics).toHaveBeenCalledTimes(1);
    const m: {
      query: string;
      winnerScore: number;
      topScores: number[];
      candidatesCount: number;
      rankedCount: number;
      durationMs: number;
    } = onSearchMetrics.mock.calls[0]![0] as never;
    expect(m.query).toBe("song");
    expect(typeof m.winnerScore).toBe("number");
    expect(Array.isArray(m.topScores)).toBe(true);
    expect(m.topScores.length).toBeLessThanOrEqual(3);
    expect(typeof m.candidatesCount).toBe("number");
    expect(typeof m.rankedCount).toBe("number");
    expect(typeof m.durationMs).toBe("number");
  });

  it("does not call onSearchMetrics when no candidates rank above threshold", async () => {
    const executor = new FakeExecutor(
      '{"entries":[{"id":"junk","title":"completely unrelated garbage","webpage_url":"https://www.youtube.com/watch?v=junk"}]}',
    );
    const onSearchMetrics = vi.fn();
    const resolver = new YoutubeResolver(executor, undefined, {
      onSearchMetrics,
    });

    await expect(resolver.search("duki rockstar")).rejects.toThrow();

    expect(onSearchMetrics).not.toHaveBeenCalled();
  });
});

describe("YtDlpJobQueue", () => {
  it("reserves a slot for playback while metadata jobs share the remaining capacity", async () => {
    const order: string[] = [];
    const releases: Array<() => void> = [];
    const queue = new YtDlpJobQueue(
      async (label: string) => {
        order.push(label);
        await new Promise<void>((resolve) => releases.push(resolve));
        return label;
      },
      { maxConcurrentJobs: 2 },
    );

    const first = queue.run("metadata-1", "metadata");
    const second = queue.run("metadata-2", "metadata");
    const playback = queue.run("playback", "playback");
    await new Promise((resolve) => setImmediate(resolve));

    expect(order).toEqual(["metadata-1", "playback"]);
    releases.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["metadata-1", "playback", "metadata-2"]);
    releases.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["metadata-1", "playback", "metadata-2"]);
    releases.shift()?.();

    await expect(Promise.all([first, second, playback])).resolves.toEqual([
      "metadata-1",
      "metadata-2",
      "playback",
    ]);
  });

  it("starts a playback job immediately while a metadata job is in flight", async () => {
    const order: string[] = [];
    const releases: Array<() => void> = [];
    const queue = new YtDlpJobQueue(async (label: string) => {
      order.push(label);
      await new Promise<void>((resolve) => releases.push(resolve));
      return label;
    });

    const metadata = queue.run("metadata-1", "metadata");
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["metadata-1"]);

    const playback = queue.run("playback", "playback");
    await new Promise((resolve) => setImmediate(resolve));
    expect(order).toEqual(["metadata-1", "playback"]);

    releases.shift()?.();
    releases.shift()?.();
    await expect(Promise.all([metadata, playback])).resolves.toEqual([
      "metadata-1",
      "playback",
    ]);
  });

  it("rejects jobs beyond the saturation cap with a friendly error", async () => {
    const releases: Array<() => void> = [];
    const queue = new YtDlpJobQueue(
      async (label: string) => {
        await new Promise<void>((resolve) => releases.push(resolve));
        return label;
      },
      { maxConcurrentJobs: 1, maxQueuedJobs: 2 },
    );

    const accepted = [
      queue.run("job-0", "metadata"),
      queue.run("job-1", "metadata"),
      queue.run("job-2", "metadata"),
    ];
    const over = queue.run("overflow", "metadata");

    expect(releases).toHaveLength(1);
    await expect(over).rejects.toThrow("saturado");

    for (let i = 0; i < 3; i++) {
      releases.shift()?.();
      await new Promise((resolve) => setImmediate(resolve));
    }
    await expect(Promise.all(accepted)).resolves.toHaveLength(3);
  });

  it("rejects an already-aborted job without running it", async () => {
    const execute = vi.fn((label: string) => Promise.resolve(label));
    const queue = new YtDlpJobQueue(execute);
    const controller = new AbortController();
    controller.abort();

    await expect(
      queue.run("job", "metadata", controller.signal),
    ).rejects.toThrow(YTDLP_ABORT_ERROR);
    expect(execute).not.toHaveBeenCalled();
  });

  it("drops queued jobs whose signal is aborted while waiting", async () => {
    const order: string[] = [];
    const releases: Array<() => void> = [];
    const queue = new YtDlpJobQueue(
      async (label: string) => {
        order.push(label);
        await new Promise<void>((resolve) => releases.push(resolve));
        return label;
      },
      { maxConcurrentJobs: 1 },
    );

    const first = queue.run("first", "metadata");
    const controller = new AbortController();
    const doomed = queue.run("doomed", "metadata", controller.signal);
    const third = queue.run("third", "metadata");
    const doomedExpectation = expect(doomed).rejects.toThrow(YTDLP_ABORT_ERROR);
    await new Promise((resolve) => setImmediate(resolve));

    controller.abort();
    releases.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));

    expect(order).toEqual(["first", "third"]);
    await doomedExpectation;
    releases.shift()?.();
    await expect(Promise.all([first, third])).resolves.toEqual([
      "first",
      "third",
    ]);
  });

  it("metrics returns zeroed values at init", () => {
    const queue = new YtDlpJobQueue((x: string) => Promise.resolve(x));
    const m = queue.metrics();
    expect(m.active).toBe(0);
    expect(m.queued).toBe(0);
    expect(m.totalRuns).toBe(0);
  });

  it("metrics reflects active and queued during execution", async () => {
    let resolve!: () => void;
    const queue = new YtDlpJobQueue(async () => {
      await new Promise<void>((r) => {
        resolve = r;
      });
      return "done";
    });

    const job = queue.run("a", "metadata");
    await new Promise((r) => setImmediate(r));

    const m1 = queue.metrics();
    expect(m1.active).toBe(1);
    expect(m1.queued).toBe(0);
    expect(m1.totalRuns).toBe(1);

    resolve();
    await job;
    await new Promise((r) => setImmediate(r));

    const m2 = queue.metrics();
    expect(m2.active).toBe(0);
    expect(m2.totalRuns).toBe(1);
  });

  it("totalRuns increments for each executed job", async () => {
    const releases: Array<() => void> = [];
    const queue = new YtDlpJobQueue(async (label: string) => {
      await new Promise<void>((r) => releases.push(r));
      return label;
    });

    const job1 = queue.run("a", "metadata");
    const job2 = queue.run("b", "metadata");

    await new Promise((r) => setImmediate(r));
    releases.shift()?.();
    await new Promise((r) => setImmediate(r));
    releases.shift()?.();
    await new Promise((r) => setImmediate(r));

    await Promise.all([job1, job2]);

    expect(queue.metrics().totalRuns).toBe(2);
  });

  it("active and queued are never negative", async () => {
    const queue = new YtDlpJobQueue((x: string) => Promise.resolve(x));
    const job = queue.run("a", "metadata");
    await job;
    const m = queue.metrics();
    expect(m.active).toBeGreaterThanOrEqual(0);
    expect(m.queued).toBeGreaterThanOrEqual(0);
  });

  it("totalRuns increments on execution error", async () => {
    const queue = new YtDlpJobQueue(() => {
      throw new Error("boom");
    });
    await expect(queue.run("a", "metadata")).rejects.toThrow("boom");
    expect(queue.metrics().totalRuns).toBe(1);
  });

  it("totalRuns does not increment for pre-execution abort", async () => {
    const queue = new YtDlpJobQueue((x: string) => Promise.resolve(x));
    const controller = new AbortController();
    controller.abort();
    await expect(queue.run("a", "metadata", controller.signal)).rejects.toThrow(
      YTDLP_ABORT_ERROR,
    );
    expect(queue.metrics().totalRuns).toBe(0);
  });

  it("active and queued end at 0 after all jobs complete", async () => {
    const queue = new YtDlpJobQueue((x: string) => Promise.resolve(x));
    await queue.run("a", "metadata");
    await queue.run("b", "playback");
    await queue.run("c", "metadata");
    const m = queue.metrics();
    expect(m.active).toBe(0);
    expect(m.queued).toBe(0);
  });
});

describe("runYtDlpCommand", () => {
  it("resolves with the child stdout on a clean exit", async () => {
    await expect(
      runYtDlpCommand(
        process.execPath,
        ["-e", "process.stdout.write('hello')"],
        { timeoutMs: 5_000 },
      ),
    ).resolves.toBe("hello");
  });

  it("rejects when the child exits with a non-zero code", async () => {
    await expect(
      runYtDlpCommand(
        process.execPath,
        ["-e", "process.stderr.write('boom'); process.exit(3)"],
        { timeoutMs: 5_000 },
      ),
    ).rejects.toThrow("yt-dlp exited with code 3: boom");
  });

  it("kills a running child when the signal aborts", async () => {
    const controller = new AbortController();
    const pending = runYtDlpCommand(
      process.execPath,
      ["-e", "setInterval(() => {}, 25)"],
      { signal: controller.signal, timeoutMs: 60_000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    controller.abort();

    await expect(pending).rejects.toThrow(YTDLP_ABORT_ERROR);
  });

  it("rejects when the child exceeds the timeout", async () => {
    const pending = runYtDlpCommand(
      process.execPath,
      ["-e", "setInterval(() => {}, 25)"],
      { timeoutMs: 200 },
    );

    await expect(pending).rejects.toThrow("yt-dlp timed out after 200ms");
  });

  it("does not kill a child that runs longer than the abort grace period", async () => {
    await expect(
      runYtDlpCommand(
        process.execPath,
        ["-e", "setTimeout(() => process.stdout.write('slow-ok'), 400)"],
        { abortGraceMs: 100, timeoutMs: 5_000 },
      ),
    ).resolves.toBe("slow-ok");
  });
});
