"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Check, Heart, MessageCircle, PartyPopper, Swords, Trophy, User, UserMinus, UserPlus, X } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Tabs } from "@/components/kit";
import { PresenceAvatar } from "@/components/social/presence";
import { EmptyLine, RowMenu, SearchField, TitleRow } from "@/components/social/ui";
import {
  FEED, inviteToDuel, removeFriend, respondFriendRequest, sendFriendRequest, timeAgo, useFriends, useMe, useSuggestedUsers, userById, waitingPath,
} from "@/lib/api";
import { restoreFriendship, useNow } from "@/lib/api/social";
import { cn } from "@/lib/utils";

type Tab = "friends" | "requests" | "suggest" | "feed";
const TABS: Tab[] = ["friends", "requests", "suggest", "feed"];
type FriendRow = ReturnType<typeof useFriends>[number];

export default function FriendsPage() {
  return (
    <Suspense fallback={<FriendsView initialTab="friends" />}>
      <FriendsWithParams />
    </Suspense>
  );
}

function FriendsWithParams() {
  const t = useSearchParams().get("tab");
  return <FriendsView initialTab={TABS.includes(t as Tab) ? (t as Tab) : "friends"} />;
}

function FriendsView({ initialTab }: { initialTab: Tab }) {
  const router = useRouter();
  const [tab, setTabState] = useState<Tab>(initialTab);
  const friends = useFriends();
  const accepted = friends.filter((f) => f.status === "accepted");
  const incoming = friends.filter((f) => f.status === "incoming");
  const outgoing = friends.filter((f) => f.status === "outgoing");

  const setTab = (v: Tab) => {
    setTabState(v);
    router.replace(v === "friends" ? "/friends" : `/friends?tab=${v}`, { scroll: false });
  };

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      <TitleRow
        title="Do‘stlar"
        action={
          <PressKey tone="plain" size="lg" className="px-3.5" aria-label="Do‘st qo‘shish" onClick={() => setTab("suggest")}>
            <UserPlus className="!size-5" />
          </PressKey>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "friends", label: "Do‘stlar", count: accepted.length },
          { value: "requests", label: "So‘rovlar", count: incoming.length },
          { value: "suggest", label: "Tavsiyalar" },
          { value: "feed", label: "Lenta" },
        ]}
      />

      {tab === "friends" && <FriendsList list={accepted} onFind={() => setTab("suggest")} />}
      {tab === "requests" && <Requests incoming={incoming} outgoing={outgoing} />}
      {tab === "suggest" && <Suggestions />}
      {tab === "feed" && <Feed />}
    </div>
  );
}

function Name({ username, rating }: { username: string; rating?: number }) {
  return (
    <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-1.5">
      <span className="truncate text-[15px] font-bold text-fg">{username}</span>
      {rating !== undefined && <span className="tabular shrink-0 text-[13px] text-fg-muted">{rating}</span>}
    </span>
  );
}

