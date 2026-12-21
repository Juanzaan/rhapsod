import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export const SESSION_SECONDS = SESSION_MS / 1000;

export interface PanelSessions {
  issue(): string;
  verify(token: string | undefined): boolean;
  revoke(token: string | undefined): void;
}

/**
 * Signed sign-in tokens for the panel's own login page. The key comes from
 * the panel user and password, so a restart (every deploy, every wizard
 * save) keeps people signed in while a new password signs everyone out.
 * scrypt keeps a leaked cookie from being a fast offline password test.
 */
export function createPanelSessions(
  user: string,
  password: string,
  now: () => number = Date.now,
): PanelSessions {
  const key = scryptSync(password, `rhapsod-panel-session:${user}`, 32);
  const revoked = new Map<string, number>();
  const sign = (payload: string): Buffer =>
    createHmac("sha256", key).update(payload).digest();

  /** The expiry of a token this panel signed, or undefined. */
  const signedExpiry = (token: string | undefined): number | undefined => {
    const match = /^(\d{1,15})\.([\w-]{16,64})\.([\w-]{43})$/.exec(token ?? "");
    if (match === null) return undefined;
    const signature = Buffer.from(match[3]!, "base64url");
    const expected = sign(`${match[1]}.${match[2]}`);
    if (signature.length !== expected.length) return undefined;
    return timingSafeEqual(signature, expected) ? Number(match[1]) : undefined;
  };

  return {
    issue: () => {
      const payload = `${now() + SESSION_MS}.${randomBytes(18).toString("base64url")}`;
      return `${payload}.${sign(payload).toString("base64url")}`;
    },
    verify: (token) => {
      const expiry = signedExpiry(token);
      return expiry !== undefined && expiry > now() && !revoked.has(token!);
    },
    revoke: (token) => {
      const expiry = signedExpiry(token);
      if (expiry === undefined) return;
      for (const [old, until] of revoked) {
        if (until <= now()) revoked.delete(old);
      }
      revoked.set(token!, expiry);
    },
  };
}

/**
 * Cookies ignore ports, so two bots tunneled to different local ports would
 * overwrite each other's sign-in. The port the browser used names the cookie.
 */
export function sessionCookieName(host: string | undefined): string {
  const port = /:(\d{1,5})$/.exec(host ?? "")?.[1] ?? "80";
  return `rhapsod_session_${port}`;
}
