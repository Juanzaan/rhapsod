import { describe, expect, it } from "vitest";

import {
  findInnertubeCandidates,
  searchInnertubeVideos,
} from "../src/media/youtube/innertube-search.js";

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    json: () => body,
  } as unknown as Response;
}

function searchBody(results: unknown[]): unknown {
  return {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: results,
                },
              },
            ],
          },
        },
      },
    },
  };
}

function videoRenderer(
  id: string,
  title: string,
  duration = "3:31",
  channel = "Test Channel",
): unknown {
  return {
    videoRenderer: {
      lengthText: { runs: [{ text: duration }] },
      ownerText: { runs: [{ text: channel }] },
      title: { runs: [{ text: title }] },
      videoId: id,
    },
  };
}

describe("searchInnertubeVideos", () => {
  it("parses video results with duration and channel", async () => {
    const fetchImpl = (() =>
      jsonResponse(
        200,
        searchBody([videoRenderer("abc123", "Artist - Song", "4:05", "Chan")]),
      )) as unknown as typeof fetch;
    const results = await searchInnertubeVideos("artist song", { fetchImpl });
    expect(results).toEqual([
      {
        channel: "Chan",
        durationSeconds: 245,
        id: "abc123",
        title: "Artist - Song",
      },
    ]);
  });

  it("parses hours-long durations", async () => {
    const fetchImpl = (() =>
      jsonResponse(
        200,
        searchBody([videoRenderer("x", "Live Set", "1:02:30")]),
      )) as unknown as typeof fetch;
    const results = await searchInnertubeVideos("live set", { fetchImpl });
    expect(results[0]?.durationSeconds).toBe(3750);
  });

  it("skips results without an id or title and caps the list", async () => {
    const fetchImpl = (() =>
      jsonResponse(
        200,
        searchBody([
          videoRenderer("a", "One"),
          { videoRenderer: { videoId: "b" } },
          { channelRenderer: { channelId: "c" } },
          videoRenderer("d", "Four"),
        ]),
      )) as unknown as typeof fetch;
    const results = await searchInnertubeVideos("q", {
      fetchImpl,
      maxResults: 1,
    });
    expect(results).toEqual([
      expect.objectContaining({ id: "a", title: "One" }),
    ]);
  });

  it("returns empty on HTTP errors", async () => {
    const fetchImpl = (() => jsonResponse(429, {})) as unknown as typeof fetch;
    expect(await searchInnertubeVideos("q", { fetchImpl })).toEqual([]);
  });

  it("returns empty on malformed responses", async () => {
    const fetchImpl = (() =>
      jsonResponse(200, { nope: true })) as unknown as typeof fetch;
    expect(await searchInnertubeVideos("q", { fetchImpl })).toEqual([]);
  });

  it("returns empty when the fetch throws", async () => {
    const fetchImpl = (() => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    expect(await searchInnertubeVideos("q", { fetchImpl })).toEqual([]);
  });
});

describe("search popularity fields", () => {
  it("reads views and the verified badge", async () => {
    const fetchImpl = (() =>
      Promise.resolve(
        Response.json({
          contents: {
            twoColumnSearchResultsRenderer: {
              primaryContents: {
                sectionListRenderer: {
                  contents: [
                    {
                      itemSectionRenderer: {
                        contents: [
                          {
                            videoRenderer: {
                              ownerBadges: [
                                {
                                  metadataBadgeRenderer: {
                                    style: "BADGE_STYLE_TYPE_VERIFIED_ARTIST",
                                  },
                                },
                              ],
                              title: { simpleText: "Song" },
                              videoId: "a",
                              viewCountText: { simpleText: "2,410,805 views" },
                            },
                          },
                          {
                            videoRenderer: {
                              title: { simpleText: "Live now" },
                              videoId: "b",
                              viewCountText: {
                                runs: [{ text: "53" }, { text: " watching" }],
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        }),
      )) as unknown as typeof fetch;
    expect(await searchInnertubeVideos("song", { fetchImpl })).toEqual([
      { channelVerified: true, id: "a", title: "Song", viewCount: 2_410_805 },
      { id: "b", title: "Live now" },
    ]);
  });
});

describe("findInnertubeCandidates", () => {
  const song = { id: "song", title: "Lil Yachty - Poland (Official Video)" };
  const vlog = { id: "vlog", title: "First time in Poland" };

  it("does not wait for the music search when the first one has songs", async () => {
    const found = await findInnertubeCandidates("poland lil yachty", {
      music: () => new Promise(() => undefined),
      videos: () => Promise.resolve([song]),
    });
    expect(found?.map(({ id }) => id)).toEqual(["song"]);
  });

  it("uses the music results when the first search has no songs", async () => {
    const found = await findInnertubeCandidates("poland", {
      music: () => Promise.resolve([song]),
      videos: () => Promise.resolve([vlog]),
    });
    expect(found?.map(({ id }) => id)).toEqual(["song"]);
  });

  it("drops unrelated music results and asks for the song by name", async () => {
    const queries: string[] = [];
    const found = await findInnertubeCandidates("poland", {
      music: () =>
        Promise.resolve([{ id: "chant", title: "Ramenez la coupe" }]),
      videos: (query) => {
        queries.push(query);
        return Promise.resolve(query === "poland" ? [vlog] : [song]);
      },
    });
    expect(queries).toEqual(["poland", "poland song"]);
    expect(found?.map(({ id }) => id)).toEqual(["song"]);
  });

  it("returns undefined when every search fails, so yt-dlp takes over", async () => {
    const fail = () => Promise.reject(new Error("offline"));
    expect(
      await findInnertubeCandidates("poland", { music: fail, videos: fail }),
    ).toBeUndefined();
  });
});
