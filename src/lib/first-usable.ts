/**
 * Runs attempts in order of preference and returns the first usable result.
 * The next attempt starts as soon as the previous one comes back empty or
 * fails, or once it has been running for `hedgeMs`, so one slow source does
 * not hold up the others. Resolves undefined when none is usable.
 */
export function firstUsable<T>(
  attempts: readonly (() => Promise<T | undefined>)[],
  hedgeMs: number,
): Promise<T | undefined> {
  return new Promise((resolve) => {
    let next = 0;
    let running = 0;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;

    const settle = (value: T | undefined): void => {
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const start = (): void => {
      clearTimeout(timer);
      const attempt = attempts[next];
      if (attempt === undefined) {
        if (running === 0) settle(undefined);
        return;
      }
      next++;
      running++;
      const index = next;
      if (next < attempts.length) {
        timer = setTimeout(start, hedgeMs);
        timer.unref();
      }
      void attempt()
        .catch(() => undefined)
        .then((value) => {
          running--;
          if (settled) return;
          if (value !== undefined) settle(value);
          // An older attempt that fails late must not start another one:
          // its replacement is already running.
          else if (index === next) start();
          else if (running === 0) start();
        });
    };
    start();
  });
}
