// Seed for the signed-in demo user. Expanded into the full mock API in step 2.

export const MY_RATINGS = [
  { subjectId: "math", subject: "Matematika", mode: "Blitz", rating: 1386, rd: 95, games: 48, history: [1312, 1325, 1318, 1340, 1352, 1347, 1361, 1372, 1366, 1379, 1372, 1386] },
  { subjectId: "physics", subject: "Fizika", mode: "Blitz", rating: 1241, rd: 120, games: 9, history: [1200, 1214, 1206, 1222, 1235, 1228, 1241] },
  { subjectId: "uzlang", subject: "Ona tili", mode: "Blitz", rating: 1458, rd: 88, games: 31, history: [1470, 1462, 1449, 1455, 1441, 1452, 1460, 1458] },
  { subjectId: "history", subject: "O‘zbekiston tarixi", mode: "Rapid", rating: 1174, rd: 140, games: 4, history: [1200, 1188, 1179, 1174] },
];

export const TODAY_PLAN = [
  { id: "p1", label: "Algebra: 2 ta Blitz duel", done: true, href: "/play" },
  { id: "p2", label: "Xatolar daftari: 5 ta savolni takrorlash", done: false, href: "/practice" },
  { id: "p3", label: "Geometriya: 10 savollik mashq", done: false, href: "/practice" },
  { id: "p4", label: "Duel review: Madina bilan o‘yin", done: false, href: "/home" },
];

export const RECENT_DUELS = [
  { id: "seed-1", opponent: "Madina", opponentRating: 1402, color: "#9b6bf2", subject: "Matematika", outcome: "win" as const, score: "5 : 4", delta: 14, when: "12 daq. oldin" },
  { id: "seed-2", opponent: "Jasur", opponentRating: 1351, color: "#e3a540", subject: "Matematika", outcome: "loss" as const, score: "3 : 5", delta: -11, when: "1 soat oldin" },
  { id: "seed-3", opponent: "Nilufar", opponentRating: 1466, color: "#f0645b", subject: "Ona tili", outcome: "draw" as const, score: "6 : 6", delta: 2, when: "Kecha" },
  { id: "seed-4", opponent: "Bekzod", opponentRating: 1298, color: "#6aa6ff", subject: "Fizika", outcome: "win" as const, score: "6 : 3", delta: 9, when: "Kecha" },
  { id: "seed-5", opponent: "Dilnoza", opponentRating: 1390, color: "#79c04a", subject: "Matematika", outcome: "win" as const, score: "4 : 3", delta: 12, when: "2 kun oldin" },
];

export const FRIENDS_ONLINE = [
  { username: "sardor_07", name: "Sardor", rating: 1412, color: "#e3a540", status: "online" as const },
  { username: "madina.m", name: "Madina", rating: 1402, color: "#9b6bf2", status: "duel" as const },
  { username: "jasur_dtm", name: "Jasur", rating: 1351, color: "#6aa6ff", status: "room" as const },
  { username: "nilu_math", name: "Nilufar", rating: 1466, color: "#f0645b", status: "online" as const },
];

export const ACTIVE_ROOMS = [
  { code: "MTH426", name: "DTM matematika — kechki fokus", type: "Fokus", members: 7, capacity: 10 },
  { code: "PHY118", name: "Fizika: mexanika masalalari", type: "Dars", members: 4, capacity: 8 },
  { code: "QUIZ55", name: "Juma kvizi — Ona tili", type: "Musobaqa", members: 12, capacity: 30 },
];

export const DAILY_QUESTION = {
  subject: "Matematika",
  stem: "$\\sqrt{50} + \\sqrt{18} - \\sqrt{8}$ ni soddalashtiring.",
  solvedPct: 63,
};
