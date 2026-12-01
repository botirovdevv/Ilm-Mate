"use client";

import { use, useMemo, useState } from "react";
import { BellRing, ChevronRight, Lock, Megaphone, Star, Swords, Trophy, Users, UsersRound, Video } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { EmptyState, Modal, Segmented, Select, Tabs } from "@/components/kit";
import { COMMUNITIES, ME_ID, NOW, timeAgo, timeUntil, toggleCommunity, useJoinedCommunities, useMe, useRooms, userById, type MockUser } from "@/lib/api";
import { communityMemberIds, roomTypeMeta } from "@/lib/api/rooms";
import { SUBJECT_TREE } from "@/mocks/db/content";
import type { Community } from "@/mocks/db/world";
import { cn } from "@/lib/utils";

type Tab = "overview" | "members" | "tournaments";

/** chess.com club page: header card with tabs, minimal content per tab. */
export default function CommunityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const c = COMMUNITIES.find((x) => x.slug === decodeURIComponent(slug));
  const joined = useJoinedCommunities();
  const [tab, setTab] = useState<Tab>("overview");

  if (!c) {
    return (
      <EmptyState
        icon={<UsersRound />}
        title="Guruh topilmadi"
        action={<Link href="/communities" className={pressKey({ tone: "primary" })}>Guruhlar</Link>}
      />
    );
  }

  const isMember = joined.includes(c.slug);
  const memberIds = communityMemberIds(c.memberIds, isMember);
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
    <div className="mx-auto max-w-[900px] space-y-4">
      <section className="overflow-hidden rounded-lg bg-elev">
        <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
          <span className="grid size-16 shrink-0 place-items-center rounded-md text-[28px] font-bold text-white sm:size-20" style={{ background: color }}>
            {c.name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="flex items-center gap-2 text-[22px] font-bold leading-tight text-fg sm:text-[26px]">
              <span className="truncate">{c.name}</span>
              {c.visibility === "closed" && <Lock className="size-4 shrink-0 text-fg-faint" aria-label="Yopiq" />}
            </h1>
            <p className="tabular flex items-center gap-4 text-[14px] font-semibold text-fg-muted">
              <span className="flex items-center gap-1.5"><Users className="size-4" /> {memberIds.length}</span>
              <span className="flex items-center gap-1.5"><Star className="size-4 text-[#f2c14e]" /> {c.rating}</span>
            </p>
          </div>
          <PressKey tone={isMember ? "plain" : "primary"} size="lg" className="w-full sm:w-auto" onClick={onToggle}>
            {isMember ? "Chiqish" : c.visibility === "closed" ? "So‘rov yuborish" : "Qo‘shilish"}
          </PressKey>
        </div>
        <Tabs
          className="px-4 sm:px-5"
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Umumiy" },
            { value: "members", label: "A’zolar", count: memberIds.length },
            { value: "tournaments", label: "Turnirlar" },
          ]}
        />
      </section>

      {tab === "overview" && <Overview c={c} />}
      {tab === "members" && <MembersBoard c={c} memberIds={memberIds} />}
      {tab === "tournaments" && <Tournaments c={c} />}
    </div>
  );
}

