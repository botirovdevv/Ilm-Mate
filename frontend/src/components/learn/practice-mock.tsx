"use client";

import { useState } from "react";
import { BookmarkPlus, Clock, FileText, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { QuizRunner, type QuizAnswer } from "@/components/game/quiz-runner";
import { Modal, SubjectDot } from "@/components/kit";
import { addMistakes } from "@/lib/api";
import { mockExamQuestions, predictDtm, subjectOfQuestion } from "@/lib/api/learn";
import { DTM_SUBJECTS, SUBJECT_TREE } from "@/mocks/db/content";

const DTM_TREE = SUBJECT_TREE.filter((s) => DTM_SUBJECTS.includes(s.id));
import type { Question } from "@/lib/types/domain";
import { cn } from "@/lib/utils";
import { masteryTextCls } from "./mastery";
import { Card } from "./keys";

export function PracticeMock() {
  const [run, setRun] = useState<{ questions: Question[]; key: number; startedAt: number } | null>(null);
  const [result, setResult] = useState<{ answers: QuizAnswer[]; ms: number } | null>(null);
  const [saved, setSaved] = useState(false);
  const [quit, setQuit] = useState(false);

  const start = () => {
    setResult(null);
    setSaved(false);
    setRun((r) => ({ questions: mockExamQuestions(), key: (r?.key ?? 0) + 1, startedAt: Date.now() }));
  };

  if (run && !result)
    return (
      <Card>
        <div className="mb-4 flex items-center justify-between">
          <p className="inline-flex items-center gap-1.5 text-[14px] font-bold text-fg"><Clock className="size-4" /> 20:00</p>
          <button onClick={() => setQuit(true)} className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15" aria-label="Imtihonni to‘xtatish">
            <X className="size-5" />
          </button>
        </div>
        <QuizRunner
          key={run.key}
          questions={run.questions}
          feedback={false}
          totalSeconds={1200}
          onFinish={(answers) => setResult({ answers, ms: Date.now() - run.startedAt })}
        />
        <Modal
          open={quit}
          onClose={() => setQuit(false)}
          title="To‘xtatasizmi?"
          footer={
            <>
              <PressKey tone="plain" onClick={() => setQuit(false)}>Davom etish</PressKey>
              <PressKey tone="danger" onClick={() => { setQuit(false); setRun(null); }}>To‘xtatish</PressKey>
            </>
          }
        >
          <p className="text-[14px] text-fg-muted">Natija saqlanmaydi.</p>
        </Modal>
      </Card>
    );

  if (run && result) {
    const { answers } = result;
    const per: Record<string, { correct: number; total: number; time: number }> = {};
    for (const s of SUBJECT_TREE) per[s.id] = { correct: 0, total: 0, time: 0 };
    for (const a of answers) {
      const sid = subjectOfQuestion(a.question.id);
      per[sid].total += 1;
      per[sid].time += a.timeMs;
      if (a.correct) per[sid].correct += 1;
    }
    const correct = answers.filter((a) => a.correct).length;
    const ball = predictDtm(per);
    const weak = [...new Set(answers.filter((a) => !a.correct).map((a) => a.question.topic))].slice(0, 6);
    const wrong = answers.filter((a) => !a.correct).map((a) => a.question.id);
    const mins = Math.floor(result.ms / 60000), secs = Math.floor((result.ms % 60000) / 1000);

    return (
      <div className="space-y-4">
        <Card className="text-center">
          <p className="text-[14px] font-semibold text-fg-muted">Taxminiy DTM bali</p>
          <p className="tabular text-[56px] font-bold leading-tight text-brand-text">{ball}</p>
          <p className="tabular text-[15px] font-semibold text-fg-muted">
            {correct} / {answers.length} · {mins}:{String(secs).padStart(2, "0")}
          </p>
        </Card>

        <section className="overflow-hidden rounded-lg bg-elev">
          <ul>
            {DTM_TREE.map((s) => {
              const p = per[s.id];
              const pct = p.total ? Math.round((p.correct / p.total) * 100) : 0;
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <SubjectDot subjectId={s.id} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{s.name}</span>
                  <span className="tabular text-[14px] text-fg-muted">{p.correct}/{p.total}</span>
                  <span className={cn("tabular w-12 text-right text-[15px] font-bold", masteryTextCls(pct || 1))}>{pct}%</span>
                </li>
              );
            })}
          </ul>
          {weak.length > 0 && (
            <div className="flex flex-wrap gap-1.5 border-t border-black/20 p-4">
              {weak.map((t) => (
                <span key={t} className="inline-flex h-8 items-center rounded-md bg-bad-tint px-2.5 text-[13px] font-semibold text-bad">{t}</span>
              ))}
            </div>
          )}
        </section>

        <PressKey size="xl" block className="h-16 text-[20px]" onClick={start}>Qayta topshirish</PressKey>
        <div className="grid grid-cols-2 gap-2">
          <PressKey
            tone="plain"
            size="lg"
            disabled={!wrong.length || saved}
            onClick={() => {
              addMistakes(wrong, "test");
              setSaved(true);
              toast.success(`${wrong.length} ta savol daftarga qo‘shildi`);
            }}
          >
            <BookmarkPlus /> {saved ? "Qo‘shildi" : "Daftarga"}
          </PressKey>
          <Link href="/progress" className={pressKey({ tone: "plain", size: "lg" })}><TrendingUp /> O‘sish</Link>
        </div>
      </div>
    );
  }

  return (
    <Card className="space-y-5 text-center">
      <FileText className="mx-auto mt-4 size-16 text-info" />
      <div>
        <p className="text-[20px] font-bold text-fg">DTM formati</p>
        <p className="tabular mt-1 text-[15px] font-semibold text-fg-muted">20 savol · 20 daqiqa</p>
      </div>
      <div className="flex justify-center gap-3">
        {DTM_TREE.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted"><SubjectDot subjectId={s.id} />{s.short}</span>
        ))}
      </div>
      <PressKey size="xl" block className="h-16 text-[20px]" onClick={start}>Boshlash</PressKey>
    </Card>
  );
}
