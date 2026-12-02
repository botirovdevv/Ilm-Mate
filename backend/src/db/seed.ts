// Seeds subjects' questions, demo users, bots and their ratings. Idempotent: safe to re-run.
import { sql } from "drizzle-orm";
import { db, pool, schema } from "./index.js";
import { QUESTIONS_BY_SUBJECT } from "./questions-data.js";
import { toFull } from "../realtime/data.js";

import { SUBJECTS } from "../lib/subjects.js";
const MODES = ["bullet", "blitz", "rapid"];
const REGIONS = ["Toshkent", "Samarqand", "Farg‘ona", "Andijon", "Namangan", "Buxoro", "Xorazm", "Qashqadaryo"];
const COLORS = ["#e3a540", "#9b6bf2", "#6aa6ff", "#f0645b", "#79c04a", "#2bb3a3", "#e0337f", "#c58af9"];

const DEMO = [
  ["aziz_dtm", "Aziz Karimov", 1386],
  ["sardor_07", "Sardor Aliyev", 1412],
  ["madina.m", "Madina Karimova", 1402],
  ["jasur_dtm", "Jasur Rahimov", 1351],
  ["nilu_math", "Nilufar Toshpo‘latova", 1466],
  ["bekzod89", "Bekzod Yusupov", 1298],
  ["dilnoza42", "Dilnoza Aliyeva", 1390],
  ["otabek56", "Otabek Islomov", 1520],
  ["sevara12", "Sevara Nazarova", 1255],
  ["jahongir80", "Jahongir Ergashev", 1699],
  ["malika3", "Malika Qodirova", 1180],
  ["azamat64", "Azamat Karimov", 1611],
] as const;

const BOTS = [
  ["bot_sardor", "Sardor (bot)"],
  ["bot_madina", "Madina (bot)"],
  ["bot_jasur", "Jasur (bot)"],
  ["bot_nilufar", "Nilufar (bot)"],
] as const;

