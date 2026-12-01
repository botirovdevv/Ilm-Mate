"use client";

import { useEffect, useMemo, useState } from "react";
import { Crown, Flame } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { SectionTitle, Segmented } from "@/components/kit";
import {
  initialStandings, knockoutBracket, swissRounds, swissTable, tickStandings,
  type BracketMatch, type BracketSlot, type Standing,
} from "@/lib/api/learn";
import { cn } from "@/lib/utils";

type Status = "upcoming" | "live" | "finished";

const seedOf = (id: string) => id.split("").reduce((s, c) => s * 31 + c.charCodeAt(0), 7) >>> 0;
const firstName = (name: string) => name.split(" ")[0];

/** Flat inner surface (these views render inside a card). */
function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("overflow-hidden rounded-md bg-black/15", className)}>{children}</div>;
}

// ---------- Arena ----------
export function ArenaStandings({ id, playerIds, status, subjectId }: { id: string; playerIds: string[]; status: Status; subjectId: string }) {
  const [rows, setRows] = useState<Standing[]>(() => initialStandings(playerIds, seedOf(id)));

  useEffect(() => {
    if (status !== "live") return;
    const t = setInterval(() => {
      setRows((r) => tickStandings(r));
    }, 3000);
    return () => clearInterval(t);
  }, [status]);

  return (
    <section>
      <SectionTitle title={status === "finished" ? "Yakuniy natijalar" : "Jonli jadval"} />
      <Panel>
        <table className="w-full text-[13.5px]">
          <thead>
            <tr className="text-left text-[12px] text-fg-muted">
              <th className="w-10 px-3 py-2 font-medium">#</th>
              <th className="px-2 py-2 font-medium">O‘yinchi</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Reyting</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">O‘yin</th>
              <th className="px-3 py-2 text-right font-medium">Ochko</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s, i) => (
              <tr key={s.user.id} className={cn(s.user.isMe && "bg-brand-tint")}>
                <td className={cn("tabular px-3 py-2.5 font-bold", i < 3 ? "text-opp" : "text-fg-muted")}>{i + 1}</td>
                <td className="px-2 py-2">
                  <Link href={`/profile/${s.user.username}`} className="flex min-w-0 items-center gap-2 hover:underline">
                    <PlayerAvatar name={s.user.name} color={s.user.avatarColor} size={24} />
                    <span className="truncate font-semibold text-fg">{s.user.isMe ? "Siz" : s.user.name}</span>
                    {s.streak >= 2 && (
                      <span className="inline-flex items-center text-opp" aria-label={`${s.streak} ketma-ket g‘alaba`}>
                        <Flame className="size-3.5" />
                        <span className="tabular text-[11px] font-bold">{s.streak}</span>
                      </span>
                    )}
                  </Link>
                </td>
                <td className="tabular hidden px-2 py-2 text-right text-fg-muted sm:table-cell">{s.user.ratings[subjectId].rating}</td>
                <td className="tabular hidden px-2 py-2 text-right text-fg-muted sm:table-cell">{s.games}</td>
                <td className="tabular px-3 py-2 text-right text-[14px] font-bold text-fg">{s.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </section>
  );
}

// ---------- Swiss ----------
export function SwissView({ id, playerIds, status }: { id: string; playerIds: string[]; status: Status }) {
  const total = 5;
  const played = status === "finished" ? total : status === "live" ? 3 : 0;
  const rounds = useMemo(() => swissRounds(playerIds, total, played, seedOf(id)), [playerIds, played, id]);
  const table = useMemo(() => swissTable(rounds), [rounds]);
  const [round, setRound] = useState(String(Math.min(played, total - 1) + 1));
  const pairs = rounds[Number(round) - 1];
  const cur = played + 1;

  return (
    <div className="space-y-6">
      <section>
        <SectionTitle title="Turlar" />
        <div className="mb-3 max-w-full overflow-x-auto">
          <Segmented
            size="sm"
            value={round}
            onChange={setRound}
            options={rounds.map((_, i) => ({ value: String(i + 1), label: `${i + 1}-tur${status === "live" && i + 1 === cur ? " •" : ""}` }))}
          />
        </div>
        <Panel>
          <ul>
            {pairs.map((p, k) => {
              const [ra, rb] = p.result === "1-0" ? ["1", "0"] : p.result === "0-1" ? ["0", "1"] : p.result ? ["½", "½"] : ["", ""];
              return (
                <li key={k} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-2.5 text-[13.5px]">
                  <span className={cn("flex min-w-0 items-center justify-end gap-2 text-right", ra === "1" ? "font-bold text-fg" : "text-fg-muted")}>
                    <span className="truncate">{p.white.isMe ? "Siz" : firstName(p.white.name)}</span>
                    <PlayerAvatar name={p.white.name} color={p.white.avatarColor} size={22} />
                  </span>
                  <span className="tabular min-w-16 rounded bg-subtle px-2 py-0.5 text-center text-[12.5px] font-semibold text-fg">
                    {p.result ? `${ra} – ${rb}` : status === "live" && Number(round) === cur ? "o‘ynalmoqda" : "—"}
                  </span>
                  <span className={cn("flex min-w-0 items-center gap-2", rb === "1" ? "font-bold text-fg" : "text-fg-muted")}>
                    <PlayerAvatar name={p.black.name} color={p.black.avatarColor} size={22} />
                    <span className="truncate">{p.black.isMe ? "Siz" : firstName(p.black.name)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Panel>
      </section>
      {played > 0 && (
        <section>
          <SectionTitle title={`Jadval · ${played} / ${total} tur`} />
          <Panel>
            <ul>
              {table.slice(0, 10).map((row, i) => (
                <li key={row.user.id} className={cn("flex items-center gap-3 px-3 py-2 text-[13.5px]", row.user.isMe && "bg-brand-tint")}>
                  <span className={cn("tabular w-6 font-bold", i < 3 ? "text-opp" : "text-fg-muted")}>{i + 1}</span>
                  <PlayerAvatar name={row.user.name} color={row.user.avatarColor} size={24} />
                  <span className="min-w-0 flex-1 truncate font-semibold text-fg">{row.user.isMe ? "Siz" : row.user.name}</span>
                  <span className="tabular font-bold text-fg">{row.points}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      )}
    </div>
  );
}

// ---------- Knockout ----------
const ROUND_NAMES = ["1/8 final", "Chorak final", "Yarim final", "Final"];

export function KnockoutBracket({ id, playerIds, status }: { id: string; playerIds: string[]; status: Status }) {
  const played = status === "finished" ? 4 : status === "live" ? 2 : 0;
  const rounds = useMemo(() => knockoutBracket(playerIds, seedOf(id), played), [playerIds, id, played]);
  const champion = rounds[3][0].winnerId ? [rounds[3][0].a, rounds[3][0].b].find((s) => s.user?.id === rounds[3][0].winnerId)?.user : null;

  return (
    <section>
      <SectionTitle title="Setka" action={champion && <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-opp"><Crown className="size-4" /> G‘olib: {champion.name}</span>} />
      <Panel className="overflow-x-auto p-4">
        <div className="flex min-w-[720px] gap-6">
          {rounds.map((matches, ri) => (
            <div key={ri} className="flex flex-1 flex-col">
              <p className="mb-2 text-center text-[11.5px] font-semibold text-fg-muted">{ROUND_NAMES[ri]}</p>
              <div className="flex h-[560px] flex-col">
                {ri < 3
                  ? Array.from({ length: matches.length / 2 }, (_, pi) => (
                      <div key={pi} className="relative flex flex-1 flex-col">
                        {[matches[pi * 2], matches[pi * 2 + 1]].map((m, k) => (
                          <div key={k} className="flex flex-1 items-center">
                            <MatchCard m={m} hasIn={ri > 0} />
                          </div>
                        ))}
                        <span aria-hidden className="pointer-events-none absolute -right-3 top-1/4 bottom-1/4 w-3 rounded-r border-y border-r border-line-strong" />
                      </div>
                    ))
                  : (
                      <div className="flex flex-1 items-center">
                        <MatchCard m={matches[0]} hasIn final />
                      </div>
                    )}
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </section>
  );
}

function MatchCard({ m, hasIn, final }: { m: BracketMatch; hasIn?: boolean; final?: boolean }) {
  return (
    <div className={cn("relative w-full overflow-hidden rounded-md border bg-canvas", final && m.winnerId ? "border-opp" : "border-line")}>
      {hasIn && <span aria-hidden className="absolute -left-3 top-1/2 w-3 border-t border-line-strong" />}
      <SlotRow s={m.a} win={!!m.winnerId && m.a.user?.id === m.winnerId} lose={!!m.winnerId && m.a.user?.id !== m.winnerId} />
      <div className="border-t border-line" />
      <SlotRow s={m.b} win={!!m.winnerId && m.b.user?.id === m.winnerId} lose={!!m.winnerId && m.b.user?.id !== m.winnerId} />
    </div>
  );
}

function SlotRow({ s, win, lose }: { s: BracketSlot; win: boolean; lose: boolean }) {
  return (
    <div className={cn("flex h-7 items-center gap-1.5 px-2 text-[12px]", win && "bg-ok-tint")}>
      {s.user ? (
        <>
          <PlayerAvatar name={s.user.name} color={s.user.avatarColor} size={16} />
          <span className={cn("min-w-0 flex-1 truncate", win ? "font-bold text-fg" : lose ? "text-fg-faint" : "text-fg")}>{s.user.isMe ? "Siz" : firstName(s.user.name)}</span>
          {s.score !== null && <span className={cn("tabular font-bold", win ? "text-ok" : "text-fg-faint")}>{s.score}</span>}
        </>
      ) : (
        <span className="text-fg-faint">Kutilmoqda</span>
      )}
    </div>
  );
}
