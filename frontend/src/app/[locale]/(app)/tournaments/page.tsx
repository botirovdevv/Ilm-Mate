"use client";

import { useState } from "react";
import { ChevronRight, Users } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Tabs, subjectName } from "@/components/kit";
import { NOW, timeAgo, timeUntil } from "@/lib/api";
import { ALL_TOURNAMENTS } from "@/lib/api/learn";
import { FORMAT_ICON, FormatHelp, LivePulse, MODE_LABEL, RegisterButton } from "@/components/learn/tournament-bits";

type Status = "upcoming" | "live" | "finished";

/** chess.com tournaments list: rows (icon, name, time, players) + one "Qo‘shilish" key. */
export default function TournamentsPage() {
  const [tab, setTab] = useState<Status>("upcoming");
  const list = ALL_TOURNAMENTS.filter((t) => t.status === tab).sort((a, b) => (tab === "finished" ? b.startsAt - a.startsAt : a.startsAt - b.startsAt));
  const count = (s: Status) => ALL_TOURNAMENTS.filter((t) => t.status === s).length;

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[24px] font-bold text-fg">Turnirlar</h1>
        <FormatHelp />
      </div>

      <section className="overflow-hidden rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "upcoming", label: "Kelgusi", count: count("upcoming") },
            { value: "live", label: "Jonli", count: count("live") },
            { value: "finished", label: "Tugagan", count: count("finished") },
          ]}
        />
        {list.length === 0 ? (
          <p className="px-4 py-10 text-center text-[14px] text-fg-muted">Turnir yo‘q</p>
        ) : (
          <ul>
            {list.map((t) => {
              const { icon: Icon, color } = FORMAT_ICON[t.format];
              return (
                <li key={t.id} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                  <Link href={`/t/${t.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Icon className="size-8 shrink-0" style={{ color }} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-bold text-fg">{t.name}</p>
                      <p className="flex items-center gap-2 text-[13px] font-semibold text-fg-muted">
                        {t.status === "live" ? (
                          <LivePulse />
                        ) : (
                          <span className="truncate">{t.status === "upcoming" ? timeUntil(t.startsAt, NOW) : timeAgo(t.startsAt, NOW)}</span>
                        )}
                        <span className="inline-flex items-center gap-1"><Users className="size-3.5" /><span className="tabular">{t.playerIds.length}</span></span>
                        <span className="hidden truncate sm:inline">{subjectName(t.subjectId)} · {MODE_LABEL[t.mode]}</span>
                      </p>
                    </div>
                  </Link>
                  {t.status === "upcoming" ? (
                    <RegisterButton id={t.id} name={t.name} size="lg" className="shrink-0 px-3.5 text-[14px] font-bold" />
                  ) : (
                    <Link href={`/t/${t.id}`} aria-label={t.name} className="grid size-11 shrink-0 place-items-center text-fg-faint">
                      <ChevronRight className="size-5" />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
