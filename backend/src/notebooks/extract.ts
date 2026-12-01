// AI Notebook ingestion helpers (PRD §6.7): file type detection, text extraction (PDF / DOCX / TXT / image) and chunking.
import mammoth from "mammoth";
import { imageToText } from "../ai/openai.js";
import type { NotebookSourceKind } from "../contract/events.js";

/** Extracted text is cut at this many characters per source (keeps chunk counts and quiz prompts bounded). */
export const MAX_SOURCE_CHARS = 300_000;
const CHUNK_CHARS = 1200;
const CHUNK_OVERLAP = 200;

export interface Segment {
  /** 1-based PDF page, null for formats without pages. */
  page: number | null;
  text: string;
}
export interface Extracted {
  pages: number;
  segments: Segment[];
  chars: number;
}
export interface Chunk {
  idx: number;
  page: number | null;
  text: string;
}

export class ExtractError extends Error {}

const IMAGE_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** Decides the source kind from the extension / declared type and checks the file's magic bytes. null = unsupported. */
export function detectKind(name: string, mime: string, head: Buffer): { kind: NotebookSourceKind; mime: string } | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") return head.subarray(0, 5).toString("latin1") === "%PDF-" ? { kind: "pdf", mime: "application/pdf" } : null;
  if (ext === "docx" || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    return head.subarray(0, 2).toString("latin1") === "PK"
      ? { kind: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }
      : null;
  if (ext in IMAGE_MIME || mime.startsWith("image/")) {
    const isPng = head.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const isJpg = head[0] === 0xff && head[1] === 0xd8;
    const isWebp = head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
    if (isPng) return { kind: "image", mime: "image/png" };
    if (isJpg) return { kind: "image", mime: "image/jpeg" };
    if (isWebp) return { kind: "image", mime: "image/webp" };
    return null;
  }
  if (["txt", "md", "markdown", "csv"].includes(ext) || mime.startsWith("text/")) return head.includes(0) ? null : { kind: "text", mime: "text/plain" };
  return null;
}

const tidy = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

function finish(segments: Segment[], pages: number): Extracted {
  const out: Segment[] = [];
  let left = MAX_SOURCE_CHARS;
  for (const s of segments) {
    if (left <= 0) break;
    const text = tidy(s.text).slice(0, left);
    if (!text) continue;
    out.push({ page: s.page, text });
    left -= text.length;
  }
  const chars = out.reduce((n, s) => n + s.text.length, 0);
  if (chars === 0) throw new ExtractError("Faylda o‘qiladigan matn topilmadi");
  return { pages, segments: out, chars };
}

async function extractPdf(data: Buffer): Promise<Extracted> {
  // Legacy build: runs on Node 20 (the modern build needs Node 22 globals).
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await getDocument({ data: new Uint8Array(data), isEvalSupported: false, useSystemFonts: true, verbosity: 0 }).promise;
  } catch (e) {
    throw new ExtractError(/password/i.test((e as Error).message) ? "PDF parol bilan himoyalangan" : "PDF faylni ochib bo‘lmadi");
  }
  try {
    const segments: Segment[] = [];
    let total = 0;
    for (let p = 1; p <= doc.numPages && total < MAX_SOURCE_CHARS; p++) {
      const content = await (await doc.getPage(p)).getTextContent();
      const text = content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : "")).join("");
      segments.push({ page: p, text });
      total += text.length;
    }
    try {
      return finish(segments, doc.numPages);
    } catch {
      throw new ExtractError("PDF’da matn qatlami topilmadi (skaner qilingan bo‘lishi mumkin)");
    }
  } finally {
    void doc.destroy();
  }
}

async function extractDocx(data: Buffer): Promise<Extracted> {
  let value: string;
  try {
    ({ value } = await mammoth.extractRawText({ buffer: data }));
  } catch {
    throw new ExtractError("DOCX faylni o‘qib bo‘lmadi");
  }
  const ex = finish([{ page: null, text: value }], 0);
  return { ...ex, pages: Math.max(1, Math.ceil(ex.chars / 3000)) };
}

function extractPlain(data: Buffer | string): Extracted {
  const text = typeof data === "string" ? data : data.toString("utf8").replace(/^﻿/, "");
  const ex = finish([{ page: null, text }], 0);
  return { ...ex, pages: Math.max(1, Math.ceil(ex.chars / 3000)) };
}

async function extractImage(data: Buffer, mime: string): Promise<Extracted> {
  const text = await imageToText(data, mime);
  if (!text) throw new ExtractError("Rasmdan matn olish uchun AI kerak (OPENAI_API_KEY) yoki rasmda matn yo‘q");
  return { ...finish([{ page: null, text }], 1), pages: 1 };
}

export function extract(kind: NotebookSourceKind, data: Buffer | string, mime = ""): Promise<Extracted> {
  if (typeof data === "string") return Promise.resolve(extractPlain(data));
  switch (kind) {
    case "pdf":
      return extractPdf(data);
    case "docx":
      return extractDocx(data);
    case "image":
      return extractImage(data, mime);
    default:
      return Promise.resolve(extractPlain(data));
  }
}

/** Sentences / paragraphs with their page, long ones hard-split, so chunks can end on a boundary. */
function pieces(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    for (const para of s.text.split(/\n{2,}/)) {
      for (const sent of para.replace(/\n/g, " ").split(/(?<=[.!?…])\s+/)) {
        const t = sent.trim();
        if (!t) continue;
        for (let i = 0; i < t.length; i += CHUNK_CHARS) out.push({ page: s.page, text: t.slice(i, i + CHUNK_CHARS) });
      }
    }
  }
  return out;
}

/** ~CHUNK_CHARS passages that end on sentence boundaries and repeat ~CHUNK_OVERLAP chars of the previous one. */
export function chunkText(segments: Segment[]): Chunk[] {
  const parts = pieces(segments);
  const chunks: Chunk[] = [];
  let i = 0;
  while (i < parts.length) {
    let j = i;
    let len = 0;
    while (j < parts.length && (j === i || len + parts[j].text.length + 1 <= CHUNK_CHARS)) {
      len += parts[j].text.length + 1;
      j++;
    }
    chunks.push({ idx: chunks.length, page: parts[i].page, text: parts.slice(i, j).map((p) => p.text).join(" ") });
    if (j >= parts.length) break;
    // Step back over the last sentences (up to CHUNK_OVERLAP chars) so neighbouring chunks share context.
    let back = j;
    let overlap = 0;
    while (back - 1 > i && overlap + parts[back - 1].text.length <= CHUNK_OVERLAP) {
      back--;
      overlap += parts[back].text.length;
    }
    i = back;
  }
  return chunks;
}
