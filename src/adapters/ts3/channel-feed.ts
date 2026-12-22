import { unescapeParam } from "./params.js";

export interface FeedChannel {
  readonly cid: number;
  readonly name: string;
  readonly parentCid?: number;
  readonly order?: number;
}

const LINE_NAMES = new Set([
  "channellist",
  "notifychannelcreated",
  "notifychanneledited",
  "notifychannelmoved",
  "notifychanneldeleted",
]);

/**
 * The channel tree as the server pushes it: complete during login, then one
 * notice per change. Voice clients cannot ask for the list, and probing
 * `channelinfo` id by id used up the flood allowance of a bot without
 * special permissions, so the server refused its chat replies.
 */
export class ChannelFeed {
  readonly #channels = new Map<number, FeedChannel>();

  /** A new login sends the whole list again. */
  reset(): void {
    this.#channels.clear();
  }

  list(): readonly FeedChannel[] {
    return [...this.#channels.values()];
  }

  apply(line: string): void {
    const space = line.indexOf(" ");
    const name = line.slice(0, space);
    if (space < 0 || !LINE_NAMES.has(name)) return;
    for (const row of line.slice(space + 1).split("|")) {
      const params = parseRow(row);
      const cid = Number(params.get("cid"));
      if (!Number.isSafeInteger(cid) || cid <= 0) continue;
      if (name === "notifychanneldeleted") this.#channels.delete(cid);
      else this.#merge(cid, params);
    }
  }

  // An edit carries only what changed.
  #merge(cid: number, params: ReadonlyMap<string, string>): void {
    const known = this.#channels.get(cid);
    const name = params.get("channel_name") ?? known?.name;
    if (name === undefined || name.length === 0) return;
    const parentCid = numberOf(params.get("cpid")) ?? known?.parentCid;
    const order =
      numberOf(params.get("channel_order") ?? params.get("order")) ??
      known?.order;
    this.#channels.set(cid, {
      cid,
      name,
      ...(parentCid === undefined || parentCid === 0 ? {} : { parentCid }),
      ...(order === undefined ? {} : { order }),
    });
  }
}

function parseRow(row: string): ReadonlyMap<string, string> {
  const params = new Map<string, string>();
  for (const part of row.split(" ")) {
    const eq = part.indexOf("=");
    if (eq > 0)
      params.set(part.slice(0, eq), unescapeParam(part.slice(eq + 1)));
  }
  return params;
}

function numberOf(value: string | undefined): number | undefined {
  const parsed = Number(value);
  return value !== undefined && Number.isSafeInteger(parsed) && parsed >= 0
    ? parsed
    : undefined;
}
