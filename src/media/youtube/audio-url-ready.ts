const POLL_MS = 100;
// Measured on six songs: YouTube served each URL 2.9 to 3.6 s after issuing
// it, with 1.8 to 2.9 s of the announced wait left. Asking before that only
// adds requests, so the polls are saved for when they can succeed.
const EARLY_SERVE_MS = 3_200;
const MAX_QUIET_MS = 2_000;
// yt-dlp counts whole seconds of the preroll slot; YouTube has always served
// the URL before that moment, so a little past it something else is wrong.
const GRACE_MS = 1_000;
const REQUEST_TIMEOUT_MS = 2_000;

export interface AudioUrlReadyOptions {
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
}

/**
 * Waits until YouTube serves a fresh audio URL. The embedded player's URLs
 * answer 403 for a few seconds after they are issued, as long as the preroll
 * slot lasts; ffmpeg took that for a dead link, and either lost seconds
 * between retries or threw a good URL away and started over. Returns the
 * time waited. On a timeout the caller still gets to try the URL.
 */
export async function waitUntilServed(
  url: string,
  availableAtMs: number,
  options: AudioUrlReadyOptions = {},
): Promise<number> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const startedAt = Date.now();
  let pauseMs = Math.min(
    MAX_QUIET_MS,
    Math.max(POLL_MS, availableAtMs - startedAt - EARLY_SERVE_MS),
  );
  while (
    options.signal?.aborted !== true &&
    Date.now() < availableAtMs + GRACE_MS
  ) {
    if ((await status(url, fetchImpl, options.signal)) !== 403) break;
    await pause(pauseMs, options.signal);
    pauseMs = POLL_MS;
  }
  return Date.now() - startedAt;
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });
}

/**
 * True when YouTube already refuses a URL it has just handed out. The fast
 * path gets such URLs now and then; ffmpeg spent about three seconds retrying
 * each one. An unclear answer counts as usable: ffmpeg finds out.
 */
export async function isRefused(
  url: string,
  options: AudioUrlReadyOptions = {},
): Promise<boolean> {
  return (
    (await status(url, options.fetchImpl ?? fetch, options.signal)) === 403
  );
}

async function status(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<number | undefined> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      headers: { range: "bytes=0-1" },
      signal:
        signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
    await response.body?.cancel();
    return response.status;
  } catch {
    return undefined;
  }
}
