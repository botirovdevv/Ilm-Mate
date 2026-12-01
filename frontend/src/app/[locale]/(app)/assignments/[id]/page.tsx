"use client";

/**
 * Taking a teacher assignment (PRD §8.8). Real mode: the server serves one question at a time and owns the attempt
 * deadline (time limit or due date); single answers aren't marked until the attempt ends. Mock mode runs the questions
 * locally with QuizRunner.
 */
import { use, useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { MathText } from "@/components/game/math-text";
import { TimeBar } from "@/components/game/time-bar";
import { QuizRunner } from "@/components/game/quiz-runner";
import { TitleRow } from "@/components/social/ui";
import {
  TEACHER_BACKEND, answerAssignment, assignmentFocusLost, finishMockAttempt, mockAssignmentQuestions, nextAssignmentQuestion, startAssignment,
  teacherErrorText, timeUntil, useAssignment, useMyAttempts, type AssignmentInfo, type AttemptResult,
} from "@/lib/api";
import type { AssignmentNextResponse } from "@/lib/types/events";
import { cn } from "@/lib/utils";

export default function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const a = useAssignment(id);
  const [playing, setPlaying] = useState(false);
  const [shown, setShown] = useState<AttemptResult | null>(null);

  if (a === undefined) return <p className="py-24 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;
  if (a === null)
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-16 text-center">
        <p className="text-[15px] font-semibold text-fg-muted">Topshiriq topilmadi.</p>
        <Link href="/classes" className={pressKey({ tone: "plain", size: "lg" })}>
          Sinflarim
        </Link>
      </div>
    );

  if (playing)
    return TEACHER_BACKEND ? (
      <ServerRun
        a={a}
        onDone={(r) => {
          setPlaying(false);
          setShown(r);
        }}
      />
    ) : (
      <MockRun a={a} onDone={() => setPlaying(false)} />
    );

  return <Overview a={a} shown={shown} onStart={() => setPlaying(true)} />;
}

function Overview({ a, shown, onStart }: { a: AssignmentInfo; shown: AttemptResult | null; onStart: () => void }) {
  const attempts = useMyAttempts(a.id);
  const last = shown ?? attempts[attempts.length - 1] ?? null;
  const my = a.my;
  const meta = [
    `${a.questionCount} savol`,
    a.timeLimitSec ? `${Math.round(a.timeLimitSec / 60)} daqiqa` : "vaqt cheklanmagan",
    `${a.maxAttempts} urinish`,
    a.closed ? "muddati o‘tgan" : `muddat ${timeUntil(a.dueAt)}`,
  ];
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <TitleRow title={a.title} />
      <div className="rounded-lg bg-elev p-5">
        <p className="text-[13px] text-fg-muted">
          {a.className} · {a.topic}
        </p>
        <p className="mt-1 text-[14px] text-fg">{meta.join(" · ")}</p>
        {my && (
          <p className="mt-3 text-[14px] text-fg-muted">
            Urinishlar: <b className="tabular text-fg">{my.attemptsUsed}/{a.maxAttempts}</b>
            {my.best !== null && (
              <>
                {" "}· eng yaxshi natija <b className="tabular text-fg">{my.best}%</b>
              </>
            )}
          </p>
        )}
      </div>
      {my && (my.inProgress || my.canStart) && (
        <PressKey size="lg" block onClick={onStart}>
          {my.inProgress ? "Davom etish" : my.attemptsUsed ? "Qayta yechish" : "Boshlash"}
        </PressKey>
      )}
      {last && <ResultView r={last} />}
      <Link href={`/classes?c=${a.classId}`} className={pressKey({ tone: "plain", size: "lg" })}>
        Orqaga
      </Link>
    </div>
  );
}

