"use client";

import { useState } from "react";
import { Copy, FileText, Plus } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Field, Input, Modal, SubjectDot, SubjectSelect, Tabs, subjectName } from "@/components/kit";
import { copyNotebook, createNotebook, ME_ID, useNotebooks, userById } from "@/lib/api";
import { STATIC_CATALOG } from "@/lib/api/notebook";
import { cn } from "@/lib/utils";

type Tab = "mine" | "catalog";

/** chess.com-style: one big green key, then a few big cards. Catalog lives behind a tab. */
export default function NotebooksPage() {
  const router = useRouter();
  const notebooks = useNotebooks();
  const [tab, setTab] = useState<Tab>("mine");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("math");

  const mine = notebooks.filter((n) => n.ownerId === ME_ID || n.collaborators.includes(ME_ID));
  const publicOnes = notebooks.filter((n) => n.visibility === "public");

  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const id = await createNotebook(title.trim() || "Nomsiz notebook", subject);
      setOpen(false);
      setTitle("");
      router.push(`/notebooks/${id}`);
    } catch {
      toast.error("Notebook yaratib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  /** A real catalog notebook is copied with its sources; the static examples become an empty notebook. */
  const copy = async (nb: { id?: string; title: string; subjectId: string }) => {
    try {
      await (nb.id ? copyNotebook({ id: nb.id, title: nb.title, subjectId: nb.subjectId }) : createNotebook(`${nb.title} (nusxa)`, nb.subjectId));
      toast.success("Nusxa olindi");
    } catch {
      toast.error("Nusxa olib bo‘lmadi");
    }
  };

  return (
    <div className="mx-auto max-w-[900px] space-y-5">
      <h1 className="text-[24px] font-bold leading-tight text-fg">AI Notebook</h1>

      <PressKey tone="primary" size="xl" block className="h-16 text-[20px]" onClick={() => setOpen(true)}>
        <Plus className="!size-6" /> Yangi notebook
      </PressKey>

      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "mine", label: "Mening", count: mine.length },
          { value: "catalog", label: "Katalog" },
        ]}
      />

      {tab === "mine" &&
        (mine.length === 0 ? (
          <p className="py-8 text-center text-[15px] font-semibold text-fg-muted">Hali notebook yo‘q</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mine.map((n) => (
              <Link key={n.id} href={`/notebooks/${n.id}`} className="flex flex-col gap-3 rounded-lg bg-elev p-4 transition-colors hover:bg-black/15">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-fg-muted">
                  <SubjectDot subjectId={n.subjectId} className="size-2.5" /> {subjectName(n.subjectId)}
                </span>
                <span className="line-clamp-2 text-[17px] font-bold leading-snug text-fg">{n.title}</span>
                <span className="mt-auto flex items-center gap-1.5 text-[14px] font-semibold text-fg-muted">
                  <FileText className="size-4" /> <span className="tabular text-fg">{n.sources.length}</span> manba
                </span>
              </Link>
            ))}
          </div>
        ))}

      {tab === "catalog" && (
        <ul className="overflow-hidden rounded-lg bg-elev">
          {publicOnes.map((n) => (
            <CatalogRow
              key={n.id}
              href={`/notebooks/${n.id}`}
              title={n.title}
              subjectId={n.subjectId}
              author={n.ownerName ?? userById(n.ownerId)?.name ?? "Ilm-Mate"}
              onCopy={() => copy(n)}
            />
          ))}
          {STATIC_CATALOG.map((c) => (
            <CatalogRow key={c.id} title={c.title} subjectId={c.subjectId} author={c.author} uses={c.uses} onCopy={() => copy({ title: c.title, subjectId: c.subjectId })} />
          ))}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Yangi notebook"
        footer={
          <PressKey tone="primary" size="lg" block onClick={create} disabled={busy}>
            Yaratish
          </PressKey>
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <Field label="Nomi">
            <Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Logarifmlar" maxLength={80} className="h-11" />
          </Field>
          <Field label="Fan">
            <SubjectSelect value={subject} onChange={setSubject} className="h-11" />
          </Field>
        </form>
      </Modal>
    </div>
  );
}

function CatalogRow({
  href,
  title,
  subjectId,
  author,
  uses,
  onCopy,
}: {
  href?: string;
  title: string;
  subjectId: string;
  author: string;
  uses?: number;
  onCopy: () => void;
}) {
  const body = (
    <>
      <p className="truncate text-[15px] font-semibold text-fg">{title}</p>
      <p className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-fg-muted">
        <SubjectDot subjectId={subjectId} /> {author}
        {uses !== undefined && <span className="tabular">· {uses.toLocaleString("ru-RU")}</span>}
      </p>
    </>
  );
  return (
    <li className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
      {href ? (
        <Link href={href} className="min-w-0 flex-1">
          {body}
        </Link>
      ) : (
        <div className="min-w-0 flex-1">{body}</div>
      )}
      <PressKey tone="plain" size="lg" onClick={onCopy} aria-label="Nusxa olish" className={cn("px-3.5")}>
        <Copy />
      </PressKey>
    </li>
  );
}
