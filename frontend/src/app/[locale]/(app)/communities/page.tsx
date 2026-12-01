"use client";

import { useMemo, useState } from "react";
import { Check, Clock, Lock, Plus, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Field, Input, Modal, Segmented, Select, SubjectDot, SubjectSelect, Tabs, inputCls, subjectName } from "@/components/kit";
import { SUBJECT_IDS, communityColor, communityErrorText, createCommunity, toggleCommunity, useCommunities, type CommunityView } from "@/lib/api";
import { cn } from "@/lib/utils";

type Tab = "all" | "mine";

/** chess.com Clubs: search, then simple rows with one key each. */
export default function CommunitiesPage() {
  const { list: all, loaded } = useCommunities();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("all");
  const [creating, setCreating] = useState(false);
  const mine = useMemo(() => all.filter((c) => c.myStatus === "member" || c.myStatus === "pending"), [all]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (tab === "all" ? all : mine).filter(
      (c) =>
        (subject === "all" || c.subjectId === subject) &&
        (!q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.region?.toLowerCase().includes(q)),
    );
  }, [query, subject, tab, all, mine]);

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[24px] font-bold leading-tight text-fg">Guruhlar</h1>
        <PressKey tone="primary" size="lg" onClick={() => setCreating(true)} className="gap-1.5 px-4">
          <Plus /> Yaratish
        </PressKey>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-fg-faint" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Qidirish" className="h-12 pl-11 text-[15px]" aria-label="Qidirish" />
        </div>
        <Select value={subject} onChange={(e) => setSubject(e.target.value)} className="h-12 w-[120px] text-[14px] sm:w-44" aria-label="Fan">
          <option value="all">Barchasi</option>
          {SUBJECT_IDS.map((id) => (
            <option key={id} value={id}>{subjectName(id)}</option>
          ))}
        </Select>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "all", label: "Barchasi" },
          { value: "mine", label: "Mening", count: mine.length },
        ]}
      />

      <div className="overflow-hidden rounded-lg bg-elev">
        {!loaded ? (
          <p className="px-4 py-10 text-center text-[15px] font-semibold text-fg-muted">Yuklanmoqda…</p>
        ) : list.length === 0 ? (
          <p className="px-4 py-10 text-center text-[15px] font-semibold text-fg-muted">Hech narsa topilmadi</p>
        ) : (
          <ul>
            {list.map((c) => (
              <CommunityRow key={c.slug} c={c} />
            ))}
          </ul>
        )}
      </div>

      <CreateCommunity open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}

function CommunityRow({ c }: { c: CommunityView }) {
  const [busy, setBusy] = useState(false);
  const isMember = c.myStatus === "member";
  const onToggle = async () => {
    if (busy) return;
    if (c.myRole === "owner") return toast("Guruh egasi chiqib keta olmaydi");
    setBusy(true);
    try {
      await toggleCommunity(c.slug, isMember || c.myStatus === "pending");
      toast.success(isMember ? "Guruhdan chiqdingiz" : c.myStatus === "pending" ? "So‘rov bekor qilindi" : c.visibility === "closed" ? "So‘rov yuborildi" : "Qo‘shildingiz");
    } catch (e) {
      toast.error(communityErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
      <Link href={`/c/${c.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-md text-[20px] font-bold text-white" style={{ background: communityColor(c.subjectId) }}>
          {c.name.slice(0, 1)}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-bold text-fg">{c.name}</span>
            {c.visibility === "closed" && <Lock className="size-3.5 shrink-0 text-fg-faint" aria-label="Yopiq" />}
          </span>
          <span className="tabular mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
            <SubjectDot subjectId={c.subjectId} />
            <Users className="size-3.5" /> {c.memberCount}
            {c.pendingCount > 0 && <span className="ml-1 rounded bg-opp/20 px-1.5 text-[12px] text-opp">+{c.pendingCount} so‘rov</span>}
          </span>
        </span>
      </Link>
      {c.myStatus === "banned" ? null : isMember ? (
        <PressKey tone="subtle" size="lg" onClick={onToggle} aria-label="Guruhdan chiqish" title="Guruhdan chiqish" className="px-3.5 text-ok">
          <Check />
        </PressKey>
      ) : c.myStatus === "pending" ? (
        <PressKey tone="subtle" size="lg" onClick={onToggle} title="So‘rovni bekor qilish" className="gap-1.5 px-3.5 text-fg-muted">
          <Clock /> Kutilmoqda
        </PressKey>
      ) : (
        <PressKey tone="plain" size="lg" onClick={onToggle} className="px-4">
          {c.visibility === "closed" ? "So‘rov" : "Qo‘shilish"}
        </PressKey>
      )}
    </li>
  );
}

function CreateCommunity({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [subjectId, setSubjectId] = useState("math");
  const [visibility, setVisibility] = useState<"open" | "closed">("open");
  const [busy, setBusy] = useState(false);
  const valid = name.trim().length >= 3;

  const submit = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const slug = await createCommunity({ name: name.trim(), description: description.trim(), subjectId, visibility });
      toast.success("Guruh yaratildi");
      onClose();
      router.push(`/c/${slug}`);
    } catch (e) {
      toast.error(communityErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yangi guruh"
      footer={
        <PressKey tone="primary" size="lg" block disabled={!valid || busy} onClick={submit}>
          Yaratish
        </PressKey>
      }
    >
      <div className="space-y-3">
        <Field label="Nomi">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Masalan: DTM Fizika 2027" autoFocus />
        </Field>
        <Field label="Tavsif">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={500}
            rows={3}
            className={cn(inputCls, "h-auto py-2")}
            placeholder="Guruh nima bilan shug‘ullanadi?"
          />
        </Field>
        <Field label="Fan">
          <SubjectSelect value={subjectId} onChange={setSubjectId} />
        </Field>
        <Field label="Kirish">
          <Segmented
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: "open", label: "Ochiq" },
              { value: "closed", label: "Yopiq (so‘rov bilan)" },
            ]}
          />
        </Field>
      </div>
    </Modal>
  );
}
