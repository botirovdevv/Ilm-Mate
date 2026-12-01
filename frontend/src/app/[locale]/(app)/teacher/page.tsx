"use client";

import { Dropdown } from "@/components/kit/dropdown";

import { useState } from "react";
import { ChevronDown, DoorOpen, FileUp, Plus, Swords, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { Field, Input, Modal, SubjectDot, SubjectSelect, Tabs, subjectName } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { createClass, useAssignments, useClasses } from "@/lib/api";
import { useDb } from "@/mocks/db/store";
import type { SchoolClass } from "@/mocks/db/world";
import { TeacherStudents, useClassStudents } from "@/components/staff/teacher-students";
import { TeacherAssignments } from "@/components/staff/teacher-assignments";
import { TeacherAnalytics } from "@/components/staff/teacher-analytics";
import { cn } from "@/lib/utils";

type Tab = "students" | "assignments" | "analytics" | "more";

export default function TeacherPage() {
  const classes = useClasses();
  const assignments = useAssignments();
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("students");
  const [creating, setCreating] = useState(false);

  const cls = classes.find((c) => c.id === selected) ?? classes[0];

  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">O‘qituvchi</h1>

      {!cls ? (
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
                { value: "students", label: "O‘quvchilar", count: cls.studentIds.length },
                { value: "assignments", label: "Topshiriqlar", count: assignments.filter((a) => a.classId === cls.id).length },
                { value: "analytics", label: "Tahlil" },
                { value: "more", label: "Ko‘proq" },
              ]}
            />
            <div className="py-3">
              {tab === "students" && <TeacherStudents key={cls.id} cls={cls} />}
              {tab === "assignments" && <TeacherAssignments key={cls.id} cls={cls} />}
              {tab === "analytics" && <TeacherAnalytics key={cls.id} cls={cls} />}
              {tab === "more" && <MoreTab name={cls.name} />}
            </div>
          </section>
        </>
      )}

      {creating && (
        <CreateClassModal
          onClose={() => setCreating(false)}
          onCreated={(code) => {
            const created = useDb.getState().classes.find((c) => c.code === code);
            if (created) setSelected(created.id);
            setTab("students");
          }}
        />
      )}
    </div>
  );
}

/** Three big numbers, chess.com stats style. */
function ClassStats({ cls }: { cls: SchoolClass }) {
  const rows = useClassStudents(cls);
  const n = rows.length;
  const avgRating = n ? Math.round(rows.reduce((s, r) => s + r.rating, 0) / n) : 0;
  const avgAcc = n ? Math.round(rows.reduce((s, r) => s + r.accuracy, 0) / n) : 0;
  const active = rows.filter((r) => r.activeThisWeek).length;
  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {[
        ["Reyting", avgRating],
        ["Aniqlik", `${avgAcc}%`],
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

function MoreTab({ name }: { name: string }) {
  const router = useRouter();
  const key = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px]");
  return (
    <div className="space-y-2 px-4 pb-1">
      <PressKey
        size="xl"
        block
        className="h-14"
        onClick={() => {
          toast.success("Sinf turniri yaratildi", { description: `${name} o‘quvchilariga taklif yuborildi` });
          router.push("/tournaments");
        }}
      >
        <Trophy className="!size-5" /> Sinf turniri
      </PressKey>
      <Link href="/play" className={key}><Swords className="!size-6 text-[#e8a33d]" /> Sinf ichi duellar</Link>
      <Link href="/rooms" className={key}><DoorOpen className="!size-6 text-[#6aa6ff]" /> Dars room’i</Link>
      <Link href="/teacher/questions" className={key}><FileUp className="!size-6 text-[#c58af9]" /> Savol yuklash</Link>
    </div>
  );
}

function CreateClassModal({ onClose, onCreated }: { onClose: () => void; onCreated: (code: string) => void }) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("math");
  const valid = name.trim().length >= 2;

  const submit = () => {
    if (!valid) return;
    const code = createClass(name.trim(), subject);
    toast.success(`«${name.trim()}» yaratildi`, { description: `Kod: ${code}`, duration: 8000 });
    onCreated(code);
    onClose();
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
          submit();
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
