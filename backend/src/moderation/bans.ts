// Active bans, cached in memory so the auth middleware and the socket handshake can check them synchronously.
// Loaded on boot and refreshed every BAN_SYNC_MS (bans made by another process / instance show up then);
// bans and unbans made through this process update the cache at once (see moderation.ts).
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db, schema } from "../db/index.js";

export interface ActiveBan {
  /** Epoch ms; null = permanent. */
  until: number | null;
  reason: string;
}

const BAN_SYNC_MS = 30_000;
const bans = new Map<string, ActiveBan>();

/** The user's ban if it is still in force (expired temporary bans are dropped lazily). */
export function activeBan(userId: string): ActiveBan | null {
  const b = bans.get(userId);
  if (!b) return null;
  if (b.until !== null && b.until <= Date.now()) {
    bans.delete(userId);
    return null;
  }
  return b;
}

/** Bumped by setBan so a refresh that read the table before the change doesn't overwrite it. */
let version = 0;

export function setBan(userId: string, ban: ActiveBan | null) {
  version++;
  if (ban) bans.set(userId, ban);
  else bans.delete(userId);
}

/** Active ban rows: kind ban, not lifted, permanent or ending in the future. */
export const activeBanWhere = () => {
  const S = schema.userSanctions;
  return and(eq(S.kind, "ban"), isNull(S.liftedAt), or(isNull(S.until), gt(S.until, new Date())));
};

/** Reloads every active ban from the database. */
export async function refreshBans() {
  const S = schema.userSanctions;
  const v = version;
  const rows = await db.select({ userId: S.userId, until: S.until, reason: S.reason }).from(S).where(activeBanWhere());
  if (v !== version) return; // a ban / unban happened meanwhile; the next sync picks everything up
  const next = new Map<string, ActiveBan>();
  for (const r of rows) {
    const until = r.until ? r.until.getTime() : null;
    const prev = next.get(r.userId);
    // Several active bans (shouldn't happen, a new ban lifts the old one): the longest wins.
    if (!prev || (prev.until !== null && (until === null || until > prev.until))) next.set(r.userId, { until, reason: r.reason });
  }
  bans.clear();
  for (const [k, v] of next) bans.set(k, v);
}

let timer: NodeJS.Timeout | null = null;
export function startBanSync() {
  void refreshBans().catch((e) => console.error("bans", e));
  timer ??= setInterval(() => void refreshBans().catch((e) => console.error("bans", e)), BAN_SYNC_MS);
  timer.unref();
}
