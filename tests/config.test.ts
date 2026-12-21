import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parse } from "dotenv";
import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  // The manual install copies this file as is; an empty optional key in it
  // stopped the first start.
  it("accepts .env.example unchanged", () => {
    const template = parse(
      readFileSync(join(import.meta.dirname, "..", ".env.example")),
    );
    const config = loadConfig(template);
    expect(config.RHAPSOD_TS3_CHANNEL_ID).toBeUndefined();
    expect(config.RHAPSOD_PANEL_ENABLED).toBe(false);
  });

  it("loads a minimal TeamSpeak configuration", () => {
    const config = loadConfig({ RHAPSOD_TS3_HOST: "ts.example.com" });
    expect(config).toMatchObject({
      RHAPSOD_LOG_LEVEL: "info",
      RHAPSOD_LOG_RETENTION_DAYS: 14,
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_TS3_NICKNAME: "Rhapsod",
      RHAPSOD_TS3_PORT: 9987,
      RHAPSOD_TS3_CONNECT_TIMEOUT_SECONDS: 180,
      RHAPSOD_OPUS_BITRATE: 128000,
      RHAPSOD_OPUS_COMPLEXITY: 10,
      RHAPSOD_OPUS_PACKET_LOSS_PERCENT: 0,
      RHAPSOD_LOUDNESS_TARGET_LUFS: -14,
      RHAPSOD_YTDLP_PATH: "yt-dlp",
      RHAPSOD_MAX_CONCURRENT_COMMANDS: 3,
      RHAPSOD_MAX_QUEUE_TRACKS: 200,
      RHAPSOD_MAX_TRACKS_PER_USER: 100,
    });
    expect(config.RHAPSOD_YTDLP_COOKIES_PATH).toBeUndefined();
    expect(config.RHAPSOD_MAX_CONCURRENT_YTDLP_JOBS).toBeUndefined();
    expect(config.RHAPSOD_FFMPEG_PATH).toBeUndefined();
    expect(config.RHAPSOD_FFMPEG_USER_AGENT).toBeUndefined();
    expect(config.RHAPSOD_WARP_PROXY).toBeUndefined();
    expect(config.RHAPSOD_FFPROBE_PATH).toBeUndefined();
    expect(config.RHAPSOD_ADMIN_UIDS).toBe("");
    expect(config.RHAPSOD_DATA_DIR).toBe("./data");
  });

  it("leaves the instance id unset by default and validates it", () => {
    const bare = loadConfig({ RHAPSOD_TS3_HOST: "ts.example.com" });
    expect(bare.RHAPSOD_INSTANCE_ID).toBeUndefined();
    const empty = loadConfig({
      RHAPSOD_INSTANCE_ID: "",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });
    expect(empty.RHAPSOD_INSTANCE_ID).toBeUndefined();
    const named = loadConfig({
      RHAPSOD_INSTANCE_ID: "blue-2",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });
    expect(named.RHAPSOD_INSTANCE_ID).toBe("blue-2");
    expect(() =>
      loadConfig({
        RHAPSOD_INSTANCE_ID: "Blue Bot!",
        RHAPSOD_TS3_HOST: "ts.example.com",
      }),
    ).toThrow();
  });

  it("loads the optional WARP proxy egress", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_WARP_PROXY: "socks5h://127.0.0.1:40000",
    });
    expect(config.RHAPSOD_WARP_PROXY).toBe("socks5h://127.0.0.1:40000");
  });

  it("loads optional FFmpeg probe settings", () => {
    const config = loadConfig({
      RHAPSOD_FFMPEG_USER_AGENT: "Rhapsod/1.0",
      RHAPSOD_FFPROBE_PATH: "/usr/bin/ffprobe",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });
    expect(config.RHAPSOD_FFMPEG_USER_AGENT).toBe("Rhapsod/1.0");
    expect(config.RHAPSOD_FFPROBE_PATH).toBe("/usr/bin/ffprobe");
  });

  it("loads log retention settings", () => {
    const config = loadConfig({
      RHAPSOD_LOG_RETENTION_DAYS: "30",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });
    expect(config.RHAPSOD_LOG_RETENTION_DAYS).toBe(30);
  });

  it("loads configured admin uids", () => {
    const config = loadConfig({
      RHAPSOD_ADMIN_UIDS: "UID1,UID2",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });
    expect(config.RHAPSOD_ADMIN_UIDS).toBe("UID1,UID2");
  });

  it("loads the optional yt-dlp concurrency limit", () => {
    const config = loadConfig({
      RHAPSOD_MAX_CONCURRENT_YTDLP_JOBS: "3",
      RHAPSOD_TS3_HOST: "ts.example.com",
    });

    expect(config.RHAPSOD_MAX_CONCURRENT_YTDLP_JOBS).toBe(3);
  });

  it("rejects invalid voice ports", () => {
    expect(() =>
      loadConfig({
        RHAPSOD_TS3_HOST: "ts.example.com",
        RHAPSOD_TS3_PORT: "70000",
      }),
    ).toThrow();
  });

  it("normalizes empty secrets to undefined", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_TS3_PASSWORD: "",
    });
    expect(config.RHAPSOD_TS3_PASSWORD).toBeUndefined();
  });

  it("loads the optional yt-dlp extractor args", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_YTDLP_EXTRACTOR_ARGS:
        "youtube:po_token_uri=http://localhost:4416",
    });
    expect(config.RHAPSOD_YTDLP_EXTRACTOR_ARGS).toBe(
      "youtube:po_token_uri=http://localhost:4416",
    );
  });

  it("normalizes empty extractor args to undefined", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_YTDLP_EXTRACTOR_ARGS: "",
    });
    expect(config.RHAPSOD_YTDLP_EXTRACTOR_ARGS).toBeUndefined();
  });

  it("loads the optional yt-dlp daemon URL", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_YTDLP_DAEMON_URL: "http://127.0.0.1:8765",
    });
    expect(config.RHAPSOD_YTDLP_DAEMON_URL).toBe("http://127.0.0.1:8765");
  });

  it("normalizes an empty daemon URL to undefined", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_YTDLP_DAEMON_URL: "",
    });
    expect(config.RHAPSOD_YTDLP_DAEMON_URL).toBeUndefined();
  });

  it("defaults RHAPSOD_VERBOSE to false", () => {
    const config = loadConfig({ RHAPSOD_TS3_HOST: "ts.example.com" });
    expect(config.RHAPSOD_VERBOSE).toBe(false);
  });

  it("parses RHAPSOD_VERBOSE=true", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_VERBOSE: "true",
    });
    expect(config.RHAPSOD_VERBOSE).toBe(true);
  });

  it("parses RHAPSOD_VERBOSE=false", () => {
    const config = loadConfig({
      RHAPSOD_TS3_HOST: "ts.example.com",
      RHAPSOD_VERBOSE: "false",
    });
    expect(config.RHAPSOD_VERBOSE).toBe(false);
  });
});
