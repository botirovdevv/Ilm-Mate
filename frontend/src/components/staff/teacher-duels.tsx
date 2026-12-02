"use client";

import { useState } from "react";
import { Shuffle, Swords, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Field, Select, SubjectSelect, subjectName } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { teacherErrorText, useClassStudents, type ClassInfo } from "@/lib/api";
import { cancelClassMatch, createClassMatches, mockMatchError, useClassMatches } from "@/lib/api/class-duels";
import { MODE_CONFIG, type DuelMode } from "@/lib/types/domain";
import type { ClassMatchInfo, ClassMatchSide } from "@/lib/types/events";
import { cn } from "@/lib/utils";

const MODES: { value: DuelMode; label: string }[] = (["bullet", "blitz", "rapid"] as const).map((m) => ({
  value: m,
  label: `${m[0].toUpperCase()}${m.slice(1)} · ${MODE_CONFIG[m].questions} savol, ${MODE_CONFIG[m].secondsPerQuestion} s`,
}));

const STATUS: Record<ClassMatchInfo["status"], { label: string; cls: string }> = {
  pending: { label: "Kutilmoqda", cls: "text-[#e8a33d]" },
  live: { label: "Jonli", cls: "text-bad" },
  finished: { label: "Tugadi", cls: "text-ok" },
  aborted: { label: "Uzildi", cls: "text-fg-faint" },
  expired: { label: "Muddati o‘tdi", cls: "text-fg-faint" },
  cancelled: { label: "Bekor qilindi", cls: "text-fg-faint" },
};

