"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Field, Input, Modal } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import {
  ME_ID, TEACHER_BACKEND, createAssignment, deleteAssignment, teacherErrorText, timeUntil, useAssignmentResults, useAssignments, useBankQuestions,
  useNotebooks, type AssignmentInfo, type ClassInfo,
} from "@/lib/api";
import { subjectById } from "@/mocks/db/content";
import { Bar, Checkbox, Chip } from "./ui";
import { cn } from "@/lib/utils";

export function TeacherAssignments({ cls }: { cls: ClassInfo }) {
  const list = useAssignments(cls.id);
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
            <AssignmentRow key={a.id} a={a} />
          ))}
        </ul>
      )}

      {open && <AssignmentModal cls={cls} onClose={() => setOpen(false)} />}
    </div>
  );
}

function AssignmentRow({ a }: { a: AssignmentInfo }) {
  const [expanded, setExpanded] = useState(false);
  const total = a.studentCount;
  const done = a.doneCount;
  const pct = total ? (done / total) * 100 : 0;
  const missing = a.missing ?? [];
  const meta = [
    a.topic,
    `${a.questionCount} savol`,
    a.maxAttempts > 1 ? `${a.maxAttempts} urinish` : null,
    a.timeLimitSec ? `${Math.round(a.timeLimitSec / 60)} daq.` : null,
    a.avgScore !== null ? `o‘rtacha ${a.avgScore}%` : null,
  ].filter(Boolean);

  return (
    <li>
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className="block w-full px-4 py-3 text-left hover:bg-black/15">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-fg">{a.title}</span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {meta.join(" · ")} · {a.closed ? <span className="font-semibold text-bad">muddati o‘tgan</span> : timeUntil(a.dueAt)}
            </span>
          </span>
          <span className="tabular text-[15px] font-bold text-fg">
            {done}/{total}
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-fg-muted transition-transform", expanded && "rotate-180")} />
        </span>
        <Bar value={pct} tone={pct >= 80 ? "ok" : a.closed ? "bad" : "brand"} className="mt-2 bg-black/30" />
      </button>
      {expanded && (
        <div className="space-y-3 px-4 pb-3">
          {TEACHER_BACKEND && <Results id={a.id} />}
          {missing.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[12.5px] font-semibold text-fg-muted">Topshirmaganlar</p>
              <div className="flex flex-wrap gap-1.5">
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
            </div>
          )}
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-fg-muted hover:text-bad"
            onClick={async () => {
              if (!window.confirm(`«${a.title}» topshirig‘ini o‘chirasizmi? Natijalar ham o‘chadi.`)) return;
              try {
                await deleteAssignment(a.id);
                toast.success("Topshiriq o‘chirildi");
              } catch (e) {
                toast.error(teacherErrorText(e));
              }
            }}
          >
            <Trash2 className="size-4" /> O‘chirish
          </button>
        </div>
      )}
    </li>
  );
}

/** Real mode: per-student best score / attempts for one assignment. */
function Results({ id }: { id: string }) {
  const rows = useAssignmentResults(id);
  const done = rows?.filter((r) => r.best !== null || r.inProgress) ?? [];
  if (!rows) return <p className="text-[13px] text-fg-muted">Yuklanmoqda…</p>;
  if (!done.length) return null;
  return (
    <ul className="divide-y divide-line rounded-md bg-black/15">
      {done.map((r) => (
        <li key={r.user.id} className="flex items-center gap-2.5 px-3 py-2">
          <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={24} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{r.user.name}</span>
          <span className="text-[12px] text-fg-muted">{r.inProgress ? "yechmoqda" : `${r.attempts} urinish`}</span>
          <span className={cn("tabular w-12 text-right text-[14px] font-bold", r.best === null ? "text-fg-faint" : r.best >= 70 ? "text-ok" : r.best < 50 ? "text-bad" : "text-fg")}>
            {r.best === null ? "—" : `${r.best}%`}
          </span>
        </li>
      ))}
    </ul>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Value for <input type="datetime-local"> in local time. */
const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function AssignmentModal({ cls, onClose }: { cls: ClassInfo; onClose: () => void }) {
  const subject = subjectById(cls.subjectId);
  const topics = subject.sections.flatMap((s) => s.topics);
  const notebooks = useNotebooks();
  const quizzes = useMemo(
    () => notebooks.filter((n) => n.ownerId === ME_ID).flatMap((n) => n.quizzes.map((q) => ({ id: q.id, title: q.title, notebook: n.title, count: q.questions?.length ?? q.questionIds.length }))),
    [notebooks],
  );
  const [source, setSource] = useState<"bank" | "notebook">("bank");
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState(topics[0]?.name ?? "");
  const [due, setDue] = useState(() => toLocalInput(Date.now() + 3 * 86_400_000));
  const [attempts, setAttempts] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [quizId, setQuizId] = useState<string | null>(null);
  const [onlyTopic, setOnlyTopic] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  const pool = useBankQuestions(cls.subjectId);
  const shown = onlyTopic ? pool.filter((q) => q.topic === topic) : pool;
  const dueAt = new Date(due).getTime();
  const valid = title.trim().length > 1 && (source === "bank" ? picked.length > 0 : !!quizId) && dueAt > openedAt + 60_000 && !busy;

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await createAssignment(cls.id, {
        title: title.trim(),
        ...(source === "bank" ? { topic, questionIds: picked } : { notebookQuizId: quizId! }),
        dueAt,
        maxAttempts: attempts,
        timeLimitSec: minutes > 0 ? minutes * 60 : null,
      });
      toast.success(`«${title.trim()}» topshirig‘i ${cls.name}ga berildi`);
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
        <div className="flex gap-1.5">
          <Chip active={source === "bank"} onClick={() => setSource("bank")}>
            Savollar bazasi
          </Chip>
          <Chip active={source === "notebook"} onClick={() => setSource("notebook")}>
            Notebook testi
          </Chip>
        </div>

        {source === "bank" ? (
          <>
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
          </>
        ) : (
          <div className="space-y-1.5">
            <span className="text-[12.5px] font-medium text-fg-muted">Notebook’laringizdagi testlar</span>
            {quizzes.length === 0 ? (
              <p className="rounded-md border border-line px-3 py-4 text-center text-[13px] text-fg-muted">
                Hali test yo‘q. <Link href="/notebooks" className="font-semibold text-fg underline">AI Notebook</Link>da «Test yaratish» qiling.
              </p>
            ) : (
              <div className="divide-y divide-line rounded-md border border-line">
                {quizzes.map((q) => (
                  <label key={q.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2.5 hover:bg-subtle/50">
                    <input type="radio" name="nbquiz" checked={quizId === q.id} onChange={() => setQuizId(q.id)} className="size-4 shrink-0 accent-[var(--brand)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-fg">{q.title}</span>
                      <span className="block truncate text-[12px] text-fg-faint">
                        {q.notebook} · {q.count} savol
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-1">
            <Field label="Muddat">
              <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
            </Field>
          </div>
          <Field label="Urinishlar">
            <Input type="number" min={1} max={10} value={attempts} onChange={(e) => setAttempts(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} />
          </Field>
          <Field label="Vaqt (daq., 0 = cheksiz)">
            <Input type="number" min={0} max={180} value={minutes} onChange={(e) => setMinutes(Math.max(0, Math.min(180, Number(e.target.value) || 0)))} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}
