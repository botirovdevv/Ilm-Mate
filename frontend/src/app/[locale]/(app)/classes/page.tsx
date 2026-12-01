"use client";

/**
 * Student side of teacher classes (PRD §8.8): join a class with the teacher's code, see its assignments (start /
 * continue / result), the class leaderboard and challenge classmates to a duel.
 */
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, ClipboardList, LogOut, Swords } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { Dropdown } from "@/components/kit/dropdown";
import { Input, SubjectDot, Tabs, subjectName } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import {
  challengeClassmate, joinClass, leaveClass, teacherErrorText, timeUntil, useAssignments, useClassLeaderboard, useMyClasses,
  type AssignmentInfo, type ClassInfo,
} from "@/lib/api";
import { cn } from "@/lib/utils";

type Tab = "assignments" | "board";

export default function ClassesPage() {
  return (
    <Suspense fallback={<ClassesView initialClass={null} initialTab={null} />}>
      <ClassesWithParams />
    </Suspense>
  );
}

function ClassesWithParams() {
  const sp = useSearchParams();
  const tab = sp.get("tab");
  return <ClassesView initialClass={sp.get("c")} initialTab={tab === "board" || tab === "students" ? "board" : tab === "assignments" ? "assignments" : null} />;
}

function ClassesView({ initialClass, initialTab }: { initialClass: string | null; initialTab: Tab | null }) {
  const classes = useMyClasses();
  const [selected, setSelected] = useState<string | null>(initialClass);
  const [tab, setTab] = useState<Tab>(initialTab ?? "assignments");
  const cls = classes?.find((c) => c.id === selected) ?? classes?.[0];

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">Sinflarim</h1>
      <JoinForm onJoined={(c) => setSelected(c.id)} />

      {!classes ? (
        <p className="py-16 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>
      ) : !cls ? (
        <section className="flex flex-col items-center gap-3 rounded-lg bg-elev px-4 py-10 text-center">
          <ClipboardList className="size-9 text-[#4b9bea]" />
          <p className="text-[15px] font-semibold text-fg-muted">Hali sinfga qo‘shilmagansiz. O‘qituvchingizdan sinf kodini so‘rang.</p>
          <Link href="/teacher" className="text-[13.5px] font-semibold text-fg-muted underline hover:text-fg">
            O‘qituvchimisiz? Sinf yarating
          </Link>
        </section>
      ) : (
        <>
          <Dropdown
            value={cls.id}
            onChange={setSelected}
            ariaLabel="Sinf"
            chevron={false}
            options={classes.map((c) => ({ value: c.id, label: c.name, icon: <SubjectDot subjectId={c.subjectId} className="size-2.5" /> }))}
            className="relative flex h-14 w-full min-w-0 items-center gap-2.5 rounded-md bg-key px-4 text-[17px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]"
          >
            <SubjectDot subjectId={cls.subjectId} className="size-3" />
            <span className="truncate">{cls.name}</span>
            <span className="truncate text-[13px] font-semibold text-fg-muted">
              {subjectName(cls.subjectId)} · {cls.teacher.name.split(" ")[0]} ustoz
            </span>
            <ChevronDown className="ml-auto size-5 shrink-0 text-fg-muted" />
          </Dropdown>

          <section className="rounded-lg bg-elev">
            <Tabs
              className="px-4"
              value={tab}
              onChange={setTab}
              options={[
                { value: "assignments", label: "Topshiriqlar", count: cls.todoCount || undefined },
                { value: "board", label: "Reyting", count: cls.studentCount },
              ]}
            />
            <div className="py-3">
              {tab === "assignments" ? <Assignments key={cls.id} cls={cls} /> : <Board key={cls.id} cls={cls} />}
            </div>
          </section>

          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[13px] font-semibold text-fg-muted hover:text-bad"
            onClick={async () => {
              if (!window.confirm(`«${cls.name}» sinfidan chiqasizmi?`)) return;
              try {
                await leaveClass(cls.id);
                setSelected(null);
                toast.success("Sinfdan chiqdingiz");
              } catch (e) {
                toast.error(teacherErrorText(e));
              }
            }}
          >
            <LogOut className="size-4" /> Sinfdan chiqish
          </button>
        </>
      )}
    </div>
  );
}

