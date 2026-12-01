"use client";

import { Suspense, use, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BellRing, Ban, Check, ChevronRight, Lock, LockOpen, Megaphone, MessageCircle, Send, ShieldCheck, ShieldOff, Star, Swords, Trash2, Trophy, UserMinus,
  Users, UsersRound, Video, X,
} from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Badge, EmptyState, Modal, Segmented, Select, Tabs, Toggle, inputCls } from "@/components/kit";
import { RowMenu, type MenuItem } from "@/components/social/ui";
import {
  COMMUNITY_REACTIONS, NOW, addPostComment, banMember, challengeCommunity, communityColor, communityErrorText, createCommunityPost, decideBattle,
  decideJoinRequest, deleteCommunity, joinCommunity, kickMember, leaveCommunity, postCommunityDuel, reactToPost, removeCommunityPost,
  removePostComment, setMemberRole, timeAgo, timeUntil, unbanMember, updateCommunity, useCommunities, useCommunity, useCommunityBattles,
  useCommunityFeed, useCommunityLeaderboard, useCommunityMembers, useMe, usePostComments, useRooms, waitingPath,
  type CommunityLeaderRow, type CommunityPost, type CommunityView,
} from "@/lib/api";
import { roomTypeMeta } from "@/lib/api/rooms";
import { CAN_CREATE_TOURNAMENTS, useTournaments } from "@/lib/api/tournaments";
import { FORMAT_ICON } from "@/components/learn/tournament-bits";
import { CreateTournamentModal } from "@/components/learn/tournament-create";
import { useNow } from "@/lib/api/social";
import { cn } from "@/lib/utils";

type Tab = "overview" | "members" | "tournaments";
const TABS: Tab[] = ["overview", "members", "tournaments"];
const isAdminRole = (r: string | null | undefined) => r === "owner" || r === "admin";

/** Runs a community action with a toast on failure. */
async function run(fn: () => Promise<unknown>, ok?: string) {
  try {
    await fn();
    if (ok) toast.success(ok);
    return true;
  } catch (e) {
    toast.error(communityErrorText(e));
    return false;
  }
}

/** chess.com club page: header card with tabs — feed, members board (+ moderation), tournaments / group vs group. */
export default function CommunityPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <Suspense fallback={null}>
      <CommunityScreen slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}

