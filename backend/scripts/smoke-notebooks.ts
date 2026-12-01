// End-to-end smoke test for the AI Notebook (PRD §6.7). Run with the server up:  pnpm smoke:notebooks
// 1. CRUD: create / list / rename / visibility; private notebooks are invisible to others.
// 2. Uploads: PDF (2 pages), TXT, DOCX and pasted text → extracted, chunked, stored on disk under UPLOAD_DIR;
//    bad type / fake PDF → 415, oversize → 413 file_too_large, quota → 413 quota_exceeded, usage endpoint.
// 3. RAG: ask with cited chunks (page numbers for the PDF), "no info", excluded sources, tutor + formulas modes.
//    Without OPENAI_API_KEY answers are the deterministic keyword fallback (checked strictly); with a key only shapes.
// 4. Quiz from the notebook (stored, /ai/quiz shape), owner-only.
// 5. Public catalog + copy by another user; delete source / notebook removes files.
import { existsSync } from "node:fs";
import { crc32 } from "node:zlib";
import { eq } from "drizzle-orm";
import { db, pool, schema } from "../src/db/index.js";
import { config } from "../src/config.js";
import { filePathOf } from "../src/notebooks/notebooks.js";
import { makePdf } from "./make-pdf.js";

const BASE = process.env.BASE_URL ?? "http://localhost:4000";
const AI = !!config.OPENAI_API_KEY;
const MB = 1024 * 1024;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

async function login(username: string) {
  const r = await fetch(`${BASE}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username }) });
  if (!r.ok) throw new Error(`login ${username}: ${r.status}`);
  return (await r.json()) as { token: string; user: { id: string; username: string } };
}

type Res = { status: number; body: any };
function client(token: string) {
  const call = async (method: string, path: string, body?: unknown): Promise<Res> => {
    const r = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const upload = async (path: string, name: string, data: Buffer, type: string): Promise<Res> => {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(data)], { type }), name);
    const r = await fetch(`${BASE}/api${path}`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return {
    get: (p: string) => call("GET", p),
    post: (p: string, b: unknown = {}) => call("POST", p, b),
    patch: (p: string, b: unknown) => call("PATCH", p, b),
    del: (p: string) => call("DELETE", p),
    upload,
  };
}

/** Minimal store-only ZIP → a valid .docx with one paragraph per string. */
function makeDocx(paragraphs: string[]): Buffer {
  const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    ],
    [
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
        .map((p) => `<w:p><w:r><w:t>${xmlEsc(p)}</w:t></w:r></w:p>`)
        .join("")}</w:body></w:document>`,
    ],
  ];
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content, "utf8");
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const PDF = makePdf([
  ["Geometry notes.", "The Pythagorean theorem relates the sides of a right triangle.", "Formula: a^2 + b^2 = c^2 where c is the hypotenuse."],
  ["Page two: circles.", "The area of a circle is S = pi r^2 and the circumference is C = 2 pi r."],
]);
const TXT = Buffer.from(
  "Fotosintez — o‘simliklar quyosh nuri yordamida karbonat angidrid va suvdan glyukoza hosil qiladigan jarayon. " +
    "Fotosintez xloroplastlarda sodir bo‘ladi va kislorod ajralib chiqadi.\n\n" +
    "Mitoxondriya hujayraning energiya stansiyasi hisoblanadi. Unda nafas olish jarayonida ATF hosil bo‘ladi.",
  "utf8",
);
const DOCX = makeDocx(["Amir Temur 1336-yilda Keshda tug‘ilgan.", "Temuriylar davlati poytaxti Samarqand bo‘lgan."]);

