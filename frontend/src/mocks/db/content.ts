// PRD §3.1–3.2 content tree: Track → Subject → Section → Topic.
import type { Question } from "@/lib/types/domain";
import { ENGLISH_BANK } from "../bank/english";
import { GEOGRAPHY_BANK } from "../bank/geography";
import { BIOLOGY_DTM, CHEMISTRY_DTM } from "../bank/extra-stem";
import { GEOGRAPHY_DTM } from "../bank/extra-hum";
import { ENGLISH_DTM, SAT_DTM } from "../bank/extra-lang";
import { CHEMISTRY_BANK } from "../bank/chemistry";
import { BIOLOGY_BANK } from "../bank/biology";
import { SAT_BANK } from "../bank/sat";
import { MILLIY_HISTORY } from "../bank/milliy";

export interface Topic { id: string; name: string; questions: number; mastery: number }
export interface Section { id: string; name: string; topics: Topic[] }
export interface SubjectNode { id: string; name: string; short: string; color: string; sections: Section[] }
export interface Track { id: string; name: string; description: string; subjects: string[] }

const t = (id: string, name: string, questions: number, mastery: number): Topic => ({ id, name, questions, mastery });

/** Subjects added with a real bank: sections = the part of the topic before « · » (or one section), topics = bank topics. */
function fromBank(id: string, name: string, short: string, color: string, bank: Question[]): SubjectNode {
  const sections = new Map<string, Map<string, number>>();
  for (const q of bank) {
    const [sec, rest] = q.topic.includes(" · ") ? q.topic.split(" · ") : [name, q.topic];
    const m = sections.get(sec) ?? new Map<string, number>();
    m.set(rest, (m.get(rest) ?? 0) + 1);
    sections.set(sec, m);
  }
  const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return {
    id, name, short, color,
    sections: [...sections].map(([sec, topics]) => ({
      id: `${id}-${slug(sec)}`,
      name: sec,
      topics: [...topics].map(([tp, n]) => t(`${id}-${slug(sec)}-${slug(tp)}`, tp, n, 0)),
    })),
  };
}

export const SUBJECT_TREE: SubjectNode[] = [
  {
    id: "math", name: "Matematika", short: "MAT", color: "#79c04a",
    sections: [
      { id: "algebra", name: "Algebra", topics: [t("quadratic", "Kvadrat tenglamalar", 64, 86), t("percent", "Foizlar", 41, 72), t("log", "Logarifmlar", 38, 58), t("progression", "Progressiyalar", 33, 81), t("inequality", "Tengsizliklar", 47, 44), t("powers", "Darajalar", 29, 67)] },
      { id: "functions", name: "Funksiyalar", topics: [t("func-basic", "Funksiya tushunchasi", 36, 78), t("trig", "Trigonometriya", 52, 39), t("derivative", "Hosila", 44, 0)] },
      { id: "geometry", name: "Geometriya", topics: [t("triangles", "Uchburchaklar", 58, 61), t("circle", "Aylana", 31, 47), t("stereo", "Stereometriya", 40, 22)] },
      { id: "combinatorics", name: "Kombinatorika", topics: [t("perm", "O‘rin almashtirishlar", 25, 90), t("prob", "Ehtimollik", 30, 55)] },
    ],
  },
  {
    id: "physics", name: "Fizika", short: "FIZ", color: "#6aa6ff",
    sections: [
      { id: "mechanics", name: "Mexanika", topics: [t("kinematics", "Kinematika", 48, 70), t("dynamics", "Dinamika", 42, 52), t("energy", "Energiya", 35, 41)] },
      { id: "electricity", name: "Elektr", topics: [t("current", "O‘zgarmas tok", 39, 33), t("magnet", "Magnit maydon", 28, 0)] },
      { id: "optics", name: "Optika", topics: [t("lenses", "Linzalar", 22, 18)] },
    ],
  },
  {
    id: "uzlang", name: "Ona tili", short: "ONA", color: "#e3a540",
    sections: [
      { id: "orthography", name: "Imlo", topics: [t("spelling", "Imlo qoidalari", 61, 84), t("punct", "Tinish belgilari", 45, 76)] },
      { id: "morphology", name: "Morfologiya", topics: [t("noun", "Ot", 30, 88), t("verb", "Fe’l", 37, 69)] },
      { id: "syntax", name: "Sintaksis", topics: [t("sentence", "Gap bo‘laklari", 40, 62)] },
    ],
  },
  {
    id: "history", name: "Tarix", short: "TAR", color: "#c58af9",
    sections: [
      { id: "ancient", name: "Qadimgi davr", topics: [t("states", "Ilk davlatlar", 34, 40), t("silk", "Buyuk ipak yo‘li", 26, 55)] },
      { id: "medieval", name: "O‘rta asrlar", topics: [t("temurids", "Temuriylar", 44, 47), t("khanates", "Xonliklar", 39, 21)] },
      { id: "modern", name: "Mustaqillik davri", topics: [t("independence", "Mustaqillik", 30, 63)] },
      { id: "world", name: "Jahon tarixi (Milliy sertifikat)", topics: [t("world", "Jahon tarixi", MILLIY_HISTORY.length, 0)] },
    ],
  },
  fromBank("english", "Ingliz tili", "ENG", "#ef6f6c", [...ENGLISH_BANK, ...ENGLISH_DTM]),
  fromBank("geography", "Geografiya", "GEO", "#3fb8a9", [...GEOGRAPHY_BANK, ...GEOGRAPHY_DTM]),
  fromBank("chemistry", "Kimyo", "KIM", "#f2c14e", [...CHEMISTRY_BANK, ...CHEMISTRY_DTM]),
  fromBank("biology", "Biologiya", "BIO", "#8bc34a", [...BIOLOGY_BANK, ...BIOLOGY_DTM]),
  fromBank("sat", "SAT", "SAT", "#5c8dff", [...SAT_BANK, ...SAT_DTM]),
];

export const TRACKS: Track[] = [
  { id: "milliy", name: "Milliy sertifikat", description: "Ingliz tili (CEFR), matematika, tarix, geografiya, kimyo, biologiya", subjects: ["english", "math", "history", "geography", "chemistry", "biology"] },
  { id: "dtm", name: "DTM", description: "Majburiy blok va mutaxassislik fanlari", subjects: ["math", "physics", "uzlang", "history", "chemistry", "biology", "geography", "english"] },
  { id: "school", name: "Maktab (5–11 sinf)", description: "Maktab dasturi bo‘yicha takrorlash", subjects: ["math", "physics", "uzlang", "history", "chemistry", "biology", "geography", "english"] },
  { id: "sat", name: "SAT", description: "Math, Reading and Writing", subjects: ["sat"] },
  { id: "olympiad", name: "Olimpiadalar", description: "Fan olimpiadalariga tayyorlov", subjects: ["math", "physics"] },
];


export const subjectById = (id: string) => SUBJECT_TREE.find((s) => s.id === id) ?? SUBJECT_TREE[0];
export const allTopics = (subjectId: string) => subjectById(subjectId).sections.flatMap((s) => s.topics.map((tp) => ({ ...tp, section: s.name })));
