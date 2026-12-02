"use client";

import { Bar as RBar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { MathText } from "@/components/game/math-text";
import { useClassAnalytics, type ClassInfo } from "@/lib/api";
import { Bar, masteryTone } from "./ui";

export function TeacherAnalytics({ cls }: { cls: ClassInfo }) {
  const a = useClassAnalytics(cls.id);
  if (!a) return <p className="px-4 py-8 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;
  const dist = a.ratingBands.map((b) => ({ band: `${b.band}`, count: b.count }));

  return (
    <div className="space-y-5 px-4 pb-1">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-bold text-fg">Topshiriqlar</h3>
        <span className="tabular text-[15px] font-bold text-fg">
          {a.donePct}% <span className="text-[13px] font-semibold text-fg-muted">· {a.assignmentCount} ta{a.avgScore !== null && ` · o‘rtacha ${a.avgScore}%`}</span>
        </span>
      </div>

      {a.weakTopics.length > 0 && (
        <section className="rounded-md bg-bad/10 px-3 py-2.5">
          <h3 className="text-[13px] font-bold text-bad">Zaif mavzular</h3>
          <p className="text-[14px] text-fg">{a.weakTopics.join(", ")}</p>
        </section>
      )}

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
        {a.hardest.length === 0 ? (
          <p className="py-2 text-[14px] text-fg-muted">Hali yetarli javob yo‘q.</p>
        ) : (
          <ul className="-mx-4">
            {a.hardest.map((q) => (
              <li key={q.questionId} className="flex items-center gap-3 px-4 py-2.5">
                <MathText className="line-clamp-2 min-w-0 flex-1 text-[14px] text-fg">{q.stem}</MathText>
                <span className="tabular shrink-0 text-[15px] font-bold text-bad">{q.wrongPct}%</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-[15px] font-bold text-fg">Mavzular</h3>
        {a.topics.length === 0 ? (
          <p className="py-2 text-[14px] text-fg-muted">Topshiriqlar yechilgach mavzular bo‘yicha aniqlik shu yerda chiqadi.</p>
        ) : (
          <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {a.topics.map((t) => (
              <div key={t.topic} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[14px]">
                  <span className="truncate font-semibold text-fg">{t.topic}</span>
                  <span className="tabular shrink-0 font-bold text-fg">
                    {t.accuracy}% <span className="text-[12px] font-semibold text-fg-faint">· {t.answered}</span>
                  </span>
                </div>
                <Bar value={t.accuracy} tone={masteryTone(t.accuracy)} className="bg-sunk-strong" />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
