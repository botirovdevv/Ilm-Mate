"use client";

import { Check, Crown, Flame, Radio, SkipForward, Trophy, Users, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { EmptyState, subjectName } from "@/components/kit";
import { MathText } from "@/components/game/math-text";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { PressKey } from "@/components/game/press-key";
import { TimeBar } from "@/components/game/time-bar";
import { useLiveQuiz } from "@/lib/api/live";
import type { LiveQuizPlayer, LiveQuizState } from "@/lib/types/events";
import { cn } from "@/lib/utils";

/** Kahoot-style tile colours (same as the room quiz). */
const TILES = [
  { bg: "#d8433b", lip: "#9e2c26" },
  { bg: "#2f6fd6", lip: "#1f4c98" },
  { bg: "#c98a0f", lip: "#8d6008" },
  { bg: "#3d8b2f", lip: "#285e1f" },
];
const LETTERS = ["A", "B", "C", "D"];

export function LiveQuizScreen({ pin }: { pin: string }) {
  const { state, offset, kicked, missing, answer, host } = useLiveQuiz(pin);

  if (kicked) return <Gone title="Siz o‘yindan chiqarildingiz" />;
  if (missing) return <Gone title="O‘yin topilmadi" description="PIN noto‘g‘ri, o‘yin tugagan yoki siz unga qo‘shilmagansiz." />;
  if (!state) return <p className="py-16 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <Header s={state} />
      {state.isHost ? <HostView s={state} offset={offset} host={host} /> : <PlayerView s={state} offset={offset} answer={answer} />}
    </div>
  );
}

function Gone({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mx-auto max-w-[560px]">
      <EmptyState icon={<Radio />} title={title} description={description} action={<Link href="/live" className="text-[14px] font-bold text-brand-text">Jonli viktorinaga qaytish</Link>} />
    </div>
  );
}