function FriendsList({ list, onFind }: { list: FriendRow[]; onFind: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [inviting, setInviting] = useState<string | null>(null);
  // Real mode: sends a /d/:code challenge as a message and waits for the friend; mock: opens Play.
  const challenge = (f: FriendRow) => {
    setInviting(f.userId);
    inviteToDuel(f.userId, { subjectId: "math", mode: "blitz", rated: true })
      .then((c) => {
        if (!c) return router.push("/play");
        toast.success(`${f.user.username}ga taklif yuborildi`);
        router.push(waitingPath(c));
      })
      .catch(() => toast.error("Taklif yuborilmadi"))
      .finally(() => setInviting(null));
  };
  const rows = useMemo(() => {
    const order = { online: 0, duel: 1, room: 2, offline: 3 } as const;
    const s = q.toLowerCase();
    return list
      .filter((f) => !s || f.user.name.toLowerCase().includes(s) || f.user.username.includes(s))
      .sort((a, b) => order[a.user.online] - order[b.user.online]);
  }, [list, q]);

  const remove = (f: FriendRow) => {
    removeFriend(f.userId);
    const { user, ...friendship } = f;
    toast(`${user.username} olib tashlandi`, { action: { label: "Qaytarish", onClick: () => restoreFriendship(friendship) } });
  };

  if (list.length === 0) {
    return (
      <section className="rounded-lg bg-elev">
        <EmptyLine text="Hali do‘stlar yo‘q" action={<PressKey tone="primary" size="lg" onClick={onFind}><UserPlus /> Do‘st topish</PressKey>} />
      </section>
    );
  }

  return (
    <>
      <SearchField value={q} onChange={setQ} placeholder="Do‘stni qidirish" />
      <ul className="overflow-visible rounded-lg bg-elev py-1">
        {rows.length === 0 && <li><EmptyLine text="Hech kim topilmadi" /></li>}
        {rows.map((f) => {
          const u = f.user;
          return (
            <li key={f.userId} className="flex items-center gap-3 py-2 pl-4 pr-2 hover:bg-black/15">
              <Link href={`/profile/${u.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                <PresenceAvatar user={u} size={40} />
                <Name username={u.username} rating={u.ratings.math.rating} />
              </Link>
              <PressKey tone="plain" size="md" className="h-10 px-3 font-bold" disabled={inviting === f.userId} onClick={() => challenge(f)}>
                <Swords /> <span className="hidden min-[360px]:inline">Chaqirish</span>
              </PressKey>
              <RowMenu
                items={[
                  { label: "Xabar", icon: MessageCircle, href: `/messages?u=${u.id}` },
                  { label: "Profil", icon: User, href: `/profile/${u.username}` },
                  { label: "Olib tashlash", icon: UserMinus, danger: true, onClick: () => remove(f) },
                ]}
              />
            </li>
          );
        })}
      </ul>
      <WeeklyChallenge />
    </>
  );
}

/** Weekly friends challenge — one compact row. */
function WeeklyChallenge() {
  const done = 13;
  const goal = 20;
  return (
    <Link href="/play" className="flex items-center gap-3 rounded-lg bg-elev px-4 py-3 hover:bg-black/15">
      <Trophy className="size-6 shrink-0 text-[#f2c14e]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[15px] font-bold text-fg">Haftalik challenge</span>
          <span className="tabular text-[13px] font-semibold text-fg-muted">{done}/{goal}</span>
        </span>
        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-black/30" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={goal}>
          <span className="block h-full rounded-full bg-brand" style={{ width: `${(done / goal) * 100}%` }} />
        </span>
      </span>
    </Link>
  );
}

function Requests({ incoming, outgoing }: { incoming: FriendRow[]; outgoing: FriendRow[] }) {
  const now = useNow();
  if (incoming.length === 0 && outgoing.length === 0) {
    return <section className="rounded-lg bg-elev"><EmptyLine text="Yangi so‘rov yo‘q" /></section>;
  }
  return (
    <ul className="rounded-lg bg-elev py-1">
      {incoming.map((f) => (
        <li key={f.userId} className="flex items-center gap-3 py-2 pl-4 pr-3">
          <Link href={`/profile/${f.user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
            <PresenceAvatar user={f.user} size={40} />
            <span className="min-w-0">
              <Name username={f.user.username} rating={f.user.ratings.math.rating} />
              <span className="block text-[12px] text-fg-faint">{timeAgo(f.since, now)}</span>
            </span>
          </Link>
          <PressKey
            tone="primary"
            className="h-10 px-3"
            aria-label="Qabul qilish"
            onClick={() => {
              respondFriendRequest(f.userId, true);
              toast.success(`${f.user.username} endi do‘stingiz`);
            }}
          >
            <Check className="!size-5" />
          </PressKey>
          <PressKey
            tone="plain"
            className="h-10 px-3"
            aria-label="Rad etish"
            onClick={() => {
              respondFriendRequest(f.userId, false);
              toast("So‘rov rad etildi");
            }}
          >
            <X className="!size-5" />
          </PressKey>
        </li>
      ))}
      {outgoing.length > 0 && (
        <li className="px-4 pb-1 pt-3 text-[12px] font-bold uppercase tracking-wide text-fg-faint">Yuborilgan · {outgoing.length}</li>
      )}
      {outgoing.map((f) => (
        <li key={f.userId} className="flex items-center gap-3 py-2 pl-4 pr-3">
          <Link href={`/profile/${f.user.username}`} className="flex min-w-0 flex-1 items-center gap-3">
            <PlayerAvatar name={f.user.name} color={f.user.avatarColor} size={40} />
            <Name username={f.user.username} />
          </Link>
          <PressKey
            tone="plain"
            className="h-10"
            onClick={() => {
              removeFriend(f.userId);
              toast("So‘rov bekor qilindi");
            }}
          >
            Bekor
          </PressKey>
        </li>
      ))}
    </ul>
  );
}

function Suggestions() {
  const me = useMe();
  const friends = useFriends();
  const candidates = useSuggestedUsers().map((user) => ({ user }));
  const status = new Map(friends.map((f) => [f.userId, f.status]));

  if (candidates.length === 0) return <section className="rounded-lg bg-elev"><EmptyLine text="Hozircha tavsiya yo‘q" /></section>;

  return (
    <ul className="rounded-lg bg-elev py-1">
      {candidates.map(({ user: u }) => {
        const st = status.get(u.id);
        return (
          <li key={u.id} className="flex items-center gap-3 py-2 pl-4 pr-3">
            <Link href={`/profile/${u.username}`} className="flex min-w-0 flex-1 items-center gap-3">
              <PresenceAvatar user={u} size={40} />
              <span className="min-w-0">
                <Name username={u.username} rating={u.ratings.math.rating} />
                {u.region === me.region && <span className="block text-[12.5px] text-brand-text">Viloyatdosh</span>}
              </span>
            </Link>
            {st === "outgoing" ? (
              <PressKey
                tone="plain"
                className="h-10"
                onClick={() => {
                  removeFriend(u.id);
                  toast("So‘rov bekor qilindi");
                }}
              >
                <Check /> Yuborildi
              </PressKey>
            ) : st === "accepted" ? (
              <span className="text-[13px] font-bold text-brand-text">Do‘st</span>
            ) : (
              <PressKey
                tone="plain"
                className="h-10"
                onClick={() => {
                  sendFriendRequest(u.id);
                  toast.success("So‘rov yuborildi");
                }}
              >
                <UserPlus /> Qo‘shish
              </PressKey>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Feed() {
  const now = useNow();
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  const [cheered, setCheered] = useState<Record<string, boolean>>({});
  return (
    <ul className="rounded-lg bg-elev py-1">
      {FEED.map((item) => {
        const u = userById(item.userId);
        if (!u) return null;
        const isLiked = !!liked[item.id];
        return (
          <li key={item.id} className="flex items-center gap-3 py-2.5 pl-4 pr-2">
            <PlayerAvatar name={u.name} color={u.avatarColor} size={40} />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-[14px] text-fg">
                <Link href={`/profile/${u.username}`} className="font-bold">{u.username}</Link> <span className="text-fg-muted">{item.text}</span>
              </p>
              <p className="text-[12px] text-fg-faint">{timeAgo(item.at, now)}</p>
            </div>
            <button
              onClick={() => setLiked((s) => ({ ...s, [item.id]: !s[item.id] }))}
              aria-pressed={isLiked}
              aria-label="Yoqdi"
              className={cn("flex h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] font-bold hover:bg-black/15", isLiked ? "text-bad" : "text-fg-muted")}
            >
              <Heart className={cn("size-5", isLiked && "fill-current")} />
              <span className="tabular">{item.likes + (isLiked ? 1 : 0)}</span>
            </button>
            <button
              disabled={cheered[item.id]}
              aria-label="Tabriklash"
              onClick={() => {
                setCheered((s) => ({ ...s, [item.id]: true }));
                toast.success(`${u.username}ni tabrikladingiz`);
              }}
              className="grid size-11 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-black/15 disabled:text-brand-text"
            >
              <PartyPopper className="size-5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
