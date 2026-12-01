"use client";

import { useMemo } from "react";
import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MathText } from "@/components/game/math-text";
import { useAssignments } from "@/lib/api";
import { classTopicMastery, hardestQuestions } from "@/lib/api/staff";
import type { SchoolClass } from "@/mocks/db/world";
import { useClassStudents } from "./teacher-students";
import { Bar, masteryTone } from "./ui";

export function TeacherAnalytics({ cls }: { cls: SchoolClass }) {
  const rows = useClassStudents(cls);
  const assignments = useAssignments();

  const stats = useMemo(() => {
    const n = rows.length || 1;
    const avgRating = Math.round(rows.reduce((s, r) => s + r.rating, 0) / n);
    const avgAcc = Math.round(rows.reduce((s, r) => s + r.accuracy, 0) / n);
    const active = rows.filter((r) => r.activeThisWeek).length;
    const mine = assignments.filter((a) => a.classId === cls.id);
    const slots = mine.length * cls.studentIds.length;
    const done = mine.reduce((s, a) => s + a.doneIds.filter((id) => cls.studentIds.includes(id)).length, 0);
    return { avgRating: rows.length ? avgRating : 0, avgAcc: rows.length ? avgAcc : 0, active, donePct: slots ? Math.round((done / slots) * 100) : 0, tasks: mine.length };
  }, [rows, assignments, cls]);

  const dist = useMemo(() => {
    const buckets = new Map<number, number>();
    for (let b = 1000; b <= 1800; b += 100) buckets.set(b, 0);
    for (const r of rows) {
      const b = Math.max(1000, Math.min(1800, Math.floor(r.rating / 100) * 100));
      buckets.set(b, (buckets.get(b) ?? 0) + 1);
    }
    return [...buckets].map(([b, count]) => ({ band: `${b}`, count }));
  }, [rows]);

  const hardest = useMemo(() => hardestQuestions(cls.subjectId, cls.id), [cls]);
  const mastery = useMemo(() => classTopicMastery(cls.subjectId, cls.id), [cls]);

  return (
    <div className="space-y-5 px-4 pb-1">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-bold text-fg">Topshiriqlar</h3>
        <span className="tabular text-[15px] font-bold text-fg">
          {stats.donePct}% <span className="text-[13px] font-semibold text-fg-muted">· {stats.tasks} ta</span>
        </span>
      </div>

      <section>
        <h3 className="mb-2 text-[15px] font-bold text-fg">Reyting taqsimoti</h3>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dist} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="band" tick={{ fill: "var(--fg-faint)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis allowDecimals={false} tick={{ fill: "var(--fg-faint)", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "var(--subtle)" }}
                contentStyle={{ background: "var(--elev)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, color: "var(--fg)" }}
                formatter={(v) => [v, "O‘quvchi"]}
                labelFormatter={(l) => `${l}–${Number(l) + 99}`}
              />
              <RBar dataKey="count" fill="var(--brand)" radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section>
        <h3 className="mb-1 text-[15px] font-bold text-fg">Eng qiyin savollar</h3>
        <ul className="-mx-4">
          {hardest.map(({ question, wrong }) => (
            <li key={question.id} className="flex items-center gap-3 px-4 py-2.5">
              <MathText className="line-clamp-2 min-w-0 flex-1 text-[14px] text-fg">{question.stem}</MathText>
              <span className="tabular shrink-0 text-[15px] font-bold text-bad">{wrong}%</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-bold text-fg">Mavzular</h3>
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {mastery.map((t) => (
            <div key={t.name} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[14px]">
                <span className="truncate font-semibold text-fg">{t.name}</span>
                <span className="tabular shrink-0 font-bold text-fg">{t.mastery}%</span>
              </div>
              <Bar value={t.mastery} tone={masteryTone(t.mastery)} className="bg-black/30" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
