import type { Request, Response } from "express";
import { z } from "zod";

/** Async route handler → 400 on zod errors, 500 (logged) on anything else. */
export const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
  fn(req, res).catch((e) => {
    if (e instanceof z.ZodError) return res.status(400).json({ error: "invalid_input", issues: e.issues });
    console.error(e);
    res.status(500).json({ error: "internal" });
  });
