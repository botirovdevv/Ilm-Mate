"use client";

import { Dropdown } from "@/components/kit/dropdown";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronDown, DoorOpen, FileUp, GraduationCap, Plus, Swords, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { Field, Input, Modal, SubjectDot, SubjectSelect, Tabs, subjectName } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { createClass, deleteClass, enableTeacher, teacherErrorText, useAssignments, useCanTeach, useClasses, useClassStudents, type ClassInfo } from "@/lib/api";
import { TeacherStudents } from "@/components/staff/teacher-students";
import { TeacherAssignments } from "@/components/staff/teacher-assignments";
import { TeacherAnalytics } from "@/components/staff/teacher-analytics";
import { TeacherDuels } from "@/components/staff/teacher-duels";
import { cn } from "@/lib/utils";
import { CreateTournamentModal } from "@/components/learn/tournament-create";
import { CAN_CREATE_TOURNAMENTS } from "@/lib/api/tournaments";

type Tab = "students" | "assignments" | "duels" | "analytics" | "more";
const TABS: Tab[] = ["students", "assignments", "duels", "analytics", "more"];

export default function TeacherPage() {
  return (
    <Suspense fallback={<TeacherView initialClass={null} initialTab={null} />}>
      <TeacherWithParams />
    </Suspense>
  );
}

/** `?c=<classId>&tab=assignments` (links from notifications). */
function TeacherWithParams() {
  const sp = useSearchParams();
  const tab = sp.get("tab");
  return <TeacherView initialClass={sp.get("c")} initialTab={TABS.includes(tab as Tab) ? (tab as Tab) : null} />;
}

function TeacherView({ initialClass, initialTab }: { initialClass: string | null; initialTab: Tab | null }) {
  const canTeach = useCanTeach();
  const classes = useClasses();
  const [selected, setSelected] = useState<string | null>(initialClass);
  const [tab, setTab] = useState<Tab>(initialTab ?? "students");
  const [creating, setCreating] = useState(false);

  const cls = classes?.find((c) => c.id === selected) ?? classes?.[0];
  const assignments = useAssignments(cls?.id);

  if (canTeach === false) return <BecomeTeacher />;

  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">O‘qituvchi</h1>

      {!classes || canTeach === undefined ? (
        <p className="py-16 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>
      ) : !cls ? (
        <section className="flex flex-col items-center gap-4 rounded-lg bg-elev px-4 py-10 text-center">
          <p className="text-[15px] font-semibold text-fg-muted">Hali sinf yo‘q.</p>
          <PressKey size="lg" onClick={() => setCreating(true)}>
            <Plus /> Sinf yaratish
          </PressKey>
        </section>
      ) : (
        <>
          {/* Class picker */}
          <div className="flex gap-2">
            <Dropdown
              value={cls.id}
              onChange={setSelected}
              ariaLabel="Sinf"
              chevron={false}
              options={classes.map((c) => ({ value: c.id, label: c.name, icon: <SubjectDot subjectId={c.subjectId} className="size-2.5" /> }))}
              className="relative flex h-14 min-w-0 flex-1 items-center gap-2.5 rounded-md bg-key px-4 text-[17px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]"
            >
              <SubjectDot subjectId={cls.subjectId} className="size-3" />
              <span className="truncate">{cls.name}</span>
              <span className="text-[13px] font-semibold text-fg-muted">{subjectName(cls.subjectId)}</span>
              <ChevronDown className="ml-auto size-5 shrink-0 text-fg-muted" />
            </Dropdown>
            <PressKey tone="plain" size="xl" className="w-14 shrink-0 px-0" aria-label="Sinf yaratish" onClick={() => setCreating(true)}>
              <Plus className="!size-6" />
            </PressKey>
          </div>

          <ClassStats key={cls.id} cls={cls} />

          <section className="rounded-lg bg-elev">
            <Tabs
              className="px-4"
              value={tab}
              onChange={setTab}
              options={[
                { value: "students", label: "O‘quvchilar", count: cls.studentCount },
                { value: "assignments", label: "Topshiriqlar", count: assignments.length },
                { value: "duels", label: "Duellar" },
                { value: "analytics", label: "Tahlil" },
                { value: "more", label: "Ko‘proq" },
              ]}
            />
            <div className="py-3">
              {tab === "students" && <TeacherStudents key={cls.id} cls={cls} />}
              {tab === "assignments" && <TeacherAssignments key={cls.id} cls={cls} />}
              {tab === "duels" && <TeacherDuels key={cls.id} cls={cls} />}
              {tab === "analytics" && <TeacherAnalytics key={cls.id} cls={cls} />}
              {tab === "more" && <MoreTab cls={cls} onDeleted={() => setSelected(null)} onDuels={() => setTab("duels")} />}
            </div>
          </section>
        </>
      )}

      {creating && (
        <CreateClassModal
          onClose={() => setCreating(false)}
          onCreated={(c) => {
            setSelected(c.id);
            setTab("students");
          }}
        />
      )}
    </div>
  );
}

