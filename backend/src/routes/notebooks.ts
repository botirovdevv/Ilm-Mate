// REST for the AI Notebook (PRD §6.7) — mounted at /api/notebooks. Logic: src/notebooks/notebooks.ts.
import { randomUUID } from "node:crypto";
import { open, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { Router, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { and, desc, eq, ne } from "drizzle-orm";
import { authRequired } from "../auth.js";
import { config } from "../config.js";
import { db, schema } from "../db/index.js";
import { detectKind, MAX_SOURCE_CHARS } from "../notebooks/extract.js";
import {
  ask,
  copyNotebook,
  deleteSourceFiles,
  ensureUserDir,
  filePathOf,
  HttpError,
  ingest,
  makeQuiz,
  MB,
  notebookFor,
  notebookInfo,
  notebookInfos,
  recoverStuckSources,
  reserveSource,
  sourceInfo,
  SUBJECT_COLORS,
  touch,
  uploadRoot,
  usage,
} from "../notebooks/notebooks.js";
import { wrap } from "./wrap.js";

const N = schema.notebooks;
const S = schema.notebookSources;
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;
const VISIBILITY = ["private", "friends", "public"] as const;

export const notebooksRouter = Router();
notebooksRouter.use(authRequired);

void recoverStuckSources().catch((e) => console.warn("recoverStuckSources:", (e as Error).message));

/** wrap() + HttpError → status + `{ error, ...extra }`. */
const handle = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      throw e;
    }
  });

const id = (req: Request, key = "id") => String(req.params[key]);

/** GET /notebooks?scope=mine|public — my notebooks (newest change first) or other people's public ones (the catalog). */
notebooksRouter.get(
  "/",
  handle(async (req, res) => {
    const me = req.user!.id;
    const { scope, limit } = z
      .object({ scope: z.enum(["mine", "public"]).default("mine"), limit: z.coerce.number().int().min(1).max(100).default(50) })
      .parse(req.query);
    const rows = await db
      .select()
      .from(N)
      .where(scope === "mine" ? eq(N.ownerId, me) : and(eq(N.visibility, "public"), ne(N.ownerId, me)))
      .orderBy(desc(N.updatedAt))
      .limit(limit);
    res.json(await notebookInfos(rows, me));
  }),
);

notebooksRouter.get("/usage", handle(async (req, res) => res.json(await usage(req.user!.id))));

notebooksRouter.post(
  "/",
  handle(async (req, res) => {
    const body = z
      .object({ title: z.string().trim().min(1).max(120), subjectId: z.enum(SUBJECTS), visibility: z.enum(VISIBILITY).default("private") })
      .parse(req.body);
    const [row] = await db
      .insert(N)
      .values({ ...body, ownerId: req.user!.id, color: SUBJECT_COLORS[body.subjectId] })
      .returning();
    res.status(201).json(await notebookInfo(row, req.user!.id));
  }),
);

notebooksRouter.get(
  "/:id",
  handle(async (req, res) => res.json(await notebookInfo(await notebookFor(req.user!.id, id(req)), req.user!.id))),
);

notebooksRouter.patch(
  "/:id",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const body = z
      .object({ title: z.string().trim().min(1).max(120).optional(), subjectId: z.enum(SUBJECTS).optional(), visibility: z.enum(VISIBILITY).optional() })
      .parse(req.body);
    const [row] = await db
      .update(N)
      .set({ ...body, ...(body.subjectId ? { color: SUBJECT_COLORS[body.subjectId] } : {}), updatedAt: new Date() })
      .where(eq(N.id, nb.id))
      .returning();
    res.json(await notebookInfo(row, req.user!.id));
  }),
);

notebooksRouter.delete(
  "/:id",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const files = await db.select({ filePath: S.filePath }).from(S).where(eq(S.notebookId, nb.id));
    await db.delete(N).where(eq(N.id, nb.id)); // cascades to sources, chunks, quizzes
    await deleteSourceFiles(files);
    res.json({ ok: true });
  }),
);

/** Copy a notebook I can read (catalog "Nusxa olish") into a new private one: sources + chunks, no files. */
notebooksRouter.post(
  "/:id/copy",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req));
    const copy = await copyNotebook(nb, req.user!.id);
    res.status(201).json(await notebookInfo(copy, req.user!.id));
  }),
);

// ---------- Sources ----------

const maxFileBytes = () => Math.round(config.UPLOAD_MAX_MB * MB);

