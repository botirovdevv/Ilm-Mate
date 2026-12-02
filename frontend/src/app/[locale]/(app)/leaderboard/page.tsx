"use client";

import { Dropdown } from "@/components/kit/dropdown";

import { useState } from "react";
import { ChevronDown, Crown } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { RatingDelta } from "@/components/game/rating";
import { SubjectDot } from "@/components/kit";
import { EmptyLine, TitleRow } from "@/components/social/ui";
import { useLeaderboard, useMe, type LeaderboardScope } from "@/lib/api";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { REGIONS } from "@/mocks/db/users";
import { cn } from "@/lib/utils";

const SCOPES: { value: LeaderboardScope; label: string }[] = [
  { value: "all", label: "Hamma" },
  { value: "region", label: "Viloyat" },
  { value: "friends", label: "Do‘stlar" },
  { value: "weekly", label: "Haftalik" },
];

type Row = ReturnType<typeof useLeaderboard>[number];

export default function LeaderboardPage() {
  const me = useMe();
  const [subject, setSubject] = useState("math");
  const [scope, setScope] = useState<LeaderboardScope>("all");
  const [region, setRegion] = useState(me.region);
  const rows = useLeaderboard(subject, scope, region);
  const mine = rows.find((r) => r.user.isMe);
  const weekly = scope === "weekly";

  return (
    <div className="mx-auto max-w-[760px] space-y-3">
      <TitleRow
        title="Reyting"
        action={
          <KeySelect
            value={subject}
            onChange={setSubject}
            label="Fan"
            icon={<SubjectDot subjectId={subject} className="size-2.5" />}
            options={SUBJECT_TREE.map((s) => [s.id, s.name])}
            className="w-[168px] sm:w-52"
          />
        }
      />

      <div className="flex gap-2">
        <div role="tablist" className="grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-md bg-elev p-1">
          {SCOPES.map((s) => (
            <button
              key={s.value}
              role="tab"
              aria-selected={scope === s.value}
              onClick={() => setScope(s.value)}
              className={cn(
                "h-10 min-w-0 truncate rounded-[5px] px-1 text-[14px] font-bold transition-colors",
                scope === s.value ? "bg-key text-fg shadow-[0_2px_0_var(--key-lip)]" : "text-fg-muted hover:text-fg",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {scope === "region" && (
        <KeySelect value={region} onChange={setRegion} label="Viloyat" options={REGIONS.map((r) => [r, r])} className="w-full" />
      )}

      <ul className="rounded-lg bg-elev py-1">
        {rows.length === 0 && <li><EmptyLine text="O‘yinchi yo‘q" /></li>}
        {rows.slice(0, 50).map((r) => (
          <LeaderRow key={r.user.id} r={r} weekly={weekly} />
        ))}
      </ul>

      {mine && (
        <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-20 lg:bottom-4">
          <ul className="rounded-lg bg-[color-mix(in_oklab,var(--color-brand)_22%,var(--color-elev))] shadow-[0_8px_24px_rgba(0,0,0,.1)] dark:shadow-[0_8px_24px_rgba(0,0,0,.4)]">
            <LeaderRow r={mine} weekly={weekly} />
          </ul>
        </div>
      )}
    </div>
  );
}

function LeaderRow({ r, weekly }: { r: Row; weekly: boolean }) {
  return (
    <li>
      <Link href={`/profile/${r.user.username}`} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-hover">
        <span className={cn("tabular w-8 shrink-0 text-[15px] font-bold", r.rank <= 3 ? "text-opp" : "text-fg-muted")}>
          {r.rank === 1 ? <Crown className="size-5" /> : r.rank}
        </span>
        <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={36} className="rounded-md" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{r.user.isMe ? `${r.user.username} (siz)` : r.user.username}</span>
        {weekly ? (
          <RatingDelta delta={r.growth} className="text-[15px]" />
        ) : (
          <span className="tabular text-[16px] font-bold text-fg">{r.rating}</span>
        )}
      </Link>
    </li>
  );
}

function KeySelect({ value, onChange, options, label, icon, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string; icon?: React.ReactNode; className?: string }) {
  return (
    <Dropdown
      value={value}
      onChange={onChange}
      ariaLabel={label}
      chevron={false}
      options={options.map(([v, l]) => ({ value: v, label: l }))}
      className={cn("relative flex h-12 items-center gap-2 rounded-md bg-key pl-3.5 pr-9 text-[15px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]", className)}
    >
      {icon}
      <span className="truncate">{options.find(([v]) => v === value)?.[1]}</span>
      <ChevronDown className="absolute right-3 size-5 text-fg-muted" />
    </Dropdown>
  );
}