function ResultView({ r }: { r: AttemptResult }) {
  return (
    <section className="space-y-3">
      <div className="rounded-lg bg-elev p-5">
        <p className="text-[13px] text-fg-muted">
          {r.number}-urinish{r.reason === "timeout" && " · vaqt tugadi"}
        </p>
        <p className="tabular text-[36px] font-semibold tracking-[-0.02em] text-fg">
          {r.correct} <span className="text-[18px] text-fg-muted">/ {r.total}</span>
          <span className="ml-3 text-[20px] text-fg-muted">{r.percent}%</span>
        </p>
        {!r.revealed && <p className="mt-1 text-[13.5px] text-fg-muted">To‘g‘ri javoblar urinishlar tugagach yoki muddat o‘tgach ochiladi.</p>}
      </div>
      <ul className="space-y-2">
        {r.items.map((it) => (
          <li key={it.index} className="rounded-lg bg-elev p-4">
            <div className="flex items-start gap-2.5">
              <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", it.correct ? "bg-ok/20 text-ok" : "bg-bad/20 text-bad")}>
                {it.correct ? <Check className="size-4" /> : <X className="size-4" />}
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <MathText className="text-[14.5px] text-fg">{it.stem}</MathText>
                <p className="text-[12.5px] text-fg-muted">
                  Javobingiz: {it.answer ? optionText(it.options, it.answer[0]) : "—"}
                  {it.correctAnswer && !it.correct && <> · To‘g‘ri: {optionText(it.options, it.correctAnswer[0])}</>}
                </p>
                {it.explanation && <MathText className="text-[13px] text-fg-muted">{it.explanation}</MathText>}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const optionText = (options: { id: string; text: string }[], id: string) => {
  const k = options.findIndex((o) => o.id === id);
  return k < 0 ? id : `${String.fromCharCode(65 + k)}) ${options[k].text}`;
};

function ServerRun({ a, onDone }: { a: AssignmentInfo; onDone: (r: AttemptResult | null) => void }) {
  const [state, setState] = useState<AssignmentNextResponse | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [offset, setOffset] = useState(0);
  const open = state && !state.done ? state : null;

  const apply = useCallback(
    (r: AssignmentNextResponse) => {
      if (r.done) return onDone(r.result);
      setOffset(r.serverNow - Date.now());
      setPicked(null);
      setState(r);
    },
    [onDone],
  );

  useEffect(() => {
    startAssignment(a.id)
      .then(apply)
      .catch((e) => {
        toast.error(teacherErrorText(e));
        onDone(null);
      });
  }, [a.id, apply, onDone]);

  // Server deadline: when it passes, ask again (the server closes the attempt as a timeout).
  useEffect(() => {
    if (!open) return;
    const ms = open.deadline - (Date.now() + offset) + 1800;
    const t = setTimeout(() => void nextAssignmentQuestion(a.id).then(apply).catch(() => onDone(null)), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [open, offset, a.id, apply, onDone]);

  useEffect(() => {
    if (!open) return;
    const onVis = () => document.visibilityState === "hidden" && void assignmentFocusLost(a.id);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [open, a.id]);

  const submit = async () => {
    if (!open || !picked || sending) return;
    setSending(true);
    try {
      const r = await answerAssignment(a.id, { questionId: open.question.id, answer: [picked] });
      if (r.late) toast("Vaqt tugadi");
      if (r.done) onDone(r.result ?? null);
      else apply(await nextAssignmentQuestion(a.id));
    } catch (e) {
      toast.error(teacherErrorText(e));
      apply(await nextAssignmentQuestion(a.id).catch(() => ({ done: true as const, result: null as unknown as AttemptResult })));
    } finally {
      setSending(false);
    }
  };

  if (!open) return <p className="py-24 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;
  const q = open.question;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <TitleRow title={a.title} />
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
          <span>{q.topic}</span>
          <span className="tabular">
            {open.index + 1} / {open.total}
          </span>
        </div>
        <div className="flex gap-1">
          {Array.from({ length: open.total }, (_, k) => (
            <span key={k} className={cn("h-1 flex-1 rounded-full", k < open.index ? "bg-fg-muted" : k === open.index ? "bg-brand/50" : "bg-subtle")} />
          ))}
        </div>
        {a.timeLimitSec && <TimeBar deadline={open.deadline} totalMs={open.windowMs} offset={offset} />}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={q.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="space-y-4">
          <MathText className="text-[18px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
          <div className="grid gap-2" role="radiogroup">
            {q.options.map((o, k) => {
              const sel = picked === o.id;
              return (
                <button
                  key={o.id}
                  role="radio"
                  aria-checked={sel}
                  disabled={sending}
                  onClick={() => setPicked(o.id)}
                  className={cn(
                    "flex min-h-12 items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left text-[15px] transition-colors",
                    sel ? "border-brand bg-brand-tint" : "border-line bg-elev hover:border-line-strong",
                  )}
                >
                  <span className={cn("grid size-6 shrink-0 place-items-center rounded text-[12px] font-semibold", sel ? "bg-brand text-brand-fg" : "bg-subtle text-fg-muted")}>
                    {String.fromCharCode(65 + k)}
                  </span>
                  <MathText className="flex-1 text-fg">{o.text}</MathText>
                </button>
              );
            })}
          </div>
        </motion.div>
      </AnimatePresence>
      <div className="flex justify-end">
        <PressKey tone="primary" size="lg" disabled={!picked || sending} onClick={submit}>
          {open.index + 1 === open.total ? "Yakunlash" : "Keyingisi"}
        </PressKey>
      </div>
    </div>
  );
}

function MockRun({ a, onDone }: { a: AssignmentInfo; onDone: () => void }) {
  const [questions] = useState(() => mockAssignmentQuestions(a.id));
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <TitleRow title={a.title} />
      <QuizRunner
        questions={questions}
        feedback={false}
        totalSeconds={a.timeLimitSec ?? undefined}
        onFinish={(answers) => {
          finishMockAttempt(
            a.id,
            questions.map((q) => answers.find((x) => x.question.id === q.id)?.picked ?? null),
            answers.filter((x) => x.correct).length,
          );
          onDone();
        }}
      />
    </div>
  );
}
