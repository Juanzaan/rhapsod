const POLL_MS = 250;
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
  while (
    options.signal?.aborted !== true &&
    Date.now() < availableAtMs + GRACE_MS
  ) {
    if ((await status(url, fetchImpl, options.signal)) !== 403) break;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return Date.now() - startedAt;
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
