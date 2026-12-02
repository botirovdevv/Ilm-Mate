"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { QuizRunner, type QuizAnswer } from "@/components/game/quiz-runner";
import { MathText } from "@/components/game/math-text";
import { NOW } from "@/lib/api";
import { dailyQuestion } from "@/lib/api/learn";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { cn } from "@/lib/utils";
import { Card, ChoiceKeys } from "./keys";

const COMMUNITY: Record<string, { pct: number; solved: number }> = {
  math: { pct: 63, solved: 4218 },
  physics: { pct: 51, solved: 2187 },
  uzlang: { pct: 72, solved: 3540 },
  history: { pct: 58, solved: 1964 },
};

export function PracticeDaily() {
  const [subject, setSubject] = useState("math");
  const [done, setDone] = useState<Record<string, QuizAnswer>>({});
  const q = dailyQuestion(subject, NOW);
  const answer = done[subject];
  const stats = COMMUNITY[subject] ?? { pct: 55, solved: 640 };

  return (
    <div className="space-y-4">
      <ChoiceKeys
        value={subject}
        onChange={setSubject}
        options={SUBJECT_TREE.map((s) => ({
          value: s.id,
          label: (
            <>
              <span className="truncate">{s.short}</span>
              {done[s.id] && <Check className="size-4 shrink-0 text-ok" />}
            </>
          ),
        }))}
      />

      <Card>
        {!answer ? (
          <QuizRunner
            key={subject}
            questions={[q]}
            feedback={false}
            header={SUBJECT_TREE.find((s) => s.id === subject)?.name}
            onFinish={(a) => {
              setDone((d) => ({ ...d, [subject]: a[0] }));
              toast.success("+5 XP");
            }}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className={cn("grid size-8 place-items-center rounded-md", answer.correct ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
                {answer.correct ? <Check className="size-5" strokeWidth={3} /> : <X className="size-5" strokeWidth={3} />}
              </span>
              <p className={cn("text-[18px] font-bold", answer.correct ? "text-ok" : "text-bad")}>
                {answer.correct ? "To‘g‘ri!" : answer.picked ? "Noto‘g‘ri" : "Javobsiz"}
              </p>
              <span className="ml-auto text-[14px] font-bold text-brand-text">+5 XP</span>
            </div>
            <MathText className="text-[16px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
            <div className="rounded-md bg-black/20 px-4 py-3">
              <MathText className="mb-1 text-[14px] font-bold text-ok">{q.options.find((o) => q.correctAnswer.includes(o.id))?.text ?? ""}</MathText>
              <MathText className="text-[14px] text-fg-muted">{q.explanation}</MathText>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                [`${stats.pct}%`, "to‘g‘ri topdi"],
                [`${q.avgTimeSec} s`, "o‘rtacha"],
                [`${(answer.timeMs / 1000).toFixed(1)} s`, "siz"],
              ].map(([v, l]) => (
                <div key={l} className="rounded-md bg-black/20 py-3">
                  <p className="tabular text-[20px] font-bold text-fg">{v}</p>
                  <p className="text-[12.5px] text-fg-muted">{l}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
