"use client";

import { useMemo, useState } from "react";
import { Crown, Flame, Pause, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { SectionTitle, Segmented } from "@/components/kit";
import { useSession } from "@/lib/stores/session-store";
import type { TournamentDetail, TournamentGame, TournamentMatch, TournamentUser } from "@/lib/types/events";
import { cn } from "@/lib/utils";

/** Real-mode tournament tables (server data from `TournamentDetail`, kept live by `tournament.updated`). */

const firstName = (name: string) => name.split(" ")[0];
const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(".5", "½").replace(/^0½$/, "½"));

function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("overflow-hidden rounded-md bg-black/15", className)}>{children}</div>;
}

function useMe() {
  return useSession((s) => s.user.id);
}

function Who({ u, me, size = 24 }: { u: TournamentUser; me: string; size?: number }) {
  return (
    <Link href={`/profile/${u.username}`} className="flex min-w-0 items-center gap-2 hover:underline">
      <PlayerAvatar name={u.name} color={u.avatarColor} size={size} />
      <span className="truncate font-semibold text-fg">{u.id === me ? "Siz" : u.name}</span>
    </Link>
  );
}

// ---------- Standings (arena + swiss) ----------
export function ServerStandings({ d }: { d: TournamentDetail }) {
  const me = useMe();
  const swiss = d.format === "swiss";
  if (!d.standings.length) return <p className="py-8 text-center text-[14px] text-fg-muted">Hali ishtirokchi yo‘q</p>;
  return (
    <section>
      <SectionTitle title={d.status === "finished" ? "Yakuniy natijalar" : d.status === "live" ? "Jonli jadval" : "Ishtirokchilar"} />
      <Panel>
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="text-left text-[12px] text-fg-muted">
              <th className="w-10 px-3 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">O‘yinchi</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Reyting</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">{swiss ? "Buxgols" : "G‘/D/M"}</th>
              <th className="px-3 py-2 text-right font-medium">Ochko</th>
            </tr>
          </thead>
          <tbody>
            {d.standings.map((s) => (
              <tr key={s.user.id} className={cn(s.user.id === me && "bg-brand-tint", s.withdrawn && "opacity-60")}>
                <td className={cn("tabular px-3 py-2.5 font-bold", s.rank <= 3 && d.status !== "upcoming" ? "text-opp" : "text-fg-muted")}>{s.rank}</td>
                <td className="px-2 py-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Who u={s.user} me={me} />
                    {s.playing && <Swords className="size-3.5 shrink-0 text-brand" aria-label="o‘ynamoqda" />}
                    {s.withdrawn && <Pause className="size-3.5 shrink-0 text-fg-faint" aria-label="pauza" />}
                    {d.format === "arena" && s.streak >= 2 && (
                      <span className="inline-flex items-center text-opp" aria-label={`${s.streak} ketma-ket g‘alaba`}>
                        <Flame className="size-3.5" />
                        <span className="tabular text-[11px] font-bold">{s.streak}</span>
                      </span>
                    )}
                    {s.prizeXp > 0 && <span className="tabular shrink-0 text-[11px] font-bold text-ok">+{s.prizeXp} XP</span>}
                  </div>
                </td>
                <td className="tabular hidden px-2 py-2 text-right text-fg-muted sm:table-cell">{s.user.rating}</td>
                <td className="tabular hidden px-2 py-2 text-right text-fg-muted sm:table-cell">{swiss ? pts(s.tiebreak) : `${s.wins}/${s.draws}/${s.losses}`}</td>
                <td className="tabular px-3 py-2 text-right text-[14px] font-bold text-fg">{pts(s.points)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

function GameRow({ g, me, live }: { g: TournamentGame; me: string; live: boolean }) {
  const [ra, rb] =
    g.result === "a" ? ["1", "0"] : g.result === "b" ? ["0", "1"] : g.result === "draw" ? ["½", "½"] : g.result === "double_forfeit" ? ["0", "0"] : ["", ""];
  const center =
    g.result === "bye" ? "bay" : g.result === "void" ? "—" : g.status === "playing" ? "o‘ynalmoqda" : g.status === "pending" ? (live ? "kutilmoqda" : "—") : `${ra} – ${rb}${g.forfeit ? " (f)" : ""}`;
  const body = (
    <>
      <span className={cn("flex min-w-0 items-center justify-end gap-2 text-right", ra === "1" ? "font-bold text-fg" : "text-fg-muted")}>
        <span className="truncate">{g.a.id === me ? "Siz" : firstName(g.a.name)}</span>
        {g.fireA && <Flame className="size-3.5 shrink-0 text-opp" />}
        <PlayerAvatar name={g.a.name} color={g.a.avatarColor} size={22} />
      </span>
      <span className="tabular min-w-16 rounded bg-subtle px-2 py-0.5 text-center text-[12.5px] font-semibold text-fg">{center}</span>
      {g.b ? (
        <span className={cn("flex min-w-0 items-center gap-2", rb === "1" ? "font-bold text-fg" : "text-fg-muted")}>
          <PlayerAvatar name={g.b.name} color={g.b.avatarColor} size={22} />
          {g.fireB && <Flame className="size-3.5 shrink-0 text-opp" />}
          <span className="truncate">{g.b.id === me ? "Siz" : firstName(g.b.name)}</span>
        </span>
      ) : (
        <span className="text-fg-faint">—</span>
      )}
    </>
  );
  const cls = cn("grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2.5 text-[13.5px]", (g.a.id === me || g.b?.id === me) && "bg-brand-tint");
  return g.duelId && g.status === "done" ? (
    <li>
      <Link href={`/duel/${g.duelId}/result`} className={cn(cls, "hover:bg-black/15")}>{body}</Link>
    </li>
  ) : (
    <li className={cls}>{body}</li>
  );
}

/** Arena: the latest games, newest first. */
export function ServerArenaGames({ d }: { d: TournamentDetail }) {
  const me = useMe();
  const games = [...d.games].reverse().filter((g) => g.result !== "void").slice(0, 20);
  if (!games.length) return null;
  return (
    <section>
      <SectionTitle title="So‘nggi o‘yinlar" />
      <Panel>
        <ul>{games.map((g) => <GameRow key={g.id} g={g} me={me} live={d.status === "live"} />)}</ul>
      </Panel>
    </section>
  );
}

/** Swiss: rounds with their pairings, then the table. */
export function ServerSwiss({ d }: { d: TournamentDetail }) {
  const me = useMe();
  const played = Math.max(1, d.currentRound);
  const [round, setRound] = useState<string | null>(null);
  const cur = round ?? String(played);
  const pairs = useMemo(() => d.games.filter((g) => g.round === Number(cur)), [d.games, cur]);
  return (
    <div className="space-y-6">
      {d.currentRound > 0 && (
        <section>
          <SectionTitle title={`Turlar · ${d.currentRound} / ${d.rounds}`} />
          <div className="mb-3 max-w-full overflow-x-auto">
            <Segmented
              size="sm"
              value={cur}
              onChange={setRound}
              options={Array.from({ length: d.currentRound }, (_, i) => ({ value: String(i + 1), label: `${i + 1}-tur${d.status === "live" && i + 1 === d.currentRound ? " •" : ""}` }))}
            />
          </div>
          <Panel>
            <ul>{pairs.map((g) => <GameRow key={g.id} g={g} me={me} live={d.status === "live"} />)}</ul>
          </Panel>
        </section>
      )}
      <ServerStandings d={d} />
    </div>
  );
}

// ---------- Knockout ----------
const roundName = (r: number, total: number) => {
  const left = total - r;
  return left === 0 ? "Final" : left === 1 ? "Yarim final" : left === 2 ? "Chorak final" : `1/${2 ** left} final`;
};

export function ServerBracket({ d }: { d: TournamentDetail }) {
  const me = useMe();
  if (!d.bracket.length) return <ServerStandings d={d} />;
  const final = d.bracket[d.bracket.length - 1][0];
  const champion = final?.winnerId ? [final.a, final.b].find((u) => u?.id === final.winnerId) : null;
  const height = Math.max(160, d.bracket[0].length * 70);
  return (
    <div className="space-y-6">
      <section>
        <SectionTitle title="Setka" action={champion && <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-opp"><Crown className="size-4" /> G‘olib: {champion.name}</span>} />
        <Panel className="overflow-x-auto p-4">
          <div className="flex gap-6" style={{ minWidth: d.bracket.length * 180 }}>
            {d.bracket.map((matches, ri) => (
              <div key={ri} className="flex flex-1 flex-col">
                <p className="mb-2 text-center text-[11.5px] font-semibold text-fg-muted">{roundName(ri + 1, d.bracket.length)}</p>
                <div className="flex flex-col justify-around" style={{ height }}>
                  {matches.map((m) => (
                    <MatchCard key={m.slot} m={m} me={me} final={ri === d.bracket.length - 1} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      </section>
      <ServerStandings d={d} />
    </div>
  );
}

function MatchCard({ m, me, final }: { m: TournamentMatch; me: string; final: boolean }) {
  return (
    <div className={cn("w-full overflow-hidden rounded-md border bg-canvas", final && m.winnerId ? "border-opp" : "border-line", m.status === "playing" && "border-brand")}>
      <Slot u={m.a} score={m.scoreA} win={!!m.winnerId && m.a?.id === m.winnerId} lose={!!m.winnerId && !!m.a && m.a.id !== m.winnerId} me={me} bye={m.status === "done" && !m.b} />
      <div className="border-t border-line" />
      <Slot u={m.b} score={m.scoreB} win={!!m.winnerId && m.b?.id === m.winnerId} lose={!!m.winnerId && !!m.b && m.b.id !== m.winnerId} me={me} bye={m.status === "done" && !m.a} />
    </div>
  );
}

function Slot({ u, score, win, lose, me, bye }: { u: TournamentUser | null; score: number | null; win: boolean; lose: boolean; me: string; bye: boolean }) {
  return (
    <div className={cn("flex h-7 items-center gap-1.5 px-2 text-[12px]", win && "bg-ok-tint")}>
      {u ? (
        <>
          <PlayerAvatar name={u.name} color={u.avatarColor} size={16} />
          <span className={cn("min-w-0 flex-1 truncate", win ? "font-bold text-fg" : lose ? "text-fg-faint" : "text-fg")}>{u.id === me ? "Siz" : firstName(u.name)}</span>
          {score !== null && <span className={cn("tabular font-bold", win ? "text-ok" : "text-fg-faint")}>{score}</span>}
        </>
      ) : (
        <span className="text-fg-faint">{bye ? "Bay" : "Kutilmoqda"}</span>
      )}
    </div>
  );
}
