import { rng, pick, int } from "./rng";

export interface MockUser {
  id: string;
  username: string;
  name: string;
  avatarColor: string;
  region: string;
  school: string;
  joined: string;
  ratings: Record<string, { rating: number; rd: number; games: number; wins: number; losses: number; draws: number; peak: number; history: number[] }>;
  xp: number;
  weeklyXp: number;
  streak: number;
  league: string;
  online: "online" | "duel" | "room" | "offline";
  lastSeen: string;
  role: "student" | "teacher" | "moderator" | "admin";
  isMe?: boolean;
  /** Real mode: badges earned on the server (`/users/:username` → `badges`). Mock users have none (static catalogue). */
  badges?: { code: string; count: number; lastAt: number }[];
  /** Real mode: the owner hides the profile from me (privacy "friends" / "private") or hides their ratings. */
  privateProfile?: boolean;
  ratingsHidden?: boolean;
}

export const REGIONS = ["Toshkent", "Samarqand", "Farg‘ona", "Andijon", "Namangan", "Buxoro", "Xorazm", "Qashqadaryo", "Surxondaryo", "Navoiy", "Jizzax", "Sirdaryo", "Qoraqalpog‘iston"];
const NAMES = ["Sardor", "Madina", "Jasur", "Nilufar", "Bekzod", "Dilnoza", "Otabek", "Sevara", "Jahongir", "Malika", "Azamat", "Zarina", "Shahzod", "Kamola", "Ulug‘bek", "Gulnoza", "Doniyor", "Shahnoza", "Ibrohim", "Mohira", "Sherzod", "Lola", "Akmal", "Feruza", "Javohir", "Nodira", "Rustam", "Diyora", "Temur", "Munisa", "Bobur", "Sabina", "Islom", "Asal", "Firdavs", "Charos", "Abdulloh", "Rayhona", "Muhammadali"];
const COLORS = ["#e3a540", "#9b6bf2", "#6aa6ff", "#f0645b", "#79c04a", "#2bb3a3", "#e0337f", "#c58af9", "#f2a81d", "#5b8def"];
const LEAGUES = ["Bronza", "Kumush", "Oltin", "Safir", "Yoqut", "Zumrad", "Ametist", "Marvarid", "Obsidian", "Olmos"];
export const SUBJECT_IDS = ["math", "physics", "uzlang", "history", "english", "geography", "chemistry", "biology", "sat"];
/** Subjects that existed first: their mock numbers come from the main seeded rng (kept stable); later ones use their own. */
const BASE_SUBJECTS = ["math", "physics", "uzlang", "history"];

function history(r: () => number, end: number, n: number) {
  const pts = [end];
  for (let i = 1; i < n; i++) pts.unshift(pts[0] - int(r, -18, 20));
  return pts;
}

function ratings(r: () => number, base: number) {
  const out: MockUser["ratings"] = {};
  const extra = rng(base);
  for (const s of SUBJECT_IDS) {
    if (!BASE_SUBJECTS.includes(s)) {
      const rating = base + int(extra, -160, 160);
      const games = int(extra, 0, 40);
      const wins = Math.round(games * 0.5);
      out[s] = { rating, rd: games < 10 ? 140 : 90, games, wins, draws: 0, losses: games - wins, peak: rating + int(extra, 0, 40), history: history(extra, rating, 12) };
      continue;
    }
    const rating = base + int(r, -160, 160);
    const games = int(r, 3, 160);
    const wins = Math.round(games * (0.35 + r() * 0.3));
    const draws = Math.round(games * r() * 0.1);
    out[s] = { rating, rd: games < 10 ? 130 : int(r, 50, 100), games, wins, draws, losses: games - wins - draws, peak: rating + int(r, 0, 60), history: history(r, rating, 30) };
  }
  return out;
}

const r = rng(42);
export const ME_ID = "me";

const me: MockUser = {
  id: ME_ID, username: "aziz_dtm", name: "Aziz Karimov", avatarColor: "#3f8a24", region: "Toshkent", school: "Toshkent, 110-maktab",
  joined: "2026-09-14", xp: 3420, weeklyXp: 486, streak: 6, league: "Oltin", online: "online", lastSeen: "hozir", role: "student", isMe: true,
  ratings: {
    math: { rating: 1386, rd: 95, games: 48, wins: 27, losses: 18, draws: 3, peak: 1402, history: [1312, 1325, 1318, 1340, 1352, 1347, 1361, 1372, 1366, 1379, 1372, 1386] },
    physics: { rating: 1241, rd: 120, games: 9, wins: 5, losses: 4, draws: 0, peak: 1248, history: [1200, 1214, 1206, 1222, 1235, 1228, 1241] },
    uzlang: { rating: 1458, rd: 88, games: 31, wins: 17, losses: 12, draws: 2, peak: 1471, history: [1470, 1462, 1449, 1455, 1441, 1452, 1460, 1458] },
    history: { rating: 1174, rd: 140, games: 4, wins: 1, losses: 3, draws: 0, peak: 1200, history: [1200, 1188, 1179, 1174] },
    ...Object.fromEntries(["english", "geography", "chemistry", "biology", "sat"].map((s) => [s, { rating: 1200, rd: 350, games: 0, wins: 0, losses: 0, draws: 0, peak: 1200, history: [1200] }])),
  },
};

const others: MockUser[] = NAMES.map((name, i) => {
  const base = int(r, 1050, 1750);
  const status = pick(r, ["online", "online", "duel", "room", "offline", "offline", "offline"] as const);
  return {
    id: `u${i + 1}`,
    username: `${name.toLowerCase().replace(/[‘’']/g, "")}${int(r, 1, 99)}`,
    name: `${name} ${pick(r, ["Aliyev", "Karimova", "Rahimov", "Toshpo‘latova", "Yusupov", "Nazarova", "Ergashev", "Qodirova", "Mirzayev", "Islomova"])}`,
    avatarColor: COLORS[i % COLORS.length],
    region: pick(r, REGIONS),
    school: `${pick(r, REGIONS)}, ${int(r, 1, 150)}-maktab`,
    joined: `2026-${String(int(r, 3, 11)).padStart(2, "0")}-${String(int(r, 1, 28)).padStart(2, "0")}`,
    ratings: ratings(r, base),
    xp: int(r, 300, 9000),
    weeklyXp: int(r, 20, 900),
    streak: int(r, 0, 60),
    league: pick(r, LEAGUES.slice(0, 6)),
    online: status,
    lastSeen: status === "offline" ? `${int(r, 1, 9)} soat oldin` : "hozir",
    role: i === 3 ? "teacher" : "student",
  };
});

// Well-known demo friends keep the names used across the app.
const fixed: Record<string, Partial<MockUser>> = {
  u1: { username: "sardor_07", name: "Sardor Aliyev", region: "Samarqand", online: "online" },
  u2: { username: "madina.m", name: "Madina Karimova", region: "Farg‘ona", online: "duel" },
  u3: { username: "jasur_dtm", name: "Jasur Rahimov", region: "Buxoro", online: "room" },
  u4: { username: "nilu_math", name: "Nilufar Toshpo‘latova", region: "Toshkent", online: "online", role: "teacher" },
};
for (const u of others) Object.assign(u, fixed[u.id] ?? {});

export const USERS: MockUser[] = [me, ...others];
export const userById = (id: string) => USERS.find((u) => u.id === id);
export const userByUsername = (username: string) => USERS.find((u) => u.username === username || (username === "me" && u.isMe));
export const LEAGUE_TIERS = LEAGUES;