function Header({ s }: { s: LiveQuizState }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-[20px] font-bold text-fg">{s.title}</h1>
        <p className="text-[13px] font-semibold text-fg-muted">
          {subjectName(s.subjectId)} · {s.index >= 0 && s.phase !== "ended" ? `${s.index + 1}/${s.total}-savol` : `${s.total} savol`}
        </p>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-elev px-3 py-1.5 text-[14px] font-bold text-fg">
        <Users className="size-4" /> <span className="tabular">{s.playerCount}</span>
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ host (big screen)
function HostView({ s, offset, host }: { s: LiveQuizState; offset: number; host: (a: "start" | "next" | "end" | "kick", id?: string) => void }) {
  if (s.phase === "lobby") {
    return (
      <div className="space-y-4">
        <section className="rounded-lg bg-elev p-6 text-center">
          <p className="text-[15px] font-semibold text-fg-muted">Ilm-Mate → Jonli viktorina → PIN</p>
          <p className="mt-1 text-[56px] font-black leading-none tracking-[0.12em] text-fg tabular sm:text-[80px]">
            {s.pin.slice(0, 3)} {s.pin.slice(3)}
          </p>
        </section>
        <section className="rounded-lg bg-elev p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[16px] font-bold text-fg">O‘yinchilar</h2>
            <PressKey size="lg" onClick={() => host("start")} disabled={s.playerCount === 0}>Boshlash</PressKey>
          </div>
          {s.players.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-fg-muted">O‘quvchilar PIN bilan kirishini kuting…</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {s.players.map((p) => (
                <li key={p.id} className="inline-flex items-center gap-2 rounded-md bg-black/20 py-1.5 pl-2 pr-1 text-[14px] font-bold text-fg">
                  <PlayerAvatar name={p.nickname} color={p.avatarColor} size={24} />
                  {p.nickname}
                  <button aria-label={`${p.nickname}ni chiqarish`} onClick={() => host("kick", p.id)} className="grid size-7 place-items-center rounded text-fg-faint hover:bg-black/20 hover:text-bad">
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  if (s.phase === "ended") return <Final s={s} />;

  return (
    <div className="space-y-4">
      {s.question && s.phase !== "leaderboard" && (
        <section className="rounded-lg bg-elev p-5">
          <MathText className="text-[22px] font-bold leading-snug text-fg sm:text-[26px]">{s.question.stem}</MathText>
          {s.phase === "question" && s.endsAt && (
            <div className="mt-4">
              <TimeBar deadline={s.endsAt} totalMs={s.timeSec * 1000} offset={offset} />
            </div>
          )}
        </section>
      )}
      {(s.phase === "question" || s.phase === "reveal") && s.question && (
        <div className="grid gap-2 sm:grid-cols-2">
          {s.question.options.map((o, i) => {
            const correct = s.reveal?.correct.includes(o.id);
            const n = s.reveal?.counts[o.id] ?? 0;
            return (
              <div
                key={o.id}
                className={cn("flex min-h-16 items-center gap-3 rounded-md px-4 py-3 text-white transition-opacity", s.reveal && !correct && "opacity-45")}
                style={{ background: TILES[i % 4].bg, boxShadow: `0 4px 0 ${TILES[i % 4].lip}` }}
              >
                <span className="text-[18px] font-black">{LETTERS[i]}</span>
                <MathText className="flex-1 text-[17px] font-bold">{o.text}</MathText>
                {s.reveal && (
                  <span className="inline-flex items-center gap-1 text-[18px] font-black tabular">
                    {correct && <Check className="size-5" />} {n}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {s.phase === "reveal" && s.reveal?.explanation && (
        <section className="rounded-lg bg-elev p-4 text-[15px] text-fg-muted">
          <MathText>{s.reveal.explanation}</MathText>
        </section>
      )}
      {s.phase === "leaderboard" && <Board players={s.players} title="Natijalar" />}
      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-bold text-fg-muted">
          {s.phase === "question" ? <><span className="tabular text-fg">{s.answeredCount}</span>/{s.playerCount} javob berdi</> : ""}
        </p>
        <div className="flex gap-2">
          <PressKey tone="ghost" size="lg" onClick={() => host("end")}>Tugatish</PressKey>
          <PressKey size="lg" onClick={() => host("next")}>
            {s.phase === "question" ? <><SkipForward /> O‘tkazib yuborish</> : s.phase === "reveal" && s.index >= s.total - 1 ? "Yakuniy natija" : s.phase === "reveal" ? "Natijalar" : "Keyingi savol"}
          </PressKey>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ player (phone)
function PlayerView({ s, offset, answer }: { s: LiveQuizState; offset: number; answer: (index: number, optionId: string) => void }) {
  const me = s.me;
  if (!me) return null;
  if (s.phase === "lobby") {
    return (
      <section className="rounded-lg bg-elev p-8 text-center">
        <PlayerAvatar name={me.nickname} color={s.players.find((p) => p.id === me.id)?.avatarColor ?? "#3f8a24"} size={64} className="mx-auto" />
        <p className="mt-3 text-[22px] font-bold text-fg">{me.nickname}</p>
        <p className="mt-1 text-[15px] text-fg-muted">Siz o‘yindasiz! Boshlovchi boshlashini kuting…</p>
      </section>
    );
  }
  if (s.phase === "ended") return <Final s={s} />;

  if (s.phase === "question" && s.question) {
    if (me.answer) {
      return (
        <section className="rounded-lg bg-elev p-8 text-center">
          <p className="text-[20px] font-bold text-fg">Javob qabul qilindi</p>
          <p className="mt-1 text-[15px] text-fg-muted">Boshqalarni kutamiz…</p>
        </section>
      );
    }
    return (
      <div className="space-y-3">
        <section className="rounded-lg bg-elev p-4">
          <MathText className="text-[18px] font-bold text-fg">{s.question.stem}</MathText>
          {s.endsAt && (
            <div className="mt-3">
              <TimeBar deadline={s.endsAt} totalMs={s.timeSec * 1000} offset={offset} />
            </div>
          )}
        </section>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {s.question.options.map((o, i) => (
            <button
              key={o.id}
              onClick={() => answer(s.index, o.id)}
              className="flex min-h-16 items-center gap-3 rounded-md px-4 py-3 text-left text-white active:translate-y-[2px]"
              style={{ background: TILES[i % 4].bg, boxShadow: `0 4px 0 ${TILES[i % 4].lip}` }}
            >
              <span className="text-[18px] font-black">{LETTERS[i]}</span>
              <MathText className="flex-1 text-[16px] font-bold">{o.text}</MathText>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // reveal / leaderboard
  return (
    <div className="space-y-3">
      {s.phase === "reveal" && (
        <section className={cn("rounded-lg p-6 text-center text-white", me.lastCorrect ? "bg-ok" : "bg-bad")}>
          <p className="text-[26px] font-black">{me.lastCorrect ? "To‘g‘ri!" : me.answer ? "Noto‘g‘ri" : "Vaqt tugadi"}</p>
          {me.lastCorrect && <p className="mt-1 text-[20px] font-bold tabular">+{me.lastPoints}</p>}
          {me.streak >= 2 && (
            <p className="mt-2 inline-flex items-center gap-1 text-[15px] font-bold"><Flame className="size-5" /> {me.streak} tadan ketma-ket</p>
          )}
        </section>
      )}
      <section className="flex items-center justify-between rounded-lg bg-elev p-4">
        <span className="text-[15px] font-semibold text-fg-muted">O‘rningiz</span>
        <span className="text-[22px] font-black text-fg tabular">{me.rank}-o‘rin · {me.score}</span>
      </section>
      {s.phase === "leaderboard" && <Board players={s.players} title="Top 5" meId={me.id} />}
    </div>
  );
}

// ------------------------------------------------------------------ shared
function Board({ players, title, meId }: { players: LiveQuizPlayer[]; title: string; meId?: string }) {
  return (
    <section className="overflow-hidden rounded-lg bg-elev">
      <h2 className="px-4 pt-4 text-[16px] font-bold text-fg">{title}</h2>
      <ol className="mt-2">
        {players.map((p) => (
          <li key={p.id} className={cn("flex items-center gap-3 px-4 py-2.5", p.id === meId && "bg-brand-tint")}>
            <span className="w-6 text-[15px] font-black text-fg-muted tabular">{p.rank}</span>
            <PlayerAvatar name={p.nickname} color={p.avatarColor} size={30} />
            <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{p.nickname}</span>
            {p.streak >= 2 && <Flame className="size-4 text-[#e3a540]" aria-label={`${p.streak} ketma-ket`} />}
            <span className="text-[15px] font-black text-fg tabular">{p.score}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Final({ s }: { s: LiveQuizState }) {
  const order = [1, 0, 2]; // 2nd, 1st, 3rd
  const heights = ["h-24", "h-32", "h-20"];
  return (
    <div className="space-y-4">
      <section className="rounded-lg bg-elev p-5">
        <h2 className="flex items-center justify-center gap-2 text-[20px] font-bold text-fg"><Trophy className="size-6 text-[#e3a540]" /> G‘oliblar</h2>
        <div className="mt-6 flex items-end justify-center gap-3">
          {order.map((i, col) => {
            const p = s.podium[i];
            if (!p) return <div key={i} className="w-24" />;
            return (
              <div key={p.id} className="flex w-24 flex-col items-center gap-2">
                {i === 0 && <Crown className="size-6 text-[#e3a540]" />}
                <PlayerAvatar name={p.nickname} color={p.avatarColor} size={44} />
                <span className="w-full truncate text-center text-[14px] font-bold text-fg">{p.nickname}</span>
                <div className={cn("flex w-full items-start justify-center rounded-t-md bg-key pt-2 text-[22px] font-black text-fg", heights[col])}>{i + 1}</div>
                <span className="text-[13px] font-bold text-fg-muted tabular">{p.score}</span>
              </div>
            );
          })}
        </div>
        {s.me && (
          <p className="mt-5 text-center text-[16px] font-bold text-fg">
            Siz: {s.me.rank}-o‘rin · {s.me.score} ball · {s.me.correct}/{s.total} to‘g‘ri
          </p>
        )}
      </section>
      {s.isHost && s.players.length > 0 && <Board players={s.players} title="To‘liq natijalar" />}
      <div className="flex justify-center">
        <Link href="/live" className="text-[15px] font-bold text-brand-text">Yangi o‘yin</Link>
      </div>
    </div>
  );
}
