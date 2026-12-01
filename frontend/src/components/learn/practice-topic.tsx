"use client";

import { useState } from "react";
import { BookmarkPlus, RotateCcw, Swords, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { QuizRunner, QuizSummary, type QuizAnswer } from "@/components/game/quiz-runner";
import { SubjectDot } from "@/components/kit";
import { addMistakes } from "@/lib/api";
import { findTopic, questionsForTopic } from "@/lib/api/learn";
import { SUBJECT_TREE, allTopics, subjectById } from "@/mocks/db/content";
import type { Question } from "@/lib/types/domain";
import { cn } from "@/lib/utils";
import { BigSelect, Card, ChoiceKeys } from "./keys";

export function PracticeTopic({ initialTopic }: { initialTopic: string | null }) {
  const pre = findTopic(initialTopic);
  const [subject, setSubject] = useState(pre?.subjectId ?? "math");
  const [topicId, setTopicId] = useState<string>(pre?.topic.id ?? "all");
  const [count, setCount] = useState<"5" | "10">("5");
  const [run, setRun] = useState<{ questions: Question[]; key: number } | null>(null);
  const [answers, setAnswers] = useState<QuizAnswer[] | null>(null);
  const [saved, setSaved] = useState(false);

  const topics = allTopics(subject);
  const topic = topics.find((t) => t.id === topicId) ?? null;
  const label = `${subjectById(subject).name}${topic ? ` · ${topic.name}` : ""}`;

  const start = () => {
    const { questions, exact } = questionsForTopic(subject, topic?.name ?? null, Number(count));
    if (topic && !exact) toast("Savollar kam — aralash beriladi");
    setAnswers(null);
    setSaved(false);
    setRun((r) => ({ questions, key: (r?.key ?? 0) + 1 }));
  };

  if (run && !answers)
    return (
      <Card>
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="truncate text-[14px] font-bold text-fg">{label}</p>
          <button onClick={() => setRun(null)} className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15" aria-label="Testni to‘xtatish">
            <X className="size-5" />
          </button>
        </div>
        <QuizRunner key={run.key} questions={run.questions} feedback onFinish={setAnswers} />
      </Card>
    );

  if (run && answers) {
    const wrong = answers.filter((a) => !a.correct).map((a) => a.question.id);
    return (
      <Card>
        <QuizSummary
          answers={answers}
          title={label}
          actions={
            <div className="grid w-full gap-2">
              <PressKey size="xl" block onClick={start}>
                <RotateCcw /> Yana
              </PressKey>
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
                <Link href="/play" className={pressKey({ tone: "plain", size: "lg" })}>
                  <Swords /> Duel
                </Link>
              </div>
            </div>
          }
        />
      </Card>
    );
  }

  return (
    <Card className="space-y-3">
      <BigSelect
        label="Fan"
        icon={<SubjectDot subjectId={subject} className="size-3" />}
        value={subject}
        onChange={(v) => { setSubject(v); setTopicId("all"); }}
        options={SUBJECT_TREE.map((s) => [s.id, s.name])}
      />
      <BigSelect
        label="Mavzu"
        value={topicId}
        onChange={setTopicId}
        options={[["all", "Barcha mavzular"], ...topics.map((t): [string, string] => [t.id, `${t.name}${t.mastery ? ` · ${t.mastery}%` : ""}`])]}
      />
      <ChoiceKeys value={count} onChange={setCount} options={[{ value: "5", label: "5 savol" }, { value: "10", label: "10 savol" }]} />
      <PressKey size="xl" block className={cn("h-16 text-[20px]")} onClick={start}>
        Boshlash
      </PressKey>
    </Card>
  );
}