async function main() {
  // Questions
  for (const [subjectId, list] of Object.entries(QUESTIONS_BY_SUBJECT)) for (const q of list) {
    const src = { origin: q.source?.origin ?? "verified", license: q.source?.license ?? "Ilm-Mate", sourceName: q.source?.sourceName ?? null, sourceUrl: q.source?.sourceUrl ?? null };
    await db
      .insert(schema.questions)
      .values({
        id: q.id,
        subjectId,
        topic: q.topic,
        type: q.type,
        stem: q.stem,
        options: q.options,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        distractorNotes: q.distractorNotes ?? null,
        difficultyRating: q.difficultyRating,
        difficultyLabel: q.difficultyLabel,
        avgTimeSec: q.avgTimeSec,
        ...src,
      })
      .onConflictDoUpdate({
        target: schema.questions.id,
        set: { stem: q.stem, options: q.options, correctAnswer: q.correctAnswer, explanation: q.explanation, topic: q.topic, distractorNotes: q.distractorNotes ?? null, difficultyRating: q.difficultyRating, difficultyLabel: q.difficultyLabel, ...src },
      });
  }

  // Users + bots
  const people = [
    ...DEMO.map(([username, name, base], i) => ({ username, name, base, role: username === "nilu_math" ? ("teacher" as const) : ("student" as const), color: COLORS[i % COLORS.length], region: REGIONS[i % REGIONS.length] })),
    ...BOTS.map(([username, name], i) => ({ username, name, base: 1300, role: "bot" as const, color: COLORS[(i + 3) % COLORS.length], region: null })),
  ];
  for (const p of people) {
    const [u] = await db
      .insert(schema.users)
      .values({ username: p.username, name: p.name, role: p.role, avatarColor: p.color, region: p.region })
      .onConflictDoUpdate({ target: schema.users.username, set: p.role === "teacher" ? { name: p.name, role: p.role } : { name: p.name } })
      .returning();
    for (const subjectId of SUBJECTS) {
      for (const mode of MODES) {
        const offset = (subjectId.length * 37 + mode.length * 11 + p.username.length * 7) % 120 - 60;
        const rating = p.base + (subjectId === "math" && mode === "blitz" ? 0 : offset);
        await db
          .insert(schema.ratings)
          .values({ userId: u.id, subjectId, mode, rating, rd: p.role === "bot" ? 80 : 95, peak: rating, games: p.role === "bot" ? 0 : 20 })
          .onConflictDoNothing();
      }
    }
  }

  // Every existing account gets default rating rows for subjects added later (idempotent; real users included).
  for (const { id } of await db.select({ id: schema.users.id }).from(schema.users)) {
    await db
      .insert(schema.ratings)
      .values(SUBJECTS.flatMap((subjectId) => MODES.map((mode) => ({ userId: id, subjectId, mode }))))
      .onConflictDoNothing();
  }

  // Communities (same slugs as the frontend mock). Created once; existing ones are left as they are.
  const ids = new Map((await db.select({ id: schema.users.id, username: schema.users.username }).from(schema.users)).map((u) => [u.username, u.id]));
  const demo = DEMO.map(([u]) => u);
  const HOUR = 3_600_000;
  const COMMUNITIES = [
    { slug: "dtm-matematika", name: "DTM Matematika 2027", description: "Har kuni kechki fokus room, haftalik ichki turnir va xatolar tahlili.", subjectId: "math", region: null, visibility: "open" as const, owner: "jasur_dtm", members: demo.slice(0, 10),
      posts: [
        { by: "jasur_dtm", kind: "announcement" as const, text: "Shanba 20:00 — ichki Arena turniri (Blitz, 60 daqiqa).", ago: 6 * HOUR },
        { by: "jasur_dtm", kind: "announcement" as const, text: "Yangi notebook: «Logarifmlar — 50 savol» qo‘shildi.", ago: 48 * HOUR },
        { by: "nilu_math", kind: "post" as const, text: "Kim bugun DTM variantini ishladi? 3-qismdagi 27-masala qiziq ekan.", ago: 3 * HOUR },
      ] },
    { slug: "xorazm-fizika", name: "Xorazm fiziklari", description: "Olimpiadaga tayyorlanayotgan Xorazm o‘quvchilari.", subjectId: "physics", region: "Xorazm", visibility: "open" as const, owner: "otabek56", members: demo.slice(5, 12), posts: [] },
    { slug: "11b-sinf", name: "11-B sinf", description: "Sinf ichki duellari va o‘qituvchi topshiriqlari.", subjectId: "uzlang", region: null, visibility: "closed" as const, owner: "jasur_dtm", members: demo.slice(0, 8), posts: [] },
    { slug: "tarix-ixlosmandlari", name: "Tarix ixlosmandlari", description: "O‘zbekiston tarixi bo‘yicha savol-javob va duellar.", subjectId: "history", region: null, visibility: "open" as const, owner: "azamat64", members: demo.slice(6, 12), posts: [] },
  ];
  let newCommunities = 0;
  for (const c of COMMUNITIES) {
    const ownerId = ids.get(c.owner)!;
    const [row] = await db
      .insert(schema.communities)
      .values({ slug: c.slug, name: c.name, description: c.description, subjectId: c.subjectId, region: c.region, visibility: c.visibility, ownerId })
      .onConflictDoNothing()
      .returning();
    if (!row) continue;
    newCommunities++;
    const members = [...new Set([c.owner, ...c.members])];
    await db.insert(schema.communityMembers).values(
      members.map((u) => ({ communityId: row.id, userId: ids.get(u)!, role: u === c.owner ? ("owner" as const) : ("member" as const), status: "member" as const })),
    );
    for (const p of c.posts) {
      await db.insert(schema.communityPosts).values({ communityId: row.id, authorId: ids.get(p.by)!, kind: p.kind, text: p.text, createdAt: new Date(Date.now() - p.ago) });
    }
  }
  if (newCommunities) console.log(`Seeded ${newCommunities} communities.`);

  // Teacher demo: nilu_math's "11-B sinf" (same join code as the frontend mock) with one open assignment. Created once.
  const [cls] = await db
    .insert(schema.classes)
    .values({ code: "B11X7K", name: "11-B sinf", subjectId: "math", teacherId: ids.get("nilu_math")! })
    .onConflictDoNothing()
    .returning();
  if (cls) {
    const students = demo.filter((u) => u !== "nilu_math").slice(0, 8);
    await db.insert(schema.classMembers).values(students.map((u) => ({ classId: cls.id, userId: ids.get(u)! })));
    const qs = (await db.select().from(schema.questions).where(sql`${schema.questions.id} in ('m3', 'm10', 'm5')`)).map(toFull);
    await db.insert(schema.assignments).values({
      classId: cls.id,
      title: "Logarifmlar",
      topic: "Logarifmlar",
      questions: qs,
      dueAt: new Date(Date.now() + 3 * 24 * HOUR),
      maxAttempts: 2,
      timeLimitSec: 600,
      createdBy: cls.teacherId,
    });
    console.log("Seeded the demo class 11-B sinf (code B11X7K).");
  }

  // Sample tournaments (once, when there are none yet): a swiss + a community knockout with demo players registered.
  // Platform evening arenas are kept scheduled by the server (src/tournaments/engine.ts ensureScheduled).
  const [{ n: tCount }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.tournaments);
  if (!tCount) {
    const DAY = 86_400_000;
    const at = (days: number, hourTashkent: number) => new Date(Math.floor(Date.now() / DAY) * DAY + days * DAY + (hourTashkent - 5) * 3600_000);
    const dtm = await db.query.communities.findFirst({ where: (c, { eq }) => eq(c.slug, "dtm-matematika") });
    const samples = [
      { name: "Ona tili Swiss kubogi", format: "swiss" as const, subjectId: "uzlang", mode: "rapid" as const, startsAt: at(2, 18), durationMin: 85, rounds: 5, organizer: "Ilm-Mate", players: DEMO.slice(0, 8).map((d) => d[0]) },
      {
        name: "DTM Matematika — Olimpiya kubogi", format: "knockout" as const, subjectId: "math", mode: "blitz" as const, startsAt: at(6, 19), durationMin: 50, rounds: 0, maxPlayers: 16,
        organizer: dtm?.name ?? "DTM Matematika 2027", communityId: dtm?.id ?? null, prize: "G‘olibga «Turnir g‘olibi» nishoni va 500 XP", prizeXp: [500, 250, 100],
        players: DEMO.slice(3, 10).map((d) => d[0]),
      },
    ];
    for (const { players, ...s } of samples) {
      const [t] = await db.insert(schema.tournaments).values(s).returning();
      for (const u of players) {
        const r = await db.query.ratings.findFirst({ where: (x, { and, eq }) => and(eq(x.userId, ids.get(u)!), eq(x.subjectId, s.subjectId), eq(x.mode, s.mode)) });
        await db.insert(schema.tournamentPlayers).values({ tournamentId: t.id, userId: ids.get(u)!, rating: Math.round(r?.rating ?? 1200) }).onConflictDoNothing();
      }
    }
    console.log(`Seeded ${samples.length} tournaments.`);
  }

  // Moderation demo: the owner-facing demo user (aziz_dtm, the frontend's default session) is a platform admin —
  // in the mock UI everyone sees /mod and /admin. Plus, once, the mock's open reports and pending questions.
  await db.update(schema.users).set({ role: "admin" }).where(sql`${schema.users.username} = 'aziz_dtm'`);
  const [{ n: reportCount }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.reports);
  if (reportCount === 0) {
    const pending = [
      { id: "pq-1", subjectId: "math", topic: "Logarifmlar", stem: "$\\log_5 125$ ni hisoblang.", options: ["$3$", "$5$", "$25$", "$2$"], source: "teacher", author: "nilu_math" },
      { id: "pq-2", subjectId: "physics", topic: "Kinematika", stem: "Erkin tushish tezlanishi taxminan nechaga teng?", options: ["$9{,}8\\ m/s^2$", "$8{,}9\\ m/s^2$", "$10{,}8\\ m/s^2$", "$1\\ m/s^2$"], source: "ai", author: null },
      { id: "pq-3", subjectId: "uzlang", topic: "Morfologiya", stem: "«Kitobni» so‘zida nechta qo‘shimcha bor?", options: ["1", "2", "3", "0"], source: "notebook", author: "jasur_dtm" },
    ];
    for (const p of pending) {
      await db
        .insert(schema.questions)
        .values({
          id: p.id,
          subjectId: p.subjectId,
          topic: p.topic,
          stem: p.stem,
          options: p.options.map((text, i) => ({ id: "abcd"[i], text })),
          correctAnswer: ["a"],
          source: p.source,
          authorId: p.author ? ids.get(p.author) : null,
          status: "pending",
        })
        .onConflictDoNothing();
    }
    const demoReports = [
      { by: "madina.m", type: "question" as const, target: "m8", reason: "Javob noto‘g‘ri", author: null },
      { by: "dilnoza42", type: "question" as const, target: "h5", reason: "Savol tushunarsiz", author: null },
      { by: "jasur_dtm", type: "user" as const, target: ids.get("bekzod89")!, reason: "Firibgarlik (cheat) shubhasi", author: ids.get("bekzod89")! },
    ];
    for (const r of demoReports) {
      await db.insert(schema.reports).values({ reporterId: ids.get(r.by)!, targetType: r.type, targetId: r.target, reason: r.reason, contentAuthorId: r.author });
      if (r.type === "question") await db.update(schema.questions).set({ reportCount: sql`${schema.questions.reportCount} + 1` }).where(sql`${schema.questions.id} = ${r.target}`);
    }
    console.log(`Seeded moderation demo: ${demoReports.length} reports, ${pending.length} pending questions; aziz_dtm is admin.`);
  }

  const [{ count }] = await db.execute<{ count: string }>(sql`select count(*)::text as count from questions`).then((r) => r.rows);
  console.log(`Seeded: ${count} questions, ${people.length} users (incl. ${BOTS.length} bots).`);
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
