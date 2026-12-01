"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PressKey } from "@/components/game/press-key";
import { QuizRunner, type QuizAnswer } from "@/components/game/quiz-runner";
import { Field, Input } from "@/components/kit";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { QUESTIONS_BY_SUBJECT } from "@/mocks/questions";
import { cn } from "@/lib/utils";

const ROLES = ["O‘quvchi", "Abituriyent", "Talaba", "O‘qituvchi"];
const GOALS = ["DTM", "Milliy sertifikat", "SAT", "IELTS", "CEFR", "Olimpiada", "Maktab darslari", "Boshqa"];

/** PRD §2.3 — five steps ending with an adaptive placement test. */
export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [role, setRole] = useState("Abituriyent");
  const [goals, setGoals] = useState<string[]>(["DTM"]);
  const [subjects, setSubjects] = useState<string[]>(["math", "uzlang"]);
  const [date, setDate] = useState("2027-06-15");
  const [target, setTarget] = useState("170");
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState<{ rating: number; correct: number } | null>(null);

  // Placement: 8 questions, easy → hard; rating estimated from the hardest solved difficulty.
  const placement = useMemo(
    () => [...(QUESTIONS_BY_SUBJECT[subjects[0] ?? "math"] ?? [])].sort((a, b) => a.difficultyRating - b.difficultyRating).slice(0, 8),
    [subjects],
  );
  const finishPlacement = (answers: QuizAnswer[]) => {
    const solved = answers.filter((a) => a.correct);
    const top = solved.length ? Math.max(...solved.map((a) => a.question.difficultyRating)) : 1000;
    setPlaced({ rating: Math.round(top + (solved.length / answers.length - 0.5) * 120), correct: solved.length });
    setPlacing(false);
  };

  const toggle = (list: string[], v: string, set: (x: string[]) => void) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const steps = ["Kim siz?", "Maqsad", "Fanlar", "Imtihon sanasi", "Daraja aniqlash"];
  const canNext = [true, goals.length > 0, subjects.length > 0, true, true][step];

  return (
    <main className="min-h-dvh bg-canvas">
      <header className="flex h-14 items-center justify-between border-b border-line px-4 sm:px-8">
        <Logo />
        <span className="tabular text-[12.5px] text-fg-muted">
          {step + 1} / {steps.length}
        </span>
      </header>
      <div className="mx-auto w-full max-w-xl px-4 py-10">
        <div className="mb-8 flex gap-1">
          {steps.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-brand" : "bg-subtle")} />
          ))}
        </div>

        {step === 0 && (
          <Step title="Kim siz?" desc="Tavsiyalar va interfeys shunga moslashadi.">
            <Choices options={ROLES} isActive={(r) => r === role} onPick={setRole} />
          </Step>
        )}
        {step === 1 && (
          <Step title="Maqsadingiz" desc="Bir nechtasini tanlash mumkin.">
            <Choices options={GOALS} isActive={(g) => goals.includes(g)} onPick={(g) => toggle(goals, g, setGoals)} multi />
          </Step>
        )}
        {step === 2 && (
          <Step title="Fanlar" desc="Maqsadingizga mos fanlarni belgilang.">
            <Choices
              options={SUBJECT_TREE.map((s) => s.id)}
              label={(id) => SUBJECT_TREE.find((s) => s.id === id)!.name}
              isActive={(id) => subjects.includes(id)}
              onPick={(id) => toggle(subjects, id, setSubjects)}
              multi
            />
          </Step>
        )}
        {step === 3 && (
          <Step title="Imtihon sanasi va maqsad ball" desc="Ixtiyoriy — shaxsiy o‘quv reja tuzish uchun.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Imtihon sanasi">
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Maqsad ball">
                <Input value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ""))} inputMode="numeric" />
              </Field>
            </div>
          </Step>
        )}
        {step === 4 && !placing && !placed && (
          <Step title="Daraja aniqlash testi" desc={`${SUBJECT_TREE.find((s) => s.id === subjects[0])?.name} bo‘yicha 8 ta savol, taxminan 5 daqiqa. Natija boshlang‘ich reytingingizni belgilaydi.`}>
            <div className="flex flex-wrap gap-2">
              <PressKey tone="primary" size="lg" onClick={() => setPlacing(true)}>
                Testni boshlash
              </PressKey>
              <PressKey tone="plain" size="lg" onClick={() => setPlaced({ rating: 1200, correct: -1 })}>
                O‘tkazib yuborish (1200)
              </PressKey>
            </div>
          </Step>
        )}
        {step === 4 && placing && <QuizRunner questions={placement} feedback={false} onFinish={finishPlacement} header="Daraja aniqlash" />}
        {step === 4 && placed && (
          <Step title="Tayyor!" desc={placed.correct >= 0 ? `${placed.correct} / 8 to‘g‘ri javob.` : "Testni keyinroq topshirishingiz mumkin."}>
            <div className="rounded-lg border border-line bg-elev p-5">
              <p className="text-[12px] text-fg-muted">Boshlang‘ich reyting</p>
              <p className="tabular text-[40px] font-semibold tracking-[-0.02em] text-fg">
                {placed.rating}
                <span className="text-fg-faint">?</span>
              </p>
              <p className="text-[12.5px] text-fg-muted">«?» belgisi — reyting hali aniqlanmoqda (RD yuqori). 10 ta duelda barqarorlashadi.</p>
            </div>
            <PressKey tone="primary" size="xl" block className="mt-6" onClick={() => router.push("/duel/live?subject=math&mode=blitz&rated=1")}>
              Birinchi duelni o‘ynash
            </PressKey>
            <PressKey tone="ghost" block className="mt-2" onClick={() => router.push("/home")}>
              Bosh sahifaga o‘tish
            </PressKey>
          </Step>
        )}

        {!(step === 4) && (
          <div className="mt-10 flex justify-between">
            <PressKey tone="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ArrowLeft /> Orqaga
            </PressKey>
            <PressKey tone="primary" size="lg" onClick={() => setStep((s) => s + 1)} disabled={!canNext}>
              Davom etish
            </PressKey>
          </div>
        )}
      </div>
    </main>
  );
}

function Step({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-fg">{title}</h1>
        {desc && <p className="text-[14px] text-fg-muted">{desc}</p>}
      </div>
      {children}
    </section>
  );
}

function Choices({
  options,
  isActive,
  onPick,
  label = (x) => x,
  multi,
}: {
  options: string[];
  isActive: (v: string) => boolean;
  onPick: (v: string) => void;
  label?: (v: string) => string;
  multi?: boolean;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {options.map((o) => {
        const on = isActive(o);
        return (
          <button
            key={o}
            onClick={() => onPick(o)}
            aria-pressed={on}
            className={cn(
              "flex h-12 items-center justify-between rounded-lg border px-4 text-left text-[14px] transition-colors",
              on ? "border-brand bg-brand-tint text-fg" : "border-line bg-elev text-fg hover:border-line-strong",
            )}
          >
            {label(o)}
            <span className={cn("grid size-4 place-items-center border", multi ? "rounded" : "rounded-full", on ? "border-brand bg-brand text-brand-fg" : "border-line-strong")}>
              {on && <Check className="size-3" strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
