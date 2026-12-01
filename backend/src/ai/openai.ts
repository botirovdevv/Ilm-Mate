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
export async function generateQuiz(sourceText: string, count: number, subject: string): Promise<GeneratedQuestion[]> {
  if (!aiEnabled() || !sourceText.trim()) return [];
  const text = await chat(
    "Sen test tuzuvchisan. Faqat berilgan matnga tayanib o‘zbek tilida 4 variantli test savollari tuz. JSON qaytar: {\"questions\":[{\"stem\",\"options\":[4 ta],\"correct\":0-3,\"explanation\",\"topic\"}]}. Formulalar LaTeX ($...$).",
    `Fan: ${subject}\nSavollar soni: ${count}\nMatn:\n${sourceText.slice(0, 12000)}`,
    true,
  );
  try {
    const parsed = JSON.parse(text) as { questions?: GeneratedQuestion[] };
    return (parsed.questions ?? []).filter((q) => q.options?.length === 4 && q.correct >= 0 && q.correct < 4).slice(0, count);
  } catch {
    return [];
  }
}
