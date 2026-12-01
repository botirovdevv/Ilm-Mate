"use client";

import { use, useEffect, useMemo, useState } from "react";
import { Clock, Trophy } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { EmptyState, SubjectDot, Tabs, subjectName } from "@/components/kit";
import { NOW, USERS, timeAgo, useTournamentRegs } from "@/lib/api";
import { tournamentById } from "@/lib/api/learn";
import { FORMAT_ICON, FORMAT_LABEL, FormatHelp, LivePulse, MODE_LABEL, RegisterButton } from "@/components/learn/tournament-bits";
import { ArenaStandings, KnockoutBracket, SwissView } from "@/components/learn/tournament-views";
import { BackLink } from "@/components/learn/keys";
import { cn } from "@/lib/utils";

/** Simulated clock anchored to the mock NOW so SSR and client agree. */
function useClock() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setElapsed(Date.now() - start), 1000);
    return () => clearInterval(t);
  }, []);
  return NOW + elapsed;
}

function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return d > 0 ? `${d} kun ${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

type Tab = "table" | "players";

/** Tournament detail: header card + one primary key, standings/bracket below. */
export default function TournamentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = tournamentById(id);
  const now = useClock();
  const regs = useTournamentRegs();
  const registered = !!t && regs.includes(t.id);
  const [tab, setTab] = useState<Tab>("table");

  const playerIds = useMemo(() => {
    if (!t) return [];
    const me = USERS[0].id;
    const base = t.playerIds.filter((p) => p !== me);
    return registered || t.playerIds.includes(me) ? [me, ...base] : base;
  }, [t, registered]);

  if (!t)
    return <EmptyState icon={<Trophy />} title="Turnir topilmadi" action={<Link href="/tournaments" className={pressKey({ tone: "primary" })}>Turnirlar</Link>} />;

  const endsAt = t.startsAt + t.durationMin * 60_000;
  const prize = t.prize ?? (t.format === "knockout" ? "G‘olibga «Turnir g‘olibi» nishoni va 300 XP" : "Top-3 ga nishon va 100–300 XP");
  const { icon: Icon, color } = FORMAT_ICON[t.format];

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <BackLink href="/tournaments" label="Turnirlar" />

      <section className="space-y-4 rounded-lg bg-elev p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Icon className="size-12 shrink-0" style={{ color }} />
          <div className="min-w-0 flex-1">
            <h1 className="text-[20px] font-bold leading-tight text-fg sm:text-[22px]">{t.name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] font-semibold text-fg-muted">
              <span className="inline-flex items-center gap-1.5"><SubjectDot subjectId={t.subjectId} />{subjectName(t.subjectId)}</span>
              <span>{FORMAT_LABEL[t.format]} · {MODE_LABEL[t.mode]}</span>
              <span className="inline-flex items-center gap-1"><Clock className="size-3.5" />{t.durationMin} daq.</span>
            </p>
          </div>
          <FormatHelp only={t.format} prize={prize} className="-mr-2 -mt-2" />
        </div>

        {t.status === "upcoming" && (
          <>
            <div className="text-center">
              <p className="tabular text-[32px] font-bold leading-tight text-fg">{countdown(t.startsAt - now)}</p>
              <p className="text-[13px] font-semibold text-fg-muted">boshlanishiga</p>
            </div>
            <RegisterButton id={t.id} name={t.name} size="xl" block className="h-14" />
          </>
        )}
        {t.status === "live" && (
          <div className="flex items-center justify-center gap-3 rounded-md bg-black/20 py-3">
            <LivePulse />
            <span className="tabular text-[20px] font-bold text-fg">{countdown(endsAt - now)}</span>
          </div>
        )}
        {t.status === "finished" && (
          <p className="rounded-md bg-black/20 py-3 text-center text-[15px] font-bold text-fg-muted">Tugagan · {timeAgo(t.startsAt, NOW)}</p>
        )}
      </section>

      <section className="overflow-hidden rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "table", label: t.format === "knockout" ? "Setka" : "Jadval" },
            { value: "players", label: "O‘yinchilar", count: playerIds.length },
          ]}
        />
        {tab === "table" && (
          <div className="p-3 sm:p-4">
            {t.format === "arena" &&
              (t.status === "upcoming" ? (
                <p className="py-8 text-center text-[14px] text-fg-muted">Hali boshlanmagan</p>
              ) : (
                <ArenaStandings id={t.id} playerIds={playerIds} status={t.status} subjectId={t.subjectId} />
              ))}
            {t.format === "swiss" && <SwissView id={t.id} playerIds={playerIds} status={t.status} />}
            {t.format === "knockout" && <KnockoutBracket id={t.id} playerIds={playerIds} status={t.status} />}
          </div>
        )}
        {tab === "players" && (
          <ul>
            {playerIds.map((pid) => {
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
