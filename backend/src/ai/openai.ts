// AI helpers (PRD §5.1.4 "Tushuntir", §6.4 test generation) via the OpenAI Chat Completions API.
// Without OPENAI_API_KEY every function returns a deterministic fallback so the app still works.
import { config } from "../config.js";
import type { Question } from "../contract/domain.js";

export const aiEnabled = () => !!config.OPENAI_API_KEY;

async function chat(system: string, user: string, json = false, maxTokens?: number): Promise<string> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${config.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: config.OPENAI_MODEL,
      temperature: 0.3,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      ...(json ? { response_format: { type: "json_object" } } : {}),
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
    }),
  });
  if (!res.ok) throw new Error(`openai ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices: { message: { content: string } }[] };
  return data.choices[0]?.message.content ?? "";
}

/** Explain why the student's pick is wrong (or confirm a right answer), in Uzbek, grounded in the solution. */
export async function explainAnswer(q: Question, picked: string | null): Promise<{ text: string; source: "ai" | "fallback" }> {
  const pickedText = q.options.find((o) => o.id === picked)?.text;
  const correct = picked !== null && q.correctAnswer.includes(picked);
  const note = picked && !correct ? q.distractorNotes?.[picked] : undefined;
  const fallback = correct
    ? `To‘g‘ri yechdingiz. Asosiy g‘oya: ${q.explanation}`
    : `Siz ${pickedText ?? "javob bermadingiz"} ni tanladingiz. ${note ?? "Bu variant tuzoq: shartdagi asosiy miqdorni boshqasi bilan almashtirib yubordingiz."}\n\nTo‘g‘ri yo‘l: ${q.explanation}`;
  if (!aiEnabled()) return { text: fallback, source: "fallback" };
  try {
    const text = await chat(
      "Sen o‘zbek tilidagi tajribali repetitorsan. Faqat berilgan savol, yechim va o‘quvchi tanlovi asosida qisqa (3–5 gap) tushuntir. Formulalarni LaTeX ($...$) bilan yoz. Yangi faktlar to‘qima.",
      JSON.stringify({ savol: q.stem, variantlar: q.options, togri: q.correctAnswer, yechim: q.explanation, oquvchi_tanlovi: pickedText ?? null, xato_izohi: note ?? null }),
    );
    return { text: text.trim() || fallback, source: "ai" };
  } catch (e) {
    console.warn("explainAnswer fallback:", (e as Error).message);
    return { text: fallback, source: "fallback" };
  }
}

export interface GeneratedQuestion {
  stem: string;
  options: string[];
  correct: number;
  explanation: string;
  topic: string;
}

const LETTERS = ["a", "b", "c", "d"];

/** Turns whatever the model sent for one question into a GeneratedQuestion, or null when it is unusable. */
export function normalizeGenerated(raw: unknown): GeneratedQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const stem = String(r.stem ?? r.question ?? r.savol ?? "").trim();
  const rawOpts = Array.isArray(r.options) ? r.options : Array.isArray(r.variantlar) ? r.variantlar : [];
  const options = rawOpts
    .map((o) => (o && typeof o === "object" ? String((o as Record<string, unknown>).text ?? (o as Record<string, unknown>).option ?? "") : String(o ?? "")))
    .map((o) => o.replace(/^\s*[A-Da-d][).:]\s+/, "").trim())
    .slice(0, 4);
  if (!stem || options.length !== 4 || options.some((o) => !o)) return null;
  if (new Set(options.map((o) => o.toLowerCase())).size !== 4) return null;
  let c: unknown = r.correct ?? r.answer ?? r.correctIndex;
  if (Array.isArray(c)) c = c[0];
  let correct = -1;
  if (typeof c === "number") correct = c;
  else if (typeof c === "string") {
    const t = c.trim();
    if (/^[0-3]$/.test(t)) correct = Number(t);
    else if (/^[A-Da-d]$/.test(t)) correct = LETTERS.indexOf(t.toLowerCase());
    else correct = options.findIndex((o) => o.toLowerCase() === t.toLowerCase());
  }
  if (!Number.isInteger(correct) || correct < 0 || correct > 3) return null;
  return { stem, options, correct, explanation: String(r.explanation ?? r.izoh ?? "").trim(), topic: String(r.topic ?? r.mavzu ?? "").trim() };
}

/** Parses a model reply ({questions:[…]} or a bare array) into unique, valid questions. */
export function parseGenerated(text: string): GeneratedQuestion[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const m = text.match(/[\[{][\s\S]*[\]}]/);
    if (!m) return [];
    try {
      parsed = JSON.parse(m[0]);
    } catch {
      return [];
    }
  }
  const list = Array.isArray(parsed) ? parsed : ((parsed as Record<string, unknown>)?.questions ?? (parsed as Record<string, unknown>)?.savollar);
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: GeneratedQuestion[] = [];
  for (const raw of list) {
    const q = normalizeGenerated(raw);
    if (!q) continue;
    const key = q.stem.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}

const QUIZ_SYSTEM = [
  "Sen tajribali test tuzuvchisan. Faqat berilgan matnga tayanib 4 variantli (bitta to‘g‘ri javobli) test savollari tuz.",
  "Savollar soni so‘ralganiga AYNAN teng bo‘lsin. Har bir savol matnning boshqa fakti, tushunchasi yoki qismidan bo‘lsin; takrorlanmasin.",
  "Chalg‘ituvchi variantlar ishonarli bo‘lsin. Til: matn inglizcha bo‘lsa inglizcha, aks holda o‘zbekcha (lotin). Formulalar LaTeX ($...$).",
  'Faqat JSON qaytar: {"questions":[{"stem":"...","options":["...","...","...","..."],"correct":0,"explanation":"...","topic":"..."},{"stem":"...","options":["...","...","...","..."],"correct":2,"explanation":"...","topic":"..."}]}',
  "\"correct\" — to‘g‘ri variantning 0–3 indeksi.",
].join("\n");

/**
 * Generate MCQs from source text (Notebook §6.4). Asks again (other parts of the text, "don't repeat" list) when the
 * model returns fewer than `count`. Returns what it got (maybe fewer, [] when AI is off) — callers top up from the bank.
 */
export async function generateQuiz(
  sourceText: string,
  count: number,
  subject: string,
  level?: "easy" | "medium" | "hard",
  opts: { topic?: string; maxRounds?: number; freeform?: boolean } = {},
): Promise<GeneratedQuestion[]> {
  if (!aiEnabled() || (!sourceText.trim() && !opts.freeform)) return [];
  // Freeform (no source text): the model writes curriculum questions on the subject/topic from its own knowledge.
  const system = opts.freeform && !sourceText.trim()
    ? QUIZ_SYSTEM.replace("Faqat berilgan matnga tayanib", "Milliy sertifikat / DTM / maktab dasturi doirasida, faqat aniq va tekshirilgan faktlarga tayanib")
    : QUIZ_SYSTEM;
  const levelText = level ? `\nQiyinlik: ${{ easy: "oson", medium: "o‘rta", hard: "qiyin" }[level]}` : "";
  const topicText = opts.topic ? `\nMavzu: ${opts.topic}` : "";
  const text = sourceText.slice(0, 24_000);
  const out: GeneratedQuestion[] = [];
  const seen = new Set<string>();
  const rounds = opts.maxRounds ?? 3;
  for (let round = 0; round < rounds && out.length < count; round++) {
    const need = count - out.length;
    // Later rounds look at a different window of the text so the model finds new facts.
    const win = 12_000;
    const offset = text.length > win ? Math.floor(((round * 0.37) % 1) * (text.length - win)) : 0;
    const avoid = out.length ? `\nBu savollarni TAKRORLAMA:\n${out.map((q) => `- ${q.stem}`).join("\n")}` : "";
    try {
      const material = text.trim() ? `\nMatn:\n${text.slice(offset, offset + win)}` : "";
      const reply = await chat(
        system,
        `Fan: ${subject}${topicText}\nSavollar soni: aynan ${need} ta${levelText}${avoid}${material}`,
        true,
        Math.min(16_000, 600 + need * 350),
      );
      const got = parseGenerated(reply);
      if (got.length < need) console.warn(`generateQuiz: asked ${need}, got ${got.length} (round ${round + 1})`);
      for (const q of got) {
        const key = q.stem.toLowerCase().replace(/\s+/g, " ");
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(q);
        if (out.length >= count) break;
      }
    } catch (e) {
      console.warn("generateQuiz round failed:", (e as Error).message);
      if (round === 0 && !out.length) throw e;
    }
  }
  return out.slice(0, count);
}

// ---------- AI Notebook (PRD §6.7): embeddings, grounded answers, image text ----------

/** OpenAI embeddings for a batch of texts (same order). Throws on API errors; callers fall back to keyword search. */
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (!aiEnabled() || texts.length === 0) return [];
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const batch = texts.slice(i, i + 64).map((t) => t.slice(0, 8000));
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: config.OPENAI_EMBED_MODEL, input: batch }),
    });
    if (!res.ok) throw new Error(`openai embeddings ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { data: { index: number; embedding: number[] }[] };
    out.push(...data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
  }
  return out;
}