/** Teacher: pair two students (or everyone by rating) for a live duel and watch every pair's score. */
export function TeacherDuels({ cls }: { cls: ClassInfo }) {
  const students = useClassStudents(cls.id) ?? [];
  const matches = useClassMatches(cls.id);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [mode, setMode] = useState<DuelMode>("blitz");
  const [subjectId, setSubjectId] = useState(cls.subjectId);
  const [busy, setBusy] = useState(false);

  const run = async (auto: boolean) => {
    if (!auto && (!a || !b || a === b)) return toast.error("Ikki xil o‘quvchini tanlang");
    setBusy(true);
    try {
      const made = await createClassMatches(cls, { mode, subjectId, rated: false, ...(auto ? { auto: true } : { pairs: [{ a, b }] }) }, students);
      toast.success(made.length > 1 ? `${made.length} ta juftlik tuzildi. O‘quvchilarga xabar ketdi` : "Duel tayinlandi. O‘quvchilarga xabar ketdi");
      setA("");
      setB("");
    } catch (e) {
      toast.error(mockMatchError(e) ?? teacherErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const active = (matches ?? []).filter((m) => m.status === "pending" || m.status === "live");
  const past = (matches ?? []).filter((m) => m.status !== "pending" && m.status !== "live").slice(0, 20);

  return (
    <div className="space-y-5 px-4">
      <section className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="1-o‘quvchi">
            <Select value={a} onChange={(e) => setA(e.target.value)} className="h-11 text-[15px]">
              <option value="">Tanlang</option>
              {students.map((s) => (
                <option key={s.user.id} value={s.user.id} disabled={s.user.id === b}>{s.user.name} · {s.rating}</option>
              ))}
            </Select>
          </Field>
          <Field label="2-o‘quvchi">
            <Select value={b} onChange={(e) => setB(e.target.value)} className="h-11 text-[15px]">
              <option value="">Tanlang</option>
              {students.map((s) => (
                <option key={s.user.id} value={s.user.id} disabled={s.user.id === a}>{s.user.name} · {s.rating}</option>
              ))}
            </Select>
          </Field>
          <Field label="Fan">
            <SubjectSelect value={subjectId} onChange={setSubjectId} className="h-11 text-[15px]" />
          </Field>
          <Field label="Rejim">
            <Select value={mode} onChange={(e) => setMode(e.target.value as DuelMode)} className="h-11 text-[15px]">
              {MODES.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <PressKey size="lg" block onClick={() => void run(false)} disabled={busy || !a || !b}>
            <Swords /> Duel tayinlash
          </PressKey>
          <PressKey tone="plain" size="lg" block onClick={() => void run(true)} disabled={busy || students.length < 2}>
            <Shuffle /> Hammani juftlash
          </PressKey>
        </div>
        <p className="text-[12.5px] text-fg-faint">
          O‘quvchilarga bildirishnoma boradi. Ikkalasi duel sahifasini ochishi bilan duel boshlanadi (10 daqiqa ichida). Duel reytingga ta’sir qilmaydi.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className="text-[15px] font-bold text-fg">Hozirgi duellar</h3>
        {!matches ? (
          <p className="py-6 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>
        ) : active.length === 0 ? (
          <p className="rounded-md bg-black/15 py-6 text-center text-[14px] text-fg-muted">Hozir duel yo‘q. Yuqorida juftlik tuzing.</p>
        ) : (
          <ul className="space-y-2">{active.map((m) => <MatchRow key={m.id} m={m} classId={cls.id} />)}</ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[15px] font-bold text-fg">Tugaganlar</h3>
          <ul className="space-y-2">{past.map((m) => <MatchRow key={m.id} m={m} classId={cls.id} />)}</ul>
        </section>
      )}
    </div>
  );
}

function MatchRow({ m, classId }: { m: ClassMatchInfo; classId: string }) {
  const st = STATUS[m.status];
  const progress = m.status === "live" ? Math.max(m.a.index ?? 0, m.b.index ?? 0) + 1 : null;
  return (
    <li className="rounded-md bg-black/15 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-2 text-[12px] font-semibold text-fg-muted">
        <span className={cn("inline-flex items-center gap-1 font-bold", st.cls)}>
          {m.status === "live" && <span className="size-2 animate-pulse rounded-full bg-bad" />}
          {st.label}
        </span>
        <span>· {subjectName(m.subjectId)} · {m.mode}</span>
        {progress !== null && <span className="tabular">· {Math.min(progress, m.totalQuestions)}/{m.totalQuestions}</span>}
        <span className="ml-auto flex items-center gap-1">
          {m.status === "pending" && (
            <button
              type="button"
              aria-label="Bekor qilish"
              onClick={() => void cancelClassMatch(classId, m.id).catch(() => toast.error("Bekor qilib bo‘lmadi"))}
              className="grid size-8 place-items-center rounded-md text-fg-faint hover:bg-black/20 hover:text-bad"
            >
              <X className="size-4" />
            </button>
          )}
          {m.status === "finished" && m.duelId && (
            <Link href={`/duel/${m.duelId}/result`} className={pressKey({ tone: "plain", size: "sm" })}>Natija</Link>
          )}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Side s={m.a} pending={m.status === "pending"} win={m.winnerId === m.a.user.id} />
        <span className="tabular shrink-0 text-[20px] font-black text-fg">
          {m.a.score ?? "–"} <span className="text-fg-faint">:</span> {m.b.score ?? "–"}
        </span>
        <Side s={m.b} pending={m.status === "pending"} win={m.winnerId === m.b.user.id} right />
      </div>
    </li>
  );
}

function Side({ s, pending, win, right }: { s: ClassMatchSide; pending: boolean; win: boolean; right?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2", right && "flex-row-reverse text-right")}>
      <PlayerAvatar name={s.user.name} color={s.user.avatarColor} size={30} className="rounded-md" />
      <div className="min-w-0">
        <p className={cn("truncate text-[14px] font-semibold", win ? "text-ok" : "text-fg")}>{s.user.name}</p>
        {pending && <p className={cn("text-[12px] font-semibold", s.ready ? "text-ok" : "text-fg-faint")}>{s.ready ? "Tayyor" : "Kutilmoqda"}</p>}
      </div>
    </div>
  );
}
