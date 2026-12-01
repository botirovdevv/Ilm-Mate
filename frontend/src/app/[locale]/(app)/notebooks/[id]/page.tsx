"use client";

import { use, useCallback, useState } from "react";
import { ArrowLeft, BookOpen, Bookmark, FileText, Loader2, MessageSquare, MoreHorizontal, Sparkles, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { EmptyState, Modal } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { SourcesPanel } from "@/components/notebook/sources-panel";
import { ChatPanel, type SavedNote } from "@/components/notebook/chat-panel";
import { StudioPanel } from "@/components/notebook/studio-panel";
import { VISIBILITY } from "@/components/notebook/visibility";
import { deleteNotebook, ME_ID, updateNotebook, useMe, useNotebook, useNotebookLoaded, userById } from "@/lib/api";
import type { Notebook } from "@/mocks/db/world";
import { cn } from "@/lib/utils";

type PanelKey = "sources" | "chat" | "studio";

const PANELS: { value: PanelKey; label: string; icon: typeof FileText }[] = [
  { value: "sources", label: "Manbalar", icon: FileText },
  { value: "chat", label: "Chat", icon: MessageSquare },
  { value: "studio", label: "Studio", icon: Sparkles },
];

export default function NotebookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const nb = useNotebook(id);
  const hydrated = useNotebookLoaded(id);
  const [panel, setPanel] = useState<PanelKey>("chat");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [notes, setNotes] = useState<SavedNote[]>([]);
  const [notesOpen, setNotesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const clearHighlight = useCallback(() => setHighlight(null), []);

  if (!nb) {
    if (!hydrated)
      return (
        <div className="grid h-64 place-items-center text-fg-muted">
          <Loader2 className="size-5 animate-spin" />
        </div>
      );
    return (
      <EmptyState
        icon={<BookOpen />}
        title="Notebook topilmadi"
        action={
          <Link href="/notebooks" className={pressKey({ tone: "primary" })}>
            Notebooklar
          </Link>
        }
      />
    );
  }

  const cite = (index: number) => {
    const src = nb.sources[index - 1];
    if (!src) return;
    setHighlight(src.id);
    setPanel("sources");
  };

  const panelCls = (key: PanelKey) =>
    cn("min-h-0 overflow-hidden rounded-lg bg-elev", panel === key ? "flex flex-1 flex-col" : "hidden", "xl:flex xl:flex-col");

  return (
    <div className="-mt-2 flex h-[calc(100dvh-140px)] min-h-[460px] flex-col gap-3 max-lg:-mb-14 lg:mt-0 lg:h-[calc(100dvh-96px)] xl:min-h-[600px]">
      <Header nb={nb} onMore={() => setMoreOpen(true)} />

      <div className="flex min-h-0 flex-1 flex-col gap-3 xl:grid xl:grid-cols-[272px_minmax(0,1fr)_312px]">
        <div className={panelCls("sources")}>
          <SourcesPanel nb={nb} highlight={highlight} onHighlight={clearHighlight} />
        </div>
        <div className={panelCls("chat")}>
          <ChatPanel
            nb={nb}
            onCite={cite}
            notes={notes}
            onSaveNote={(text) => setNotes((n) => [{ id: Math.random().toString(36).slice(2, 9), text, at: Date.now() }, ...n])}
          />
        </div>
        <div className={panelCls("studio")}>
          <StudioPanel nb={nb} />
        </div>
      </div>

      {/* Mobile panel switcher (bottom) */}
      <div role="tablist" className="grid shrink-0 grid-cols-3 gap-1 rounded-lg bg-elev p-1 xl:hidden">
        {PANELS.map((p) => {
          const count = p.value === "sources" ? nb.sources.length : p.value === "studio" ? nb.quizzes.length : 0;
          return (
            <button
              key={p.value}
              role="tab"
              aria-selected={panel === p.value}
              onClick={() => setPanel(p.value)}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-md text-[14px] font-bold",
                panel === p.value ? "bg-key text-fg shadow-[0_2px_0_var(--key-lip)]" : "text-fg-muted",
              )}
            >
              <p.icon className="size-4" /> {p.label}
              {count > 0 && <span className="tabular text-[12px] text-fg-faint">{count}</span>}
            </button>
          );
        })}
      </div>

      <MoreModal
        nb={nb}
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        notesCount={notes.length}
        onNotes={() => {
          setMoreOpen(false);
          setNotesOpen(true);
        }}
      />

      <Modal open={notesOpen} onClose={() => setNotesOpen(false)} title="Eslatmalar" width="max-w-lg">
        {notes.length === 0 ? (
          <p className="py-6 text-center text-[14px] font-semibold text-fg-muted">Hali eslatma yo‘q</p>
        ) : (
          <ul className="max-h-[60dvh] space-y-2 overflow-y-auto">
            {notes.map((n) => (
              <li key={n.id} className="relative rounded-md bg-canvas px-3 py-2.5 pr-10">
                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-fg">{n.text}</p>
                <button
                  aria-label="O‘chirish"
                  onClick={() => setNotes((x) => x.filter((y) => y.id !== n.id))}
                  className="absolute right-1.5 top-1.5 grid size-9 place-items-center rounded-md text-fg-faint hover:bg-bad-tint hover:text-bad"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}

function Header({ nb, onMore }: { nb: Notebook; onMore: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const title = draft ?? nb.title;
  const commit = () => {
    const t = title.trim();
    setDraft(null);
    if (t && t !== nb.title) {
      updateNotebook(nb.id, { title: t });
      toast.success("Nomi saqlandi");
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-1">
      <Link href="/notebooks" aria-label="Orqaga" className="grid size-11 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-elev hover:text-fg">
        <ArrowLeft className="size-5" />
      </Link>
      <input
        value={title}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        maxLength={80}
        aria-label="Notebook nomi"
        className="h-11 min-w-0 flex-1 truncate rounded-md bg-transparent px-1.5 text-[19px] font-bold text-fg outline-none focus:bg-elev focus:ring-2 focus:ring-brand-tint sm:text-[22px]"
      />
      <button onClick={onMore} aria-label="Ko‘proq" className="grid size-11 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-elev hover:text-fg">
        <MoreHorizontal className="size-5" />
      </button>
    </div>
  );
}

function MoreModal({ nb, open, onClose, notesCount, onNotes }: { nb: Notebook; open: boolean; onClose: () => void; notesCount: number; onNotes: () => void }) {
  const me = useMe();
  const router = useRouter();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mine = nb.ownerId === ME_ID;
  const remove = async () => {
    try {
      await deleteNotebook(nb.id);
      toast.success("Notebook o‘chirildi");
      router.push("/notebooks");
    } catch {
      toast.error("O‘chirib bo‘lmadi");
    }
  };
  const people = [me, ...nb.collaborators.map((c) => userById(c)).filter((u) => u && u.id !== me.id)];

  return (
    <Modal open={open} onClose={onClose} title="Notebook">
      <div className="space-y-5">
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(VISIBILITY) as Notebook["visibility"][]).map((k) => {
            const v = VISIBILITY[k];
            const active = nb.visibility === k;
            return (
              <button
                key={k}
                onClick={() => {
                  updateNotebook(nb.id, { visibility: k });
                  toast(`Ko‘rinish: ${v.label}`);
                }}
                aria-pressed={active}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 rounded-md bg-key text-[13px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]",
                  active && "ring-2 ring-brand",
                )}
              >
                <v.icon className="size-5" /> {v.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center -space-x-1.5" title={people.map((p) => p!.name).join(", ")}>
            {people.slice(0, 5).map((p) => (
              <PlayerAvatar key={p!.id} name={p!.name} color={p!.avatarColor} size={32} className="ring-2 ring-elev" />
            ))}
          </div>
          <PressKey
            tone="plain"
            size="lg"
            className="ml-auto"
            onClick={() => {
              void navigator.clipboard?.writeText(window.location.href);
              toast.success("Taklif havolasi nusxalandi");
            }}
          >
            <UserPlus /> Taklif
          </PressKey>
        </div>

        <PressKey tone="plain" size="lg" block onClick={onNotes}>
          <Bookmark /> Eslatmalar
          {notesCount > 0 && <span className="tabular text-fg-muted">{notesCount}</span>}
        </PressKey>

        {mine &&
          (confirmDelete ? (
            <div className="flex gap-2">
              <PressKey tone="ghost" size="lg" block onClick={() => setConfirmDelete(false)}>
                Bekor qilish
              </PressKey>
              <PressKey tone="plain" size="lg" block onClick={remove} className="text-bad">
                <Trash2 /> Ha, o‘chirish
              </PressKey>
            </div>
          ) : (
            <PressKey tone="ghost" size="lg" block onClick={() => setConfirmDelete(true)} className="text-bad">
              <Trash2 /> Notebookni o‘chirish
            </PressKey>
          ))}
      </div>
    </Modal>
  );
}
