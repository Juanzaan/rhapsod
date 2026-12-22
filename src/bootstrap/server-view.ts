import type { Ts3Connection } from "../adapters/ts3/ts3-connection.js";
import {
  ChannelDirectory,
  ServerSnapshot,
  type ServerView,
  type ServerViewMode,
} from "../application/server-snapshot.js";
import type { MinimalLogger } from "../observability/logger.js";

type ServerViewConnection = Pick<
  Ts3Connection,
  "getChannelInfo" | "listClients" | "pushedChannels"
>;

/**
 * Keeps the panel's server view in sync with TeamSpeak. The channels come
 * from the list the server pushes; if none came, the view shows only the
 * channels clients sit in, one `channelinfo` each.
 */
export class ServerViewSync {
  readonly snapshot = new ServerSnapshot();
  readonly #directory: ChannelDirectory;
  readonly #connection: ServerViewConnection;
  readonly #logger: MinimalLogger;
  #mode: ServerViewMode = "partial";

  constructor(connection: ServerViewConnection, logger: MinimalLogger) {
    this.#connection = connection;
    this.#logger = logger;
    this.#directory = new ChannelDirectory(async (cid) => {
      try {
        const info = await connection.getChannelInfo(cid);
        const name = info["channel_name"];
        // A missing channel surfaces as an error (swallowed to {}) or an
        // empty row: without a name the cid does not exist, so report it as
        // unknown instead of caching a `#cid` phantom entry.
        if (name === undefined || name.length === 0) return undefined;
        // channellist uses `pid`, channelinfo uses `cpid`.
        const pid = Number(info["cpid"] ?? info["pid"] ?? Number.NaN);
        const order = Number(info["channel_order"] ?? Number.NaN);
        return {
          name,
          ...(Number.isSafeInteger(pid) && pid > 0 ? { parentCid: pid } : {}),
          ...(Number.isSafeInteger(order) ? { order } : {}),
        };
      } catch {
        return undefined;
      }
    });
  }

  get mode(): ServerViewMode {
    return this.#mode;
  }

  toJSON(): ServerView {
    return this.snapshot.toJSON();
  }

  /** Resolves a channel a client just entered or moved to. */
  async ensureChannel(cid: number): Promise<void> {
    this.#readPushed();
    await this.#directory.resolve(cid);
    this.snapshot.setChannels(this.#directory.snapshot());
  }

  async resync(): Promise<void> {
    try {
      const pushed = this.#readPushed();
      const clients = await this.#connection.listClients();
      // Map explicitly: uids and groups must never reach the panel payload.
      const mapped = clients.map((client) => ({
        clid: client.clid,
        name: client.name,
        cid: client.cid,
      }));
      const cids = [...new Set(mapped.map((client) => client.cid))];
      const visible = await Promise.all(
        cids.map((cid) => this.#directory.resolve(cid)),
      );
      this.#mode = pushed ? "full" : "partial";
      this.snapshot.fullResync(
        pushed ? this.#directory.snapshot() : visible,
        mapped,
      );
    } catch (error) {
      this.#logger.debug({ err: error }, "Server view resync failed");
    }
  }

  #readPushed(): boolean {
    const channels = this.#connection.pushedChannels();
    if (channels.length === 0) return false;
    this.#directory.replace(channels);
    return true;
  }
}
