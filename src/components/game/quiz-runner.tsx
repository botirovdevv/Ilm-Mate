"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, X } from "lucide-react";
import type { Question } from "@/lib/types/domain";
import { MathText } from "./math-text";
import { PressKey } from "./press-key";
import { TimeBar } from "./time-bar";
import { cn } from "@/lib/utils";

export interface QuizAnswer {
  question: Question;
  picked: string | null;
  correct: boolean;
  timeMs: number;
}

/**
 * Solo question runner shared by practice, mistakes review, daily duels, placement,
 * mock exams, notebook tests and assignments.
 * - `feedback`: show the answer + solution after each question (practice) or only at the end (exam).
 * - `secondsPerQuestion` / `totalSeconds`: optional server-style deadlines.
 */
export function QuizRunner({
  questions,
  onFinish,
  feedback = true,
  secondsPerQuestion,
  totalSeconds,
  onAnswer,
  header,
}: {
  questions: Question[];
  onFinish: (answers: QuizAnswer[]) => void;
  feedback?: boolean;
  secondsPerQuestion?: number;
  totalSeconds?: number;
  onAnswer?: (a: QuizAnswer, index: number) => void;
  header?: React.ReactNode;
}) {
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const answers = useRef<QuizAnswer[]>([]);
  const shownAt = useRef(Date.now());
  const [deadline, setDeadline] = useState(() => (secondsPerQuestion ? Date.now() + secondsPerQuestion * 1000 : 0));
  const [examDeadline] = useState(() => (totalSeconds ? Date.now() + totalSeconds * 1000 : 0));
  const q = questions[i];

  const commit = (choice: string | null) => {
    const a: QuizAnswer = { question: q, picked: choice, correct: !!choice && q.correctAnswer.includes(choice), timeMs: Date.now() - shownAt.current };
    answers.current[i] = a;
    onAnswer?.(a, i);
    if (feedback) setRevealed(true);
    else next();
  };

  const next = () => {
    if (i + 1 >= questions.length) return onFinish(answers.current.filter(Boolean));
    setI(i + 1);
    setPicked(null);
    setRevealed(false);
    shownAt.current = Date.now();
    if (secondsPerQuestion) setDeadline(Date.now() + secondsPerQuestion * 1000);
  };

  // Per-question timeout.
  useEffect(() => {
    if (!secondsPerQuestion || revealed) return;
    const id = setTimeout(() => commit(null), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline, revealed, secondsPerQuestion]);

  // Whole-exam timeout.
  useEffect(() => {
    if (!totalSeconds) return;
    const id = setTimeout(() => {
      for (let k = 0; k < questions.length; k++)
        if (!answers.current[k]) answers.current[k] = { question: questions[k], picked: null, correct: false, timeMs: 0 };
      onFinish(answers.current);
    }, Math.max(0, examDeadline - Date.now()));
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!q) return null;
  const isRight = picked !== null && q.correctAnswer.includes(picked);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
          <span>{header ?? q.topic}</span>
          <span className="tabular">
            {i + 1} / {questions.length}
          </span>
        </div>
        <div className="flex gap-1">
          {questions.map((_, k) => {
            const a = answers.current[k];
            return (
              <span
                key={k}
                className={cn(
                  "h-1 flex-1 rounded-full",
                  a ? (feedback ? (a.correct ? "bg-ok" : "bg-bad") : "bg-fg-muted") : k === i ? "bg-brand/50" : "bg-subtle",
                )}
              />
            );
          })}
        </div>
        {secondsPerQuestion ? (
          <TimeBar deadline={deadline} totalMs={secondsPerQuestion * 1000} paused={revealed} />
        ) : totalSeconds ? (
          <TimeBar deadline={examDeadline} totalMs={totalSeconds * 1000} />
        ) : null}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={q.id + i}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          <MathText className="text-[18px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
          <div className="grid gap-2" role="radiogroup">
            {q.options.map((o, k) => {
              const sel = picked === o.id;
              const correct = q.correctAnswer.includes(o.id);
              return (
                <button
                  key={o.id}
                  role="radio"
                  aria-checked={sel}
                  disabled={revealed}
                  onClick={() => setPicked(o.id)}
                  className={cn(
                    "flex min-h-12 items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left text-[15px] transition-colors",
                    !revealed && !sel && "border-line bg-elev hover:border-line-strong",
                    !revealed && sel && "border-brand bg-brand-tint",
                    revealed && correct && "border-ok bg-ok-tint",
                    revealed && sel && !correct && "border-bad bg-bad-tint",
                    revealed && !correct && !sel && "border-line opacity-60",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded text-[12px] font-semibold",
                      revealed && correct ? "bg-ok text-white" : revealed && sel ? "bg-bad text-white" : sel ? "bg-brand text-brand-fg" : "bg-subtle text-fg-muted",
                    )}
                  >
                    {revealed && correct ? <Check className="size-3.5" strokeWidth={3} /> : revealed && sel ? <X className="size-3.5" strokeWidth={3} /> : String.fromCharCode(65 + k)}
                  </span>
                  <MathText className="flex-1 text-fg">{o.text}</MathText>
                </button>
              );
            })}
          </div>

          {revealed && (
            <div className={cn("rounded-lg border px-3.5 py-3", isRight ? "border-ok/40 bg-ok-tint" : "border-bad/40 bg-bad-tint")}>
              <p className={cn("mb-1 text-[13px] font-semibold", isRight ? "text-ok" : "text-bad")}>
                {picked === null ? "Vaqt tugadi" : isRight ? "To‘g‘ri" : "Noto‘g‘ri"}
              </p>
              <MathText className="text-[14px] text-fg">{q.explanation}</MathText>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      <div className="flex justify-end gap-2">
        {!revealed && (
          <PressKey tone="ghost" onClick={() => commit(null)}>
            O‘tkazib yuborish
          </PressKey>
        )}
        {revealed ? (
          <PressKey tone="primary" size="lg" onClick={next}>
            {i + 1 >= questions.length ? "Natijani ko‘rish" : "Keyingi savol"}
          </PressKey>
        ) : (
          <PressKey tone="primary" size="lg" disabled={!picked} onClick={() => commit(picked)}>
            Tasdiqlash
          </PressKey>
        )}
      </div>
    </div>
  );
}

export function QuizSummary({
  answers,
  title,
  actions,
}: {
  answers: QuizAnswer[];
  title?: string;
  actions?: React.ReactNode;
}) {
  const correct = answers.filter((a) => a.correct).length;
  const pct = answers.length ? Math.round((correct / answers.length) * 100) : 0;
  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] text-fg-muted">{title ?? "Natija"}</p>
        <p className="tabular text-[36px] font-semibold tracking-[-0.02em] text-fg">
          {correct} / {answers.length} <span className="text-[18px] text-fg-muted">· {pct}%</span>
        </p>
      </div>
      <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {answers.map((a, k) => (
          <li key={k} className="flex items-center gap-3 px-3.5 py-2.5">
            <span className={cn("grid size-5 place-items-center rounded", a.correct ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
              {a.correct ? <Check className="size-3" strokeWidth={3} /> : <X className="size-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-fg">{a.question.topic}</span>
            <span className="tabular text-[12px] text-fg-muted">{(a.timeMs / 1000).toFixed(1)} s</span>
          </li>
        ))}
      </ul>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
