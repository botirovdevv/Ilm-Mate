"use client";

import { useState } from "react";
import { BookmarkPlus, Check, FileText, Award, X } from "lucide-react";
import { toast } from "sonner";
import { PressKey } from "@/components/game/press-key";
import { MathText } from "@/components/game/math-text";
import { Dropdown, SubjectDot } from "@/components/kit";
import { addMistakes } from "@/lib/api";
import {
  buildDtmExam, buildMilliyExam, correctAnswerText, credit, DTM_MAX, DTM_SPECIALTY, examSubjectName, givenAnswerText,
  MILLIY_SCALE, MILLIY_SUBJECTS, milliyMinutes, scoreExam, type Exam, type ExamAnswers,
} from "@/lib/api/exam";
import { cn } from "@/lib/utils";
import { Card } from "./keys";
import { ExamRunner } from "./exam-runner";

type Run = { exam: Exam; answers?: ExamAnswers; ms?: number };

/** Mock exams in the real formats: DTM (90 questions, 189 points) and Milliy sertifikat (45 tasks, grade). */
export function PracticeMock() {
  const [run, setRun] = useState<Run | null>(null);
  const [first, setFirst] = useState("math");
  const [second, setSecond] = useState("physics");
  const [milliy, setMilliy] = useState("math");

  if (run && !run.answers)
    return <ExamRunner exam={run.exam} onQuit={() => setRun(null)} onFinish={(answers, ms) => setRun((r) => (r ? { ...r, answers, ms } : r))} />;
  if (run?.answers) return <ExamResultView run={run as Required<Run>} onRetry={() => setRun(null)} />;

  const opts = (ids: string[]) => ids.map((id) => ({ value: id, label: examSubjectName(id) }));
  const selectCls = "relative flex h-12 w-full items-center justify-between gap-2 rounded-md bg-key px-4 text-[15px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]";

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex items-center gap-3">
          <FileText className="size-10 shrink-0 text-info" />
          <div>
            <p className="text-[20px] font-bold text-fg">DTM</p>
            <p className="tabular text-[14px] font-semibold text-fg-muted">90 savol · 3 soat · {DTM_MAX} ball</p>
          </div>
        </div>
        <p className="text-[13.5px] text-fg-muted">Majburiy: ona tili, matematika, O‘zbekiston tarixi (10 tadan, 1,1 ball). Mutaxassislik: 1-fan 30 × 3,1, 2-fan 30 × 2,1.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-[12.5px] font-semibold text-fg-muted">
            1-fan
            <Dropdown value={first} onChange={(v) => { setFirst(v); if (v === second) setSecond(DTM_SPECIALTY.find((s) => s !== v)!); }} ariaLabel="1-fan" options={opts(DTM_SPECIALTY)} className={selectCls} />
          </label>
          <label className="space-y-1 text-[12.5px] font-semibold text-fg-muted">
            2-fan
            <Dropdown value={second} onChange={setSecond} ariaLabel="2-fan" options={opts(DTM_SPECIALTY.filter((s) => s !== first))} className={selectCls} />
          </label>
        </div>
        <PressKey size="xl" block className="h-14 text-[18px]" onClick={() => setRun({ exam: buildDtmExam(first, second) })}>DTM testini boshlash</PressKey>
      </Card>

      <Card className="space-y-4">
        <div className="flex items-center gap-3">
          <Award className="size-10 shrink-0 text-opp" />
          <div>
            <p className="text-[20px] font-bold text-fg">Milliy sertifikat</p>
            <p className="tabular text-[14px] font-semibold text-fg-muted">45 topshiriq · {milliyMinutes(milliy)} daqiqa · {MILLIY_SCALE} ball</p>
          </div>
        </div>
        <p className="text-[13.5px] text-fg-muted">
          {milliy === "math"
            ? "1–32 yopiq test, 33–35 moslashtirish, 36–45 ochiq javob (a va b bandlar). Natija A+ … C daraja bilan."
            : "45 ta yopiq test. Bu fan bo‘yicha rasmiy bo‘limlar tafsiloti e’lon qilinmagan — format taxminiy."}
        </p>
        <Dropdown value={milliy} onChange={setMilliy} ariaLabel="Fan" options={opts(MILLIY_SUBJECTS)} className={selectCls} />
        <PressKey size="xl" block className="h-14 text-[18px]" onClick={() => setRun({ exam: buildMilliyExam(milliy) })}>Imtihonni boshlash</PressKey>
      </Card>
      <p className="px-1 text-[12.5px] text-fg-faint">Savollar Ilm-Mate tomonidan rasmiy format asosida tuzilgan; rasmiy imtihon savollari emas.</p>
    </div>
  );
}

