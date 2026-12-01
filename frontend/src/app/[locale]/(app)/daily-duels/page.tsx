"use client";

import { useMemo, useState } from "react";
import { BellRing, Clock, Plus } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { QuizRunner, QuizSummary } from "@/components/game/quiz-runner";
import { ResultChip } from "@/components/game/rating";
import { Tabs, SubjectDot, subjectName } from "@/components/kit";
import { EmptyLine, TitleRow } from "@/components/social/ui";
import { finishDaily, timeUntil, useDaily, userById, QUESTIONS_BY_SUBJECT } from "@/lib/api";
import type { QuizAnswer } from "@/components/game/quiz-runner";
import { DailyDuelsServer } from "@/components/game/daily-server";
import { USE_BACKEND } from "@/lib/backend";

type Tab = "active" | "done";

/** Real backend: server-run async duels (REST /api/daily). Mock mode: local mock DB as before. */
export default function DailyDuelsPage() {
  return USE_BACKEND ? <DailyDuelsServer /> : <DailyDuelsMock />;
}

function DailyDuelsMock() {
  const daily = useDaily();
  const [tab, setTab] = useState<Tab>("active");
  const [playing, setPlaying] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; answers: QuizAnswer[] } | null>(null);
  const game = daily.find((d) => d.id === playing);
  const questions = useMemo(
    () => (game ? [...QUESTIONS_BY_SUBJECT[game.subjectId]].sort(() => Math.random() - 0.5).slice(0, 10) : []),
    [game],
  );

  if (game && !result) {
    const opp = userById(game.opponentId)!;
    return (
      <div className="mx-auto max-w-2xl">
        <TitleRow className="mb-4" title={`vs ${opp.username}`} />
        <QuizRunner
          questions={questions}
          feedback={false}
          secondsPerQuestion={90}
          header={subjectName(game.subjectId)}
          onFinish={(answers) => {
            const score = answers.filter((a) => a.correct).length;
            finishDaily(game.id, score);
            setResult({ id: game.id, answers });
          }}
        />
      </div>
    );
  }

  if (result) {
    const d = daily.find((x) => x.id === result.id)!;
    const opp = userById(d.opponentId)!;
    return (
      <div className="mx-auto max-w-2xl">
        <TitleRow className="mb-4" title="Yakunlandi" />
        <QuizSummary
          answers={result.answers}
          title={d.oppScore !== null ? `${opp.username}: ${d.oppScore} / 10` : "Raqib hali o‘ynamadi"}
          actions={
            <>
              <PressKey
                tone="primary"
                onClick={() => {
                  setResult(null);
                  setPlaying(null);
                  setTab("done");
                }}
              >
                Orqaga
              </PressKey>
              <Link href="/practice" className={pressKey({ tone: "plain" })}>
                Xatolar
              </Link>
            </>
          }
        />
      </div>
    );
  }

  const active = [...daily.filter((d) => d.turn === "me"), ...daily.filter((d) => d.turn === "opponent")];
  const done = daily.filter((d) => d.turn === "done");
  const list = tab === "active" ? active : done;

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      <TitleRow
        title="Kunlik duellar"
        action={
          <Link href="/play" aria-label="Yangi kunlik duel" className={pressKey({ tone: "plain", size: "lg", className: "px-3.5" })}>
            <Plus className="!size-5" />
          </Link>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "active", label: "Joriy", count: active.length },
          { value: "done", label: "Tugagan", count: done.length },
        ]}
      />
      <ul className="rounded-lg bg-elev py-1">
        {list.length === 0 ? (
          <li>
            <EmptyLine
              text={tab === "active" ? "Faol kunlik duel yo‘q" : "Tugagan duel yo‘q"}
              action={<Link href="/play" className={pressKey({ tone: "primary", size: "xl", className: "px-10" })}>O‘ynash</Link>}
            />
          </li>
        ) : (
          list.map((d) => {
            const opp = userById(d.opponentId)!;
            return (
              <li key={d.id} className="flex min-h-16 items-center gap-3 py-2 pl-4 pr-3">
                <PlayerAvatar name={opp.name} color={opp.avatarColor} size={40} className="rounded-md" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-baseline gap-1.5">
                    <span className="truncate text-[15px] font-bold text-fg">{opp.username}</span>
                    <span className="tabular shrink-0 text-[13px] text-fg-muted">({opp.ratings[d.subjectId].rating})</span>
                  </p>
                  <p className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[13px] text-fg-muted">
                    <SubjectDot subjectId={d.subjectId} /> {subjectName(d.subjectId)}
                    {d.turn !== "done" && (
                      <>
                        <Clock className="ml-1 size-3.5 shrink-0" /> <span className="truncate">{timeUntil(d.deadline)}</span>
                      </>
                    )}
                  </p>
                </div>
                {d.turn === "me" && (
                  <PressKey tone="primary" className="h-11 px-5 text-[15px] font-bold" onClick={() => setPlaying(d.id)}>
                    O‘ynash
                  </PressKey>
                )}
                {d.turn === "opponent" && (
                  <>
                    <span className="tabular text-[14px] font-semibold text-fg-muted">{d.myScore}/10</span>
                    <PressKey
                      tone="plain"
                      className="h-11 w-11 px-0"
                      aria-label="Eslatish"
                      onClick={() => toast.success(`${opp.username}ga eslatma yuborildi`)}
                    >
                      <BellRing className="!size-5" />
                    </PressKey>
                  </>
                )}
                {d.turn === "done" && (
                  <span className="flex items-center gap-2">
                    {d.result && <ResultChip outcome={d.result} label={d.result === "win" ? "G" : d.result === "loss" ? "M" : "D"} />}
                    <span className="tabular text-[15px] font-bold text-fg">
                      {d.myScore} : {d.oppScore ?? "?"}
                    </span>
                  </span>
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
