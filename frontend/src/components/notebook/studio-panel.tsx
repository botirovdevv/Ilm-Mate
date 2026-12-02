"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookText, Brain, ChevronRight, DoorOpen, FileQuestion, Layers, ListTree, Loader2, Play, Sigma, Sparkles, Swords,
} from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { Modal } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { MathText } from "@/components/game/math-text";
import { QuizRunner, QuizSummary, type QuizAnswer } from "@/components/game/quiz-runner";
import { addMistakes, generateQuiz, questionById, timeAgo } from "@/lib/api";
import { makeFormulas, makeGlossary, makeSummary, notebookQuestions, quizQuestions } from "@/lib/api/notebook";
import { subjectById } from "@/mocks/db/content";
import type { GeneratedQuiz, Notebook } from "@/mocks/db/world";
import { Flashcards } from "./flashcards";
import { DuelShareModal } from "./duel-share-modal";
import { cn } from "@/lib/utils";

type ToolKind = "flashcards" | "summary" | "formulas" | "glossary" | "mindmap";
interface Generated { id: string; kind: ToolKind; createdAt: number }

const TOOLS: { kind: ToolKind; label: string; icon: typeof Layers }[] = [
  { kind: "flashcards", label: "Flashcards", icon: Layers },
  { kind: "summary", label: "Konspekt", icon: BookText },
  { kind: "formulas", label: "Formulalar", icon: Sigma },
  { kind: "glossary", label: "Atamalar", icon: FileQuestion },
  { kind: "mindmap", label: "Mind map", icon: ListTree },
];
const toolMeta = (k: ToolKind) => TOOLS.find((t) => t.kind === k)!;

const COUNTS = ["5", "10", "15", "20"] as const;
const LEVELS = [
  { value: "easy", label: "Oson" },
  { value: "medium", label: "O‘rta" },
  { value: "hard", label: "Qiyin" },
] as const;
type Level = (typeof LEVELS)[number]["value"];
const STEPS = ["Manbalar o‘qilmoqda…", "Asosiy tushunchalar ajratilmoqda…", "Savollar va chalg‘ituvchilar tuzilmoqda…", "Javoblar tekshirilmoqda…"];

