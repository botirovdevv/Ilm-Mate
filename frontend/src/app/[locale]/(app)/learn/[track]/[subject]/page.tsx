"use client";

import { use } from "react";
import { BookOpen, Dumbbell, NotebookPen, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { EmptyState } from "@/components/kit";
import { nextTopic, subjectStats } from "@/lib/api/learn";
import { SUBJECT_TREE, TRACKS } from "@/mocks/db/content";
import { MasteryBar } from "@/components/learn/mastery";
import { BackLink } from "@/components/learn/keys";
import { cn } from "@/lib/utils";

/** chess.com Learn course page: header card + one key, then minimal topic rows. */
export default function SubjectTreePage({ params }: { params: Promise<{ track: string; subject: string }> }) {
  const { track: trackId, subject: subjectId } = use(params);
  const track = TRACKS.find((t) => t.id === trackId);
  const subject = SUBJECT_TREE.find((s) => s.id === subjectId);

  if (!track || !subject)
    return <EmptyState icon={<BookOpen />} title="Fan topilmadi" action={<Link href="/learn" className={pressKey({ tone: "primary" })}>Fanlar</Link>} />;

  const st = subjectStats(subject.id);
  const next = nextTopic(subject.id);

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      <BackLink href="/learn" label="Fanlar" />

      <section className="space-y-4 rounded-lg bg-elev p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center rounded-md text-[14px] font-bold text-white" style={{ background: subject.color }}>{subject.short}</span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[22px] font-bold leading-tight text-fg">{subject.name}</h1>
            <p className="tabular text-[13px] font-semibold text-fg-muted">{st.worked} / {st.topics} mavzu</p>
          </div>
          <span className="tabular text-[24px] font-bold text-fg">{st.avg}%</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-sunk-strong">
          <div className="h-full rounded-full bg-brand" style={{ width: `${st.avg}%` }} />
        </div>
        <Link href={`/practice?topic=${next.id}`} className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-14")}>
          Davom etish
        </Link>
        <div className="grid grid-cols-2 gap-2">
          <Link href="/play" className={pressKey({ tone: "plain", size: "lg" })}><Swords className="text-[#e8a33d]" /> Duel</Link>
          <Link href="/notebooks" className={pressKey({ tone: "plain", size: "lg" })}><NotebookPen className="text-[#c58af9]" /> Notebook</Link>
        </div>
      </section>

      {subject.sections.map((sec, si) => (
        <section key={sec.id} className="overflow-hidden rounded-lg bg-elev">
          <h2 className="px-4 pb-1 pt-4 text-[16px] font-bold text-fg">{si + 1}. {sec.name}</h2>
          <ul>
            {sec.topics.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{t.name}</span>
                <MasteryBar value={t.mastery} className="w-24 sm:w-40" />
                <Link href={`/practice?topic=${t.id}`} aria-label={`${t.name}: mashq`} className={cn(pressKey({ tone: "plain", size: "lg" }), "size-11 px-0")}>
                  <Dumbbell className="text-brand-text" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
