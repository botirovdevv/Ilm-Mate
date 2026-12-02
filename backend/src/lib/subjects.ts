// The one list of subjects (ids are stored in questions / ratings / notebooks / … rows). Add a subject here, give it a
// bank in src/db/bank, mirror it in frontend/src/mocks (questions.ts + db/content.ts), then `pnpm db:seed`.
export const SUBJECTS = ["math", "physics", "uzlang", "history", "english", "geography", "chemistry", "biology", "sat"] as const;
export type SubjectKey = (typeof SUBJECTS)[number];

export const SUBJECT_NAMES: Record<string, string> = {
  math: "Matematika",
  physics: "Fizika",
  uzlang: "Ona tili",
  history: "Tarix",
  english: "Ingliz tili",
  geography: "Geografiya",
  chemistry: "Kimyo",
  biology: "Biologiya",
  sat: "SAT",
};

export const SUBJECT_COLORS: Record<string, string> = {
  math: "#79c04a",
  physics: "#6aa6ff",
  uzlang: "#e3a540",
  history: "#c58af9",
  english: "#ef6f6c",
  geography: "#3fb8a9",
  chemistry: "#f2c14e",
  biology: "#8bc34a",
  sat: "#5c8dff",
};
