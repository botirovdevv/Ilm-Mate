"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock, Trophy, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { EmptyState, SubjectDot, Tabs, subjectName } from "@/components/kit";
import { NOW, USERS, timeAgo } from "@/lib/api";
import { cancelTournament, tournamentErrorText, useTournament, useTournamentLive, type TournamentPairedPayload } from "@/lib/api/tournaments";
import { USE_BACKEND } from "@/lib/backend";
import { useSession } from "@/lib/stores/session-store";
import { FORMAT_ICON, FORMAT_LABEL, FormatHelp, LivePulse, MODE_LABEL, RegisterButton } from "@/components/learn/tournament-bits";
import { ArenaStandings, KnockoutBracket, SwissView } from "@/components/learn/tournament-views";
import { ServerArenaGames, ServerBracket, ServerStandings, ServerSwiss } from "@/components/learn/tournament-live";
import { BackLink } from "@/components/learn/keys";
import { cn } from "@/lib/utils";

/** Mock mode: a simulated clock anchored to the mock NOW so SSR and client agree. Real mode: the real clock. */
function useClock() {
  const [elapsed, setElapsed] = useState(0);
  const [base] = useState(() => (USE_BACKEND ? Date.now() : NOW));
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - start), 1000);
    return () => clearInterval(t);
  }, []);
  return base + elapsed;
}

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d} kun ${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

const duelHref = (p: { tournamentId: string; subjectId: string; mode: string }) =>
  `/duel/live?tournament=${p.tournamentId}&subject=${p.subjectId}&mode=${p.mode}`;

type Tab = "table" | "players";

/** Tournament detail: header card + one primary key, standings/bracket below. Real mode is live over Socket.IO. */
export default function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { info: t, detail, mock, loading } = useTournament(id);
  const now = useClock();
  const meId = useSession((s) => s.user.id);
  const [tab, setTab] = useState<Tab>("table");

  // A game of mine started → open the duel (it re-syncs the running duel).
  const onPaired = useCallback(
    (p: TournamentPairedPayload) => {
      toast(`Raqib: ${p.opponent.name}`, { description: `«${p.name}» · ${p.round ? `${p.round}-tur` : "Arena"}` });
      router.push(duelHref(p));
    },
    [router],
  );
  useTournamentLive(id, onPaired);
  // Came back while one of my games is still running (missed the event, refreshed) → back into it.
  const resumed = useRef(false);
  useEffect(() => {
    if (!detail || detail.status !== "live" || resumed.current) return;
    const mine = detail.games.find((g) => g.status === "playing" && g.duelId && (g.a.id === meId || g.b?.id === meId));
    if (mine) {
      resumed.current = true;
      router.push(duelHref({ tournamentId: detail.id, subjectId: detail.subjectId, mode: detail.mode }));
    }
  }, [detail, meId, router]);

  const mockPlayerIds = useMemo(() => {
    if (!mock || !t) return [];
    const me = USERS[0].id;
    const base = mock.playerIds.filter((p) => p !== me);
    return t.registered ? [me, ...base] : base;
  }, [mock, t]);

  if (!t && loading) return <div className="mx-auto max-w-[900px] py-16 text-center text-[14px] text-fg-muted">Yuklanmoqda…</div>;
  if (!t)
    return <EmptyState icon={<Trophy />} title="Turnir topilmadi" action={<Link href="/tournaments" className={pressKey({ tone: "primary" })}>Turnirlar</Link>} />;

  const prize = t.prize ?? (t.format === "knockout" ? `G‘olibga «Turnir g‘olibi» nishoni va ${t.prizeXp[0] ?? 300} XP` : `Top-3 ga ${t.prizeXp.slice(0, 3).join(" / ")} XP`);
  const { icon: Icon, color } = FORMAT_ICON[t.format];
  const limits = [t.minRating !== null && `${t.minRating}+`, t.maxRating !== null && `≤ ${t.maxRating}`].filter(Boolean).join(" · ");
  const playerCount = detail ? detail.standings.length : mockPlayerIds.length;
  const myRow = detail?.standings.find((s) => s.user.id === meId);

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <BackLink href={t.community ? `/c/${t.community.slug}?tab=tournaments` : "/tournaments"} label={t.community ? t.community.name : "Turnirlar"} />

      <section className="space-y-4 rounded-lg bg-elev p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Icon className="size-12 shrink-0" style={{ color }} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[20px] font-bold leading-tight text-fg sm:text-[22px]">{t.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] font-semibold text-fg-muted">
              <span className="inline-flex items-center gap-1.5"><SubjectDot subjectId={t.subjectId} />{subjectName(t.subjectId)}</span>
              <span>{FORMAT_LABEL[t.format]} · {MODE_LABEL[t.mode]}{t.format === "swiss" && t.rounds ? ` · ${t.rounds} tur` : ""}</span>
              <span className="inline-flex items-center gap-1"><Clock className="size-3.5" />{t.durationMin} daq.</span>
              {USE_BACKEND && <span>{t.rated ? "Reytingli" : "Reytingsiz"}</span>}
              {limits && <span>Reyting {limits}</span>}
              {USE_BACKEND && <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{t.playerCount}{t.maxPlayers ? ` / ${t.maxPlayers}` : ""}</span>}
            </p>
            {USE_BACKEND && <p className="mt-0.5 text-[12.5px] text-fg-faint">Tashkilotchi: {t.organizer}</p>}
          </div>
          <FormatHelp only={t.format} prize={prize} className="-mr-2 -mt-2" />
        </div>

        {t.status === "upcoming" && (
          <>
            <div className="text-center">
              <p className="tabular text-[32px] font-bold leading-tight text-fg">{countdown(t.startsAt - now)}</p>
              <p className="text-[13px] font-semibold text-fg-muted">boshlanishiga</p>
            </div>
            <RegisterButton t={t} size="xl" block className="h-14" />
            {t.canManage && (
              <PressKey
                tone="subtle"
                size="md"
                block
                onClick={async () => {
                  if (!window.confirm("Turnirni bekor qilasizmi?")) return;
                  try {
                    await cancelTournament(t.id);
                    toast("Turnir bekor qilindi");
                  } catch (e) {
                    toast.error(tournamentErrorText(e));
                  }
                }}
              >
                <X /> Bekor qilish
              </PressKey>
            )}
          </>
        )}
        {t.status === "live" && (
          <>
            <div className="flex items-center justify-center gap-3 rounded-md bg-black/20 py-3">
              <LivePulse />
              {t.format === "arena" ? (
                <span className="tabular text-[20px] font-bold text-fg">{countdown(t.endsAt - now)}</span>
              ) : (
                <span className="text-[16px] font-bold text-fg">{t.format === "swiss" ? `${t.currentRound} / ${t.rounds}-tur` : `${t.currentRound}-bosqich`}</span>
              )}
            </div>
            {USE_BACKEND && t.format === "arena" && (t.registered || t.joinBlock === null) && (
              <>
                {t.registered && (
                  <p className="text-center text-[13px] font-semibold text-fg-muted">
                    {myRow?.playing ? "O‘yindasiz" : "Raqib qidirilmoqda — sahifani yopmang"}
                  </p>
                )}
                <RegisterButton t={t} size="lg" block />
              </>
            )}
            {USE_BACKEND && t.format !== "arena" && t.registered && (
              <p className="text-center text-[13px] font-semibold text-fg-muted">Juftlanganingizda duel o‘zi ochiladi</p>
            )}
          </>
        )}
        {t.status === "finished" && (
          <p className="rounded-md bg-black/20 py-3 text-center text-[15px] font-bold text-fg-muted">
            Tugagan · {timeAgo(t.startsAt, now)}
            {myRow && ` · Siz ${myRow.rank}-o‘rin${myRow.prizeXp ? ` (+${myRow.prizeXp} XP)` : ""}`}
          </p>
        )}
        {t.status === "cancelled" && <p className="rounded-md bg-black/20 py-3 text-center text-[15px] font-bold text-fg-muted">Bekor qilingan</p>}
      </section>

      <section className="overflow-hidden rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "table", label: t.format === "knockout" ? "Setka" : "Jadval" },
            { value: "players", label: "O‘yinchilar", count: playerCount },
          ]}
        />
        {tab === "table" && (
          <div className="space-y-6 p-3 sm:p-4">
            {detail ? (
              <>
                {detail.format === "arena" && (
                  <>
                    <ServerStandings d={detail} />
                    <ServerArenaGames d={detail} />
                  </>
                )}
                {detail.format === "swiss" && <ServerSwiss d={detail} />}
                {detail.format === "knockout" && <ServerBracket d={detail} />}
              </>
            ) : mock ? (
              <>
                {t.format === "arena" &&
                  (t.status === "upcoming" ? (
                    <p className="py-8 text-center text-[14px] text-fg-muted">Hali boshlanmagan</p>
                  ) : (
                    <ArenaStandings id={t.id} playerIds={mockPlayerIds} status={mock.status} subjectId={t.subjectId} />
                  ))}
                {t.format === "swiss" && <SwissView id={t.id} playerIds={mockPlayerIds} status={mock.status} />}
                {t.format === "knockout" && <KnockoutBracket id={t.id} playerIds={mockPlayerIds} status={mock.status} />}
              </>
            ) : null}
          </div>
        )}
        {tab === "players" && (
          <ul>
            {detail
              ? detail.standings.map((s) => (
                  <li key={s.user.id}>
                    <Link href={`/profile/${s.user.username}`} className={cn("flex items-center gap-3 px-4 py-3 hover:bg-black/15", s.user.id === meId && "bg-brand-tint")}>
                      <PlayerAvatar name={s.user.name} color={s.user.avatarColor} size={32} className="rounded-md" />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{s.user.id === meId ? "Siz" : s.user.name}</span>
                      <span className="tabular text-[14px] text-fg-muted">{s.user.rating}</span>
                    </Link>
                  </li>
                ))
              : mockPlayerIds.map((pid) => {
                  const u = USERS.find((x) => x.id === pid);
                  if (!u) return null;
                  return (
                    <li key={pid}>
                      <Link href={`/profile/${u.username}`} className={cn("flex items-center gap-3 px-4 py-3 hover:bg-black/15", u.isMe && "bg-brand-tint")}>
                        <PlayerAvatar name={u.name} color={u.avatarColor} size={32} className="rounded-md" />
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{u.isMe ? "Siz" : u.name}</span>
                        <span className="tabular text-[14px] text-fg-muted">{u.ratings[t.subjectId].rating}</span>
                      </Link>
                    </li>
                  );
                })}
          </ul>
        )}
      </section>
    </div>
  );
}
