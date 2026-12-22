import { describe, expect, it, vi } from "vitest";

import { FrameScheduler } from "../src/audio/frame-scheduler.js";

describe("FrameScheduler", () => {
  it("schedules against absolute frame deadlines", () => {
    let now = 1_000;
    const callbacks: Array<() => void> = [];
    const delays: number[] = [];
    const scheduler = new FrameScheduler({
      now: () => now,
      schedule: (callback, delay) => {
        callbacks.push(callback);
        delays.push(delay);
        return {} as NodeJS.Timeout;
      },
    });
    const onFrame = vi.fn();

    scheduler.start(onFrame);
    // The first frame leaves at once.
    expect(delays).toEqual([0]);

    now = 1_005;
    callbacks.shift()?.();
    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([0, 15]);
  });

  it("skips missed deadlines and keeps a single frame per tick", () => {
    let now = 0;
    const callbacks: Array<() => void> = [];
    const delays: number[] = [];
    const scheduler = new FrameScheduler({
      now: () => now,
      schedule: (callback, delay) => {
        callbacks.push(callback);
        delays.push(delay);
        return {} as NodeJS.Timeout;
      },
    });
    const onFrame = vi.fn();

    scheduler.start(onFrame);
    now = 95;
    callbacks.shift()?.();

    expect(onFrame).toHaveBeenCalledTimes(1);
    expect(delays).toEqual([0, 20]);
    expect(callbacks).toHaveLength(1);
  });

  it("does not emit a burst after a long stall", () => {
    let now = 0;
    const callbacks: Array<() => void> = [];
    const scheduler = new FrameScheduler({
      now: () => now,
      schedule: (callback) => {
        callbacks.push(callback);
        return {} as NodeJS.Timeout;
      },
    });
    const onFrame = vi.fn();

    scheduler.start(onFrame);
    now = 20_000;
    callbacks.shift()?.();

    expect(onFrame).toHaveBeenCalledTimes(1);
  });

  it("counts how late each tick fires and when the clock slips", () => {
    let now = 0;
    const callbacks: Array<() => void> = [];
    const scheduler = new FrameScheduler({
      now: () => now,
      schedule: (callback) => {
        callbacks.push(callback);
        return {} as NodeJS.Timeout;
      },
    });

    scheduler.start(vi.fn());
    now = 0.5; // due at 0: 0.5 ms late
    callbacks.shift()?.();
    now = 23; // due at 20: 3 ms late
    callbacks.shift()?.();
    now = 110; // due at 40: 70 ms late, drops the base
    callbacks.shift()?.();
    now = 130; // due at 130 after the slip: on time
    callbacks.shift()?.();

    expect(scheduler.timing).toEqual({
      clockSlips: 1,
      latenessCounts: [2, 0, 1, 0, 0, 0, 1],
      latenessSumMs: 73.5,
      maxLatenessMs: 70,
      ticks: 4,
    });
  });

  it("keeps the frame spacing when one track follows another", async () => {
    const sentAt: number[] = [];
    const playOne = (): Promise<void> =>
      new Promise((resolve) => {
        const scheduler = new FrameScheduler();
        scheduler.start(() => {
          sentAt.push(performance.now());
          scheduler.stop();
          resolve();
        });
      });
    await playOne();
    await playOne();
    expect(sentAt[1]! - sentAt[0]!).toBeGreaterThan(15);
  });

  it("cancels a pending frame when stopped", () => {
    const timer = {} as NodeJS.Timeout;
    const cancel = vi.fn();
    const scheduler = new FrameScheduler({
      now: () => 0,
      schedule: () => timer,
      cancel,
    });

    scheduler.start(vi.fn());
    scheduler.stop();

    expect(cancel).toHaveBeenCalledWith(timer);
  });
});
