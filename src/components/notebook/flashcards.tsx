"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { MathText } from "@/components/game/math-text";
import { PressKey } from "@/components/game/press-key";
import type { Question } from "@/lib/types/domain";
import { cn } from "@/lib/utils";

export function Flashcards({ questions }: { questions: Question[] }) {
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [marks, setMarks] = useState<Record<string, "know" | "again">>({});
  const q = questions[i];
  if (!q) return null;
  const answer = q.options.filter((o) => q.correctAnswer.includes(o.id)).map((o) => o.text).join(", ") || q.correctAnswer.join(", ");
  const known = Object.values(marks).filter((m) => m === "know").length;
  const again = Object.values(marks).filter((m) => m === "again").length;

  const go = (d: number) => {
    setFlipped(false);
    setI((x) => (x + d + questions.length) % questions.length);
  };
  const mark = (m: "know" | "again") => {
    setMarks((s) => ({ ...s, [q.id]: m }));
    go(1);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
        <span className="tabular">
          {i + 1} / {questions.length}
        </span>
        <span>
          <span className="tabular text-ok">{known}</span> bilaman · <span className="tabular text-opp">{again}</span> takrorlash
        </span>
      </div>
      <button onClick={() => setFlipped((f) => !f)} className="block w-full [perspective:1200px]" aria-label="Kartani aylantirish">
        <div className={cn("relative min-h-[220px] transition-transform duration-500 [transform-style:preserve-3d]", flipped && "[transform:rotateY(180deg)]")}>
          <div className="absolute inset-0 flex flex-col rounded-lg border border-line bg-canvas p-4 text-left [backface-visibility:hidden]">
            <span className="text-[12px] text-fg-faint">{q.topic}</span>
            <MathText className="my-auto py-3 text-[16px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
            <span className="inline-flex items-center gap-1 text-[12px] text-fg-faint">
              <RotateCcw className="size-3" /> Javobni ko‘rish uchun bosing
            </span>
          </div>
          <div className="absolute inset-0 flex flex-col gap-2 overflow-y-auto rounded-lg border border-ok/40 bg-ok-tint p-4 text-left [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <span className="text-[12px] font-semibold text-ok">Javob</span>
            <MathText className="text-[17px] font-semibold text-fg">{answer}</MathText>
            <MathText className="text-[13.5px] leading-relaxed text-fg-muted">{q.explanation}</MathText>
          </div>
        </div>
      </button>
      <div className="flex items-center gap-2">
        <PressKey tone="ghost" size="sm" onClick={() => go(-1)} aria-label="Oldingi">
          <ChevronLeft />
        </PressKey>
        <PressKey tone="plain" size="sm" className="flex-1" onClick={() => mark("again")}>
          Takrorlash
        </PressKey>
        <PressKey tone="primary" size="sm" className="flex-1" onClick={() => mark("know")}>
          Bilaman
        </PressKey>
        <PressKey tone="ghost" size="sm" onClick={() => go(1)} aria-label="Keyingi">
          <ChevronRight />
        </PressKey>
      </div>
    </div>
  );
}