function JoinForm({ onJoined }: { onJoined: (c: ClassInfo) => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = code.trim().length >= 4 && !busy;
  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const c = await joinClass(code.trim());
      toast.success(`«${c.name}» sinfiga qo‘shildingiz`);
      setCode("");
      onJoined(c);
    } catch (e) {
      toast.error(teacherErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Input
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder="Sinf kodi, masalan B11X7K"
        aria-label="Sinf kodi"
        maxLength={12}
        className="h-12 flex-1 font-semibold uppercase tracking-wider"
      />
      <PressKey size="lg" type="submit" disabled={!valid}>
        Qo‘shilish
      </PressKey>
    </form>
  );
}

function status(a: AssignmentInfo): { label: string; tone: string } {
  const my = a.my;
  if (my?.inProgress) return { label: "Davom etish", tone: "text-brand" };
  if (my?.best !== null && my?.best !== undefined) return { label: `${my.best}%`, tone: my.best >= 70 ? "text-ok" : my.best < 50 ? "text-bad" : "text-fg" };
  if (a.closed) return { label: "O‘tkazib yuborildi", tone: "text-bad" };
  return { label: "Yangi", tone: "text-brand" };
}

function Assignments({ cls }: { cls: ClassInfo }) {
  const list = useAssignments(cls.id, "student");
  if (!list.length) return <p className="px-4 py-8 text-center text-[15px] text-fg-muted">Hozircha topshiriq yo‘q.</p>;
  return (
    <ul>
      {list.map((a) => {
        const s = status(a);
        return (
          <li key={a.id}>
            <Link href={`/assignments/${a.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-fg">{a.title}</span>
                <span className="block truncate text-[12.5px] text-fg-muted">
                  {a.questionCount} savol · {a.closed ? "muddati o‘tgan" : `muddat ${timeUntil(a.dueAt)}`}
                  {a.maxAttempts > 1 && ` · ${a.my?.attemptsUsed ?? 0}/${a.maxAttempts} urinish`}
                </span>
              </span>
              <span className={cn("tabular shrink-0 text-[14px] font-bold", s.tone)}>{s.label}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Board({ cls }: { cls: ClassInfo }) {
  const rows = useClassLeaderboard(cls.id);
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const duel = async (userId: string, name: string) => {
    setBusy(userId);
    try {
      const c = await challengeClassmate(cls.id, userId, "blitz");
      if (c.code) {
        toast.success(`${name.split(" ")[0]}ga chaqiruv yuborildi`);
        router.push(`/duel/live?challenge=${c.code}&host=1&subject=${cls.subjectId}&mode=blitz&rated=0`);
      } else router.push(`/duel/live?subject=${cls.subjectId}&mode=blitz&rated=0&bot=1`);
    } catch (e) {
      toast.error(teacherErrorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (!rows) return <p className="px-4 py-8 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;
  return (
    <ul>
      {rows.map((r) => (
        <li key={r.user.id} className={cn("flex items-center gap-3 px-4 py-2.5", r.isMe && "bg-brand/10")}>
          <span className="tabular w-6 text-[13px] font-bold text-fg-faint">{r.rank}</span>
          <Link href={`/profile/${r.user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
            <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={32} className="rounded-md" />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-fg">
                {r.user.name}
                {r.isMe && <span className="ml-1.5 text-[12px] font-semibold text-fg-muted">siz</span>}
              </span>
              <span className="block truncate text-[12.5px] text-fg-muted">
                {r.completed} ta topshiriq{r.avgScore !== null && ` · o‘rtacha ${r.avgScore}%`} · {r.rating}
              </span>
            </span>
          </Link>
          <span className="tabular w-12 text-right text-[15px] font-bold text-fg">{r.points}</span>
          {!r.isMe && (
            <PressKey tone="plain" size="sm" className="h-9 w-10 shrink-0 px-0" aria-label={`${r.user.name}ni duelga chaqirish`} disabled={busy === r.user.id} onClick={() => void duel(r.user.id, r.user.name)}>
              <Swords />
            </PressKey>
          )}
        </li>
      ))}
    </ul>
  );
}
