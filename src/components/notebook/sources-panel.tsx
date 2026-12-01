"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDropzone } from "react-dropzone";
import { AlertCircle, Check, FileText, Globe, Image as ImageIcon, Link2, Loader2, Plus, Trash2, Type, Upload, CirclePlay } from "lucide-react";
import { toast } from "sonner";
import { Field, Input, Modal } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { addSource, patchSource, removeSource } from "@/lib/api";
import { extractPdfText, MAX_SOURCE_CHARS } from "@/lib/api/notebook";
import type { Notebook, Source } from "@/mocks/db/world";
import { cn } from "@/lib/utils";

const LIMIT = 50;
const KIND_ICON: Record<Source["kind"], typeof FileText> = { pdf: FileText, youtube: CirclePlay, web: Globe, text: Type, image: ImageIcon };

export function SourcesPanel({ nb, highlight, onHighlight }: { nb: Notebook; highlight: string | null; onHighlight: (sid: string | null) => void }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const full = nb.sources.length >= LIMIT;

  const onDrop = useCallback(
    (files: File[]) => {
      for (const file of files) {
        if (nb.sources.length >= LIMIT) {
          toast.error("Bepul tarifda 50 ta manba limiti");
          break;
        }
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        const sid = addSource(nb.id, { name: file.name, kind: isPdf ? "pdf" : "text", pages: 0, status: "processing", included: true });
        (async () => {
          try {
            if (isPdf) {
              const { pages, text } = await extractPdfText(file);
              if (!text.trim()) throw new Error("PDF’da matn qatlami topilmadi (skaner qilingan bo‘lishi mumkin).");
              patchSource(nb.id, sid, { status: "ready", pages, text });
              toast.success(`${file.name} tayyor`, { description: `${pages} sahifa o‘qildi` });
            } else {
              const text = (await file.text()).slice(0, MAX_SOURCE_CHARS);
              if (!text.trim()) throw new Error("Fayl bo‘sh.");
              patchSource(nb.id, sid, { status: "ready", pages: Math.max(1, Math.ceil(text.length / 3000)), text });
            }
          } catch (e) {
            const message = e instanceof Error ? e.message : "Faylni o‘qib bo‘lmadi";
            patchSource(nb.id, sid, { status: "error", text: message });
            toast.error(`${file.name}: xatolik`, { description: message });
          }
        })();
      }
    },
    [nb.id, nb.sources.length],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    onDrop,
    accept: { "application/pdf": [".pdf"], "text/plain": [".txt"] },
    maxSize: 50 * 1024 * 1024,
    noClick: true,
    noKeyboard: true,
    disabled: full,
    onDropRejected: () => toast.error("Faqat PDF yoki .txt fayl (50 MB gacha)"),
  });

  return (
    <div {...getRootProps()} className={cn("relative flex h-full min-h-0 flex-col", isDragActive && "ring-2 ring-inset ring-brand")}>
      <input {...getInputProps()} />
      <div className="grid grid-cols-[1fr_auto_auto] gap-2 p-3">
        <PressKey tone="plain" size="lg" onClick={open} disabled={full}>
          <Upload /> Fayl
        </PressKey>
        <PressKey tone="plain" size="lg" onClick={() => setLinkOpen(true)} disabled={full} aria-label="Havola" className="px-4">
          <Link2 />
        </PressKey>
        <PressKey tone="plain" size="lg" onClick={() => setTextOpen(true)} disabled={full} aria-label="Matn" className="px-4">
          <Plus />
        </PressKey>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto pb-2">
        {nb.sources.length === 0 && <li className="px-4 py-8 text-center text-[14px] font-semibold text-fg-muted">Hali manba yo‘q</li>}
        {nb.sources.map((s, i) => (
          <SourceRow key={s.id} nbId={nb.id} s={s} index={i + 1} active={highlight === s.id} onClear={() => onHighlight(null)} />
        ))}
      </ul>

      <p className="tabular px-4 py-2 text-right text-[12px] text-fg-faint">
        {nb.sources.length} / {LIMIT}
      </p>

      <LinkModal open={linkOpen} onClose={() => setLinkOpen(false)} nbId={nb.id} />
      <TextModal open={textOpen} onClose={() => setTextOpen(false)} nbId={nb.id} />
    </div>
  );
}

