import { describe, expect, it } from "vitest";

import { ChannelFeed } from "../src/adapters/ts3/channel-feed.js";

// Lines as a TeamSpeak 3.13 server sent them, shortened.
describe("ChannelFeed", () => {
  it("reads the login list and follows every change", () => {
    const feed = new ChannelFeed();
    feed.apply(
      "channellist cid=1 cpid=0 channel_name=Default\\sChannel channel_order=0 channel_topic|cid=2 cpid=1 channel_name=a\\pb channel_order=0",
    );
    feed.apply("channellistfinished");
    feed.apply(
      "notifychannelcreated cid=3 cpid=2 channel_name=Sub channel_order=0 invokerid=2",
    );
    expect(feed.list()).toEqual([
      { cid: 1, name: "Default Channel", order: 0 },
      { cid: 2, name: "a|b", order: 0, parentCid: 1 },
      { cid: 3, name: "Sub", order: 0, parentCid: 2 },
    ]);

    feed.apply("notifychanneledited cid=2 reasonid=10 channel_name=Renamed");
    feed.apply("notifychannelmoved cid=3 cpid=0 order=1 reasonid=1");
    feed.apply("notifychanneldeleted invokerid=2 cid=1");
    expect(feed.list()).toEqual([
      { cid: 2, name: "Renamed", order: 0, parentCid: 1 },
      { cid: 3, name: "Sub", order: 1 },
    ]);

    feed.reset();
    expect(feed.list()).toEqual([]);
  });

  it("ignores other lines and rows without an id or a name", () => {
    const feed = new ChannelFeed();
    feed.apply("notifychannelgrouplist cgid=1 name=Admin");
    feed.apply("notifychanneledited cid=8 channel_topic=x");
    feed.apply("channellist cid=x channel_name=Bad");
    feed.apply("");
    expect(feed.list()).toEqual([]);
  });
});
