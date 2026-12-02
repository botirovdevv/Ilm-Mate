"use client";

import { use, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Ban, Flag, Flame, MessageSquare, Swords, Trophy, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { RatingDelta, RatingSparkline, ResultChip } from "@/components/game/rating";
import { EmptyState, StatCell, StatGrid, Tabs, subjectName } from "@/components/kit";
import { ReportDialog } from "@/components/kit/report-dialog";
import {
  blockUser, inviteToDuel, removeFriend, report, sendFriendRequest, timeAgo, waitingPath,
  useDuelHistory, useFriends, useLeague, useUser, useUserCommunities,
} from "@/lib/api";
import { profileBadges } from "@/lib/api/moderation";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { rng } from "@/mocks/db/rng";
import { cn } from "@/lib/utils";

type Tab = "overview" | "games" | "stats" | "friends" | "awards" | "clubs";

export default function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = use(params);
  const router = useRouter();
  const user = useUser(decodeURIComponent(username));
  const friends = useFriends();
  const history = useDuelHistory();
  const league = useLeague();
  const clubs = useUserCommunities(user?.username ?? "");
  const [tab, setTab] = useState<Tab>("overview");
  const [reportOpen, setReportOpen] = useState(false);
  const [inviting, setInviting] = useState(false);

  const heat = useMemo(() => {
    const r = rng(user?.id ? user.id.charCodeAt(user.id.length - 1) * 13 : 1);
    return Array.from({ length: 7 * 20 }, () => (r() < 0.35 ? 0 : Math.floor(r() * 5)));
  }, [user?.id]);

  if (!user) return <EmptyState title="Foydalanuvchi topilmadi" action={<Link href="/leaderboard" className={pressKey({ tone: "primary" })}>Reyting jadvali</Link>} />;

  const isMe = !!user.isMe;
  // Privacy (server): a profile hidden from me shows only the header card.
  const locked = !isMe && !!user.privateProfile;
  const rel = friends.find((f) => f.userId === user.id);
  const myFriends = friends.filter((f) => f.status === "accepted");
  const duels = isMe ? history : history.filter((d) => d.opponent.id === user.id);
  // "Chaqirish": a friend gets a real duel invite (notification + message) and I wait for them; challenges go
  // through friendship (the server only lets friends message each other).
  const challenge = async () => {
    if (rel?.status !== "accepted") {
      toast("Duelga chaqirish uchun avval do‘st bo‘ling", {
        action: rel?.status === "outgoing" ? undefined : { label: "Do‘st qo‘shish", onClick: () => { sendFriendRequest(user.id); toast.success("So‘rov yuborildi"); } },
      });
      return;
    }
    setInviting(true);
    try {
      const c = await inviteToDuel(user.id, { subjectId: "math", mode: "blitz", rated: true });
      if (!c) return router.push("/play");
      toast.success(`${user.username}ga taklif yuborildi`);
      router.push(waitingPath(c));
    } catch {
      toast.error("Taklif yuborilmadi");
    } finally {
      setInviting(false);
    }
  };
  const total = Object.values(user.ratings).reduce((s, x) => s + x.games, 0);
  const wins = Object.values(user.ratings).reduce((s, x) => s + x.wins, 0);

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      {/* Header card */}
      <section className="overflow-hidden rounded-lg bg-elev">
        <div className="flex flex-wrap items-start gap-4 p-4 sm:gap-6 sm:p-6">
          <PlayerAvatar name={user.name} color={user.avatarColor} size={96} className="rounded-md text-[40px] sm:size-[128px]" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <h1 className="text-[24px] font-bold leading-tight text-fg sm:text-[28px]">{user.username}</h1>
            <p className="text-[15px] text-fg-muted">{user.name}</p>
            <p className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-[14px] text-fg-muted">
              <span><b className="text-fg">{user.joined}</b> qo‘shilgan</span>
              <span><b className="tabular text-fg">{isMe ? myFriends.length : 12}</b> do‘st</span>
              <b className={user.online !== "offline" ? "text-ok" : "text-fg-muted"}>{user.online !== "offline" ? "Onlayn" : user.lastSeen}</b>
            </p>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            {isMe ? (
              <Link href="/settings" className={cn(pressKey({ tone: "plain" }), "flex-1 sm:flex-none")}>Profilni tahrirlash</Link>
            ) : (
              <>
                <PressKey tone="primary" className="flex-1 sm:flex-none" disabled={inviting} onClick={() => void challenge()}>
                  <Swords /> {inviting ? "Yuborilmoqda…" : "Chaqirish"}
                </PressKey>
                {rel?.status === "accepted" ? (
                  <PressKey tone="plain" aria-label="Do‘st" onClick={() => { removeFriend(user.id); toast("Do‘stlikdan chiqarildi"); }}><UserCheck /></PressKey>
                ) : (
                  <PressKey tone="plain" aria-label="Do‘st qo‘shish" disabled={rel?.status === "outgoing"} onClick={() => { sendFriendRequest(user.id); toast.success("So‘rov yuborildi"); }}><UserPlus /></PressKey>
                )}
                <Link href={`/messages?u=${user.id}`} aria-label="Xabar" className={pressKey({ tone: "plain" })}><MessageSquare /></Link>
              </>
            )}
          </div>
        </div>
        <Tabs
          className="px-4 sm:px-6"
          value={tab}
          onChange={setTab}
          options={[
            { value: "overview", label: "Umumiy" },
            { value: "games", label: "Duellar" },
            { value: "stats", label: "Statistika" },
            { value: "friends", label: "Do‘stlar" },
            { value: "awards", label: "Nishonlar" },
            { value: "clubs", label: "Guruhlar" },
          ]}
        />
      </section>

      {locked && (
        <p className="rounded-lg bg-elev px-4 py-10 text-center text-[15px] text-fg-muted">
          Bu foydalanuvchi profilini yopgan. Reyting va duellar faqat {user.username} ruxsat berganlarga ko‘rinadi.
        </p>
      )}
      {!isMe && user.ratingsHidden && <p className="rounded-lg bg-elev px-4 py-3 text-[14px] text-fg-muted">Foydalanuvchi reytingini yashirgan.</p>}
      {!locked && tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {SUBJECT_TREE.map((s) => {
                const r = user.ratings[s.id];
                if (!r) return null;
                const delta = r.rating - r.history[0];
                return (
                  <div key={s.id} className="rounded-lg bg-elev p-4">
                    <div className="flex items-start gap-3">
                      <span className="mt-1 size-3 rounded-full" style={{ background: s.color }} />
                      <div>
                        <p className="text-[13px] font-semibold text-fg-muted">{s.name}</p>
                        <p className="flex items-baseline gap-2">
                          <span className="tabular text-[26px] font-bold text-fg">{r.rating}</span>
                          <span className={cn("tabular flex items-center text-[14px] font-bold", delta >= 0 ? "text-ok" : "text-bad")}>
                            {delta >= 0 ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}
                            {Math.abs(delta)}
                          </span>
                        </p>
                      </div>
                    </div>
                    <RatingSparkline points={r.history} width={320} height={56} className="mt-2 w-full" />
                  </div>
                );
              })}
            </div>
            <GamesList duels={duels.slice(0, 5)} onMore={() => setTab("games")} />
          </div>
          <aside className="h-fit divide-y divide-line rounded-lg bg-elev">
            <div className="flex items-center gap-3 p-4">
              <Flame className="size-8 text-opp" />
              <span className="text-[18px] font-bold text-fg">{user.streak} kunlik streak</span>
            </div>
            <Link href="/league" className="flex items-center gap-3 p-4 hover:bg-black/15">
              <Trophy className="size-8 text-[#f2c14e]" />
              <span>
                <span className="block text-[18px] font-bold text-fg">{user.league} ligasi</span>
                <span className="text-[13px] text-fg-muted">{isMe && league?.myRank ? `${league.myRank}-o‘rindasiz` : `Haftalik XP: ${user.weeklyXp}`}</span>
              </span>
            </Link>
          </aside>
        </div>
      )}

      {!locked && tab === "games" && <GamesList duels={duels} />}

      {!locked && tab === "stats" && (
        <div className="space-y-5">
          <StatGrid className="grid-cols-2 sm:grid-cols-4">
            <StatCell label="Duellar" value={total} />
            <StatCell label="G‘alaba" value={`${Math.round((wins / Math.max(1, total)) * 100)}%`} />
            <StatCell label="XP" value={user.xp} />
            <StatCell label="Haftalik XP" value={user.weeklyXp} />
          </StatGrid>
          <div className="rounded-lg bg-elev p-4">
            <p className="mb-3 text-[15px] font-bold text-fg">Faollik</p>
            <div className="grid grid-flow-col grid-rows-7 gap-[3px] overflow-x-auto">
              {heat.map((v, i) => (
                <span key={i} className="size-[11px] rounded-[2px]" style={{ background: v === 0 ? "rgb(0 0 0 / 0.25)" : `color-mix(in oklab, var(--brand) ${v * 22}%, var(--subtle))` }} />
              ))}
            </div>
          </div>
        </div>
      )}

      {!locked && tab === "friends" && (
        <ul className="rounded-lg bg-elev">
          {(isMe ? myFriends : myFriends.slice(0, 6)).map(({ user: u }) => (
            <li key={u.id}>
              <Link href={`/profile/${u.username}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                <PlayerAvatar name={u.name} color={u.avatarColor} size={36} className="rounded-md" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{u.username}</span>
                <span className="tabular text-[14px] font-bold text-fg">{u.ratings.math.rating}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!locked && tab === "awards" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {profileBadges(user).map((b) => (
            <div key={b.id} title={b.description} className={cn("rounded-lg bg-elev p-4 text-center", !b.earnedAt && "opacity-35 grayscale")}>
              <Trophy className="mx-auto size-8 text-[#f2c14e]" />
              <p className="mt-2 text-[14px] font-bold text-fg">
                {b.name}
                {b.count && b.count > 1 ? <span className="tabular text-fg-muted"> ×{b.count}</span> : null}
              </p>
              <p className="tabular text-[12px] text-fg-muted">{b.rarity}%</p>
            </div>
          ))}
        </div>
      )}

      {!locked && tab === "clubs" && (
        <ul className="rounded-lg bg-elev">
          {clubs.map((c) => (
            <li key={c.slug}>
              <Link href={`/c/${c.slug}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                <span className="grid size-9 place-items-center rounded-md bg-key text-[14px] font-bold text-fg">{c.name[0]}</span>
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{c.name}</span>
                <span className="tabular text-[13px] text-fg-muted">{c.memberCount}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!isMe && (
        <div className="flex justify-center gap-4 text-[13px] text-fg-faint">
          <button onClick={() => setReportOpen(true)} className="flex items-center gap-1 hover:text-fg"><Flag className="size-3.5" /> Shikoyat</button>
          <button onClick={() => { blockUser(user.id); toast("Bloklandi"); }} className="flex items-center gap-1 hover:text-fg"><Ban className="size-3.5" /> Bloklash</button>
        </div>
      )}

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        reasons={["Haqorat", "Qo‘rqitish yoki tahdid", "Noo‘rin profil", "Firibgarlik (cheat)", "Spam"]}
        onSubmit={(reason) => { report(user.id, "user", reason); setReportOpen(false); toast.success("Yuborildi"); }}
      />
    </div>
  );
}

function GamesList({ duels, onMore }: { duels: ReturnType<typeof useDuelHistory>; onMore?: () => void }) {
  return (
    <section className="rounded-lg bg-elev">
      <div className="flex items-center justify-between px-4 pb-1 pt-4">
        <h2 className="text-[17px] font-bold text-fg">
          Duel tarixi <span className="tabular text-fg-muted">({duels.length})</span>
        </h2>
        {onMore && <button onClick={onMore} className="text-[13px] font-semibold text-fg-muted hover:text-fg">Hammasi</button>}
      </div>
      {duels.length === 0 ? (
        <div className="flex items-center justify-center gap-3 px-4 py-8">
          <span className="text-[15px] text-fg-muted">Hali duel yo‘q.</span>
          <Link href="/play" className={pressKey({ tone: "primary", size: "sm" })}>O‘ynash</Link>
        </div>
      ) : (
        <ul>
          {duels.map((d) => (
            <li key={d.duelId}>
              <Link href={`/duel/${d.duelId}/review`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                <ResultChip outcome={d.end.outcome} label={d.end.outcome === "win" ? "G" : d.end.outcome === "loss" ? "M" : "D"} />
                <PlayerAvatar name={d.opponent.name} color={d.opponent.avatarColor} size={28} className="rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-fg">{d.opponent.name}</span>
                  <span className="block text-[12px] text-fg-muted">{subjectName(d.subjectId)} · {timeAgo(d.finishedAt)}</span>
                </span>
                <span className="tabular text-[15px] font-bold text-fg">{Math.max(0, d.end.score.me)} : {d.end.score.opponent}</span>
                <RatingDelta delta={d.end.rating.delta} className="w-9 text-right" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