function SourceRow({ nbId, s, index, active, onClear }: { nbId: string; s: Source; index: number; active: boolean; onClear: () => void }) {
  const Icon = KIND_ICON[s.kind];
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!active) return;
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    const t = setTimeout(onClear, 2400);
    return () => clearTimeout(t);
  }, [active, onClear]);

  return (
    <li
      ref={ref}
      className={cn(
        "group flex items-center gap-3 px-4 py-2.5 transition-colors",
        active ? "bg-brand-tint ring-1 ring-inset ring-brand" : "hover:bg-black/15",
        !s.included && "opacity-60",
      )}
    >
      <span className="relative grid size-9 shrink-0 place-items-center rounded-md bg-subtle text-fg-muted">
        <Icon className={cn("size-4", s.kind === "youtube" && "text-bad")} />
        <span className="tabular absolute -right-1 -top-1 grid size-3.5 place-items-center rounded-full bg-elev text-[9px] font-semibold text-fg-muted ring-1 ring-line">{index}</span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-fg" title={s.name}>
          {s.name}
        </p>
        <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-fg-muted">
          {s.status === "processing" && (
            <>
              <Loader2 className="size-3 animate-spin" /> O‘qilmoqda…
            </>
          )}
          {s.status === "ready" && (
            <>
              <Check className="size-3 text-ok" />
              {s.pages > 0 ? <span className="tabular">{s.pages} sahifa</span> : "Tayyor"}
            </>
          )}
          {s.status === "error" && (
            <span className="inline-flex items-center gap-1 text-bad" title={s.text}>
              <AlertCircle className="size-3" /> <span className="line-clamp-1">{s.text ?? "Xatolik"}</span>
            </span>
          )}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <input
          type="checkbox"
          aria-label="Hisobga olish"
          title="Hisobga olish"
          checked={s.included}
          disabled={s.status !== "ready"}
          onChange={(e) => patchSource(nbId, s.id, { included: e.target.checked })}
          className="size-5 cursor-pointer accent-[var(--brand)]"
        />
        <button
          aria-label="O‘chirish"
          onClick={() => removeSource(nbId, s.id)}
          className="grid size-9 place-items-center rounded-md text-fg-faint transition-colors hover:bg-bad-tint hover:text-bad sm:opacity-0 sm:group-hover:opacity-100"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </li>
  );
}

function LinkModal({ open, onClose, nbId }: { open: boolean; onClose: () => void; nbId: string }) {
  const [url, setUrl] = useState("");
  const submit = () => {
    const u = url.trim();
    if (!/^https?:\/\/\S+\.\S+/.test(u)) return toast.error("To‘g‘ri havola kiriting (https://…)");
    const yt = /youtu\.?be/.test(u);
    let host = u;
    try {
      host = new URL(u).hostname.replace(/^www\./, "");
    } catch {}
    const sid = addSource(nbId, { name: yt ? `YouTube: ${host}` : host, kind: yt ? "youtube" : "web", pages: 0, status: "processing", included: true });
    setTimeout(() => patchSource(nbId, sid, { status: "ready", name: yt ? `YouTube video · ${u.slice(-11)}` : `Veb-sahifa · ${host}` }), 1200);
    setUrl("");
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Havola qo‘shish"
      footer={
        <>
          <PressKey tone="ghost" onClick={onClose}>
            Bekor qilish
          </PressKey>
          <PressKey onClick={submit}>Qo‘shish</PressKey>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="YouTube yoki sayt">
          <Input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://youtube.com/watch?v=…" inputMode="url" />
        </Field>
      </form>
    </Modal>
  );
}

function TextModal({ open, onClose, nbId }: { open: boolean; onClose: () => void; nbId: string }) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const submit = () => {
    if (text.trim().length < 20) return toast.error("Kamida 20 ta belgi kiriting");
    addSource(nbId, {
      name: name.trim() || `Matn: ${text.trim().slice(0, 32)}…`,
      kind: "text",
      pages: Math.max(1, Math.ceil(text.length / 3000)),
      status: "ready",
      included: true,
      text: text.slice(0, MAX_SOURCE_CHARS),
    });
    setName("");
    setText("");
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Matn qo‘shish"
      width="max-w-lg"
      footer={
        <>
          <PressKey tone="ghost" onClick={onClose}>
            Bekor qilish
          </PressKey>
          <PressKey onClick={submit}>Qo‘shish</PressKey>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Sarlavha">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Dars konspekti" />
        </Field>
        <Field label="Matn">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="Matnni joylang…"
            className="w-full resize-y rounded-md border border-line-strong bg-canvas px-3 py-2 text-[13.5px] text-fg outline-none placeholder:text-fg-faint focus:border-brand focus:ring-2 focus:ring-brand-tint"
          />
        </Field>
      </div>
    </Modal>
  );
}
