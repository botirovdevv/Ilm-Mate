"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, Check, ChevronRight, Crown, Flame, NotebookPen, RotateCcw, Trophy, Users, X } from "lucide-react";
import { toast } from "sonner";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { PressKey } from "@/components/game/press-key";
import { TimeBar } from "@/components/game/time-bar";
import { Badge, subjectName } from "@/components/kit";
import { ME_ID, addMistakes, type MockUser } from "@/lib/api";
import { roomQuizQuestions } from "@/lib/api/rooms";
import { cn } from "@/lib/utils";

const Q_MS = 15_000;
const REVEAL_MS = 5_000;
const BOARD_MS = 4_500;
const BOT_ACCURACY = 0.6;
/** Kahoot-style tile colours — the only fixed colours in the room UI. */
const TILES = [
  { bg: "#d8433b", lip: "#9e2c26" },
  { bg: "#2f6fd6", lip: "#1f4c98" },
  { bg: "#c98a0f", lip: "#8d6008" },
  { bg: "#3d8b2f", lip: "#285e1f" },
];
const LETTERS = ["A", "B", "C", "D"];
const XP_BY_RANK = [50, 35, 25];

type Phase = "lobby" | "countdown" | "question" | "reveal" | "board" | "podium";
interface Answer { opt: string; ms: number }
interface Score { score: number; streak: number; correct: number; gain: number }

const blankScores = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { score: 0, streak: 0, correct: 0, gain: 0 }])) as Record<string, Score>;
const rankOf = (scores: Record<string, Score>) => {
  const order = Object.entries(scores).sort((a, b) => b[1].score - a[1].score || (a[0] === ME_ID ? -1 : 1));
  return Object.fromEntries(order.map(([id], i) => [id, i + 1])) as Record<string, number>;
};
const first = (u: MockUser) => (u.id === ME_ID ? "Siz" : u.name.split(" ")[0]);

