"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { subjectName } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { removeStudent, teacherErrorText, timeAgo, useClassStudents, type ClassInfo } from "@/lib/api";
import { downloadCsv, slug } from "@/lib/api/staff";
import { CopyButton } from "./ui";
import { cn } from "@/lib/utils";

type SortKey = "rating" | "name" | "score";

/** Student list: compact rows (avatar · name · accuracy · rating). Secondary info only on wider screens. */
export function TeacherStudents({ cls }: { cls: ClassInfo }) {
  const rows = useClassStudents(cls.id);
  const [sort, setSort] = useState<SortKey>("rating");
  const [dir, setDir] = useState<1 | -1>(-1);
  const [now] = useState(() => Date.now());

  const sorted = useMemo(() => {
    const out = [...(rows ?? [])];
    out.sort(
      (a, b) =>
        (sort === "rating" ? a.rating - b.rating : sort === "score" ? (a.avgScore ?? -1) - (b.avgScore ?? -1) : a.user.name.localeCompare(b.user.name)) * dir,
    );
    return out;
  }, [rows, sort, dir]);

  const setSortKey = (k: SortKey) => {
    if (k === sort) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setSort(k);
      setDir(k === "name" ? 1 : -1);
    }
  };

  const exportCsv = () => {
    downloadCsv(`ilm-mate-${slug(cls.name)}.csv`, [
      ["#", "Ism", "Username", `Reyting (${subjectName(cls.subjectId)})`, "Aniqlik %", "O‘rtacha ball %", "Topshirgan", "Oxirgi faollik", "Eng zaif mavzu"],
      ...sorted.map((r, i) => [
        i + 1,
        r.user.name,
        r.user.username,
        r.rating,
        r.accuracy ?? "",
        r.avgScore ?? "",
        r.completed,
        r.lastActive ? timeAgo(r.lastActive, now) : "",
        r.weakestTopic ?? "",
      ]),
    ]);
    toast.success("CSV yuklab olindi");
  };

  const remove = async (userId: string, name: string) => {
    if (!window.confirm(`${name}ni sinfdan chiqarasizmi?`)) return;
    try {
      await removeStudent(cls.id, userId);
      toast.success(`${name} sinfdan chiqarildi`);
    } catch (e) {
      toast.error(teacherErrorText(e));
    }
  };

  const SortIcon = dir === 1 ? ArrowUp : ArrowDown;

  return (
    <div>
      <div className="flex items-center gap-2 px-4 pb-2">
        <CopyButton text={cls.code} label="Qo‘shilish kodini nusxalash" className="h-9" />
        <div className="ml-auto flex items-center gap-1">
          {(["name", "score", "rating"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSortKey(k)}
              className={cn("flex h-9 items-center gap-1 rounded-md px-2.5 text-[13px] font-bold", sort === k ? "bg-black/25 text-fg" : "text-fg-muted hover:text-fg")}
            >
              {k === "name" ? "Ism" : k === "score" ? "Ball" : "Reyting"} {sort === k && <SortIcon className="size-3.5" />}
            </button>
          ))}
          <PressKey tone="plain" size="sm" className="h-9" aria-label="Excel’ga eksport" onClick={exportCsv} disabled={!rows?.length}>
            <Download />
          </PressKey>
        </div>
      </div>

      {!rows ? (
        <p className="px-4 py-8 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">
          Kod: <b className="tabular text-fg">{cls.code}</b>
        </p>
      ) : (
        <ul>
          {sorted.map((r, i) => (
            <li key={r.user.id} className="group flex items-center hover:bg-black/15">
              <Link href={`/profile/${r.user.username}`} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4">
                <span className="tabular w-5 text-[13px] font-bold text-fg-faint">{i + 1}</span>
                <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={32} className="rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-fg">
                    {r.lastActive !== null && now - r.lastActive < 15 * 60_000 && <span className="size-2 shrink-0 rounded-full bg-ok" />}
                    <span className="truncate">{r.user.name}</span>
                  </span>
                  <span className="hidden truncate text-[12.5px] text-fg-muted sm:block">
                    {r.lastActive ? timeAgo(r.lastActive, now) : "—"} · {r.weakestTopic ?? "zaif mavzu yo‘q"}
                    {r.avgScore !== null && ` · ${r.completed} ta, o‘rtacha ${r.avgScore}%`}
                  </span>
                </span>
                <span
                  className={cn(
                    "tabular text-[14px] font-semibold",
                    r.accuracy === null ? "text-fg-faint" : r.accuracy >= 70 ? "text-ok" : r.accuracy < 50 ? "text-bad" : "text-fg-muted",
                  )}
                >
                  {r.accuracy === null ? "—" : `${r.accuracy}%`}
                </span>
                <span className="tabular w-12 text-right text-[15px] font-bold text-fg">{r.rating}</span>
              </Link>
              <button
                type="button"
                aria-label={`${r.user.name}ni sinfdan chiqarish`}
                title="Sinfdan chiqarish"
                onClick={() => void remove(r.user.id, r.user.name)}
                className="grid size-11 shrink-0 place-items-center text-fg-faint hover:text-bad"
              >
                <UserMinus className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
