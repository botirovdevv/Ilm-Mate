"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Field, Input, Modal } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { createAssignment, QUESTIONS_BY_SUBJECT, timeUntil, useAssignments, userById } from "@/lib/api";
import { subjectById } from "@/mocks/db/content";
import type { Assignment, SchoolClass } from "@/mocks/db/world";
import { Bar, Checkbox, Chip } from "./ui";
import { cn } from "@/lib/utils";

export function TeacherAssignments({ cls }: { cls: SchoolClass }) {
  const all = useAssignments();
  const list = useMemo(() => all.filter((a) => a.classId === cls.id), [all, cls.id]);
  const [open, setOpen] = useState(false);

  return (
    <div>
      <div className="px-4 pb-2">
        <PressKey size="lg" block onClick={() => setOpen(true)}>
          <Plus /> Topshiriq berish
        </PressKey>
      </div>

      {list.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">Topshiriq yo‘q.</p>
      ) : (
        <ul>
          {list.map((a) => (
            <AssignmentRow key={a.id} a={a} cls={cls} />
          ))}
        </ul>
      )}

      {open && <AssignmentModal cls={cls} onClose={() => setOpen(false)} />}
    </div>
  );
}

function AssignmentRow({ a, cls }: { a: Assignment; cls: SchoolClass }) {
  const [expanded, setExpanded] = useState(false);
  const total = cls.studentIds.length;
  const done = a.doneIds.filter((id) => cls.studentIds.includes(id)).length;
  const pct = total ? (done / total) * 100 : 0;
  const [now] = useState(() => Date.now());
  const overdue = a.due < now;
  const missing = cls.studentIds.filter((id) => !a.doneIds.includes(id)).map((id) => userById(id)).filter((u) => !!u);

  return (
    <li>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        disabled={missing.length === 0}
        className="block w-full px-4 py-3 text-left hover:bg-black/15 disabled:cursor-default"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-fg">{a.title}</span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {a.topic} · {overdue ? <span className="font-semibold text-bad">muddati o‘tgan</span> : timeUntil(a.due, now)}
            </span>
          </span>
          <span className="tabular text-[15px] font-bold text-fg">
            {done}/{total}
          </span>
          {missing.length > 0 && <ChevronDown className={cn("size-4 shrink-0 text-fg-muted transition-transform", expanded && "rotate-180")} />}
        </span>
        <Bar value={pct} tone={pct >= 80 ? "ok" : overdue ? "bad" : "brand"} className="mt-2 bg-black/30" />
      </button>
      {expanded && missing.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 pb-3">
          {missing.map((u) => (
            <Link
              key={u.id}
              href={`/profile/${u.username}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-black/20 pl-1 pr-3 text-[13px] font-semibold text-fg hover:bg-black/30"
            >
              <PlayerAvatar name={u.name} color={u.avatarColor} size={24} />
              {u.name.split(" ")[0]}
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

function AssignmentModal({ cls, onClose }: { cls: SchoolClass; onClose: () => void }) {
  const subject = subjectById(cls.subjectId);
  const topics = subject.sections.flatMap((s) => s.topics);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState(topics[0]?.name ?? "");
  const [days, setDays] = useState(3);
  const [picked, setPicked] = useState<string[]>([]);
  const [onlyTopic, setOnlyTopic] = useState(false);

  const pool = QUESTIONS_BY_SUBJECT[cls.subjectId] ?? [];
  const shown = onlyTopic ? pool.filter((q) => q.topic === topic) : pool;
  const valid = title.trim().length > 1 && picked.length > 0 && days >= 1;

  const submit = () => {
    if (!valid) return;
    createAssignment(cls.id, title.trim(), topic, days, picked);
    toast.success(`«${title.trim()}» topshirig‘i ${cls.name}ga berildi`);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Topshiriq berish"
      width="max-w-xl"
      footer={
        <>
          <PressKey tone="ghost" size="sm" onClick={onClose}>
            Bekor qilish
          </PressKey>
          <PressKey size="sm" onClick={submit} disabled={!valid}>
            Topshiriq berish
          </PressKey>
        </>
      }
    >
      <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
        <Field label="Sarlavha">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Masalan: Logarifmlar — uy vazifasi" autoFocus />
        </Field>
        <div className="space-y-1.5">
          <span className="text-[12.5px] font-medium text-fg-muted">Mavzu · {subject.name}</span>
          <div className="flex flex-wrap gap-1.5">
            {topics.map((t) => (
              <Chip key={t.id} active={topic === t.name} onClick={() => setTopic(t.name)}>
                {t.name}
              </Chip>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium text-fg-muted">
              Savollar <span className="tabular">({picked.length} tanlandi)</span>
            </span>
            <Checkbox checked={onlyTopic} onChange={setOnlyTopic} label="Faqat shu mavzu" className="text-[12.5px] text-fg-muted" />
          </div>
          <div className="divide-y divide-line rounded-md border border-line">
            {shown.length === 0 ? (
              <p className="px-3 py-4 text-center text-[13px] text-fg-muted">Bu mavzuda savol topilmadi</p>
            ) : (
              shown.map((q) => (
                <label key={q.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 hover:bg-subtle/50">
                  <input
                    type="checkbox"
                    checked={picked.includes(q.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, q.id] : p.filter((x) => x !== q.id)))}
                    className="mt-1 size-4 shrink-0 accent-[var(--brand)]"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <MathText className="text-[13.5px] text-fg">{q.stem}</MathText>
                    <span className="block text-[12px] text-fg-faint">
                      {q.topic} · {q.difficultyLabel === "easy" ? "Oson" : q.difficultyLabel === "medium" ? "O‘rta" : "Qiyin"}
                    </span>
                  </span>
                </label>
              ))
            )}
          </div>
        </div>
        <Field label="Muddat (kun)">
          <Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))} className="w-28" />
        </Field>
      </div>
    </Modal>
  );
}
