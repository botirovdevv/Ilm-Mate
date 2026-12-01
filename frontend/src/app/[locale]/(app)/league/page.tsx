"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Clock, HelpCircle, Trophy } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Modal } from "@/components/kit";
import { USERS, useMe } from "@/lib/api";
import { LEAGUE_TIERS } from "@/mocks/db/users";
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

/** PRD §8.3 — weekly 30-person XP league. */
export default function LeaguePage() {
  const me = useMe();
  const [help, setHelp] = useState(false);
  const group = useMemo(() => {
    const pool = [me, ...USERS.slice(1, 30)].map((u) => ({ u, xp: u.isMe ? 486 : u.weeklyXp }));
    return pool.sort((a, b) => b.xp - a.xp).map((x, i) => ({ ...x, rank: i + 1 }));
  }, [me]);
  const tierIndex = LEAGUE_TIERS.indexOf("Oltin");

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      {/* Header card */}
      <section className="flex items-center gap-4 rounded-lg bg-elev p-4">
        <Trophy className="size-12 shrink-0 text-[#f2c14e]" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] font-bold leading-tight text-fg">Oltin ligasi</h1>
          <p className="mt-1 flex items-center gap-1.5 text-[14px] font-semibold text-fg-muted">
            <Clock className="size-4 text-opp" /> <span className="tabular">4 kun 9 soat</span>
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

      {/* Ranked list */}
      <ul className="overflow-hidden rounded-lg bg-elev">
        {group.map(({ u, xp, rank }) => {
          const promo = rank <= 7;
          const demo = rank >= 26;
          return (
            <li key={u.id}>
              {rank === 8 && <ZoneLabel tone="ok" text="Ko‘tarilish" />}
              {rank === 26 && <ZoneLabel tone="bad" text="Tushish" />}
              <Link
                href={`/profile/${u.username}`}
                className={cn("flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-black/15", u.isMe && "bg-brand-tint")}
              >
                <span className={cn("tabular w-7 shrink-0 text-[15px] font-bold", promo ? "text-ok" : demo ? "text-bad" : "text-fg-muted")}>{rank}</span>
                <PlayerAvatar name={u.name} color={u.avatarColor} size={36} className="rounded-md" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{u.isMe ? "Siz" : u.username}</span>
                {promo && <ArrowUp className="size-4 shrink-0 text-ok" />}
                {demo && <ArrowDown className="size-4 shrink-0 text-bad" />}
                <span className="tabular shrink-0 text-right text-[15px] font-bold text-fg">{xp} XP</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <Modal open={help} onClose={() => setHelp(false)} title="Liga qoidalari">
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {LEAGUE_TIERS.map((t, i) => (
              <span
                key={t}
                className={cn(
                  "rounded-md px-2.5 py-1 text-[12.5px] font-bold",
                  i === tierIndex ? "bg-brand text-brand-fg" : i < tierIndex ? "bg-subtle text-fg-muted" : "bg-black/20 text-fg-faint",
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
          <p className="text-[12.5px] text-fg-faint">Kuniga max 1000 XP · reytingga ta’sir qilmaydi</p>
        </div>
      </Modal>
    </div>
  );
}

function ZoneLabel({ tone, text }: { tone: "ok" | "bad"; text: string }) {
  return (
    <div className={cn("flex items-center gap-1.5 px-4 py-1 text-[12px] font-bold uppercase tracking-wide", tone === "ok" ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
      {tone === "ok" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />} {text}
    </div>
  );
}
