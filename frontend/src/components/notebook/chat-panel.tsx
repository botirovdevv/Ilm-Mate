"use client";

import { MathText } from "@/components/game/math-text";

import { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, FileText, GraduationCap, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Toggle } from "@/components/kit";
import { askNotebook } from "@/lib/api";
import type { AnswerPart, PromptKind } from "@/lib/api/notebook";
import type { Notebook } from "@/mocks/db/world";
import { cn } from "@/lib/utils";

export interface SavedNote { id: string; text: string; at: number }

interface Msg { id: string; role: "user" | "assistant"; text?: string; parts?: AnswerPart[]; total?: number }

const QUICK: { kind: PromptKind; label: string }[] = [
  { kind: "simple", label: "Sodda tushuntir" },
  { kind: "example", label: "Misol keltir" },
  { kind: "steps", label: "Qadamma-qadam yech" },
  { kind: "formulas", label: "Asosiy formulalar" },
];

const uid = () => Math.random().toString(36).slice(2, 9);
const partsLength = (p: AnswerPart[]) => p.reduce((n, x) => n + x.text.length, 0);

export function ChatPanel({
  nb,
  onCite,
  notes,
  onSaveNote,
}: {
  nb: Notebook;
  onCite: (sourceIndex: number) => void;
  notes: SavedNote[];
  onSaveNote: (text: string) => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [tutor, setTutor] = useState(false);
  const [streaming, setStreaming] = useState<{ id: string; shown: number } | null>(null);
  const [thinking, setThinking] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const lastQuestion = useRef("");

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [msgs, streaming?.shown, thinking]);

  // Character streaming.
  useEffect(() => {
    if (!streaming) return;
    const msg = msgs.find((m) => m.id === streaming.id);
    if (!msg?.total || streaming.shown >= msg.total) return;
    const t = setTimeout(() => setStreaming((s) => (s ? { ...s, shown: s.shown + 4 } : s)), 14);
    return () => clearTimeout(t);
  }, [streaming, msgs]);

  const streamMsg = streaming ? msgs.find((m) => m.id === streaming.id) : undefined;
  const busy = thinking || (!!streaming && !!streamMsg?.total && streaming.shown < streamMsg.total);

  const ask = (raw: string, kind: PromptKind = "plain", label?: string) => {
    const q = raw.trim();
    if (busy) return;
    if (!q && kind === "plain") return;
    const query = kind === "plain" ? q : `${q || lastQuestion.current || nb.title} ${label ?? ""}`;
    if (kind === "plain") lastQuestion.current = q;
    setMsgs((m) => [...m, { id: uid(), role: "user", text: kind === "plain" ? q : q ? `${label}: ${q}` : label }]);
    setInput("");
    setThinking(true);
    askNotebook(nb, query, kind, tutor)
      .catch((): AnswerPart[] => [{ text: "Javob olishda xatolik yuz berdi. Qayta urinib ko‘ring." }])
      .then((parts) => {
        const id = uid();
        setMsgs((m) => [...m, { id, role: "assistant", parts, total: partsLength(parts) }]);
        setThinking(false);
        setStreaming({ id, shown: 0 });
      });
  };

  const included = nb.sources.filter((s) => s.included && s.status === "ready").length;
  const savedTexts = new Set(notes.map((n) => n.text));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 px-4 pt-3">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
          <FileText className="size-4" /> <span className="tabular">{included}</span>
        </span>
        <label className="ml-auto flex min-h-9 cursor-pointer items-center gap-2 text-[13px] font-semibold text-fg-muted">
          <GraduationCap className="size-4" /> Ustoz
          <Toggle checked={tutor} onChange={setTutor} label="Ustoz rejimi" />
        </label>
      </div>

      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-4">
        {msgs.length === 0 && (
          <div className="grid h-full place-items-center">
            <div className="text-center">
              <Sparkles className="mx-auto size-8 text-brand-text" />
              <p className="mt-3 text-[16px] font-bold text-fg">Savol bering</p>
            </div>
          </div>
        )}

        {msgs.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-lg rounded-br-sm bg-brand px-3 py-2 text-[14px] text-brand-fg">{m.text}</p>
            </div>
          ) : (
            <AssistantMessage
              key={m.id}
              parts={m.parts!}
              shown={streaming?.id === m.id ? streaming.shown : Infinity}
              onCite={onCite}
              saved={savedTexts.has(plain(m.parts!))}
              onSave={() => {
                onSaveNote(plain(m.parts!));
                toast.success("Eslatmalarga saqlandi");
              }}
            />
          ),
        )}
        {thinking && (
          <div className="flex items-center gap-1.5 px-1 text-fg-faint" aria-label="Javob tayyorlanmoqda">
            {[0, 1, 2].map((k) => (
              <span key={k} className="size-1.5 animate-bounce rounded-full bg-fg-faint" style={{ animationDelay: `${k * 120}ms` }} />
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 p-3">
        <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          {QUICK.map((p) => (
            <button
              key={p.kind}
              disabled={busy}
              onClick={() => ask(input, p.kind, p.label)}
              className="h-8 shrink-0 rounded-full bg-key px-3 text-[13px] font-semibold text-fg-muted transition-colors hover:text-fg disabled:opacity-50"
            >
              {p.label}
            </button>
          ))}
        </div>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            placeholder="Savol yozing…"
            className="max-h-32 min-h-11 flex-1 resize-none rounded-md border border-line-strong bg-canvas px-3 py-2.5 text-[15px] text-fg outline-none placeholder:text-fg-faint focus:border-brand focus:ring-2 focus:ring-brand-tint"
          />
          <button
            type="submit"
            aria-label="Yuborish"
            disabled={busy || !input.trim()}
            className="grid size-11 shrink-0 place-items-center rounded-md bg-brand text-brand-fg transition-opacity hover:bg-brand-hover disabled:opacity-40"
          >
            <Send className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

const plain = (parts: AnswerPart[]) => parts.map((p) => (p.cite ? `${p.text} [${p.cite}]` : p.text)).join("\n\n");

function AssistantMessage({
  parts,
  shown,
  onCite,
  saved,
  onSave,
}: {
  parts: AnswerPart[];
  shown: number;
  onCite: (i: number) => void;
  saved: boolean;
  onSave: () => void;
}) {
  const done = shown >= partsLength(parts);
  const starts = parts.map((_, k) => parts.slice(0, k).reduce((n, x) => n + x.text.length, 0));
  return (
    <div className="group max-w-[92%] space-y-2">
      <div className="space-y-2 text-[14px] leading-relaxed text-fg">
        {parts.map((p, k) => {
          const budget = shown - starts[k];
          if (budget <= 0) return null;
          const visible = p.text.slice(0, budget);
          const complete = budget >= p.text.length;
          return (
            <div key={k} className={cn(p.cite && "rounded-md bg-subtle/60 px-3 py-2")}>
              {complete && visible.includes("$") ? (
                <MathText className="inline [&_p]:inline">{visible}</MathText>
              ) : (
                <span className="whitespace-pre-wrap">{visible}</span>
              )}
              {p.cite && complete && (
                <button
                  onClick={() => onCite(p.cite!)}
                  title={`${p.cite}-manbani ko‘rsatish`}
                  className="tabular ml-1.5 inline-grid h-[18px] min-w-[18px] place-items-center rounded bg-brand-tint px-1 align-[1px] text-[11px] font-semibold text-brand-text transition-colors hover:bg-brand hover:text-brand-fg"
                >
                  {p.cite}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {done && (
        <button
          onClick={onSave}
          disabled={saved}
          className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[12px] text-fg-faint transition-colors hover:bg-subtle hover:text-fg disabled:text-ok"
        >
          {saved ? <BookmarkCheck className="size-3.5" /> : <Bookmark className="size-3.5" />}
          {saved ? "Saqlangan" : "Saqlash"}
        </button>
      )}
    </div>
  );
}