function CommunityScreen({ slug }: { slug: string }) {
  const { community: c, loaded } = useCommunity(slug);
  const initial = useSearchParams().get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : "overview");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  if (!c) {
    if (!loaded) return <p className="py-16 text-center text-[15px] font-semibold text-fg-muted">Yuklanmoqda…</p>;
    return (
      <EmptyState
        icon={<UsersRound />}
        title="Guruh topilmadi"
        action={<Link href="/communities" className={pressKey({ tone: "primary" })}>Guruhlar</Link>}
      />
    );
  }

  const isMember = c.myStatus === "member";
  const admin = isAdminRole(c.myRole);
  const onToggle = async () => {
    if (busy) return;
    setBusy(true);
    if (isMember || c.myStatus === "pending") await run(() => leaveCommunity(c.slug), isMember ? "Guruhdan chiqdingiz" : "So‘rov bekor qilindi");
    else await run(() => joinCommunity(c.slug), c.visibility === "closed" ? "So‘rov yuborildi" : "Qo‘shildingiz");
    setBusy(false);
  };

  const menu: MenuItem[] = [];
  if (admin) {
    menu.push(
      c.visibility === "open"
        ? { label: "Yopiq qilish (so‘rov bilan)", icon: Lock, onClick: () => void run(() => updateCommunity(c.slug, { visibility: "closed" }), "Guruh yopiq") }
        : { label: "Ochiq qilish", icon: LockOpen, onClick: () => void run(() => updateCommunity(c.slug, { visibility: "open" }), "Guruh ochiq") },
    );
  }
  if (c.myRole === "owner") {
    menu.push({
      label: "Guruhni o‘chirish",
      icon: Trash2,
      danger: true,
      onClick: () => {
        if (!window.confirm(`«${c.name}» o‘chirilsinmi? Bu amalni qaytarib bo‘lmaydi.`)) return;
        void run(() => deleteCommunity(c.slug), "Guruh o‘chirildi").then((ok) => ok && router.push("/communities"));
      },
    });
  }

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <section className="overflow-hidden rounded-lg bg-elev">
        <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
          <span className="grid size-16 shrink-0 place-items-center rounded-md text-[28px] font-bold text-white sm:size-20" style={{ background: communityColor(c.subjectId) }}>
            {c.name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="flex items-center gap-2 text-[22px] font-bold leading-tight text-fg sm:text-[26px]">
              <span className="truncate">{c.name}</span>
              {c.visibility === "closed" && <Lock className="size-4 shrink-0 text-fg-faint" aria-label="Yopiq" />}
            </h1>
            <p className="tabular flex items-center gap-4 text-[14px] font-semibold text-fg-muted">
              <span className="flex items-center gap-1.5"><Users className="size-4" /> {c.memberCount}</span>
              {c.rating > 0 && <span className="flex items-center gap-1.5"><Star className="size-4 text-[#f2c14e]" /> {c.rating}</span>}
              {c.myRole && c.myRole !== "member" && <Badge tone="brand">{c.myRole === "owner" ? "egasi" : "admin"}</Badge>}
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            {c.myStatus === "banned" ? (
              <Badge tone="bad">Chetlatilgansiz</Badge>
            ) : c.myRole !== "owner" ? (
              <PressKey tone={isMember || c.myStatus === "pending" ? "plain" : "primary"} size="lg" className="flex-1 sm:flex-none" disabled={busy} onClick={onToggle}>
                {isMember ? "Chiqish" : c.myStatus === "pending" ? "So‘rovni bekor qilish" : c.visibility === "closed" ? "So‘rov yuborish" : "Qo‘shilish"}
              </PressKey>
            ) : null}
            {menu.length > 0 && <RowMenu items={menu} label="Guruh sozlamalari" />}
          </div>
        </div>
        <Tabs
          className="px-4 sm:px-5"
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Lenta" },
            { value: "members", label: "A’zolar", count: c.memberCount },
            { value: "tournaments", label: "Turnirlar" },
          ]}
        />
      </section>

      {tab === "overview" && <Overview c={c} />}
      {tab === "members" && <Members c={c} />}
      {tab === "tournaments" && <Tournaments c={c} />}
    </div>
  );
}