function ExamResultView({ run, onRetry }: { run: Required<Run>; onRetry: () => void }) {
  const { exam, answers, ms } = run;
  const res = scoreExam(exam, answers);
  const [saved, setSaved] = useState(false);
  const [review, setReview] = useState(false);
  const all = exam.blocks.flatMap((b) => b.questions);
  const wrongMcq = all.filter((q) => q.type === "mcq" && credit(q, answers[q.id]) < 1).map((q) => q.id);
  const mins = Math.floor(ms / 60000);

  return (
    <div className="space-y-4">
      <Card className="text-center">
        <p className="text-[14px] font-semibold text-fg-muted">{exam.title}</p>
        {exam.kind === "dtm" ? (
          <>
            <p className="tabular text-[56px] font-bold leading-tight text-brand-text">{res.points}</p>
            <p className="tabular text-[15px] font-semibold text-fg-muted">{DTM_MAX} balldan · {res.correct}/{res.total} to‘g‘ri · {mins} daqiqa</p>
          </>
        ) : (
          <>
            <p className="tabular text-[56px] font-bold leading-tight text-brand-text">{res.scaled}</p>
            <p className="mb-2 tabular text-[15px] font-semibold text-fg-muted">{MILLIY_SCALE} balldan (taxminiy) · {res.correct}/{res.total} · {mins} daqiqa</p>
            <span className={cn("inline-flex h-9 items-center rounded-md px-3 text-[16px] font-bold", res.grade === "—" ? "bg-bad-tint text-bad" : "bg-brand-tint text-brand-text")}>
              {res.grade === "—" ? "Sertifikat berilmaydi (46 dan kam)" : `Daraja: ${res.grade}`}
            </span>
          </>
        )}
      </Card>

      <section className="overflow-hidden rounded-lg bg-elev">
        <ul className="divide-y divide-line">
          {res.blocks.map((b) => (
            <li key={b.block.id} className="flex items-center gap-3 px-4 py-3">
              <SubjectDot subjectId={b.block.subjectId} />
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{b.block.title}</span>
              <span className="tabular text-[13px] text-fg-muted">{b.correct}/{b.block.questions.length}</span>
              <span className="tabular w-20 text-right text-[14px] font-bold text-fg">{b.points}/{b.maxPoints}</span>
            </li>
          ))}
        </ul>
      </section>

      <PressKey size="xl" block className="h-14 text-[18px]" onClick={onRetry}>Yangi imtihon</PressKey>
      <div className="grid grid-cols-2 gap-2">
        <PressKey tone="plain" size="lg" onClick={() => setReview((v) => !v)}>{review ? "Yopish" : "Javoblarni ko‘rish"}</PressKey>
        <PressKey
          tone="plain"
          size="lg"
          disabled={!wrongMcq.length || saved}
          onClick={() => {
            addMistakes(wrongMcq, "test");
            setSaved(true);
            toast.success(`${wrongMcq.length} ta savol daftarga qo‘shildi`);
          }}
        >
          <BookmarkPlus /> {saved ? "Qo‘shildi" : "Daftarga"}
        </PressKey>
      </div>

      {review && (
        <ol className="space-y-2">
          {all.map((q, k) => {
            const c = credit(q, answers[q.id]);
            return (
              <li key={q.id} className="space-y-2 rounded-lg bg-elev p-4">
                <div className="flex items-center gap-2">
                  <span className={cn("grid size-6 place-items-center rounded", c === 1 ? "bg-ok text-white" : c > 0 ? "bg-opp text-white" : "bg-bad text-white")}>
                    {c === 1 ? <Check className="size-3.5" strokeWidth={3} /> : <X className="size-3.5" strokeWidth={3} />}
                  </span>
                  <span className="tabular text-[13px] font-bold text-fg-muted">{k + 1}-savol</span>
                </div>
                <MathText className="text-[15px] text-fg">{q.stem}</MathText>
                <MathText className="text-[13.5px] text-fg-muted">{`**Sizning javob:** ${givenAnswerText(q, answers[q.id])}`}</MathText>
                <MathText className="text-[13.5px] text-ok">{`**To‘g‘ri javob:** ${correctAnswerText(q)}`}</MathText>
                <MathText className="text-[13.5px] text-fg-muted">{q.explanation}</MathText>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
