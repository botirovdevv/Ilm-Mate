// PRD §4.9 titles and §4.8 provisional rule — display helpers only (server computes ratings).

export const TITLES = [
  { min: 2000, key: "grandmaster", uz: "Grossmeyster" },
  { min: 1800, key: "seniorMaster", uz: "Katta usta" },
  { min: 1600, key: "master", uz: "Usta" },
  { min: 1400, key: "expert", uz: "Ekspert" },
  { min: 1200, key: "scholar", uz: "Bilimdon" },
  { min: 1000, key: "learner", uz: "O‘rganuvchi" },
  { min: -Infinity, key: "novice", uz: "Yangi boshlovchi" },
] as const;

export type TitleKey = (typeof TITLES)[number]["key"];

export function titleFor(rating: number) {
  return TITLES.find((t) => rating >= t.min)!;
}

export const isProvisional = (rd: number) => rd > 110;