export function StudioPanel({ nb }: { nb: Notebook }) {
  const router = useRouter();
  const [count, setCount] = useState<(typeof COUNTS)[number]>("10");
  const [level, setLevel] = useState<Level>("medium");
  const [gen, setGen] = useState<{ startedAt: number; step: number } | null>(null);
  const [levels, setLevels] = useState<Record<string, Level>>({});
  const [items, setItems] = useState<Generated[]>([]);
  const [busyTool, setBusyTool] = useState<ToolKind | null>(null);
  const [viewing, setViewing] = useState<Generated | null>(null);
  const [running, setRunning] = useState<GeneratedQuiz | null>(null);
  const [sharing, setSharing] = useState<GeneratedQuiz | null>(null);
  const [acting, setActing] = useState<GeneratedQuiz | null>(null);
  const ready = nb.sources.some((s) => s.included && s.status === "ready");

  useEffect(() => {
    if (!gen) return;
    const t = setInterval(() => setGen((g) => (g ? { ...g, step: Math.min(STEPS.length - 1, g.step + 1) } : g)), 500);
    return () => clearInterval(t);
  }, [gen]);

  const generate = async () => {
    if (!ready) return toast.error("Avval manba yuklang");
    setGen({ startedAt: Date.now(), step: 0 });
    try {
      const { id, count: got } = await generateQuiz(nb.id, Number(count), level);
      setLevels((l) => ({ ...l, [id]: level }));
      toast.success(`${got} ta savol tayyor`);
    } catch {
      toast.error("Test yaratib bo‘lmadi — qayta urinib ko‘ring");
    } finally {
      setGen(null);
    }
  };

  const runTool = (kind: ToolKind) => {
    if (!ready) return toast.error("Avval manba yuklang");
    setBusyTool(kind);
    setTimeout(() => {
      const item = { id: Math.random().toString(36).slice(2, 9), kind, createdAt: Date.now() };
      setItems((x) => [item, ...x]);
      setBusyTool(null);
      setViewing(item);
    }, 900);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {/* Test generator: one big green key */}
        <section className="space-y-2.5">
          {gen ? (
            <div className="space-y-2 rounded-md bg-black/20 p-4" aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-black/30">
                <div className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out" style={{ width: `${((gen.step + 1) / STEPS.length) * 100}%` }} />
              </div>
              <p className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
                <Loader2 className="size-4 animate-spin" /> {STEPS[gen.step]}
              </p>
            </div>
          ) : (
            <>
              <div className="flex gap-1.5">
                {COUNTS.map((c) => (
                  <Chip key={c} active={count === c} onClick={() => setCount(c)}>
                    <span className="tabular">{c}</span>
                  </Chip>
                ))}
                <Chip
                  active={false}
                  className="ml-auto px-3"
                  onClick={() => setLevel(LEVELS[(LEVELS.findIndex((l) => l.value === level) + 1) % LEVELS.length].value)}
                  title="Qiyinlik"
                >
                  {LEVELS.find((l) => l.value === level)?.label}
                </Chip>
              </div>
              <PressKey tone="primary" size="xl" block className="h-14" onClick={generate} disabled={!ready}>
                <Sparkles className="!size-5" /> Test yaratish
              </PressKey>
            </>
          )}
        </section>

        {/* Other tools: compact grey keys */}
        <section className="grid grid-cols-2 gap-2">
          {TOOLS.map((t) => (
            <PressKey key={t.kind} tone="plain" size="lg" onClick={() => runTool(t.kind)} disabled={!!busyTool} className="justify-start px-3 text-[13.5px]">
              {busyTool === t.kind ? <Loader2 className="animate-spin text-brand-text" /> : <t.icon className="text-fg-muted" />}
              <span className="truncate">{t.label}</span>
            </PressKey>
          ))}
        </section>

        {/* Outputs: short rows */}
        {(nb.quizzes.length > 0 || items.length > 0) && (
          <ul className="-mx-3 border-t border-line pt-1">
            {nb.quizzes.map((q) => (
              <li key={q.id}>
                <button onClick={() => setActing(q)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-black/15">
                  <Brain className="size-5 shrink-0 text-brand-text" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{q.title}</span>
                  <span className="tabular text-[13px] font-semibold text-fg-muted">{q.questionIds.length}</span>
                  <ChevronRight className="size-4 text-fg-faint" />
                </button>
              </li>
            ))}
            {items.map((it) => {
              const m = toolMeta(it.kind);
              return (
                <li key={it.id}>
                  <button onClick={() => setViewing(it)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-black/15">
                    <m.icon className="size-5 shrink-0 text-fg-muted" />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{m.label}</span>
                    <span className="text-[12px] text-fg-faint">{timeAgo(it.createdAt)}</span>
                    <ChevronRight className="size-4 text-fg-faint" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <QuizActions
        quiz={acting}
        level={acting ? levels[acting.id] : undefined}
        onClose={() => setActing(null)}
        onRun={() => {
          setRunning(acting);
          setActing(null);
        }}
        onShare={() => {
          setSharing(acting);
          setActing(null);
        }}
        onRoom={() => {
          setActing(null);
          toast.success("Test room’ga olib kirildi");
          router.push("/rooms");
        }}
      />
      <ToolViewer nb={nb} item={viewing} onClose={() => setViewing(null)} />
      <QuizRunModal key={running?.id ?? "none"} quiz={running} onClose={() => setRunning(null)} />
      <DuelShareModal open={!!sharing} onClose={() => setSharing(null)} quizTitle={sharing?.title ?? ""} count={sharing?.questionIds.length ?? 0} />
    </div>
  );
}

function Chip({ active, className, children, ...rest }: { active: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        "h-10 min-w-12 rounded-md bg-key px-2 text-[14px] font-bold text-fg shadow-[0_2px_0_var(--key-lip)]",
        active && "ring-2 ring-brand",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function QuizActions({
  quiz,
  level,
  onClose,
  onRun,
  onShare,
  onRoom,
}: {
  quiz: GeneratedQuiz | null;
  level?: Level;
  onClose: () => void;
  onRun: () => void;
  onShare: () => void;
  onRoom: () => void;
}) {
  return (
    <Modal open={!!quiz} onClose={onClose} title={quiz?.title ?? ""} width="max-w-sm">
      {quiz && (
        <div className="space-y-2">
          <p className="tabular pb-1 text-center text-[13px] font-semibold text-fg-muted">
            {quiz.questionIds.length} savol{(level ?? quiz.level) ? ` · ${LEVELS.find((l) => l.value === (level ?? quiz.level))?.label}` : ""} · {timeAgo(quiz.createdAt)}
          </p>
          <PressKey tone="primary" size="xl" block onClick={onRun}>
            <Play className="!size-5" /> Ishlash
          </PressKey>
          <PressKey tone="plain" size="lg" block onClick={onShare}>
            <Swords /> Do‘stga duel
          </PressKey>
          <PressKey tone="plain" size="lg" block onClick={onRoom}>
            <DoorOpen /> Room’ga
          </PressKey>
        </div>
      )}
    </Modal>
  );
}

function QuizRunModal({ quiz, onClose }: { quiz: GeneratedQuiz | null; onClose: () => void }) {
  const [answers, setAnswers] = useState<QuizAnswer[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const questions = useMemo(() => (quiz ? quizQuestions(quiz) : []), [quiz]);

  const finish = (a: QuizAnswer[]) => {
    setAnswers(a);
    // Only bank questions can go to the mistakes notebook (AI-made ones exist only on this quiz).
    const wrong = a.filter((x) => !x.correct && questionById(x.question.id)).map((x) => x.question.id);
    if (wrong.length) {
      addMistakes(wrong, "test");
      toast(`${wrong.length} ta xato «Xatolar daftari»ga qo‘shildi`);
    }
  };

  return (
    <Modal open={!!quiz} onClose={onClose} title={quiz?.title ?? ""} width="max-w-2xl">
      <div className="max-h-[75dvh] overflow-y-auto">
        {answers ? (
          <QuizSummary
            answers={answers}
            title="Notebook testi natijasi"
            actions={
              <>
                <PressKey
                  tone="plain"
                  onClick={() => {
                    setAnswers(null);
                    setAttempt((x) => x + 1);
                  }}
                >
                  Qayta ishlash
                </PressKey>
                <PressKey onClick={onClose}>Yopish</PressKey>
              </>
            }
          />
        ) : (
          questions.length > 0 && <QuizRunner key={`${quiz?.id}-${attempt}`} questions={questions} onFinish={finish} header={quiz?.source === "bank" ? "Platforma savollari" : "AI yaratgan test"} />
        )}
      </div>
    </Modal>
  );
}

function ToolViewer({ nb, item, onClose }: { nb: Notebook; item: Generated | null; onClose: () => void }) {
  const title = item ? toolMeta(item.kind).label : "";
  return (
    <Modal open={!!item} onClose={onClose} title={title} width="max-w-xl">
      <div className="max-h-[72dvh] overflow-y-auto">
        {item?.kind === "flashcards" && <Flashcards questions={notebookQuestions(nb)} />}
        {item?.kind === "summary" && <Summary nb={nb} />}
        {item?.kind === "formulas" && (
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {makeFormulas(nb).length === 0 && <li className="px-3.5 py-4 text-[13px] text-fg-muted">Bu fan bo‘yicha formulalar topilmadi.</li>}
            {makeFormulas(nb).map((f, k) => (
              <li key={k} className="grid gap-1 px-3.5 py-3 sm:grid-cols-[150px_1fr] sm:items-center">
                <span className="text-[12.5px] text-fg-muted">{f.topic}</span>
                <MathText className="text-[15px] text-fg">{f.tex}</MathText>
              </li>
            ))}
          </ul>
        )}
        {item?.kind === "glossary" && (
          <dl className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {makeGlossary(nb).map((g) => (
              <div key={g.term} className="px-3.5 py-2.5">
                <dt className="text-[14px] font-semibold text-fg">{g.term}</dt>
                <dd>
                  <MathText className="text-[13.5px] text-fg-muted">{g.def}</MathText>
                </dd>
              </div>
            ))}
          </dl>
        )}
        {item?.kind === "mindmap" && <MindMap nb={nb} />}
      </div>
    </Modal>
  );
}

function Summary({ nb }: { nb: Notebook }) {
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-fg-muted">
        «{nb.title}» bo‘yicha {nb.sources.filter((s) => s.included).length} ta manbadan tuzilgan qisqa konspekt.
      </p>
      {makeSummary(nb).map((b) => (
        <section key={b.heading} className="space-y-1.5">
          <h3 className="text-[14.5px] font-bold text-fg">{b.heading}</h3>
          <ul className="space-y-1.5">
            {b.bullets.map((x, k) => (
              <li key={k} className="flex gap-2 text-[13.5px] leading-relaxed text-fg">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-fg-faint" />
                <MathText>{x}</MathText>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MindMap({ nb }: { nb: Notebook }) {
  const subject = subjectById(nb.subjectId);
  return (
    <div className="overflow-x-auto">
      <div className="inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-[14px] font-bold text-white" style={{ background: subject.color }}>
        {nb.title}
      </div>
      <ul className="ml-4 mt-1 border-l border-line-strong">
        {subject.sections.map((sec) => (
          <li key={sec.id} className="relative pl-5 pt-3">
            <span className="absolute left-0 top-[26px] h-px w-4 bg-line-strong" />
            <span className="inline-flex rounded-md border border-line-strong bg-subtle px-2.5 py-1 text-[13.5px] font-semibold text-fg">{sec.name}</span>
            <ul className="ml-4 mt-1 border-l border-line">
              {sec.topics.map((t) => (
                <li key={t.id} className="relative flex items-center gap-2 pl-5 pt-2">
                  <span className="absolute left-0 top-[19px] h-px w-4 bg-line" />
                  <span className="text-[13px] text-fg">{t.name}</span>
                  <span className={cn("tabular text-[11.5px]", t.mastery >= 70 ? "text-ok" : t.mastery >= 40 ? "text-opp" : "text-fg-faint")}>{t.mastery}%</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
