export interface SnapshotChannel {
  readonly cid: number;
  readonly name: string;
  readonly parentCid?: number;
  readonly order?: number;
}

export interface SnapshotClient {
  readonly clid: number;
  readonly name: string;
  readonly cid: number;
}

export interface ServerView {
  readonly version: number;
  readonly channels: readonly SnapshotChannel[];
  readonly clients: readonly SnapshotClient[];
}

export type ChannelInfoFetcher = (
  cid: number,
) => Promise<{ name?: string; parentCid?: number; order?: number } | undefined>;

/**
 * Names and places channels: from the list the server pushed when there is
 * one, otherwise with one `channelinfo` per channel asked for. Results are
 * cached; unknown channels degrade to `#cid`.
 */
export class ChannelDirectory {
  readonly #cache = new Map<number, SnapshotChannel>();

  constructor(private readonly fetchInfo: ChannelInfoFetcher) {}

  /** Takes the whole tree as the server lists it. */
  replace(channels: readonly SnapshotChannel[]): void {
    this.#cache.clear();
    for (const channel of channels) this.prime(channel);
  }

  async resolve(cid: number): Promise<SnapshotChannel> {
    const cached = this.#cache.get(cid);
    if (cached !== undefined) return cached;
    const fallback: SnapshotChannel = { cid, name: `#${cid}` };
    // Failures stay uncached: a transient `channelinfo` error must not pin
    // a `#cid` entry, or the real name would never load on retry.
    let info: Awaited<ReturnType<ChannelInfoFetcher>>;
    try {
      info = await this.fetchInfo(cid);
    } catch {
      return fallback;
    }
    if (info === undefined) return fallback;
    const name =
      info.name !== undefined && info.name.length > 0
        ? info.name
        : fallback.name;
    const entry: SnapshotChannel = {
      cid,
      name,
      ...(info.parentCid !== undefined ? { parentCid: info.parentCid } : {}),
      ...(info.order !== undefined ? { order: info.order } : {}),
    };
    this.#cache.set(cid, entry);
    return entry;
  }

  snapshot(): readonly SnapshotChannel[] {
    return [...this.#cache.values()].sort((a, b) => a.cid - b.cid);
  }

  prime(entry: SnapshotChannel): void {
    if (Number.isSafeInteger(entry.cid) && entry.cid > 0) {
      this.#cache.set(entry.cid, { ...entry });
    }
  }

  clear(): void {
    this.#cache.clear();
  }
}

export type ServerViewMode = "full" | "partial";

/**
 * In-memory mirror of the TeamSpeak server structure for the panel's live
 * server view. Seeded with a full channellist/clientlist, then patched
 * incrementally from clientEnter/clientMoved/clientLeave events. A periodic
 * full resync heals anything the events miss (channel create/delete/rename).
 */
export class ServerSnapshot {
  readonly #channels = new Map<number, SnapshotChannel>();
  readonly #clients = new Map<number, SnapshotClient>();
  #version = 0;

  get version(): number {
    return this.#version;
  }

  fullResync(
    channels: readonly SnapshotChannel[],
    clients: readonly SnapshotClient[],
  ): void {
    this.#channels.clear();
    for (const channel of channels) {
      if (Number.isSafeInteger(channel.cid) && channel.cid > 0) {
        this.#channels.set(channel.cid, { ...channel });
      }
    }
    this.#clients.clear();
    for (const client of clients) {
      if (Number.isSafeInteger(client.clid) && client.clid >= 0) {
        this.#clients.set(client.clid, { ...client });
      }
    }
    this.#version++;
  }

  applyEnter(client: SnapshotClient): void {
    if (!Number.isSafeInteger(client.clid) || client.clid < 0) return;
    this.#clients.set(client.clid, { ...client });
    this.#version++;
  }

  applyMove(clid: number, targetCid: number): void {
    const existing = this.#clients.get(clid);
    if (existing === undefined) return;
    this.#clients.set(clid, { ...existing, cid: targetCid });
    this.#version++;
  }

  applyLeave(clid: number): void {
    if (this.#clients.delete(clid)) this.#version++;
  }

  setChannels(channels: readonly SnapshotChannel[]): void {
    this.#channels.clear();
    for (const channel of channels) {
      if (Number.isSafeInteger(channel.cid) && channel.cid > 0) {
        this.#channels.set(channel.cid, { ...channel });
      }
    }
    this.#version++;
  }

  toJSON(): ServerView {
    return {
      version: this.#version,
      channels: [...this.#channels.values()].sort((a, b) => a.cid - b.cid),
      clients: [...this.#clients.values()].sort((a, b) => a.clid - b.clid),
    };
  }
}