export function QuizStage({ members, subjectId, isHost, hostName }: { members: MockUser[]; subjectId: string; isHost: boolean; hostName: string }) {
  const questions = useMemo(() => roomQuizQuestions(subjectId), [subjectId]);
  const [phase, setPhase] = useState<Phase>("lobby");
  const [ready, setReady] = useState<Set<string>>(() => new Set([ME_ID]));
  const [roster, setRoster] = useState<MockUser[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [deadline, setDeadline] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [scores, setScores] = useState<Record<string, Score>>({});
  const [prevRanks, setPrevRanks] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<Record<string, string | null>[]>([]);
  const [count, setCount] = useState(3);
  const [settled, setSettled] = useState(false); // leaderboard first shows previous order, then animates to the new one

  const answersRef = useRef<Record<string, Answer>>({});
  const scoresRef = useRef<Record<string, Score>>({});
  const closedRef = useRef(-1);
  const startRef = useRef(0);

  const q = questions[qIndex];
  const correctId = q?.correctAnswer[0];
  const allReady = members.every((m) => ready.has(m.id));

  // ---- Lobby: members tick "Tayyor" over ~2 s; a non-host waits for the host to start.
  useEffect(() => {
    if (phase !== "lobby") return;
    const timers = members
      .filter((m) => m.id !== ME_ID)
      .map((m) => window.setTimeout(() => setReady((s) => new Set(s).add(m.id)), 250 + Math.random() * 1900));
    return () => timers.forEach(clearTimeout);
  }, [phase, members]);

  const start = () => {
    const ids = members.map((m) => m.id);
    setRoster(members);
    scoresRef.current = blankScores(ids);
    setScores(scoresRef.current);
    setPrevRanks(rankOf(scoresRef.current));
    setHistory([]);
    setQIndex(0);
    closedRef.current = -1;
    setCount(3);
    setPhase("countdown");
  };

  useEffect(() => {
    if (phase !== "lobby" || isHost || !allReady) return;
    const t = window.setTimeout(() => {
      toast(`${hostName} kvizni boshladi`);
      start();
    }, 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, isHost, allReady, hostName]);

  const openQuestion = (i: number) => {
    answersRef.current = {};
    setAnswers({});
    setQIndex(i);
    startRef.current = Date.now();
    setDeadline(startRef.current + Q_MS);
    setPhase("question");
  };

  // ---- Countdown 3-2-1.
  useEffect(() => {
    if (phase !== "countdown") return;
    const t = window.setTimeout(() => (count > 1 ? setCount(count - 1) : openQuestion(0)), 800);
    return () => clearTimeout(t);
  }, [phase, count]);

  const closeQuestion = (i: number) => {
    if (closedRef.current === i) return;
    closedRef.current = i;
    const qq = questions[i];
    const before = scoresRef.current;
    const next: Record<string, Score> = {};
    for (const p of roster) {
      const s = before[p.id] ?? { score: 0, streak: 0, correct: 0, gain: 0 };
      const a = answersRef.current[p.id];
      if (a && a.opt === qq.correctAnswer[0]) {
        const streak = s.streak + 1;
        const speed = Math.round(1000 - 500 * Math.min(1, a.ms / Q_MS));
        const bonus = Math.min(500, (streak - 1) * 100);
        next[p.id] = { score: s.score + speed + bonus, streak, correct: s.correct + 1, gain: speed + bonus };
      } else {
        next[p.id] = { ...s, streak: 0, gain: 0 };
      }
    }
    setPrevRanks(rankOf(before));
    scoresRef.current = next;
    setScores(next);
    setHistory((h) => {
      const row = Object.fromEntries(roster.map((p) => [p.id, answersRef.current[p.id]?.opt ?? null]));
      const copy = [...h];
      copy[i] = row;
      return copy;
    });
    setPhase("reveal");
  };

  const record = (id: string, opt: string) => {
    if (answersRef.current[id] || closedRef.current === qIndex) return;
    answersRef.current = { ...answersRef.current, [id]: { opt, ms: Date.now() - startRef.current } };
    setAnswers(answersRef.current);
    if (Object.keys(answersRef.current).length >= roster.length) window.setTimeout(() => closeQuestion(qIndex), 500);
  };

  // ---- Question: bots answer at random times (~60 % correct); the deadline closes it.
  useEffect(() => {
    if (phase !== "question" || !q) return;
    const wrong = q.options.filter((o) => o.id !== q.correctAnswer[0]).map((o) => o.id);
    const timers = roster
      .filter((p) => p.id !== ME_ID)
      .map((p) =>
        window.setTimeout(() => {
          const opt = Math.random() < BOT_ACCURACY ? q.correctAnswer[0] : wrong[Math.floor(Math.random() * wrong.length)];
          record(p.id, opt);
        }, 1400 + Math.random() * 12_800),
      );
    timers.push(window.setTimeout(() => closeQuestion(qIndex), Q_MS + 150));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qIndex]);

  const advance = () => {
    if (phase === "reveal") {
      setSettled(false);
      setPhase("board");
    }
    else if (phase === "board") {
      if (qIndex + 1 < questions.length) openQuestion(qIndex + 1);
      else setPhase("podium");
    }
  };

  useEffect(() => {
    if (phase !== "board") return;
    const t = window.setTimeout(() => setSettled(true), 650);
    return () => clearTimeout(t);
  }, [phase, qIndex]);

  // ---- Reveal → leaderboard → next question.
  useEffect(() => {
    if (phase !== "reveal" && phase !== "board") return;
    const t = window.setTimeout(advance, phase === "reveal" ? REVEAL_MS : BOARD_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, qIndex]);

  const ranks = useMemo(() => rankOf(scores), [scores]);
  const ordered = useMemo(() => [...roster].sort((a, b) => ranks[a.id] - ranks[b.id]), [roster, ranks]);

  // ---------------- Render ----------------
  if (phase === "lobby") {
    const readyCount = members.filter((m) => ready.has(m.id)).length;
    return (
      <div className="rounded-lg border border-line bg-elev p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-bold text-fg">Guruh kvizi · {subjectName(subjectId)}</h2>
            <p className="mt-1 text-[13.5px] text-fg-muted">
              {questions.length} ta savol · har biriga 15 soniya · tezlik va ketma-ketlik uchun bonus
            </p>
          </div>
          <Badge tone={allReady ? "ok" : "neutral"}>
            <span className="tabular">{readyCount}/{members.length}</span> tayyor
          </Badge>
        </div>
        <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {members.map((m) => {
            const ok = ready.has(m.id);
            return (
              <li key={m.id} className="flex items-center gap-2.5 rounded-md border border-line bg-canvas px-2.5 py-2">
                <PlayerAvatar name={m.name} color={m.avatarColor} size={28} />
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-fg">{first(m)}</span>
                <AnimatePresence>
                  {ok && (
                    <motion.span
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="grid size-5 place-items-center rounded-full bg-ok text-white"
                      aria-label="Tayyor"
                    >
                      <Check className="size-3" strokeWidth={3} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {isHost ? (
            <PressKey tone="primary" size="lg" onClick={start} disabled={members.length < 1}>
              <Trophy /> Boshlash
            </PressKey>
          ) : (
            <p className="text-[13.5px] text-fg-muted">{allReady ? `${hostName} boshlamoqda…` : `${hostName} (host) boshlashini kutyapmiz…`}</p>
          )}
          {isHost && !allReady && <span className="text-[13px] text-fg-muted">Hamma tayyor bo‘lishini kutish ham mumkin</span>}
        </div>
      </div>
    );
  }

  if (phase === "countdown") {
    return (
      <div className="grid min-h-[360px] place-items-center rounded-lg border border-line bg-elev">
        <div className="text-center">
          <p className="text-[14px] text-fg-muted">Birinchi savol</p>
          <AnimatePresence mode="popLayout">
            <motion.p
              key={count}
              initial={{ scale: 1.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="tabular text-[88px] font-bold leading-none text-fg"
            >
              {count}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    );
  }

  if (phase === "podium") return <Podium ordered={ordered} scores={scores} ranks={ranks} questions={questions} history={history} roster={roster} isHost={isHost} onRestart={() => setPhase("lobby")} />;

  const mine = answers[ME_ID];
  const revealing = phase === "reveal";
  const answeredCount = Object.keys(answers).length;
  const myScore = scores[ME_ID];

  if (phase === "board") {
    const shownRanks = settled ? ranks : prevRanks;
    const shown = [...roster].sort((a, b) => (shownRanks[a.id] ?? 99) - (shownRanks[b.id] ?? 99));
    const top = shown.slice(0, 5);
    const meIn = top.some((u) => u.id === ME_ID);
    const meUser = roster.find((u) => u.id === ME_ID);
    return (
      <div className="rounded-lg border border-line bg-elev p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[18px] font-bold text-fg">Reyting · {qIndex + 1}/{questions.length}</h2>
          {isHost && <NextButton onClick={advance} last={qIndex + 1 >= questions.length} />}
        </div>
        <ol className="space-y-1.5">
          {top.map((u) => (
            <BoardRow key={u.id} u={u} rank={shownRanks[u.id]} prev={settled ? prevRanks[u.id] : undefined} s={scores[u.id]} />
          ))}
          {!meIn && meUser && (
            <>
              <li className="py-0.5 text-center text-fg-faint">⋯</li>
              <BoardRow u={meUser} rank={shownRanks[ME_ID]} prev={settled ? prevRanks[ME_ID] : undefined} s={scores[ME_ID]} />
            </>
          )}
        </ol>
      </div>
    );
  }

  // question / reveal
  const dist = q.options.map((o) => Object.values(answers).filter((a) => a.opt === o.id).length);
  const maxDist = Math.max(1, ...dist);
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-line bg-elev p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3 text-[13px] text-fg-muted">
          <span className="tabular font-medium">Savol {qIndex + 1}/{questions.length} · {q.topic}</span>
          <span className="tabular flex items-center gap-1.5">
            <Users className="size-3.5" />
            <span className="font-semibold text-fg">{answeredCount}/{roster.length}</span> javob berdi
          </span>
        </div>
        {!revealing && <TimeBar deadline={deadline} totalMs={Q_MS} />}
        <MathText className="mt-4 text-[19px] font-semibold leading-snug text-fg sm:text-[22px]">{q.stem}</MathText>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup">
        {q.options.map((o, i) => {
          const isCorrect = o.id === correctId;
          const picked = mine?.opt === o.id;
          const dim = revealing ? !isCorrect : !!mine && !picked;
          return (
            <motion.button
              key={o.id}
              role="radio"
              aria-checked={picked}
              disabled={!!mine || revealing}
              onClick={() => record(ME_ID, o.id)}
              whileTap={{ scale: 0.97 }}
              animate={{ opacity: dim ? 0.35 : 1 }}
              className="relative flex min-h-[76px] items-center gap-3 rounded-lg px-4 py-3 text-left text-white disabled:cursor-default sm:min-h-[96px]"
              style={{ background: TILES[i % 4].bg, boxShadow: `0 4px 0 ${TILES[i % 4].lip}` }}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-black/20 text-[15px] font-bold">{LETTERS[i]}</span>
              <MathText className="flex-1 text-[16px] font-semibold sm:text-[17px]">{o.text}</MathText>
              {revealing && isCorrect && <Check className="size-6 shrink-0" strokeWidth={3} />}
              {revealing && picked && !isCorrect && <X className="size-6 shrink-0" strokeWidth={3} />}
              {!revealing && picked && <span className="shrink-0 rounded bg-black/25 px-1.5 py-0.5 text-[11.5px] font-semibold">Javobingiz</span>}
            </motion.button>
          );
        })}
      </div>

      {!revealing && mine && <p className="text-center text-[13.5px] text-fg-muted">Javob qabul qilindi — boshqalarni kutyapmiz…</p>}

      {revealing && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="rounded-lg border border-line bg-elev p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              {mine?.opt === correctId ? (
                <p className="flex items-center gap-1.5 text-[15px] font-bold text-ok">
                  <Check className="size-4" strokeWidth={3} /> To‘g‘ri · <span className="tabular">+{myScore?.gain ?? 0}</span>
                  {(myScore?.streak ?? 0) > 1 && (
                    <span className="ml-1 inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-opp">
                      <Flame className="size-3.5" /> {myScore.streak}
                    </span>
                  )}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-[15px] font-bold text-bad">
                  <X className="size-4" strokeWidth={3} /> {mine ? "Noto‘g‘ri" : "Vaqt tugadi"}
                </p>
              )}
              {isHost && <NextButton onClick={advance} />}
            </div>
            <ul className="space-y-1.5">
              {q.options.map((o, i) => (
                <li key={o.id} className="flex items-center gap-2 text-[12.5px]">
                  <span className="w-4 font-bold text-fg-muted">{LETTERS[i]}</span>
                  <div className="h-5 flex-1 overflow-hidden rounded bg-subtle">
                    <motion.div
                      className="h-full rounded"
                      style={{ background: TILES[i % 4].bg }}
                      initial={{ width: 0 }}
                      animate={{ width: `${(dist[i] / maxDist) * 100}%` }}
                      transition={{ duration: 0.6, ease: "easeOut" }}
                    />
                  </div>
                  <span className="tabular w-6 text-right font-semibold text-fg">{dist[i]}</span>
                  <span className="w-4">{o.id === correctId && <Check className="size-3.5 text-ok" strokeWidth={3} />}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg border border-line bg-elev p-4">
            <p className="mb-1.5 text-[12.5px] font-semibold text-fg-muted">Izoh</p>
            <MathText className="text-[14px] leading-relaxed text-fg">{q.explanation}</MathText>
          </div>
        </motion.div>
      )}
    </div>
  );
}

function NextButton({ onClick, last }: { onClick: () => void; last?: boolean }) {
  return (
    <PressKey tone="plain" size="sm" onClick={onClick}>
      {last ? "Natijalar" : "Keyingi"} <ChevronRight />
    </PressKey>
  );
}

function BoardRow({ u, rank, prev, s }: { u: MockUser; rank: number; prev?: number; s?: Score }) {
  const me = u.id === ME_ID;
  const delta = prev ? prev - rank : 0;
  return (
    <motion.li
      layout
      transition={{ type: "spring", stiffness: 380, damping: 32 }}
      className={cn("flex items-center gap-3 rounded-md border px-3 py-2.5", me ? "border-brand bg-brand-tint" : "border-line bg-canvas")}
    >
      <span className="tabular w-6 text-center text-[15px] font-bold text-fg">{rank}</span>
      <PlayerAvatar name={u.name} color={u.avatarColor} size={30} />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">{first(u)}</span>
      {delta !== 0 && (
        <motion.span
          initial={{ opacity: 0, y: delta > 0 ? 6 : -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.35 }}
          className={cn("tabular flex items-center text-[12px] font-semibold", delta > 0 ? "text-ok" : "text-bad")}
        >
          {delta > 0 ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}
          {Math.abs(delta)}
        </motion.span>
      )}
      {!!s?.gain && <span className="tabular text-[12px] text-fg-muted">+{s.gain}</span>}
      <span className="tabular w-14 text-right text-[15px] font-bold text-fg">{s?.score ?? 0}</span>
    </motion.li>
  );
}

function Podium({
  ordered, scores, ranks, questions, history, roster, isHost, onRestart,
}: {
  ordered: MockUser[];
  scores: Record<string, Score>;
  ranks: Record<string, number>;
  questions: ReturnType<typeof roomQuizQuestions>;
  history: Record<string, string | null>[];
  roster: MockUser[];
  isHost: boolean;
  onRestart: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const top3 = ordered.slice(0, 3);
  const podium = [top3[1], top3[0], top3[2]];
  const heights = ["h-24", "h-32", "h-16"];
  const places = [2, 1, 3];
  const myRank = ranks[ME_ID];
  const myXp = XP_BY_RANK[myRank - 1] ?? 15;

  const review = questions
    .map((qq, i) => {
      const row = history[i] ?? {};
      const right = roster.filter((p) => row[p.id] === qq.correctAnswer[0]).length;
      return { q: qq, pct: Math.round((right / Math.max(1, roster.length)) * 100), mineWrong: row[ME_ID] !== qq.correctAnswer[0] };
    })
    .sort((a, b) => a.pct - b.pct);
  const myWrong = review.filter((r) => r.mineWrong).map((r) => r.q.id);

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-line bg-elev p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[20px] font-bold text-fg">Kviz yakunlandi</h2>
          <p className="text-[13.5px] text-fg-muted">
            Siz <span className="tabular font-semibold text-fg">{myRank}-o‘rin</span> ·{" "}
            <span className="tabular font-semibold text-fg">{scores[ME_ID]?.score ?? 0}</span> ball ·{" "}
            <span className="tabular font-semibold text-brand-text">+{myXp} XP</span>
          </p>
        </div>
        <div className="mx-auto mt-6 grid max-w-md grid-cols-3 items-end gap-2">
          {podium.map((u, i) =>
            u ? (
              <motion.div
                key={u.id}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: [0.3, 0.6, 0][i] }}
                className="flex flex-col items-center gap-1.5"
              >
                {places[i] === 1 && <Crown className="size-5 text-opp" />}
                <PlayerAvatar name={u.name} color={u.avatarColor} size={places[i] === 1 ? 52 : 42} ring={u.id === ME_ID ? "var(--brand)" : undefined} />
                <p className="max-w-full truncate text-[13px] font-semibold text-fg">{first(u)}</p>
                <p className="tabular text-[12px] text-fg-muted">{scores[u.id]?.score ?? 0} · +{XP_BY_RANK[places[i] - 1]} XP</p>
                <div className={cn("grid w-full place-items-center rounded-t-md bg-subtle", heights[i])}>
                  <span className="tabular text-[26px] font-bold text-fg">{places[i]}</span>
                </div>
              </motion.div>
            ) : (
              <div key={i} />
            ),
          )}
        </div>
      </div>

      <div className="rounded-lg border border-line bg-elev">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h3 className="text-[14px] font-semibold text-fg">Guruh review · eng ko‘p xato qilingan savollar</h3>
          <div className="flex gap-2">
            {myWrong.length > 0 && (
              <PressKey
                tone="subtle"
                size="sm"
                disabled={saved}
                onClick={() => {
                  addMistakes(myWrong, "room");
                  setSaved(true);
                  toast.success(`${myWrong.length} ta savol xatolar daftariga qo‘shildi`);
                }}
              >
                <NotebookPen /> {saved ? "Qo‘shildi" : "Xatolar daftariga"}
              </PressKey>
            )}
            {isHost && (
              <PressKey tone="plain" size="sm" onClick={onRestart}>
                <RotateCcw /> Qayta o‘ynash
              </PressKey>
            )}
          </div>
        </div>
        <ul className="divide-y divide-line">
          {review.slice(0, 3).map(({ q: qq, pct, mineWrong }) => {
            const ci = qq.options.findIndex((o) => o.id === qq.correctAnswer[0]);
            return (
              <li key={qq.id} className="space-y-1.5 px-4 py-3">
                <div className="flex items-center gap-2 text-[12.5px]">
                  <Badge tone={pct < 50 ? "bad" : "neutral"}>
                    <span className="tabular">{pct}%</span> to‘g‘ri
                  </Badge>
                  <span className="text-fg-muted">{qq.topic}</span>
                  {mineWrong && <span className="text-bad">· siz ham xato qildingiz</span>}
                </div>
                <MathText className="text-[14px] text-fg">{qq.stem}</MathText>
                <div className="flex items-center gap-1.5 text-[13px] text-fg-muted">
                  To‘g‘ri javob: <span className="font-semibold text-ok">{LETTERS[ci]})</span>
                  <MathText className="font-medium text-fg">{qq.options[ci]?.text ?? ""}</MathText>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
