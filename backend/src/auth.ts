// Auth: short-lived JWT carrying the user id. Dev login creates users on the fly.
// Issued by every login method in routes/auth.ts (dev-login, Telegram, Google, phone OTP; PRD §2.2).
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { activeBan } from "./moderation/bans.js";

export interface AuthUser {
  id: string;
  username: string;
}

export function signToken(user: AuthUser) {
  return jwt.sign({ sub: user.id, username: user.username }, config.JWT_SECRET, { expiresIn: "30d" });
}

export function verifyToken(token: string): AuthUser | null {
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as { sub: string; username: string };
    return { id: p.sub, username: p.username };
  } catch {
    return null;
  }
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Attaches req.user when a valid Bearer token is present. A banned user gets 403 `banned` (+ until, reason). */
export function authOptional(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (h?.startsWith("Bearer ")) req.user = verifyToken(h.slice(7)) ?? undefined;
  const ban = req.user ? activeBan(req.user.id) : null;
  if (ban) return res.status(403).json({ error: "banned", until: ban.until, reason: ban.reason });
  next();
}

export function authRequired(req: Request, res: Response, next: NextFunction) {
  authOptional(req, res, () => {
    if (!req.user) return res.status(401).json({ error: "unauthorized" });
    next();
  });
}
