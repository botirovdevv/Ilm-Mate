"use client";

import { useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { QuizRunner, QuizSummary, type QuizAnswer } from "@/components/game/quiz-runner";
import { SubjectDot, Tabs } from "@/components/kit";
import { reviewMistake, useMistakes } from "@/lib/api";
import { subjectOfQuestion } from "@/lib/api/learn";
import { SUBJECT_TREE } from "@/mocks/db/content";
import type { Question } from "@/lib/types/domain";
import { cn } from "@/lib/utils";
import { BigSelect, Card } from "./keys";

const fmtDate = (at: number) => {
  const d = new Date(at);
  const months = ["yan", "fev", "mar", "apr", "may", "iyun", "iyul", "avg", "sen", "okt", "noy", "dek"];
  return `${d.getDate()}-${months[d.getMonth()]}`;
};

export function PracticeMistakes() {
  const mistakes = useMistakes();
  const [subject, setSubject] = useState("all");
  const [view, setView] = useState<"active" | "mastered">("active");
  const [session, setSession] = useState<{ questions: Question[]; key: number } | null>(null);
  const [answers, setAnswers] = useState<QuizAnswer[] | null>(null);
  const [now] = useState(() => Date.now());

  const rows = useMemo(
    () => mistakes.map((m) => ({ ...m, subjectId: subjectOfQuestion(m.questionId) })).filter((m) => subject === "all" || m.subjectId === subject),
    [mistakes, subject],
  );
  const active = rows.filter((m) => !m.mastered).sort((a, b) => a.nextReviewAt - b.nextReviewAt);
  const mastered = rows.filter((m) => m.mastered);
  const due = active.filter((m) => m.nextReviewAt <= now);

  const start = () => {
    setAnswers(null);
    setSession({ questions: due.map((m) => m.question), key: (session?.key ?? 0) + 1 });
  };

  if (session && !answers)
    return (
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <p className="tabular text-[14px] font-bold text-fg">{session.questions.length} ta savol</p>
          <button onClick={() => setSession(null)} className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15" aria-label="To‘xtatish">
            <X className="size-5" />
          </button>
        </div>
        <QuizRunner key={session.key} questions={session.questions} feedback onAnswer={(a) => reviewMistake(a.question.id, a.correct)} onFinish={setAnswers} />
      </Card>
    );

  if (session && answers)
    return (
      <Card>
        <QuizSummary
          answers={answers}
          title="Natija"
          actions={
            <PressKey
              size="xl"
              block
              onClick={() => {
                setSession(null);
                const ok = answers.filter((a) => a.correct).length;
                toast.success(`+${ok * 3} XP`);
              }}
            >
              Daftarga qaytish
            </PressKey>
          }
        />
      </Card>
    );

  const list = view === "active" ? active : mastered;

  return (
    <div className="space-y-4">
      <Card className="space-y-4 text-center">
        <div>
          <p className={cn("tabular text-[56px] font-bold leading-none", due.length ? "text-opp" : "text-ok")}>{due.length}</p>
          <p className="mt-1 text-[14px] font-semibold text-fg-muted">bugun takrorlash</p>
        </div>
        {due.length ? (
          <PressKey size="xl" block className="h-16 text-[20px]" onClick={start}>
            Takrorlash
          </PressKey>
        ) : (
          <Link href="/practice?tab=topic" className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-16 text-[20px]")}>
            Mashq qilish
          </Link>
        )}
      </Card>

      <section className="overflow-hidden rounded-lg bg-elev">
        <div className="flex items-end justify-between gap-3 px-4">
          <Tabs
            value={view}
            onChange={setView}
            options={[
              { value: "active", label: "Faol", count: active.length },
              { value: "mastered", label: "O‘zlashtirilgan", count: mastered.length },
            ]}
          />
        </div>
        <div className="p-3">
          <BigSelect
            label="Fan"
            value={subject}
            onChange={setSubject}
            options={[["all", "Barcha fanlar"], ...SUBJECT_TREE.map((s): [string, string] => [s.id, s.name])]}
          />
        </div>
        {list.length === 0 ? (
          <p className="px-4 pb-5 pt-2 text-center text-[14px] text-fg-muted">Bo‘sh</p>
        ) : (
          <ul>
            {list.map((m) => {
              const isDue = !m.mastered && m.nextReviewAt <= now;
              return (
                <li key={m.questionId} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                  <SubjectDot subjectId={m.subjectId} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{m.question.topic}</span>
                  {m.mastered ? (
                    <Check className="size-5 text-ok" />
                  ) : (
                    <>
                      <span className="tabular text-[12.5px] text-fg-faint" aria-label={`Bosqich ${m.step + 1} / 5`}>{m.step + 1}/5</span>
                      <span className={cn("tabular w-16 text-right text-[13px] font-semibold", isDue ? "text-opp" : "text-fg-muted")}>
                        {isDue ? "Bugun" : fmtDate(m.nextReviewAt)}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