/** Real mode, role student: the teacher panel starts with switching the teacher role on (PRD §8.8). */
function BecomeTeacher() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto max-w-[640px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">O‘qituvchi</h1>
      <section className="flex flex-col items-center gap-4 rounded-lg bg-elev px-5 py-10 text-center">
        <GraduationCap className="size-10 text-[#4b9bea]" />
        <div className="space-y-1.5">
          <p className="text-[17px] font-bold text-fg">O‘qituvchi rejimi</p>
          <p className="text-[14px] text-fg-muted">Sinf yarating, o‘quvchilarni kod bilan qo‘shing, topshiriq bering va natijalarni kuzating.</p>
        </div>
        <PressKey
          size="lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await enableTeacher();
              toast.success("O‘qituvchi rejimi yoqildi");
            } catch (e) {
              toast.error(teacherErrorText(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          <GraduationCap /> O‘qituvchi bo‘lish
        </PressKey>
        <Link href="/classes" className="text-[14px] font-semibold text-fg-muted hover:text-fg">
          O‘quvchimisiz? Sinfga kod bilan qo‘shiling
        </Link>
      </section>
    </div>
  );
}

/** Three big numbers, chess.com stats style. */
function ClassStats({ cls }: { cls: ClassInfo }) {
  const rows = useClassStudents(cls.id) ?? [];
  const n = rows.length;
  const avgRating = n ? Math.round(rows.reduce((s, r) => s + r.rating, 0) / n) : 0;
  const withAcc = rows.filter((r) => r.accuracy !== null);
  const avgAcc = withAcc.length ? Math.round(withAcc.reduce((s, r) => s + (r.accuracy ?? 0), 0) / withAcc.length) : 0;
  const [weekAgo] = useState(() => Date.now() - 7 * 86_400_000);
  const active = rows.filter((r) => (r.lastActive ?? 0) > weekAgo).length;
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {[
        ["Reyting", avgRating],
        ["Aniqlik", withAcc.length ? `${avgAcc}%` : "—"],
        ["Faol", `${active}/${n}`],
      ].map(([label, value]) => (
        <div key={label} className="rounded-lg bg-elev px-3 py-3 text-center sm:py-4">
          <p className="tabular text-[24px] font-bold leading-tight text-fg sm:text-[30px]">{value}</p>
          <p className="text-[12.5px] font-semibold text-fg-muted">{label}</p>
        </div>
      ))}
    </div>
  );
}

function MoreTab({ cls, onDeleted, onDuels }: { cls: ClassInfo; onDeleted: () => void; onDuels: () => void }) {
  const router = useRouter();
  const [tourney, setTourney] = useState(false);
  const key = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px]");
  return (
    <div className="space-y-2 px-4 pb-1">
      <PressKey
        size="xl"
        block
        className="h-14"
        onClick={() => {
          // Real mode: a class tournament (only this class's students can join; they get a notification).
          if (CAN_CREATE_TOURNAMENTS) return setTourney(true);
          toast.success("Sinf turniri yaratildi", { description: `${cls.name} o‘quvchilariga taklif yuborildi` });
          router.push("/tournaments");
        }}
      >
        <Trophy className="!size-5" /> Sinf turniri
      </PressKey>
      {tourney && <CreateTournamentModal open onClose={() => setTourney(false)} cls={{ id: cls.id, name: cls.name }} defaultSubject={cls.subjectId} />}
      <button type="button" onClick={onDuels} className={key}><Swords className="!size-6 text-[#e8a33d]" /> Sinf ichi duellar</button>
      <Link href="/rooms" className={key}><DoorOpen className="!size-6 text-[#6aa6ff]" /> Dars room’i</Link>
      <Link href="/teacher/questions" className={key}><FileUp className="!size-6 text-[#c58af9]" /> Savol yuklash</Link>
      <PressKey
        tone="ghost"
        size="lg"
        block
        className="h-12 justify-start gap-3 px-5 text-[15px] text-bad"
        onClick={async () => {
          if (!window.confirm(`«${cls.name}» sinfini o‘chirasizmi? Topshiriqlar va natijalar ham o‘chadi.`)) return;
          try {
            await deleteClass(cls.id);
            toast.success("Sinf o‘chirildi");
            onDeleted();
          } catch (e) {
            toast.error(teacherErrorText(e));
          }
        }}
      >
        <Trash2 className="!size-5" /> Sinfni o‘chirish
      </PressKey>
    </div>
  );
}

function CreateClassModal({ onClose, onCreated }: { onClose: () => void; onCreated: (c: ClassInfo) => void }) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("math");
  const [busy, setBusy] = useState(false);
  const valid = name.trim().length >= 2 && !busy;

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      const c = await createClass(name.trim(), subject);
      toast.success(`«${c.name}» yaratildi`, { description: `Kod: ${c.code}`, duration: 8000 });
      onCreated(c);
      onClose();
    } catch (e) {
      toast.error(teacherErrorText(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Sinf yaratish"
      footer={
        <PressKey size="lg" block onClick={submit} disabled={!valid}>
          Yaratish
        </PressKey>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Nomi">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="9-A sinf" autoFocus />
        </Field>
        <Field label="Fan">
          <SubjectSelect value={subject} onChange={setSubject} />
        </Field>
      </form>
    </Modal>
  );
}