// ---------------------------------------------------------------- feed
function Overview({ c }: { c: CommunityView }) {
  const rooms = useRooms().filter((r) => r.communitySlug === c.slug);
  const canRead = c.myStatus !== "banned" && (c.visibility === "open" || c.myStatus === "member");
  const feed = useCommunityFeed(c.slug, canRead);

  return (
    <div className="space-y-4">
      {(c.description || c.region) && (
        <p className="px-1 text-[14px] text-fg-muted">
          {c.description}
          {c.region && ` · ${c.region}`}
        </p>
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

      {c.myStatus === "member" && <Composer c={c} />}

      {!canRead ? (
        <div className="flex flex-col items-center gap-2 rounded-lg bg-elev px-4 py-10 text-center">
          <Lock className="size-6 text-fg-faint" />
          <p className="text-[15px] font-semibold text-fg-muted">
            {c.myStatus === "banned" ? "Siz bu guruhdan chetlatilgansiz" : "Yopiq guruh — lenta faqat a’zolar uchun"}
          </p>
        </div>
      ) : !feed.loaded ? (
        <p className="py-8 text-center text-[15px] font-semibold text-fg-muted">Yuklanmoqda…</p>
      ) : feed.posts.length === 0 ? (
        <p className="py-8 text-center text-[15px] font-semibold text-fg-muted">Hozircha jim</p>
      ) : (
        <ul className="space-y-3">
          {feed.posts.map((p) => (
            <PostCard key={p.id} c={c} p={p} />
          ))}
          {feed.hasMore && (
            <li>
              <PressKey tone="subtle" size="lg" block disabled={feed.loadingMore} onClick={feed.loadMore}>
                {feed.loadingMore ? "Yuklanmoqda…" : "Oldingi postlar"}
              </PressKey>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function Composer({ c }: { c: CommunityView }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [busy, setBusy] = useState(false);
  const admin = isAdminRole(c.myRole);

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    if (await run(() => createCommunityPost(c.slug, t, announce && admin ? "announcement" : "post"))) {
      setText("");
      setAnnounce(false);
    }
    setBusy(false);
  };
  const duel = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const ch = await postCommunityDuel(c.slug, { mode: "blitz", rated: false });
      if (ch) router.push(waitingPath(ch));
      else toast.success("Chaqiruv lentaga joylandi");
    } catch (e) {
      toast.error(communityErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg bg-elev p-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
        }}
        maxLength={2000}
        rows={2}
        placeholder="Guruhga yozing… (@username bilan eslating)"
        aria-label="Post matni"
        className={cn(inputCls, "h-auto resize-y py-2 text-[14.5px]")}
      />
      <div className="flex flex-wrap items-center gap-2">
        {admin && (
          <label className="flex items-center gap-2 text-[13px] font-semibold text-fg-muted">
            <Toggle checked={announce} onChange={setAnnounce} label="E’lon" /> E’lon
          </label>
        )}
        <PressKey tone="plain" size="md" className="ml-auto gap-1.5" disabled={busy} onClick={duel} title="Blitz duelga chaqiruv joylash">
          <Swords /> Duelga chaqirish
        </PressKey>
        <PressKey tone="primary" size="md" className="gap-1.5" disabled={busy || !text.trim()} onClick={send}>
          <Send /> Yuborish
        </PressKey>
      </div>
    </div>
  );
}

function PostCard({ c, p }: { c: CommunityView; p: CommunityPost }) {
  const [open, setOpen] = useState(false);
  const isMember = c.myStatus === "member";
  const ch = p.challenge;
  const now = useNow();
  const expired = ch ? ch.expiresAt < now : false;
  const mine = p.author.id === useMe().id;

  return (
    <li className={cn("rounded-lg bg-elev", p.kind === "announcement" && "ring-1 ring-opp/40")}>
      <div className="flex items-start gap-3 px-4 pt-3">
        <Link href={`/profile/${p.author.username}`} className="shrink-0">
          <PlayerAvatar name={p.author.name} color={p.author.avatarColor} size={36} className="rounded-md" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 text-[14px]">
            <Link href={`/profile/${p.author.username}`} className="font-bold text-fg hover:underline">{p.author.name}</Link>
            <span className="text-[12.5px] text-fg-faint">{timeAgo(p.at)}</span>
            {p.kind === "announcement" && (
              <span className="flex items-center gap-1 text-[12px] font-semibold text-opp"><Megaphone className="size-3.5" /> E’lon</span>
            )}
            {p.kind === "duel" && (
              <span className="flex items-center gap-1 text-[12px] font-semibold text-brand"><Swords className="size-3.5" /> Duel</span>
            )}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-[14.5px] text-fg">{p.text}</p>
          {ch && (
            <div className="mt-2">
              {expired ? (
                <span className="text-[13px] font-semibold text-fg-faint">Muddati o‘tgan</span>
              ) : mine ? (
                <Link href={waitingPath(ch)} className={pressKey({ tone: "plain", size: "sm" })}>Kutish</Link>
              ) : (
                <Link href={`/d/${ch.code}`} className={pressKey({ tone: "primary", size: "sm" })}>Qabul qilish</Link>
              )}
            </div>
          )}
        </div>
        {p.canDelete && (
          <RowMenu items={[{ label: "Postni o‘chirish", icon: Trash2, danger: true, onClick: () => void run(() => removeCommunityPost(c.slug, p.id), "Post o‘chirildi") }]} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1 px-3 pb-2 pt-2">
        {COMMUNITY_REACTIONS.map((r) => {
          const n = p.reactions[r.code];
          const on = p.myReactions.includes(r.code);
          if (!isMember && n === 0) return null;
          return (
            <button
              key={r.code}
              disabled={!isMember}
              onClick={() => void run(() => reactToPost(c.slug, p.id, r.code))}
              aria-label={r.label}
              aria-pressed={on}
              className={cn(
                "tabular flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] font-semibold transition-colors disabled:cursor-default",
                on ? "bg-brand-tint text-fg" : "text-fg-muted hover:bg-subtle",
              )}
            >
              <span aria-hidden>{r.emoji}</span>
              {n > 0 && n}
            </button>
          );
        })}
        <button onClick={() => setOpen((v) => !v)} className="tabular ml-auto flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-fg-muted hover:bg-subtle">
          <MessageCircle className="size-4" /> {p.commentCount > 0 ? p.commentCount : "Izoh"}
        </button>
      </div>
      {open && <Comments c={c} postId={p.id} />}
    </li>
  );
}

function Comments({ c, postId }: { c: CommunityView; postId: string }) {
  const list = usePostComments(c.slug, postId, true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    if (await run(() => addPostComment(c.slug, postId, t))) setText("");
    setBusy(false);
  };

  return (
    <div className="space-y-2 border-t border-line px-4 py-3">
      {list === undefined ? (
        <p className="text-[13px] text-fg-muted">Yuklanmoqda…</p>
      ) : list.length === 0 ? (
        <p className="text-[13px] text-fg-muted">Hali izoh yo‘q</p>
      ) : (
        <ul className="space-y-2">
          {list.map((cm) => (
            <li key={cm.id} className="group flex items-start gap-2">
              <PlayerAvatar name={cm.author.name} color={cm.author.avatarColor} size={24} className="mt-0.5 rounded" />
              <p className="min-w-0 flex-1 text-[13.5px] text-fg">
                <Link href={`/profile/${cm.author.username}`} className="font-bold hover:underline">{cm.author.name}</Link>{" "}
                <span className="whitespace-pre-wrap break-words">{cm.text}</span>
                <span className="ml-2 text-[12px] text-fg-faint">{timeAgo(cm.at)}</span>
              </p>
              {cm.canDelete && (
                <button
                  onClick={() => void run(() => removePostComment(c.slug, postId, cm.id))}
                  aria-label="Izohni o‘chirish"
                  className="grid size-6 place-items-center rounded text-fg-faint hover:bg-subtle hover:text-bad"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {c.myStatus === "member" && (
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void send()}
            maxLength={1000}
            placeholder="Izoh yozing…"
            aria-label="Izoh"
            className={cn(inputCls, "flex-1")}
          />
          <PressKey tone="primary" size="md" disabled={busy || !text.trim()} onClick={send} aria-label="Yuborish">
            <Send />
          </PressKey>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- members
function Members({ c }: { c: CommunityView }) {
  const [sort, setSort] = useState<"rating" | "weekly">("rating");
  const canRead = c.myStatus !== "banned" && (c.visibility === "open" || c.myStatus === "member");
  const admin = isAdminRole(c.myRole);
  const rows = useCommunityLeaderboard(c.slug, sort, canRead);
  const pending = useCommunityMembers(c.slug, "pending", admin);
  const banned = useCommunityMembers(c.slug, "banned", admin);
  const myRank = rows.find((r) => r.isMe)?.rank ?? 0;

  if (!canRead) {
    return <p className="rounded-lg bg-elev px-4 py-10 text-center text-[15px] font-semibold text-fg-muted">A’zolar ro‘yxati faqat a’zolar uchun</p>;
  }

  return (
    <div className="space-y-3">
      {admin && pending.length > 0 && (
        <section className="overflow-hidden rounded-lg bg-elev">
          <h2 className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-fg-muted">Qo‘shilish so‘rovlari · {pending.length}</h2>
          <ul>
            {pending.map((m) => (
              <li key={m.user.id} className="flex items-center gap-3 px-4 py-2.5">
                <PlayerAvatar name={m.user.name} color={m.user.avatarColor} size={32} className="rounded-md" />
                <Link href={`/profile/${m.user.username}`} className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg hover:underline">{m.user.name}</Link>
                <PressKey tone="primary" size="md" aria-label="Qabul qilish" onClick={() => void run(() => decideJoinRequest(c.slug, m.user.id, true), "Qabul qilindi")}>
                  <Check />
                </PressKey>
                <PressKey tone="subtle" size="md" aria-label="Rad etish" onClick={() => void run(() => decideJoinRequest(c.slug, m.user.id, false))}>
                  <X />
                </PressKey>
              </li>
            ))}
          </ul>
        </section>
      )}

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
        {rows.map((r, i) => (
          <MemberRow key={r.user.id} c={c} r={r} top={i < 3} sort={sort} />
        ))}
      </ol>

      {admin && banned.length > 0 && (
        <section className="overflow-hidden rounded-lg bg-elev">
          <h2 className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-fg-muted">Chetlatilganlar · {banned.length}</h2>
          <ul>
            {banned.map((m) => (
              <li key={m.user.id} className="flex items-center gap-3 px-4 py-2.5">
                <PlayerAvatar name={m.user.name} color={m.user.avatarColor} size={32} className="rounded-md opacity-60" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg-muted">{m.user.name}</span>
                <PressKey tone="subtle" size="md" onClick={() => void run(() => unbanMember(c.slug, m.user.id), "Blok olib tashlandi")}>Blokdan chiqarish</PressKey>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MemberRow({ c, r, top, sort }: { c: CommunityView; r: CommunityLeaderRow; top: boolean; sort: "rating" | "weekly" }) {
  const owner = c.myRole === "owner";
  // Admins act on members; only the owner acts on admins; nobody on the owner or themselves.
  const canMod = !r.isMe && r.role !== "owner" && (r.role === "admin" ? owner : isAdminRole(c.myRole));
  const items: MenuItem[] = [];
  if (canMod) {
    if (owner) {
      items.push(
        r.role === "admin"
          ? { label: "Adminlikdan olish", icon: ShieldOff, onClick: () => void run(() => setMemberRole(c.slug, r.user.id, "member"), "Endi oddiy a’zo") }
          : { label: "Admin qilish", icon: ShieldCheck, onClick: () => void run(() => setMemberRole(c.slug, r.user.id, "admin"), "Admin qilindi") },
      );
    }
    items.push(
      { label: "Guruhdan chiqarish", icon: UserMinus, onClick: () => void run(() => kickMember(c.slug, r.user.id), "Chiqarildi") },
      { label: "Bloklash", icon: Ban, danger: true, onClick: () => void run(() => banMember(c.slug, r.user.id), "Bloklandi") },
    );
  }
  return (
    <li className={cn("flex items-center gap-3 px-4 py-2.5 hover:bg-black/15", r.isMe && "bg-brand-tint")}>
      <span className={cn("tabular w-6 text-center text-[14px] font-bold", top ? "text-fg" : "text-fg-muted")}>{r.rank}</span>
      <Link href={`/profile/${r.user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={32} className="rounded-md" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">
          {r.user.name}
          {r.role !== "member" && <span className="ml-1.5 text-[12px] text-fg-faint">{r.role === "owner" ? "egasi" : "admin"}</span>}
        </span>
      </Link>
      <span className="tabular text-[15px] font-bold text-fg">{sort === "rating" ? r.rating : r.weeklyXp}</span>
      {items.length > 0 ? <RowMenu items={items} /> : <span className="w-8" />}
    </li>
  );
}

// ---------------------------------------------------------------- tournaments / group vs group
const BATTLE_STATUS = { pending: "Kutilmoqda", accepted: "Qabul qilindi", declined: "Rad etildi", cancelled: "Bekor qilindi" } as const;

function Tournaments({ c }: { c: CommunityView }) {
  const admin = isAdminRole(c.myRole);
  const canRead = c.myStatus !== "banned" && (c.visibility === "open" || c.myStatus === "member");
  const { list } = useCommunities();
  const battles = useCommunityBattles(c.slug, canRead);
  const rivals = list.filter((x) => x.slug !== c.slug);
  const [rival, setRival] = useState("");
  const [open, setOpen] = useState(false);
  const picked = rival || rivals[0]?.slug || "";
  const rivalName = rivals.find((x) => x.slug === picked)?.name;
  const cls = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px]");
  const [creating, setCreating] = useState(false);
  const { list: tournaments } = useTournaments({ slug: c.slug, name: c.name });
  const shownTournaments = tournaments.filter((t) => t.status !== "cancelled").slice(0, 10);

  return (
    <div className="space-y-2">
      {shownTournaments.length > 0 && (
        <ul className="mb-2 overflow-hidden rounded-lg bg-elev">
          {shownTournaments.map((t) => {
            const { icon: Icon, color } = FORMAT_ICON[t.format];
            return (
              <li key={t.id}>
                <Link href={`/t/${t.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                  <Icon className="size-6 shrink-0" style={{ color }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-fg">{t.name}</p>
                    <p className="text-[13px] font-semibold text-fg-muted">
                      {t.status === "live" ? "Jonli" : t.status === "upcoming" ? timeUntil(t.startsAt) : `Tugagan · ${timeAgo(t.startsAt)}`} · {t.playerCount} ishtirokchi
                    </p>
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-fg-faint" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {admin && CAN_CREATE_TOURNAMENTS && (
        <button onClick={() => setCreating(true)} className={cls}>
          <Trophy className="!size-6 text-[#f2c14e]" /> Guruh turnirini yaratish
        </button>
      )}
      <Link href="/tournaments" className={cls}>
        <Trophy className="!size-6 text-[#f2c14e]" /> Ichki turnirlar
      </Link>
      {admin && CAN_CREATE_TOURNAMENTS && (
        <CreateTournamentModal open={creating} onClose={() => setCreating(false)} community={{ slug: c.slug, name: c.name }} defaultSubject={c.subjectId} />
      )}
      <button onClick={() => (admin ? setOpen(true) : toast("Guruh vs guruh chaqiruvini adminlar yuboradi"))} className={cls}>
        <Swords className="!size-6 text-[#e8a33d]" /> Guruh vs guruh · 5×5
      </button>

      {battles.length > 0 && (
        <ul className="mt-2 overflow-hidden rounded-lg bg-elev">
          {battles.map((b) => {
            const other = b.incoming ? b.from : b.to;
            return (
              <li key={b.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Swords className="size-5 shrink-0 text-[#e8a33d]" />
                <div className="min-w-0 flex-1">
                  <Link href={`/c/${other.slug}`} className="block truncate text-[15px] font-bold text-fg hover:underline">
                    {b.incoming ? "← " : "→ "}
                    {other.name}
                  </Link>
                  <p className="text-[13px] font-semibold text-fg-muted">
                    {BATTLE_STATUS[b.status]} · {timeAgo(b.createdAt)}
                  </p>
                </div>
                {admin && b.status === "pending" && b.incoming && (
                  <>
                    <PressKey tone="primary" size="md" onClick={() => void run(() => decideBattle(c.slug, b.id, "accept"), "Chaqiruv qabul qilindi")}>Qabul</PressKey>
                    <PressKey tone="subtle" size="md" onClick={() => void run(() => decideBattle(c.slug, b.id, "decline"))}>Rad etish</PressKey>
                  </>
                )}
                {admin && b.status === "pending" && !b.incoming && (
                  <PressKey tone="subtle" size="md" onClick={() => void run(() => decideBattle(c.slug, b.id, "cancel"))}>Bekor qilish</PressKey>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Guruh vs guruh · 5×5"
        footer={
          <PressKey
            tone="primary"
            size="lg"
            block
            disabled={!picked}
            onClick={async () => {
              if (await run(() => challengeCommunity(c.slug, picked), `Chaqiruv yuborildi: ${rivalName ?? ""}`)) setOpen(false);
            }}
          >
            Chaqirish
          </PressKey>
        }
      >
        <div className="space-y-3">
          <p className="text-[14px] font-semibold text-fg-muted">5 o‘yinchi · 25 duel · g‘alaba 1, durang 0,5</p>
          <Select value={picked} onChange={(e) => setRival(e.target.value)} aria-label="Raqib guruh" className="h-11">
            {rivals.map((x) => (
              <option key={x.slug} value={x.slug}>{x.name}</option>
            ))}
          </Select>
        </div>
      </Modal>
    </div>
  );
}
