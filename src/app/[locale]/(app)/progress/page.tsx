"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CalendarDays, Check, Dumbbell, Settings2, Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { Field, Input, Modal, StatCell, StatGrid, SubjectDot, Tabs } from "@/components/kit";
import { NOW, useMe } from "@/lib/api";
import { analytics, topicActivity, topicsSorted } from "@/lib/api/learn";
import { SUBJECT_TREE } from "@/mocks/db/content";
import { MasteryBar, MasteryLegend, masteryLabel, masteryTextCls, masteryTileCls } from "@/components/learn/mastery";
import { DayBars, MiniTrend, TrendLine } from "@/components/learn/charts";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const WEEKDAYS = ["Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma"];
type Tab = "topics" | "plan" | "stats";
type TopicRow = ReturnType<typeof topicsSorted>[number];

/** chess.com stats page: one key-number card with a chart, then tabs. */
export default function ProgressPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("topics");
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [examDate, setExamDate] = useState("2027-06-15");
  const [target, setTarget] = useState("160");
  const [done, setDone] = useState<Record<number, boolean>>({ 0: true });
  const data = useMemo(() => analytics(), []);
  const allTopics = useMemo(() => topicsSorted(), []);

  const selectedTopic = allTopics.find((t) => t.id === selected);
  const daysLeft = Math.max(0, Math.round((Date.parse(examDate) - NOW) / DAY)) || 0;

  const plan = useMemo(() => {
    const weak = allTopics.filter((t) => t.mastery > 0 && t.mastery < 80);
    const fresh = allTopics.filter((t) => t.mastery === 0);
    const picks = [weak[0], weak[1], fresh[0], weak[2], weak[3]].filter(Boolean);
    const intensity = Number(target) >= 170 ? 15 : Number(target) >= 140 ? 10 : 5;
    return picks.map((t, i) => ({
      day: WEEKDAYS[i],
      topic: t,
      task: i === 4 ? `Mock + «${t.name}»` : t.mastery === 0 ? `«${t.name}» · ${intensity} savol` : `«${t.name}» · ${intensity} savol + duel`,
      href: i === 4 ? "/practice?tab=mock" : `/practice?topic=${t.id}`,
    }));
  }, [target, allTopics]);

  const todayIdx = (new Date(NOW).getUTCDay() + 6) % 7; // Monday = 0
  const today = plan[Math.min(todayIdx, plan.length - 1)];
  const doneCount = plan.filter((_, i) => done[i]).length;

  const totals = Object.values(me.ratings).reduce((acc, r) => ({ games: acc.games + r.games, wins: acc.wins + r.wins }), { games: 0, wins: 0 });
  const mastered = allTopics.filter((t) => t.mastery >= 80).length;
  const last = data.weeks[data.weeks.length - 1];
  const delta = last.accuracy - data.weeks[0].accuracy;
  const duels14 = data.days.reduce((s, d) => s + d.duels, 0);

  return (
    <div className="mx-auto max-w-[900px] space-y-5">
      <h1 className="text-[24px] font-bold text-fg">O‘sish</h1>

      {/* Key number + chart */}
      <section className="rounded-lg bg-elev p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[14px] font-semibold text-fg-muted">Aniqlik</p>
            <p className="flex items-baseline gap-2">
              <span className="tabular text-[40px] font-bold leading-tight text-fg">{last.accuracy}%</span>
              <span className={cn("tabular flex items-center text-[16px] font-bold", delta >= 0 ? "text-ok" : "text-bad")}>
                {delta >= 0 ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}
                {Math.abs(delta)}
              </span>
            </p>
          </div>
          <div className="text-right">
            <p className="tabular text-[24px] font-bold leading-tight text-fg">{daysLeft}</p>
            <p className="text-[13px] font-semibold text-fg-muted">kun qoldi</p>
          </div>
        </div>
        <MiniTrend data={data.weeks} dataKey="accuracy" unit="%" className="mt-2 h-28" />
      </section>

      <section className="overflow-hidden rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "topics", label: "Mavzular" },
            { value: "plan", label: "Reja" },
            { value: "stats", label: "Tahlil" },
          ]}
        />

        {tab === "topics" && (
          <div className="space-y-4 p-4">
            {SUBJECT_TREE.map((s) => (
              <div key={s.id}>
                <p className="mb-2 flex items-center gap-2 text-[15px] font-bold text-fg"><SubjectDot subjectId={s.id} />{s.name}</p>
                <div className="flex flex-wrap gap-1.5">
                  {s.sections.flatMap((sec) => sec.topics).map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setSelected(t.id)}
                      className={cn("inline-flex h-10 items-center gap-1.5 rounded-md border px-3 text-[13.5px] font-semibold", masteryTileCls(t.mastery))}
                    >
                      <span className="text-fg">{t.name}</span>
                      <span className="tabular font-bold">{t.mastery || "—"}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <MasteryLegend />
          </div>
        )}

        {tab === "plan" && (
          <div>
            <div className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[15px] font-bold text-fg">Bugun</p>
                <button onClick={() => setSettings(true)} className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15" aria-label="Reja sozlamalari">
                  <Settings2 className="size-5" />
                </button>
              </div>
              <p className="text-[17px] font-bold text-fg">{today ? today.task : "Dam olish kuni"}</p>
              <Link href={today?.href ?? "/practice?tab=daily"} className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-14")}>
                Boshlash
              </Link>
            </div>
            <p className="flex items-center justify-between px-4 py-2 text-[13px] font-semibold text-fg-muted">
              <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-4" /> Shu hafta</span>
              <span className="tabular">{doneCount} / {plan.length}</span>
            </p>
            <ul>
              {plan.map((p, i) => (
                <li key={i} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                  <button
                    role="checkbox"
                    aria-checked={!!done[i]}
                    aria-label={p.task}
                    onClick={() => setDone((d) => ({ ...d, [i]: !d[i] }))}
                    className={cn("grid size-6 shrink-0 place-items-center rounded border-2", done[i] ? "border-ok bg-ok text-white" : "border-line-strong")}
                  >
                    {done[i] && <Check className="size-4" strokeWidth={3} />}
                  </button>
                  <Link href={p.href} className={cn("min-w-0 flex-1 truncate text-[15px] font-semibold", done[i] ? "text-fg-muted line-through" : "text-fg")}>{p.task}</Link>
                  <span className="text-[12.5px] text-fg-faint">{p.day.slice(0, 3)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {tab === "stats" && (
          <div className="space-y-3 p-4">
            <StatGrid className="grid-cols-2 sm:grid-cols-4">
              <StatCell label="Duellar" value={totals.games} sub={`${Math.round((totals.wins / Math.max(1, totals.games)) * 100)}% g‘alaba`} />
              <StatCell label="O‘zlashtirilgan" value={`${mastered} / ${allTopics.length}`} />
              <StatCell label="Javob vaqti" value={`${last.time} s`} />
              <StatCell label="14 kun" value={`${duels14}`} sub="duel" />
            </StatGrid>
            <div className="grid gap-3 md:grid-cols-2">
              <DayBars title="Kunlik duellar" data={data.days} value={`${duels14}`} />
              <TrendLine title="Javob vaqti" data={data.weeks} dataKey="time" unit=" s" color="var(--info)" value={`${last.time} s`} />
            </div>
            <ul className="rounded-lg bg-black/15">
              {SUBJECT_TREE.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <SubjectDot subjectId={s.id} />
                  <span className="flex-1 text-[15px] font-semibold text-fg">{s.name}</span>
                  <span className="tabular text-[15px] font-bold text-fg">{me.ratings[s.id].rating}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <Modal open={!!selectedTopic} onClose={() => setSelected(null)} title={selectedTopic?.name ?? ""}>
        {selectedTopic && <TopicDetail topic={selectedTopic} />}
      </Modal>

      <Modal open={settings} onClose={() => setSettings(false)} title="Reja" footer={<PressKey onClick={() => setSettings(false)}>Saqlash</PressKey>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Imtihon sanasi">
            <Input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
          </Field>
          <Field label="Maqsad bali">
            <Input type="number" min={50} max={189} value={target} onChange={(e) => setTarget(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function TopicDetail({ topic }: { topic: TopicRow }) {
  const act = topicActivity(topic);
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-[14px] text-fg-muted">
        <SubjectDot subjectId={topic.subjectId} />{topic.section} · <span className={cn("font-semibold", masteryTextCls(topic.mastery))}>{masteryLabel(topic.mastery)}</span>
      </p>
      <MasteryBar value={topic.mastery} />
      <div className="grid grid-cols-3 gap-2 text-center">
        {[["Aniqlik", act.attempts ? `${act.accuracy}%` : "—"], ["Ishlangan", `${act.attempts}`], ["Bazada", `${topic.questions}`]].map(([l, v]) => (
          <div key={l} className="rounded-md bg-black/20 py-2.5">
            <p className="tabular text-[18px] font-bold text-fg">{v}</p>
            <p className="text-[12px] text-fg-muted">{l}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Link href={`/practice?topic=${topic.id}`} className={pressKey({ tone: "primary", size: "lg" })}><Dumbbell /> Mashq</Link>
        <Link href="/play" className={pressKey({ tone: "plain", size: "lg" })}><Swords /> Duel</Link>
      </div>
    </div>
  );
}
