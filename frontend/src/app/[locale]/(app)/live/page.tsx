"use client";

import { useState } from "react";
import { Hash, Presentation, Radio } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { EmptyState, Field, Input, SubjectSelect } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { useMe } from "@/lib/api";
import { LIVE_AVAILABLE, createLiveQuiz, joinLiveQuiz, liveError } from "@/lib/api/live";
import { cn } from "@/lib/utils";

const card = "rounded-lg bg-elev p-4 sm:p-5";

function Choice<T extends number>({ value, onChange, options, suffix }: { value: T; onChange: (v: T) => void; options: T[]; suffix: string }) {
  return (
    <div role="radiogroup" className="flex gap-1 rounded-md bg-sunk p-1">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "h-10 flex-1 rounded-[5px] text-[14px] font-bold tabular transition-colors",
            value === o ? "bg-elev text-fg shadow-[0_2px_0_var(--key-lip)] dark:bg-key" : "text-fg-muted hover:text-fg",
          )}
        >
          {o}
          {suffix}
        </button>
      ))}
    </div>
  );
}

/** Live Quiz entry: join with a PIN (players) or host a new game (teachers / anyone). */
export default function LivePage() {
  const me = useMe();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [nick, setNick] = useState("");
  const [subjectId, setSubjectId] = useState("math");
  const [count, setCount] = useState<5 | 10 | 15 | 20>(10);
  const [timeSec, setTimeSec] = useState<10 | 20 | 30>(20);
  const [busy, setBusy] = useState<"join" | "host" | null>(null);

  if (!LIVE_AVAILABLE) {
    return (
      <div className="mx-auto max-w-[560px]">
        <EmptyState icon={<Radio />} title="Jonli viktorina serverga ulanishni talab qiladi" description="Bu demo rejimda ishlamaydi. Study Rooms → Viktorina xonasida namunani sinab ko‘rishingiz mumkin." />
      </div>
    );
  }

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pin.replace(/\D/g, "");
    if (clean.length !== 6) return toast.error("PIN 6 ta raqamdan iborat");
    setBusy("join");
    try {
      await joinLiveQuiz(clean, nick.trim() || me.name.split(" ")[0]);
      router.push(`/live/${clean}`);
    } catch (err) {
      toast.error(liveError(err));
    } finally {
      setBusy(null);
    }
  };

  const host = async () => {
    setBusy("host");
    try {
      const s = await createLiveQuiz({ subjectId, count, timeSec });
      router.push(`/live/${s.pin}`);
    } catch (err) {
      toast.error(liveError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-[560px] space-y-4">
      <h1 className="text-[24px] font-bold text-fg">Jonli viktorina</h1>

      <form onSubmit={join} className={cn(card, "space-y-3")}>
        <h2 className="flex items-center gap-2 text-[17px] font-bold text-fg"><Hash className="size-5 text-brand" /> O‘yinga qo‘shilish</h2>
        <Input
          inputMode="numeric"
          autoComplete="off"
          aria-label="PIN"
          placeholder="PIN: 123 456"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/[^\d ]/g, "").slice(0, 7))}
          className="h-14 text-center text-[26px] font-bold tracking-[0.3em] tabular"
        />
        <Field label="Taxallus (ixtiyoriy)" hint="Boshqa o‘yinchilar shu ismni ko‘radi. Haqiqiy familiyangizni yozish shart emas.">
          <Input value={nick} onChange={(e) => setNick(e.target.value.slice(0, 20))} placeholder={me.name.split(" ")[0]} className="h-12 text-[16px]" />
        </Field>
        <PressKey type="submit" size="xl" block disabled={busy !== null}>
          {busy === "join" ? "Ulanmoqda…" : "Kirish"}
        </PressKey>
      </form>

      <section className={cn(card, "space-y-4")}>
        <h2 className="flex items-center gap-2 text-[17px] font-bold text-fg"><Presentation className="size-5 text-brand" /> O‘yin o‘tkazish</h2>
        <p className="text-[14px] text-fg-muted">Sinfda katta ekranga chiqaring: o‘quvchilar telefonda PIN bilan kiradi, savollar hammaga bir vaqtda chiqadi.</p>
        <Field label="Fan">
          <SubjectSelect value={subjectId} onChange={setSubjectId} className="h-12 text-[15px]" />
        </Field>
        <Field label="Savollar soni">
          <Choice value={count} onChange={setCount} options={[5, 10, 15, 20] as const as (5 | 10 | 15 | 20)[]} suffix="" />
        </Field>
        <Field label="Har bir savolga vaqt">
          <Choice value={timeSec} onChange={setTimeSec} options={[10, 20, 30] as const as (10 | 20 | 30)[]} suffix=" s" />
        </Field>
        <PressKey size="xl" tone="plain" block onClick={host} disabled={busy !== null}>
          {busy === "host" ? "Tayyorlanmoqda…" : "PIN olish"}
        </PressKey>
      </section>
    </div>
  );
}