export interface GroundedPart {
  text: string;
  cite?: number;
}

const ASK_STYLE: Record<string, string> = {
  plain: "Savolga aniq va qisqa javob ber.",
  simple: "Juda sodda tilda, 9-sinf o‘quvchisiga tushunarli qilib tushuntir.",
  example: "Parchalardagi misollarga tayanib, misol bilan tushuntir.",
  steps: "Qadamma-qadam yechim yoki tushuntirish ber; har bir qadam alohida qism bo‘lsin.",
  formulas: "Parchalardagi asosiy formulalarni sanab ber (LaTeX $...$).",
};

/**
 * Answer a question only from the numbered passages. Returns parts with `cite` = passage number, or null on
 * any failure (the caller then builds the deterministic fallback answer).
 */
export async function answerFromPassages(
  question: string,
  passages: { n: number; text: string; source: string; page: number | null }[],
  kind: string,
  tutor: boolean,
  noInfo: string,
): Promise<GroundedPart[] | null> {
  if (!aiEnabled()) return null;
  const system = [
    "Sen o‘zbek tilidagi o‘quv yordamchisisan. FAQAT berilgan raqamlangan parchalarga tayanib javob ber; o‘zingdan fakt qo‘shma.",
    `Agar parchalarda javob bo‘lmasa, aynan shu matnni qaytar: "${noInfo}".`,
    tutor
      ? "Ustoz rejimi: tayyor javobni berma. O‘quvchini yo‘naltiruvchi ishora va savol bilan javob ber."
      : ASK_STYLE[kind] ?? ASK_STYLE.plain,
    "Formulalarni LaTeX ($...$) bilan yoz.",
    'JSON qaytar: {"parts":[{"text":"...","cite":<parcha raqami yoki null>}]}. Har bir faktli qism o‘zi tayangan parcha raqamini cite ga yozsin.',
  ].join(" ");
  const user = `Savol: ${question}\n\nParchalar:\n${passages
    .map((p) => `[${p.n}] (${p.source}${p.page ? `, ${p.page}-bet` : ""})\n${p.text}`)
    .join("\n\n")}`;
  try {
    const raw = await chat(system, user.slice(0, 24000), true);
    const parsed = JSON.parse(raw) as { parts?: { text?: unknown; cite?: unknown }[] };
    const valid = new Set(passages.map((p) => p.n));
    const parts = (parsed.parts ?? [])
      .filter((p) => typeof p.text === "string" && p.text.trim())
      .map((p) => ({ text: (p.text as string).trim(), ...(typeof p.cite === "number" && valid.has(p.cite) ? { cite: p.cite } : {}) }));
    return parts.length ? parts : null;
  } catch (e) {
    console.warn("answerFromPassages fallback:", (e as Error).message);
    return null;
  }
}

/** Reads the text in an image (photo of a page / board). Returns "" when AI is off or fails. */
export async function imageToText(data: Buffer, mime: string): Promise<string> {
  if (!aiEnabled()) return "";
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model: config.OPENAI_MODEL,
        temperature: 0,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Rasmdagi barcha matnni o‘zgartirmasdan ko‘chirib yoz (formulalar LaTeX $...$). Faqat matnni qaytar." },
              { type: "image_url", image_url: { url: `data:${mime};base64,${data.toString("base64")}` } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`openai ${res.status}`);
    const json = (await res.json()) as { choices: { message: { content: string } }[] };
    return json.choices[0]?.message.content?.trim() ?? "";
  } catch (e) {
    console.warn("imageToText failed:", (e as Error).message);
    return "";
  }
}
