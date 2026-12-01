"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookMarked, CalendarCheck, Dumbbell, FileText } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { useMistakes } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PracticeTopic } from "@/components/learn/practice-topic";
import { PracticeMistakes } from "@/components/learn/practice-mistakes";
import { PracticeDaily } from "@/components/learn/practice-daily";
import { PracticeMock } from "@/components/learn/practice-mock";
import { BackLink, RowKey } from "@/components/learn/keys";

type Tab = "topic" | "mistakes" | "daily" | "mock";
const TABS: Tab[] = ["topic", "mistakes", "daily", "mock"];
const TITLES: Record<Tab, string> = { topic: "Mavzu bo‘yicha test", mistakes: "Xatolar daftari", daily: "Kunlik savol", mock: "Mock imtihon" };

/** chess.com Puzzles hub: one big green key + three grey keys; each opens its flow (?tab=). */
export default function PracticePage() {
  return (
    <Suspense fallback={null}>
      <PracticeInner />
    </Suspense>
  );
}

function PracticeInner() {
  const params = useSearchParams();
  const raw = params.get("tab") as Tab | null;
  const topic = params.get("topic");
  const tab: Tab | null = raw && TABS.includes(raw) ? raw : topic ? "topic" : null;
  const mistakes = useMistakes();
  const [now] = useState(() => Date.now());
  const due = mistakes.filter((m) => !m.mastered && m.nextReviewAt <= now).length;

  if (tab)
    return (
      <div className="mx-auto max-w-[720px]">
        <BackLink href="/practice" label="Mashq" />
        <h1 className="mb-4 text-[22px] font-bold text-fg">{TITLES[tab]}</h1>
        {tab === "topic" && <PracticeTopic key={topic ?? "all"} initialTopic={topic} />}
        {tab === "mistakes" && <PracticeMistakes />}
        {tab === "daily" && <PracticeDaily />}
        {tab === "mock" && <PracticeMock />}
      </div>
    );

  return (
    <div className="mx-auto max-w-[480px] space-y-5">
      <h1 className="text-[24px] font-bold text-fg">Mashq</h1>
      <section className="space-y-3 rounded-lg bg-elev p-4">
        <div className="grid place-items-center py-6">
          <Dumbbell className="size-16 text-brand-text" />
        </div>
        <Link href="/practice?tab=topic" className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-16 text-[20px]")}>
          Mashqni boshlash
        </Link>
        <div className="space-y-2 pt-2">
          <RowKey href="/practice?tab=mistakes" icon={BookMarked} color="#fa6a5b" label="Xatolar daftari" count={due} />
          <RowKey href="/practice?tab=daily" icon={CalendarCheck} color="#f2c14e" label="Kunlik savol" />
          <RowKey href="/practice?tab=mock" icon={FileText} color="#6aa6ff" label="Mock imtihon" />
        </div>
      </section>
    </div>
  );
}