function receiveFile(req: Request, res: Response, dir: string): Promise<Express.Multer.File | undefined> {
  const upload = multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase().slice(0, 10)}`),
    }),
    limits: { fileSize: maxFileBytes(), files: 1, fields: 5, fieldSize: 1024 },
  }).single("file");
  return new Promise((resolve, reject) =>
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") return reject(new HttpError(413, "file_too_large", { maxBytes: maxFileBytes() }));
        return reject(new HttpError(400, "bad_upload", { reason: err.code }));
      }
      if (err) return reject(err);
      resolve(req.file);
    }),
  );
}

/** Busboy reports non-ASCII names as latin1; recover UTF-8 when that is what the browser sent. */
function fileName(raw: string) {
  const utf8 = Buffer.from(raw, "latin1").toString("utf8");
  const name = utf8.includes("�") ? raw : utf8;
  return name.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 160) || "fayl";
}

async function readHead(file: string) {
  const fh = await open(file, "r");
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await fh.read(buf, 0, 16, 0);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * POST /notebooks/:id/sources — multipart `file` (PDF, DOCX, TXT/MD, PNG/JPG/WEBP) + optional `name`.
 * Extracts, chunks and embeds before answering → 201 NotebookSourceInfo (`status` ready, or error + `error`).
 * 413 file_too_large / quota_exceeded, 415 unsupported_type, 409 too_many_sources, 400 no_file.
 */
notebooksRouter.post(
  "/:id/sources",
  handle(async (req, res) => {
    const me = req.user!.id;
    const nb = await notebookFor(me, id(req), true);
    const file = await receiveFile(req, res, await ensureUserDir(me));
    if (!file) throw new HttpError(400, "no_file");
    let reserved = false;
    try {
      const name = typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 160) : fileName(file.originalname);
      const kind = detectKind(file.originalname, file.mimetype, await readHead(file.path));
      if (!kind) throw new HttpError(415, "unsupported_type");
      const src = await reserveSource({
        notebookId: nb.id,
        ownerId: me,
        name,
        kind: kind.kind,
        mime: kind.mime,
        sizeBytes: file.size,
        filePath: path.relative(uploadRoot, file.path),
      });
      reserved = true;
      const row = await ingest(src, await readFile(file.path));
      res.status(201).json(sourceInfo(row));
    } finally {
      if (!reserved) await rm(file.path, { force: true });
    }
  }),
);

/** POST /notebooks/:id/sources/text — pasted text `{ name?, text }` → 201 NotebookSourceInfo. */
notebooksRouter.post(
  "/:id/sources/text",
  handle(async (req, res) => {
    const me = req.user!.id;
    const nb = await notebookFor(me, id(req), true);
    const body = z.object({ name: z.string().trim().max(160).optional(), text: z.string().trim().min(20).max(MAX_SOURCE_CHARS) }).parse(req.body);
    const src = await reserveSource({
      notebookId: nb.id,
      ownerId: me,
      name: body.name || `Matn: ${body.text.slice(0, 32)}…`,
      kind: "text",
      mime: "text/plain",
      sizeBytes: Buffer.byteLength(body.text),
      filePath: null,
    });
    res.status(201).json(sourceInfo(await ingest(src, body.text)));
  }),
);

async function sourceOf(nbId: string, sid: string) {
  if (!/^[0-9a-f-]{36}$/i.test(sid)) throw new HttpError(404, "not_found");
  const src = await db.query.notebookSources.findFirst({ where: and(eq(S.id, sid), eq(S.notebookId, nbId)) });
  if (!src) throw new HttpError(404, "not_found");
  return src;
}

/** PATCH /notebooks/:id/sources/:sid — `{ included?, name? }`. */
notebooksRouter.patch(
  "/:id/sources/:sid",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const src = await sourceOf(nb.id, id(req, "sid"));
    const body = z.object({ included: z.boolean().optional(), name: z.string().trim().min(1).max(160).optional() }).parse(req.body);
    const [row] = await db.update(S).set(body).where(eq(S.id, src.id)).returning();
    await touch(nb.id);
    res.json(sourceInfo(row));
  }),
);

notebooksRouter.delete(
  "/:id/sources/:sid",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const src = await sourceOf(nb.id, id(req, "sid"));
    await db.delete(S).where(eq(S.id, src.id)); // cascades to chunks
    await deleteSourceFiles([src]);
    await touch(nb.id);
    res.json({ ok: true });
  }),
);

/** GET /notebooks/:id/sources/:sid/file — the original upload (anyone who can read the notebook). 404 for text / copies. */
notebooksRouter.get(
  "/:id/sources/:sid/file",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req));
    const src = await sourceOf(nb.id, id(req, "sid"));
    if (!src.filePath) throw new HttpError(404, "no_file");
    res.setHeader("content-type", src.mime);
    res.setHeader("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(src.name)}`);
    // dotfiles: the absolute path may pass through a dot-folder (e.g. a checkout under ~/.something).
    res.sendFile(filePathOf(src.filePath), { dotfiles: "allow" }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "no_file" });
    });
  }),
);

// ---------- RAG ----------

/** POST /notebooks/:id/ask — `{ question, kind?, tutor? }` → NotebookAnswer (parts with citation numbers + cited chunks). */
notebooksRouter.post(
  "/:id/ask",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req));
    const body = z
      .object({
        question: z.string().trim().min(1).max(2000),
        kind: z.enum(["plain", "simple", "example", "steps", "formulas"]).default("plain"),
        tutor: z.boolean().default(false),
      })
      .parse(req.body);
    res.json(await ask(nb, body.question, body.kind, body.tutor));
  }),
);

/** POST /notebooks/:id/quiz — `{ count, level? }` → 201 NotebookQuizInfo (stored on the notebook). Owner only. */
notebooksRouter.post(
  "/:id/quiz",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const body = z.object({ count: z.number().int().min(3).max(20).default(10), level: z.enum(["easy", "medium", "hard"]).optional() }).parse(req.body);
    res.status(201).json(await makeQuiz(nb, body.count, body.level));
  }),
);

notebooksRouter.delete(
  "/:id/quizzes/:qid",
  handle(async (req, res) => {
    const nb = await notebookFor(req.user!.id, id(req), true);
    const qid = id(req, "qid");
    if (!/^[0-9a-f-]{36}$/i.test(qid)) throw new HttpError(404, "not_found");
    const gone = await db
      .delete(schema.notebookQuizzes)
      .where(and(eq(schema.notebookQuizzes.id, qid), eq(schema.notebookQuizzes.notebookId, nb.id)))
      .returning({ id: schema.notebookQuizzes.id });
    if (!gone.length) throw new HttpError(404, "not_found");
    res.json({ ok: true });
  }),
);