function Overview({ c }: { c: Community }) {
  const rooms = useRooms().filter((r) => r.communitySlug === c.slug);
  const items = c.announcements.slice(0, 2);
  return (
    <div className="space-y-4">
      <p className="line-clamp-1 px-1 text-[14px] text-fg-muted">
        {c.description}
        {c.region && ` · ${c.region}`}
      </p>
      {items.length > 0 && (
        <ul className="overflow-hidden rounded-lg bg-elev">
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3 px-4 py-3">
              <Megaphone className="mt-0.5 size-5 shrink-0 text-opp" />
              <div className="min-w-0">
                <p className="line-clamp-1 text-[14.5px] font-semibold text-fg">{a.text}</p>
                <p className="mt-0.5 text-[12.5px] text-fg-faint">{timeAgo(a.at, NOW)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {rooms.length > 0 && (
        <ul className="overflow-hidden rounded-lg bg-elev">
          {rooms.map((r) => (
            <li key={r.code}>
              <Link href={`/rooms/${r.code}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                <Video className="size-5 shrink-0 text-info" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{r.name}</span>
                <span className="text-[13px] font-semibold text-fg-muted">{roomTypeMeta(r.type).label}</span>
                <span className="tabular text-[13px] font-semibold text-fg-muted">{r.memberIds.length}/{r.capacity}</span>
                <ChevronRight className="size-4 text-fg-faint" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {c.events.length > 0 && (
        <ul className="overflow-hidden rounded-lg bg-elev">
          {c.events.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold text-fg">{e.title}</p>
                <p className="tabular text-[13px] font-semibold text-fg-muted">{timeUntil(e.at, NOW)}</p>
              </div>
              <PressKey tone="plain" size="lg" aria-label="Eslatma qo‘yish" className="px-3.5" onClick={() => toast.success("Eslatma qo‘yildi")}>
                <BellRing />
              </PressKey>
            </li>
          ))}
        </ul>
      )}

      {items.length === 0 && rooms.length === 0 && c.events.length === 0 && (
        <p className="py-8 text-center text-[15px] font-semibold text-fg-muted">Hozircha jim</p>
      )}
    </div>
  );
}

function MembersBoard({ c, memberIds }: { c: Community; memberIds: string[] }) {
  const me = useMe();
  const [sort, setSort] = useState<"rating" | "weekly">("rating");
  const rows = useMemo(() => {
    const users = memberIds.map((id) => (id === ME_ID ? me : userById(id))).filter(Boolean) as MockUser[];
    return users
      .map((u) => ({ u, rating: u.ratings[c.subjectId]?.rating ?? 0, weekly: u.weeklyXp }))
      .sort((a, b) => (sort === "rating" ? b.rating - a.rating : b.weekly - a.weekly));
  }, [memberIds, me, c.subjectId, sort]);
  const myRank = rows.findIndex((r) => r.u.id === ME_ID) + 1;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Segmented
          value={sort}
          onChange={setSort}
          options={[
            { value: "rating", label: "Reyting" },
            { value: "weekly", label: "Haftalik XP" },
          ]}
        />
        {myRank > 0 && <span className="tabular text-[15px] font-bold text-fg">#{myRank}</span>}
      </div>

      <ol className="overflow-hidden rounded-lg bg-elev">
        {rows.map((r, i) => {
          const mine = r.u.id === ME_ID;
          return (
            <li key={r.u.id}>
              <Link href={`/profile/${r.u.username}`} className={cn("flex items-center gap-3 px-4 py-2.5 hover:bg-black/15", mine && "bg-brand-tint")}>
                <span className={cn("tabular w-6 text-center text-[14px] font-bold", i < 3 ? "text-fg" : "text-fg-muted")}>{i + 1}</span>
                <PlayerAvatar name={r.u.name} color={r.u.avatarColor} size={32} className="rounded-md" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">
                  {r.u.name}
                  {r.u.id === c.ownerId && <span className="ml-1.5 text-[12px] text-fg-faint">admin</span>}
                </span>
                <span className="tabular text-[15px] font-bold text-fg">{sort === "rating" ? r.rating : `${r.weekly}`}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Tournaments({ c }: { c: Community }) {
  const rivals = COMMUNITIES.filter((x) => x.slug !== c.slug);
  const [rival, setRival] = useState(rivals[0]?.slug ?? "");
  const [open, setOpen] = useState(false);
  const rivalName = rivals.find((x) => x.slug === rival)?.name;
  const cls = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px]");

  return (
    <div className="space-y-2">
      <Link href="/tournaments" className={cls}>
        <Trophy className="!size-6 text-[#f2c14e]" /> Ichki turnirlar
      </Link>
      <button onClick={() => setOpen(true)} className={cls}>
        <Swords className="!size-6 text-[#e8a33d]" /> Guruh vs guruh · 5×5
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Guruh vs guruh · 5×5"
        footer={
          <PressKey
            tone="primary"
            size="lg"
            block
            onClick={() => {
              setOpen(false);
              toast.success("Chaqiruv yuborildi", { description: rivalName });
            }}
          >
            Chaqirish
          </PressKey>
        }
      >
        <div className="space-y-3">
          <p className="text-[14px] font-semibold text-fg-muted">5 o‘yinchi · 25 duel · g‘alaba 1, durang 0,5</p>
          <Select value={rival} onChange={(e) => setRival(e.target.value)} aria-label="Raqib guruh" className="h-11">
            {rivals.map((x) => (
              <option key={x.slug} value={x.slug}>{x.name}</option>
            ))}
          </Select>
        </div>
      </Modal>
    </div>
  );
}
