// Unit checks for AI quiz generation (no network): parsing of messy model output and the "asked 10, got 1" retry.
//   pnpm test:aiquiz
process.env.OPENAI_API_KEY ||= "test-key";
const { generateQuiz, parseGenerated } = await import("../src/ai/openai.js");

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok  ${msg}`);
}

const q = (i: number, extra: Record<string, unknown> = {}) => ({ stem: `Savol ${i}?`, options: [`a${i}`, `b${i}`, `c${i}`, `d${i}`], correct: 1, explanation: "izoh", topic: "T", ...extra });

console.log("parseGenerated");
check(parseGenerated(JSON.stringify({ questions: [q(1, { correct: "C" })] }))[0].correct === 2, "letter answer «C» → index 2");
check(parseGenerated(JSON.stringify({ questions: [q(1, { correct: "2" })] }))[0].correct === 2, "string index «2» → 2");
check(parseGenerated(JSON.stringify({ questions: [q(1, { correct: "c1" })] }))[0].correct === 2, "answer given as the option text");
check(parseGenerated(JSON.stringify({ questions: [q(1, { options: [{ text: "A) x" }, { text: "B) y" }, { text: "C) z" }, { text: "D) w" }] })] }))[0].options[0] === "x", "object options + «A)» prefixes stripped");
check(parseGenerated(JSON.stringify([q(1), q(2)])).length === 2, "bare array accepted");
check(parseGenerated("```json\n" + JSON.stringify({ questions: [q(1)] }) + "\n```").length === 1, "JSON inside a code fence");
check(parseGenerated(JSON.stringify({ questions: [q(1), q(1), q(2, { options: ["x", "x", "y", "z"] }), q(3, { correct: 7 })] })).length === 1, "duplicates, repeated options, bad index dropped");
check(parseGenerated("not json").length === 0, "garbage → []");

console.log("generateQuiz retries");
let calls = 0;
let n = 0;
globalThis.fetch = (async (_url: string, init: { body: string }) => {
  calls++;
  const body = JSON.parse(init.body);
  const need = Number(/aynan (\d+) ta/.exec(body.messages[1].content)?.[1]);
  // First reply: only 1 question (the old bug). Later replies: what was asked.
  const count = calls === 1 ? 1 : need;
  const questions = Array.from({ length: count }, () => q(++n));
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions }) } }] }), { status: 200 });
}) as typeof fetch;
const got = await generateQuiz("Matn ".repeat(100), 10, "Kimyo");
check(got.length === 10, `asked 10, model first gave 1 → ${got.length} after ${calls} calls`);
check(new Set(got.map((x) => x.stem)).size === 10, "no duplicate stems");
console.log("ALL OK");
