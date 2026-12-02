// Validates the seed question bank: unique ids, 4 distinct options, one valid answer, explanation, no duplicate
// stems, every question has a licence (and a source unless it is the team's own), KaTeX math parses.
import katex from "katex";
import { QUESTIONS_BY_SUBJECT } from "../src/db/questions-data.js";
import { normStem } from "../src/questions/questions.js";

let errors = 0;
const fail = (id: string, msg: string) => {
  errors++;
  console.error(`✗ ${id}: ${msg}`);
};
const ids = new Set<string>();
const stems = new Map<string, string>();
const mathOf = (s: string) => [...s.matchAll(/\$([^$]+)\$/g)].map((m) => m[1]);

let total = 0;
for (const [subject, list] of Object.entries(QUESTIONS_BY_SUBJECT)) {
  const topics = new Map<string, number>();
  for (const q of list) {
    total++;
    if (ids.has(q.id)) fail(q.id, "duplicate id");
    ids.add(q.id);
    if (q.options.length !== 4) fail(q.id, `${q.options.length} options`);
    if (new Set(q.options.map((o) => o.text.trim().toLowerCase())).size !== q.options.length) fail(q.id, "duplicate options");
    if (q.correctAnswer.length !== 1 || !q.options.some((o) => o.id === q.correctAnswer[0])) fail(q.id, "bad correct answer");
    if (!q.explanation?.trim()) fail(q.id, "no explanation");
    if (!q.source?.license) fail(q.id, "no licence");
    const key = normStem(q.stem);
    if (stems.has(key)) fail(q.id, `same stem as ${stems.get(key)}`);
    stems.set(key, q.id);
    for (const text of [q.stem, q.explanation, ...q.options.map((o) => o.text), ...Object.values(q.distractorNotes ?? {})]) {
      if ((text.match(/\$/g) ?? []).length % 2) fail(q.id, `odd number of $ in: ${text}`);
      for (const m of mathOf(text)) {
        try {
          katex.renderToString(m, { throwOnError: true });
        } catch (e) {
          fail(q.id, `KaTeX: ${(e as Error).message.split("\n")[0]} in $${m}$`);
        }
      }
    }
    topics.set(q.topic, (topics.get(q.topic) ?? 0) + 1);
  }
  const levels = { easy: 0, medium: 0, hard: 0 } as Record<string, number>;
  for (const q of list) levels[q.difficultyLabel]++;
  console.log(`${subject}: ${list.length} questions · ${topics.size} topics · easy ${levels.easy} / medium ${levels.medium} / hard ${levels.hard}`);
}
console.log(`total ${total}, errors ${errors}`);
process.exit(errors ? 1 : 0);
