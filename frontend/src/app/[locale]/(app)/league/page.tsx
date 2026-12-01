"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Clock, HelpCircle, Minus, Trophy } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Modal } from "@/components/kit";
import { EmptyLine } from "@/components/social/ui";
import { useLeague, useLeagueHistory, type LeagueHistoryItem } from "@/lib/api";
import { cn } from "@/lib/utils";

const XP_RULES: [string, string][] = [
  ["Duel", "10 (+10)"],
  ["Review", "5"],
  ["Xatoni tuzatish", "3"],
  ["Kunlik savol", "5"],
  ["Xonada 25 daq.", "15"],
  ["Kunlik maqsad", "20"],
  ["Do‘stlar vazifasi", "50"],
];

function leftText(ms: number) {
  if (ms <= 0) return "hafta yakunlanmoqda";
  const h = Math.floor(ms / 3_600_000);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d} kun ${h % 24} soat`;
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} soat ${m} daq.` : `${m} daq.`;
}

/** Re-render every minute for the countdown (starts after mount, so SSR and first render match). */
function useMinuteNow() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** PRD §8.3 — weekly 30-person XP league. */
export default function LeaguePage() {
  const league = useLeague();
  const history = useLeagueHistory();
  const now = useMinuteNow();
  const [help, setHelp] = useState(false);

  if (!league) {
    return <div className="mx-auto max-w-[760px] rounded-lg bg-elev px-4 py-10 text-center text-[14px] text-fg-muted">Yuklanmoqda…</div>;
  }
  const { rows, promoteCount, demoteCount, tier, tiers } = league;
  const demoteFrom = rows.length - demoteCount + 1;

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      {/* Header card */}
      <section className="flex items-center gap-4 rounded-lg bg-elev p-4">
        <Trophy className="size-12 shrink-0 text-[#f2c14e]" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold leading-tight text-fg">{league.tierName} ligasi</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] font-semibold text-fg-muted">
            <span className="flex items-center gap-1.5">
              <Clock className="size-4 text-opp" /> <span className="tabular">{now === null ? "…" : leftText(league.endsAt - now)}</span>
            </span>
            <span className="tabular">
              Bugun {league.todayXp}/{league.dailyCap} XP
            </span>
          </p>
        </div>
        <button
          onClick={() => setHelp(true)}
          aria-label="Qoidalar"
          className="grid size-11 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-black/15 hover:text-fg"
        >
          <HelpCircle className="size-6" />
        </button>
      </section>

      {league.lastResult && now !== null && now - league.lastResult.endedAt < 3 * 86_400_000 && <LastResult r={league.lastResult} />}

      {/* Ranked list */}
      <ul className="overflow-hidden rounded-lg bg-elev">
        {rows.length === 0 ? (
          <li>
            <EmptyLine
              text="Bu hafta hali XP yo‘q. Birinchi duelingizdan so‘ng 30 kishilik guruhga qo‘shilasiz."
              action={
                <Link href="/play" className="inline-flex h-12 items-center rounded-md bg-brand px-8 text-[15px] font-bold text-brand-fg">
                  O‘ynash
                </Link>
              }
            />
          </li>
        ) : (
          rows.map(({ user: u, xp, rank, zone, isMe }) => {
            const promo = zone === "promote";
            const demo = zone === "demote";
            return (
              <li key={u.id}>
                {rank === promoteCount + 1 && promoteCount > 0 && <ZoneLabel tone="ok" text="Ko‘tarilish" />}
                {rank === demoteFrom && demoteCount > 0 && <ZoneLabel tone="bad" text="Tushish" />}
                <Link
                  href={`/profile/${u.username}`}
                  className={cn("flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-black/15", isMe && "bg-brand-tint")}
                >
                  <span className={cn("tabular w-7 shrink-0 text-[15px] font-bold", promo ? "text-ok" : demo ? "text-bad" : "text-fg-muted")}>{rank}</span>
                  <PlayerAvatar name={u.name} color={u.avatarColor} size={36} className="rounded-md" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{isMe ? "Siz" : u.username}</span>
                  {promo && <ArrowUp className="size-4 shrink-0 text-ok" />}
                  {demo && <ArrowDown className="size-4 shrink-0 text-bad" />}
                  <span className="tabular shrink-0 text-right text-[15px] font-bold text-fg">{xp} XP</span>
                </Link>
              </li>
            );
          })
        )}
      </ul>

      {history.length > 0 && (
        <section className="overflow-hidden rounded-lg bg-elev">
          <h2 className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-fg-muted">O‘tgan haftalar</h2>
          <ul>
            {history.map((h) => (
              <li key={`${h.week}-${h.endedAt}`} className="flex min-h-12 items-center gap-3 px-4 py-2 text-[14px]">
                <ResultIcon r={h.result} />
                <span className="min-w-0 flex-1 truncate font-semibold text-fg">
                  {h.tierName} · {h.rank}/{h.groupSize}-o‘rin
                </span>
                <span className="tabular shrink-0 font-bold text-fg">{h.xp} XP</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={help} onClose={() => setHelp(false)} title="Liga qoidalari">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {tiers.map((t, i) => (
              <span
                key={t}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12.5px] font-bold",
                  i === tier ? "bg-brand text-brand-fg" : i < tier ? "bg-subtle text-fg-muted" : "bg-black/20 text-fg-faint",
                )}
              >
                {t}
              </span>
            ))}
          </div>
          <p className="flex gap-4 text-[14px] font-semibold">
            <span className="flex items-center gap-1 text-ok"><ArrowUp className="size-4" /> Top 7</span>
            <span className="flex items-center gap-1 text-bad"><ArrowDown className="size-4" /> 26–30</span>
          </p>
          <ul className="-mx-4">
            {XP_RULES.map(([a, b]) => (
              <li key={a} className="flex justify-between gap-3 px-4 py-2 text-[14px]">
                <span className="text-fg-muted">{a}</span>
                <span className="tabular font-bold text-fg">{b} XP</span>
              </li>
            ))}
          </ul>
          <p className="text-[12.5px] text-fg-faint">
            Kuniga max {league.dailyCap} XP · reytingga ta’sir qilmaydi · hafta dushanba 00:00 (Toshkent) da yangilanadi
          </p>
        </div>
      </Modal>
    </div>
  );
}

function ResultIcon({ r }: { r: LeagueHistoryItem["result"] }) {
  if (r === "promoted") return <ArrowUp className="size-4 shrink-0 text-ok" />;
  if (r === "demoted") return <ArrowDown className="size-4 shrink-0 text-bad" />;
  return <Minus className="size-4 shrink-0 text-fg-muted" />;
}

function LastResult({ r }: { r: LeagueHistoryItem }) {
  const text =
    r.result === "promoted"
      ? `${r.newTierName} ligasiga ko‘tarildingiz`
      : r.result === "demoted"
        ? `${r.newTierName} ligasiga tushdingiz`
        : `${r.tierName} ligasida qoldingiz`;
  return (
    <section className={cn("flex items-center gap-3 rounded-lg px-4 py-3 text-[14px] font-semibold", r.result === "promoted" ? "bg-ok-tint text-ok" : r.result === "demoted" ? "bg-bad-tint text-bad" : "bg-elev text-fg-muted")}>
      <ResultIcon r={r.result} />
      <span className="min-w-0 flex-1">{text}</span>
      <span className="tabular shrink-0">
        {r.rank}-o‘rin · {r.xp} XP
      </span>
    </section>
  );
}

function ZoneLabel({ tone, text }: { tone: "ok" | "bad"; text: string }) {
  return (
    <div className={cn("flex items-center gap-1.5 px-4 py-1 text-[12px] font-bold uppercase tracking-wide", tone === "ok" ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
      {tone === "ok" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />} {text}
    </div>
  );
}
