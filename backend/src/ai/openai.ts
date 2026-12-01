// AI helpers (PRD §5.1.4 "Tushuntir", §6.4 test generation) via the OpenAI Chat Completions API.
// Without OPENAI_API_KEY every function returns a deterministic fallback so the app still works.
import { config } from "../config.js";
import type { Question } from "../contract/domain.js";

export const aiEnabled = () => !!config.OPENAI_API_KEY;

async function chat(system: string, user: string, json = false): Promise<string> {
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

/** Generate MCQs from source text (Notebook §6.4). Returns [] when AI is disabled — caller falls back to the bank. */
export async function generateQuiz(sourceText: string, count: number, subject: string, level?: "easy" | "medium" | "hard"): Promise<GeneratedQuestion[]> {
  if (!aiEnabled() || !sourceText.trim()) return [];
  const levelText = level ? `\nQiyinlik: ${{ easy: "oson", medium: "o‘rta", hard: "qiyin" }[level]}` : "";
  const text = await chat(
    "Sen test tuzuvchisan. Faqat berilgan matnga tayanib o‘zbek tilida 4 variantli test savollari tuz. JSON qaytar: {\"questions\":[{\"stem\",\"options\":[4 ta],\"correct\":0-3,\"explanation\",\"topic\"}]}. Formulalar LaTeX ($...$).",
    `Fan: ${subject}\nSavollar soni: ${count}${levelText}\nMatn:\n${sourceText.slice(0, 12000)}`,
    true,
  );
  try {
    const parsed = JSON.parse(text) as { questions?: GeneratedQuestion[] };
    return (parsed.questions ?? []).filter((q) => q.options?.length === 4 && q.correct >= 0 && q.correct < 4).slice(0, count);
  } catch {
    return [];
  }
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
