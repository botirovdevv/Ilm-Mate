"use client";

import { useState } from "react";
import { ChevronRight, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { SubjectDot } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { SUBJECT_TREE, type SubjectNode } from "@/mocks/db/content";
import { cn } from "@/lib/utils";

const clone = (): SubjectNode[] => SUBJECT_TREE.map((s) => ({ ...s, sections: s.sections.map((sec) => ({ ...sec, topics: sec.topics.map((t) => ({ ...t })) })) }));
const newId = () => Math.random().toString(36).slice(2, 8);

/** Inline-renamable label: click the pencil (or double-click) to edit, Enter/blur to save. */
function Editable({ value, onSave, className }: { value: string; onSave: (v: string) => void; className?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing)
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => {
          if (draft.trim()) onSave(draft.trim());
          else setDraft(value);
          setEditing(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="h-7 min-w-0 flex-1 rounded border border-brand bg-canvas px-2 text-[13.5px] text-fg outline-none ring-2 ring-brand-tint"
      />
    );
  return (
    <span className={cn("group inline-flex min-w-0 items-center gap-1.5", className)} onDoubleClick={() => { setDraft(value); setEditing(true); }}>
      <span className="truncate">{value}</span>
      <button
        type="button"
        aria-label={`${value} nomini o‘zgartirish`}
        onClick={(e) => {
          e.stopPropagation();
          setDraft(value);
          setEditing(true);
        }}
        className="grid size-6 shrink-0 place-items-center rounded text-fg-faint opacity-60 hover:bg-line hover:text-fg group-hover:opacity-100"
      >
        <Pencil className="size-3" />
      </button>
    </span>
  );
}

function AddInline({ placeholder, onAdd }: { placeholder: string; onAdd: (name: string) => void }) {
  const [v, setV] = useState("");
  const submit = () => {
    if (!v.trim()) return;
    onAdd(v.trim());
    setV("");
  };
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder}
        className="h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-canvas px-2.5 text-[13px] text-fg outline-none placeholder:text-fg-faint focus:border-brand focus:ring-2 focus:ring-brand-tint"
      />
      <PressKey type="submit" tone="subtle" size="sm" disabled={!v.trim()} aria-label={placeholder}>
        <Plus />
      </PressKey>
    </form>
  );
}

export function ContentTreeEditor() {
  const [tree, setTree] = useState<SubjectNode[]>(clone);
  const [open, setOpen] = useState<Set<string>>(() => new Set(["math"]));

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const patchSubject = (sid: string, fn: (s: SubjectNode) => SubjectNode) => setTree((t) => t.map((s) => (s.id === sid ? fn(s) : s)));

  return (
    <div>
      {tree.map((s) => {
        const topicCount = s.sections.reduce((n, sec) => n + sec.topics.length, 0);
        const qCount = s.sections.reduce((n, sec) => n + sec.topics.reduce((m, t) => m + t.questions, 0), 0);
        const isOpen = open.has(s.id);
        return (
          <div key={s.id}>
            <div className="flex min-h-12 items-center gap-2 px-3 py-2 hover:bg-black/15">
              <button type="button" onClick={() => toggle(s.id)} aria-expanded={isOpen} aria-label={`${s.name} bo‘limlari`} className="grid size-6 shrink-0 place-items-center rounded text-fg-muted hover:bg-line">
                <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} />
              </button>
              <SubjectDot subjectId={s.id} />
              <Editable value={s.name} onSave={(name) => patchSubject(s.id, (x) => ({ ...x, name }))} className="flex-1 font-semibold text-fg" />
              <span className="tabular shrink-0 text-[13px] font-semibold text-fg-muted">
                {topicCount} <span className="hidden sm:inline">mavzu · {qCount} savol</span>
              </span>
            </div>
            {isOpen && (
              <div className="space-y-2 px-3 pb-3 pl-6 sm:pl-11">
                {s.sections.map((sec) => {
                  const secKey = `${s.id}/${sec.id}`;
                  const secOpen = open.has(secKey);
                  return (
                    <div key={sec.id} className="rounded-md bg-black/20">
                      <div className="flex items-center gap-2 px-2.5 py-2">
                        <button type="button" onClick={() => toggle(secKey)} aria-expanded={secOpen} aria-label={`${sec.name} mavzulari`} className="grid size-6 shrink-0 place-items-center rounded text-fg-muted hover:bg-line">
                          <ChevronRight className={cn("size-4 transition-transform", secOpen && "rotate-90")} />
                        </button>
                        <Editable
                          value={sec.name}
                          onSave={(name) => patchSubject(s.id, (x) => ({ ...x, sections: x.sections.map((y) => (y.id === sec.id ? { ...y, name } : y)) }))}
                          className="flex-1 font-medium text-fg"
                        />
                        <span className="tabular shrink-0 text-[12px] text-fg-muted">{sec.topics.length} mavzu</span>
                      </div>
                      {secOpen && (
                        <div className="space-y-1 px-2.5 pb-2 pl-10">
                          {sec.topics.map((tp) => (
                            <div key={tp.id} className="flex items-center gap-2 text-[13.5px]">
                              <Editable
                                value={tp.name}
                                onSave={(name) =>
                                  patchSubject(s.id, (x) => ({
                                    ...x,
                                    sections: x.sections.map((y) => (y.id === sec.id ? { ...y, topics: y.topics.map((z) => (z.id === tp.id ? { ...z, name } : z)) } : y)),
                                  }))
                                }
                                className="flex-1 text-fg"
                              />
                              <span className="tabular shrink-0 text-[12px] text-fg-faint">{tp.questions} savol</span>
                            </div>
                          ))}
                          <div className="pt-1">
                            <AddInline
                              placeholder="Yangi mavzu"
                              onAdd={(name) => {
                                patchSubject(s.id, (x) => ({
                                  ...x,
                                  sections: x.sections.map((y) => (y.id === sec.id ? { ...y, topics: [...y.topics, { id: newId(), name, questions: 0, mastery: 0 }] } : y)),
                                }));
                                toast.success(`«${name}» mavzusi qo‘shildi`);
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                <AddInline
                  placeholder="Yangi bo‘lim"
                  onAdd={(name) => {
                    const id = newId();
                    patchSubject(s.id, (x) => ({ ...x, sections: [...x.sections, { id, name, topics: [] }] }));
                    setOpen((o) => new Set(o).add(`${s.id}/${id}`));
                    toast.success(`«${name}» bo‘limi qo‘shildi`);
                  }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