async function main() {
  console.log(`AI: ${AI ? "on (shape checks only)" : "off (deterministic fallback)"}`);
  const A = await login("nb_owner_a");
  const B = await login("nb_reader_b");
  const a = client(A.token);
  const b = client(B.token);

  // Clean slate for repeat runs.
  for (const u of [A, B]) {
    const mine = await client(u.token).get("/notebooks");
    for (const n of mine.body) await client(u.token).del(`/notebooks/${n.id}`);
  }

  console.log("1. CRUD");
  const created = await a.post("/notebooks", { title: "Smoke notebook", subjectId: "math" });
  check(created.status === 201 && created.body.isMine && created.body.visibility === "private", "create → 201 private");
  const nbId: string = created.body.id;
  check(created.body.color === "#79c04a" && created.body.sources.length === 0, "subject color, no sources");
  const bad = await a.post("/notebooks", { title: "", subjectId: "chem" });
  check(bad.status === 400, "invalid create → 400");
  const ren = await a.patch(`/notebooks/${nbId}`, { title: "Smoke notebook 2" });
  check(ren.status === 200 && ren.body.title === "Smoke notebook 2", "rename");
  const list = await a.get("/notebooks");
  check(list.body.some((n: any) => n.id === nbId), "listed in my notebooks");
  check((await b.get(`/notebooks/${nbId}`)).status === 404, "private notebook invisible to another user");
  check((await a.get(`/notebooks/not-a-uuid`)).status === 404, "bad id → 404");

  console.log("2. Uploads");
  const u0 = (await a.get("/notebooks/usage")).body;
  check(u0.usedBytes === 0 && u0.quotaBytes === Math.round(config.UPLOAD_QUOTA_MB * MB) && u0.maxFileBytes === Math.round(config.UPLOAD_MAX_MB * MB), "usage starts at 0 with quota + max file");

  const pdf = await a.upload(`/notebooks/${nbId}/sources`, "Geometriya.pdf", PDF, "application/pdf");
  check(pdf.status === 201 && pdf.body.status === "ready" && pdf.body.kind === "pdf", `PDF upload → ready (${pdf.body?.error ?? ""})`);
  check(pdf.body.pages === 2 && pdf.body.chunks >= 1 && pdf.body.chars > 100, `PDF: 2 pages, ${pdf.body.chunks} chunk(s), ${pdf.body.chars} chars`);
  const pdfRow = await db.query.notebookSources.findFirst({ where: eq(schema.notebookSources.id, pdf.body.id) });
  check(pdfRow?.filePath && existsSync(filePathOf(pdfRow.filePath)), "PDF stored on disk under UPLOAD_DIR/<userId>/");
  const pdfChunks = await db.select().from(schema.notebookChunks).where(eq(schema.notebookChunks.sourceId, pdf.body.id));
  check(pdfChunks.some((c) => c.page === 1) && pdfChunks.every((c) => (AI ? true : c.embedding === null)), "chunks keep the PDF page (no embeddings offline)");

  const txt = await a.upload(`/notebooks/${nbId}/sources`, "Biologiya.txt", TXT, "text/plain");
  check(txt.status === 201 && txt.body.status === "ready" && txt.body.kind === "text" && txt.body.sizeBytes === TXT.length, "TXT upload → ready, size counted");

  const docx = await a.upload(`/notebooks/${nbId}/sources`, "Tarix.docx", DOCX, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  check(docx.status === 201 && docx.body.status === "ready" && docx.body.kind === "docx" && docx.body.chars > 40, `DOCX upload → ready (${docx.body?.error ?? ""})`);

  const pasted = await a.post(`/notebooks/${nbId}/sources/text`, { name: "Konspekt", text: "Logarifm ta’rifi: log_a b = c bo‘lsa, a^c = b. Asos a musbat va birdan farqli." });
  check(pasted.status === 201 && pasted.body.status === "ready" && pasted.body.name === "Konspekt", "pasted text source");
  check((await a.post(`/notebooks/${nbId}/sources/text`, { text: "short" })).status === 400, "too short pasted text → 400");

  const exe = await a.upload(`/notebooks/${nbId}/sources`, "virus.exe", Buffer.from("MZ\x90\x00binary"), "application/octet-stream");
  check(exe.status === 415 && exe.body.error === "unsupported_type", "unknown type → 415");
  const fake = await a.upload(`/notebooks/${nbId}/sources`, "fake.pdf", Buffer.from("not really a pdf"), "application/pdf");
  check(fake.status === 415, "fake PDF (bad magic bytes) → 415");
  const emptyTxt = await a.upload(`/notebooks/${nbId}/sources`, "empty.txt", Buffer.from("   \n  "), "text/plain");
  check(emptyTxt.status === 201 && emptyTxt.body.status === "error" && emptyTxt.body.sizeBytes === 0, `empty file → source with error "${emptyTxt.body?.error}"`);
  await a.del(`/notebooks/${nbId}/sources/${emptyTxt.body.id}`);

  const big = await a.upload(`/notebooks/${nbId}/sources`, "big.txt", Buffer.alloc(Math.round(config.UPLOAD_MAX_MB * MB) + 1024, 0x61), "text/plain");
  check(big.status === 413 && big.body.error === "file_too_large", "file over UPLOAD_MAX_MB → 413 file_too_large");

  const used = (await a.get("/notebooks/usage")).body.usedBytes;
  check(used === PDF.length + TXT.length + DOCX.length + pasted.body.sizeBytes, `usage = sum of sources (${used} B)`);
  // Quota: fill the account up to 100 bytes below the quota with a fake row, then upload more than that.
  const filler = await db.insert(schema.notebookSources).values({
    notebookId: nbId, ownerId: A.user.id, name: "filler", kind: "text", mime: "text/plain", sizeBytes: u0.quotaBytes - used - 100, status: "ready", included: false,
  }).returning();
  const over = await a.upload(`/notebooks/${nbId}/sources`, "more.txt", Buffer.from("x".repeat(200) + " fotosintez"), "text/plain");
  check(over.status === 413 && over.body.error === "quota_exceeded" && over.body.quotaBytes === u0.quotaBytes, "over the per-user quota → 413 quota_exceeded");
  const overText = await a.post(`/notebooks/${nbId}/sources/text`, { text: "y".repeat(150) });
  check(overText.status === 413, "pasted text counts towards the quota too");
  const small = await a.upload(`/notebooks/${nbId}/sources`, "small.txt", Buffer.from("Kichik fayl matni, sig‘adi."), "text/plain");
  check(small.status === 201, "a file that fits still uploads");
  await db.delete(schema.notebookSources).where(eq(schema.notebookSources.id, filler[0].id));
  await a.del(`/notebooks/${nbId}/sources/${small.body.id}`);

  console.log("3. Ask (RAG)");
  const q1 = await a.post(`/notebooks/${nbId}/ask`, { question: "Fotosintez qayerda sodir bo‘ladi?" });
  check(q1.status === 200 && q1.body.citations.length > 0 && q1.body.parts.length > 0, `answer with ${q1.body.citations.length} citation(s), source=${q1.body.source}, retrieval=${q1.body.retrieval}`);
  check(q1.body.citations[0].sourceId === txt.body.id && q1.body.citations[0].sourceName === "Biologiya.txt", "top citation = the TXT source");
  check(q1.body.parts.some((p: any) => p.cite && q1.body.citations.some((c: any) => c.n === p.cite)), "parts reference citation numbers");
  if (!AI) {
    check(q1.body.source === "fallback" && q1.body.retrieval === "keyword", "offline: keyword retrieval + fallback answer");
    check(q1.body.parts[0].text === "Manbalaringizga ko‘ra:" && /xloroplast/.test(q1.body.parts.map((p: any) => p.text).join(" ")), "fallback lists the matching passage");
  }

  const q2 = await a.post(`/notebooks/${nbId}/ask`, { question: "What is the Pythagorean theorem formula?" });
  const pdfCite = q2.body.citations.find((c: any) => c.sourceId === pdf.body.id);
  check(pdfCite && pdfCite.page === 1, "PDF passage cited with its page number");

  const q3 = await a.post(`/notebooks/${nbId}/ask`, { question: "kvant xromodinamikasi" });
  if (!AI) check(q3.body.parts[0].text === "Yuklangan materiallarda bu haqida ma’lumot yo‘q." && q3.body.citations.length === 0, "unknown topic → no-info answer");
  else check(q3.status === 200, "unknown topic answered (AI)");

  const tutor = await a.post(`/notebooks/${nbId}/ask`, { question: "Mitoxondriya nima?", tutor: true });
  if (!AI) check(tutor.body.parts.length === 3 && tutor.body.parts[1].cite === 1 && /Keling/.test(tutor.body.parts[0].text), "tutor mode guides instead of answering");
  const formulas = await a.post(`/notebooks/${nbId}/ask`, { question: "circle area", kind: "formulas" });
  if (!AI) check(formulas.body.parts[0].text === "Manbalarda uchragan asosiy formulalar:" && formulas.body.parts.some((p: any) => /S = pi r\^2/.test(p.text)), "formulas mode finds the formula line");
  else check(formulas.status === 200, "formulas mode (AI)");

  const exc = await a.patch(`/notebooks/${nbId}/sources/${txt.body.id}`, { included: false });
  check(exc.status === 200 && exc.body.included === false, "exclude the TXT source");
  const q4 = await a.post(`/notebooks/${nbId}/ask`, { question: "Fotosintez qayerda sodir bo‘ladi?" });
  check(!q4.body.citations.some((c: any) => c.sourceId === txt.body.id), "excluded source is never cited");
  await a.patch(`/notebooks/${nbId}/sources/${txt.body.id}`, { included: true });
  check((await a.post(`/notebooks/${nbId}/ask`, { question: "" })).status === 400, "empty question → 400");

  console.log("4. Quiz");
  const quiz = await a.post(`/notebooks/${nbId}/quiz`, { count: 5, level: "easy" });
  check(quiz.status === 201 && quiz.body.questions.length > 0 && quiz.body.questions.length <= 5, `quiz → 201 with ${quiz.body.questions?.length} questions (source=${quiz.body.source})`);
  check(AI || quiz.body.source === "bank", "offline: bank fallback (same as /ai/quiz)");
  const q0 = quiz.body.questions[0];
  check(q0.stem && q0.options.length >= 2 && q0.correctAnswer.length >= 1 && typeof q0.explanation === "string", "questions are full Question objects");
  const after = (await a.get(`/notebooks/${nbId}`)).body;
  check(after.quizzes[0]?.id === quiz.body.id && after.sources.length === 4, "quiz stored on the notebook; 4 sources listed");
  check(after.sources.map((s: any) => s.id).join() === [pdf.body.id, txt.body.id, docx.body.id, pasted.body.id].join(), "sources oldest first (citation order)");
  check((await a.post(`/notebooks/${nbId}/quiz`, { count: 50 })).status === 400, "count > 20 → 400");

  console.log("5. Sharing, copy, delete");
  check((await b.get("/notebooks?scope=public")).body.every((n: any) => n.id !== nbId), "not in the catalog while private");
  await a.patch(`/notebooks/${nbId}`, { visibility: "public" });
  const cat = await b.get("/notebooks?scope=public");
  check(cat.body.some((n: any) => n.id === nbId && !n.isMine && n.owner.username === "nb_owner_a"), "public → in B's catalog with the owner");
  check((await b.get(`/notebooks/${nbId}`)).status === 200, "B can read the public notebook");
  const bAsk = await b.post(`/notebooks/${nbId}/ask`, { question: "Amir Temur qayerda tug‘ilgan?" });
  check(bAsk.status === 200 && bAsk.body.citations[0]?.sourceId === docx.body.id, "B can ask; DOCX passage cited");
  check((await b.post(`/notebooks/${nbId}/quiz`, { count: 5 })).status === 403, "B can't generate a quiz on A's notebook → 403");
  check((await b.upload(`/notebooks/${nbId}/sources`, "b.txt", TXT, "text/plain")).status === 403, "B can't upload to A's notebook → 403");
  check((await b.patch(`/notebooks/${nbId}`, { title: "hack" })).status === 403, "B can't rename → 403");
  const fileRes = await fetch(`${BASE}/api/notebooks/${nbId}/sources/${pdf.body.id}/file`, { headers: { authorization: `Bearer ${B.token}` } });
  check(fileRes.status === 200 && Buffer.from(await fileRes.arrayBuffer()).equals(PDF), "original PDF downloadable");

  const copy = await b.post(`/notebooks/${nbId}/copy`);
  check(copy.status === 201 && copy.body.isMine && copy.body.visibility === "private" && copy.body.sources.length === 4, "B copies it → private notebook with 4 ready sources");
  check(copy.body.quizzes.length === 0, "copy has no quizzes");
  const bCopyAsk = await b.post(`/notebooks/${copy.body.id}/ask`, { question: "Mitoxondriya nima?" });
  check(bCopyAsk.body.citations.length > 0, "the copy answers from copied chunks");
  check((await b.get("/notebooks/usage")).body.usedBytes > 0, "copied text counts towards B's quota");

  const pdfPath = filePathOf(pdfRow!.filePath!);
  check((await a.del(`/notebooks/${nbId}/sources/${pdf.body.id}`)).status === 200 && !existsSync(pdfPath), "delete source removes the file");
  check((await a.get("/notebooks/usage")).body.usedBytes === used - PDF.length, "usage drops after delete");
  const txtRow = await db.query.notebookSources.findFirst({ where: eq(schema.notebookSources.id, txt.body.id) });
  check((await b.del(`/notebooks/${nbId}`)).status === 403, "B can't delete A's notebook");
  check((await a.del(`/notebooks/${nbId}`)).status === 200, "delete notebook");
  check(!existsSync(filePathOf(txtRow!.filePath!)), "its files are gone");
  check((await a.get(`/notebooks/${nbId}`)).status === 404, "deleted notebook → 404");
  check((await db.select().from(schema.notebookChunks).where(eq(schema.notebookChunks.notebookId, nbId))).length === 0, "chunks cascade-deleted");
  check((await b.get(`/notebooks/${copy.body.id}`)).status === 200, "B's copy survives the original");
  await b.del(`/notebooks/${copy.body.id}`);

  console.log("ALL OK");
}

main()
  .then(() => pool.end())
  .catch(async (e) => {
    console.error(e);
    await pool.end();
    process.exit(1);
  });
