"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock, Flag, Grid3x3 } from "lucide-react";
import type { Question } from "@/lib/types/domain";
import { MathText } from "@/components/game/math-text";
import { PressKey } from "@/components/game/press-key";
import { Modal } from "@/components/kit";
import { isAnswered, parseNumber, type Exam, type ExamAnswers } from "@/lib/api/exam";
import { cn } from "@/lib/utils";

const fmt = (sec: number) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(2, "0"), ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

/**
 * Real-exam style runner: one overall timer, questions answered in any order from a numbered grid,
 * "keyinroq" flags, and mcq / match / numeric task types. Nothing is revealed until the end.
 */
export function ExamRunner({ exam, onFinish, onQuit }: { exam: Exam; onFinish: (answers: ExamAnswers, ms: number) => void; onQuit: () => void }) {
  const items = useMemo(
    () => exam.blocks.flatMap((b) => b.questions.map((q) => ({ q, block: b }))),
    [exam],
  );
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<ExamAnswers>({});
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [gridOpen, setGridOpen] = useState(false);
  const [confirm, setConfirm] = useState<"finish" | "quit" | null>(null);
  const startedAt = useRef(0);
  const [left, setLeft] = useState(exam.seconds);
  // Latest answers / callback for the timer, without restarting it.
  const answersRef = useRef(answers);
  const finishRef = useRef(onFinish);
  useEffect(() => {
    answersRef.current = answers;
    finishRef.current = onFinish;
  });

  useEffect(() => {
    startedAt.current = Date.now();
    const t = setInterval(() => {
      const rest = Math.max(0, exam.seconds - Math.floor((Date.now() - startedAt.current) / 1000));
      setLeft(rest);
      if (rest === 0) {
        clearInterval(t);
        finishRef.current(answersRef.current, Date.now() - startedAt.current);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [exam.seconds]);

  const { q, block } = items[i];
  const answered = items.filter((it) => isAnswered(it.q, answers[it.q.id])).length;
  const setAnswer = (value: string[]) => setAnswers((a) => ({ ...a, [q.id]: value }));
  const toggleFlag = () =>
    setFlags((f) => {
      const n = new Set(f);
      if (n.has(q.id)) n.delete(q.id);
      else n.add(q.id);
      return n;
    });
  const go = (k: number) => {
    setI(Math.min(items.length - 1, Math.max(0, k)));
    setGridOpen(false);
  };

  const grid = (
    <div className="space-y-4">
      {exam.blocks.map((b) => {
        const start = items.findIndex((it) => it.block.id === b.id);
        return (
          <div key={b.id}>
            <p className="mb-2 text-[12.5px] font-bold text-fg-muted">{b.title}</p>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10">
              {b.questions.map((bq, k) => {
                const idx = start + k;
                const done = isAnswered(bq, answers[bq.id]);
                return (
                  <button
                    key={bq.id}
                    onClick={() => go(idx)}
                    aria-label={`${idx + 1}-savol`}
                    aria-current={idx === i}
                    className={cn(
                      "tabular relative grid h-9 place-items-center rounded-md text-[13px] font-bold transition-colors",
                      done ? "bg-brand-tint text-brand-text" : "bg-sunk text-fg-muted hover:bg-hover",
                      idx === i && "ring-2 ring-brand",
                    )}
                  >
                    {idx + 1}
                    {flags.has(bq.id) && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-opp" />}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        {/* Top bar */}
        <div className="sticky top-0 z-10 flex items-center gap-2 rounded-lg bg-elev px-3 py-2.5">
          <span className={cn("tabular inline-flex items-center gap-1.5 text-[16px] font-bold", left < 300 ? "text-bad" : "text-fg")}>
            <Clock className="size-4" /> {fmt(left)}
          </span>
          <span className="tabular ml-2 text-[13px] font-semibold text-fg-muted">{answered}/{items.length}</span>
          <button onClick={() => setGridOpen(true)} className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-bold text-fg-muted hover:bg-hover">
            <Grid3x3 className="size-4" /> Savollar
          </button>
          <PressKey tone="primary" size="sm" onClick={() => setConfirm("finish")}>Yakunlash</PressKey>
        </div>

        {/* Question */}
        <section className="space-y-4 rounded-lg bg-elev p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <span className="tabular rounded-md bg-sunk px-2 py-0.5 text-[13px] font-bold text-fg">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-fg-muted">{block.title}</span>
            <button
              onClick={toggleFlag}
              aria-pressed={flags.has(q.id)}
              className={cn("inline-flex h-9 items-center gap-1 rounded-md px-2 text-[13px] font-bold", flags.has(q.id) ? "text-opp" : "text-fg-faint hover:bg-hover hover:text-fg")}
            >
              <Flag className="size-4" /> Keyinroq
            </button>
          </div>
          <MathText className="text-[18px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
          <AnswerInput key={q.id} q={q} value={answers[q.id]} onChange={setAnswer} />
        </section>

        <div className="flex gap-2">
          <PressKey tone="plain" size="lg" disabled={i === 0} onClick={() => go(i - 1)}><ChevronLeft /> Oldingi</PressKey>
          {i + 1 < items.length ? (
            <PressKey tone="primary" size="lg" className="ml-auto" onClick={() => go(i + 1)}>Keyingi <ChevronRight /></PressKey>
          ) : (
            <PressKey tone="primary" size="lg" className="ml-auto" onClick={() => setConfirm("finish")}>Yakunlash</PressKey>
          )}
        </div>
        <button onClick={() => setConfirm("quit")} className="text-[13px] font-semibold text-fg-faint hover:text-bad">Imtihondan chiqish</button>
      </div>

      <Modal open={gridOpen} onClose={() => setGridOpen(false)} title="Savollar">{grid}</Modal>

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === "quit" ? "Imtihondan chiqasizmi?" : "Imtihonni yakunlaysizmi?"}
        footer={
          <>
            <PressKey tone="plain" onClick={() => setConfirm(null)}>Davom etish</PressKey>
            {confirm === "quit" ? (
              <PressKey tone="danger" onClick={onQuit}>Chiqish</PressKey>
            ) : (
              <PressKey tone="primary" onClick={() => onFinish(answers, Date.now() - startedAt.current)}>Yakunlash</PressKey>
            )}
          </>
        }
      >
        <p className="text-[14px] text-fg-muted">
          {confirm === "quit"
            ? "Javoblaringiz saqlanmaydi."
            : answered < items.length
              ? `${items.length - answered} ta savolga javob berilmagan.`
              : "Barcha savollarga javob berdingiz."}
        </p>
      </Modal>
    </div>
  );
}

function AnswerInput({ q, value, onChange }: { q: Question; value: string[] | undefined; onChange: (v: string[]) => void }) {
  if (q.type === "numeric") {
    const text = value?.[0] ?? "";
    const bad = text.trim() !== "" && parseNumber(text) === null;
    return (
      <div className="space-y-1.5">
        <input
          value={text}
          onChange={(e) => onChange([e.target.value])}
          inputMode="text"
          autoComplete="off"
          aria-label="Javob"
          placeholder="Javobingiz"
          className={cn(
            "tabular h-14 w-full rounded-lg border bg-canvas px-4 text-[20px] font-bold text-fg outline-none placeholder:font-medium placeholder:text-fg-faint focus:ring-2 focus:ring-brand",
            bad ? "border-bad" : "border-line",
          )}
        />
        <p className={cn("text-[12.5px]", bad ? "text-bad" : "text-fg-muted")}>
          {bad ? "Son yoki kasr kiriting" : "Butun son, o‘nli kasr (0,5) yoki oddiy kasr (3/4)"}
        </p>
      </div>
    );
  }

  if (q.type === "match") {
    const left = q.matchLeft ?? [];
    const cur = value ?? left.map(() => "");
    return (
      <div className="space-y-3">
        {left.map((l, li) => (
          <div key={li} className="rounded-lg bg-sunk p-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="tabular grid size-6 shrink-0 place-items-center rounded bg-elev text-[12px] font-bold text-fg">{li + 1}</span>
              <MathText className="text-[16px] font-semibold text-fg">{l}</MathText>
            </div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={`${li + 1} uchun javob`}>
              {q.options.map((o, k) => {
                const sel = cur[li] === o.id;
                return (
                  <button
                    key={o.id}
                    role="radio"
                    aria-checked={sel}
                    onClick={() => onChange(cur.map((c, j) => (j === li ? (sel ? "" : o.id) : c)))}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-2 rounded-md border px-2.5 text-[14px] transition-colors",
                      sel ? "border-brand bg-brand-tint" : "border-line bg-elev hover:border-line-strong",
                    )}
                  >
                    <span className={cn("text-[11px] font-bold", sel ? "text-brand-text" : "text-fg-faint")}>{String.fromCharCode(65 + k)}</span>
                    <MathText className="text-fg">{o.text}</MathText>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const picked = value?.[0];
  return (
    <div className="grid gap-2" role="radiogroup">
      {q.options.map((o, k) => {
        const sel = picked === o.id;
        return (
          <button
            key={o.id}
            role="radio"
            aria-checked={sel}
            onClick={() => onChange(sel ? [] : [o.id])}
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
  );
}
