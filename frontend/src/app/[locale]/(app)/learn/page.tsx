"use client";

import { useState } from "react";
import { ChevronRight, FilePlus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { Tabs } from "@/components/kit";
import { nextTopic, subjectStats } from "@/lib/api/learn";
import { TRACKS, subjectById } from "@/mocks/db/content";
import { cn } from "@/lib/utils";

const SHORT: Record<string, string> = { milliy: "Milliy sertifikat", dtm: "DTM", school: "Maktab", sat: "SAT", olympiad: "Olimpiada" };

/** chess.com Learn: big card per subject with a progress bar and one "Davom etish" key. */
export default function LearnPage() {
  const [trackId, setTrackId] = useState(TRACKS[0].id);
  const track = TRACKS.find((t) => t.id === trackId) ?? TRACKS[0];

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[24px] font-bold text-fg">Fanlar</h1>
        <Link href="/questions/new" className={cn(pressKey({ tone: "plain", size: "md" }), "font-bold")}>
          <FilePlus /> Savol qo‘shish
        </Link>
      </div>
      <Tabs value={trackId} onChange={setTrackId} options={TRACKS.map((t) => ({ value: t.id, label: SHORT[t.id] ?? t.name }))} />
      <div className="grid gap-4 sm:grid-cols-2">
        {track.subjects.map((sid) => {
          const s = subjectById(sid);
          const st = subjectStats(sid);
          const next = nextTopic(sid);
          return (
            <section key={sid} className="flex flex-col rounded-lg bg-elev p-4">
              <Link href={`/learn/${track.id}/${sid}`} className="-m-2 flex items-center gap-3 rounded-md p-2 hover:bg-hover">
                <span className="grid size-12 shrink-0 place-items-center rounded-md text-[13px] font-bold text-white" style={{ background: s.color }}>{s.short}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[17px] font-bold text-fg">{s.name}</p>
                  <p className="tabular text-[13px] font-semibold text-fg-muted">{st.worked} / {st.topics} mavzu</p>
                </div>
                <ChevronRight className="size-5 shrink-0 text-fg-faint" />
              </Link>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunk-strong">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${st.avg}%` }} />
                </div>
                <span className="tabular text-[15px] font-bold text-fg">{st.avg}%</span>
              </div>
              <Link href={`/practice?topic=${next.id}`} className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "mt-4 h-12 text-[16px] font-bold")}>
                Davom etish
              </Link>
            </section>
          );
        })}
      </div>
    </div>
  );
}
