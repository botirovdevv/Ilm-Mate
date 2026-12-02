// Small in-memory sliding-window rate limiter (one process). Every limiter prunes its stale keys every minute,
// so the maps don't grow forever. Move to Redis when running more than one backend instance (HANDOFF "Scale-out").
import type { NextFunction, Request, Response } from "express";

export interface Limiter {
  /** Records a hit for `key`; returns false when the key is over its limit (the hit is not recorded then). */
  hit(key: string): boolean;
  reset(key?: string): void;
}

const all: { map: Map<string, number[]>; windowMs: number }[] = [];

export function limiter(max: number, windowMs: number): Limiter {
  const map = new Map<string, number[]>();
  all.push({ map, windowMs });
  return {
    hit(key) {
      const now = Date.now();
      const arr = (map.get(key) ?? []).filter((t) => now - t < windowMs);
      if (arr.length >= max) {
        map.set(key, arr);
        return false;
      }
      arr.push(now);
      map.set(key, arr);
      return true;
    },
    reset(key) {
      if (key === undefined) map.clear();
      else map.delete(key);
    },
  };
}

setInterval(() => {
  const now = Date.now();
  for (const { map, windowMs } of all) {
    for (const [k, arr] of map) if (!arr.some((t) => now - t < windowMs)) map.delete(k);
  }
}, 60_000).unref();

/** Tests can raise every HTTP limit with RATE_LIMIT_SCALE (e.g. 100) — smoke scripts hammer endpoints from one IP. */
const SCALE = Math.max(1, Number(process.env.RATE_LIMIT_SCALE ?? 1) || 1);

/** Express middleware: limit per logged-in user (or per IP when anonymous). 429 `too_many_requests` + Retry-After. */
export function rateLimit(max: number, windowMs: number, name = "") {
  const l = limiter(max * SCALE, windowMs);
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${name}:${req.user?.id ?? `ip:${req.ip ?? "?"}`}`;
    if (!l.hit(key)) {
      res.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: "too_many_requests" });
    }
    next();
  };
}
