"use client";

import { useMemo, useState } from "react";
import { Check, Lock, Search, Users } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Input, Select, SubjectDot, Tabs, subjectName } from "@/components/kit";
import { COMMUNITIES, SUBJECT_IDS, toggleCommunity, useJoinedCommunities } from "@/lib/api";
import { communityMemberIds } from "@/lib/api/rooms";
import { SUBJECT_TREE } from "@/mocks/db/content";
import type { Community } from "@/mocks/db/world";

type Tab = "all" | "mine";

/** chess.com Clubs: search, then simple rows with one key each. */
export default function CommunitiesPage() {
  const joined = useJoinedCommunities();
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("all");

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return COMMUNITIES.filter(
      (c) =>
        (tab === "all" || joined.includes(c.slug)) &&
        (subject === "all" || c.subjectId === subject) &&
        (!q || c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q) || c.region?.toLowerCase().includes(q)),
    );
  }, [query, subject, tab, joined]);

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <h1 className="text-[24px] font-bold leading-tight text-fg">Guruhlar</h1>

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
          { value: "mine", label: "Mening", count: joined.length },
        ]}
      />

      <div className="overflow-hidden rounded-lg bg-elev">
        {list.length === 0 ? (
          <p className="px-4 py-10 text-center text-[15px] font-semibold text-fg-muted">Hech narsa topilmadi</p>
        ) : (
          <ul>
            {list.map((c) => (
              <CommunityRow key={c.slug} c={c} isMember={joined.includes(c.slug)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function CommunityRow({ c, isMember }: { c: Community; isMember: boolean }) {
  const color = SUBJECT_TREE.find((s) => s.id === c.subjectId)?.color;
  const onToggle = () => {
    if (!isMember && c.visibility === "closed") {
      toast("So‘rov yuborildi");
      return;
    }
    toggleCommunity(c.slug);
    toast.success(isMember ? "Guruhdan chiqdingiz" : "Qo‘shildingiz");
  };

  return (
    <li className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
      <Link href={`/c/${c.slug}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-md text-[20px] font-bold text-white" style={{ background: color }}>
          {c.name.slice(0, 1)}
        </span>
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-bold text-fg">{c.name}</span>
            {c.visibility === "closed" && <Lock className="size-3.5 shrink-0 text-fg-faint" aria-label="Yopiq" />}
          </span>
          <span className="tabular mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
            <SubjectDot subjectId={c.subjectId} />
            <Users className="size-3.5" /> {communityMemberIds(c.memberIds, isMember).length}
          </span>
        </span>
      </Link>
      {isMember ? (
        <PressKey tone="subtle" size="lg" onClick={onToggle} aria-label="Guruhdan chiqish" title="Guruhdan chiqish" className="px-3.5 text-ok">
          <Check />
        </PressKey>
      ) : (
        <PressKey tone="plain" size="lg" onClick={onToggle} className="px-4">
          {c.visibility === "closed" ? "So‘rov" : "Qo‘shilish"}
        </PressKey>
      )}
    </li>
  );
}
