// PRD §3.1–3.2 content tree: Track → Subject → Section → Topic.

export interface Topic { id: string; name: string; questions: number; mastery: number }
export interface Section { id: string; name: string; topics: Topic[] }
export interface SubjectNode { id: string; name: string; short: string; color: string; sections: Section[] }
export interface Track { id: string; name: string; description: string; subjects: string[] }

const t = (id: string, name: string, questions: number, mastery: number): Topic => ({ id, name, questions, mastery });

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
    id: "history", name: "O‘zbekiston tarixi", short: "TAR", color: "#c58af9",
    sections: [
      { id: "ancient", name: "Qadimgi davr", topics: [t("states", "Ilk davlatlar", 34, 40), t("silk", "Buyuk ipak yo‘li", 26, 55)] },
      { id: "medieval", name: "O‘rta asrlar", topics: [t("temurids", "Temuriylar", 44, 47), t("khanates", "Xonliklar", 39, 21)] },
      { id: "modern", name: "Mustaqillik davri", topics: [t("independence", "Mustaqillik", 30, 63)] },
    ],
  },
];

export const TRACKS: Track[] = [
  { id: "dtm", name: "DTM / Milliy sertifikat", description: "Majburiy blok va mutaxassislik fanlari", subjects: ["math", "physics", "uzlang", "history"] },
  { id: "school", name: "Maktab (5–11 sinf)", description: "Maktab dasturi bo‘yicha takrorlash", subjects: ["math", "physics", "uzlang", "history"] },
  { id: "sat", name: "SAT", description: "Math, Reading and Writing", subjects: ["math"] },
  { id: "olympiad", name: "Olimpiadalar", description: "Fan olimpiadalariga tayyorlov", subjects: ["math", "physics"] },
];

export const subjectById = (id: string) => SUBJECT_TREE.find((s) => s.id === id) ?? SUBJECT_TREE[0];
export const allTopics = (subjectId: string) => subjectById(subjectId).sections.flatMap((s) => s.topics.map((tp) => ({ ...tp, section: s.name })));
