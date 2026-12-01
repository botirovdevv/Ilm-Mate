"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { subjectName } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { userById } from "@/lib/api";
import { downloadCsv, slug, studentRow } from "@/lib/api/staff";
import type { SchoolClass } from "@/mocks/db/world";
import { CopyButton } from "./ui";
import { cn } from "@/lib/utils";

type SortKey = "rating" | "name";

export function useClassStudents(cls: SchoolClass) {
  return useMemo(
    () => cls.studentIds.map((id) => userById(id)).filter((u) => !!u).map((u) => studentRow(u, cls.subjectId)),
    [cls],
  );
}

/** Student list: compact rows (avatar · name · accuracy · rating). Secondary info only on wider screens. */
export function TeacherStudents({ cls }: { cls: SchoolClass }) {
  const rows = useClassStudents(cls);
  const [sort, setSort] = useState<SortKey>("rating");
  const [dir, setDir] = useState<1 | -1>(-1);

  const sorted = useMemo(() => {
    const out = [...rows];
    out.sort((a, b) => (sort === "rating" ? a.rating - b.rating : a.user.name.localeCompare(b.user.name)) * dir);
    return out;
  }, [rows, sort, dir]);

  const setSortKey = (k: SortKey) => {
    if (k === sort) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setSort(k);
      setDir(k === "rating" ? -1 : 1);
    }
  };

  const exportCsv = () => {
    downloadCsv(`ilm-mate-${slug(cls.name)}.csv`, [
      ["#", "Ism", "Username", `Reyting (${subjectName(cls.subjectId)})`, "Aniqlik %", "Oxirgi faollik", "Eng zaif mavzu"],
      ...sorted.map((r, i) => [i + 1, r.user.name, r.user.username, r.rating, r.accuracy, r.lastActive, r.weakest]),
    ]);
    toast.success("CSV yuklab olindi");
  };

  const SortIcon = dir === 1 ? ArrowUp : ArrowDown;

  return (
    <div>
      <div className="flex items-center gap-2 px-4 pb-2">
        <CopyButton text={cls.code} label="Qo‘shilish kodini nusxalash" className="h-9" />
        <div className="ml-auto flex items-center gap-1">
          {(["name", "rating"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setSortKey(k)}
              className={cn("flex h-9 items-center gap-1 rounded-md px-2.5 text-[13px] font-bold", sort === k ? "bg-black/25 text-fg" : "text-fg-muted hover:text-fg")}
            >
              {k === "name" ? "Ism" : "Reyting"} {sort === k && <SortIcon className="size-3.5" />}
            </button>
          ))}
          <PressKey tone="plain" size="sm" className="h-9" aria-label="Excel’ga eksport" onClick={exportCsv} disabled={rows.length === 0}>
            <Download />
          </PressKey>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">
          Kod: <b className="tabular text-fg">{cls.code}</b>
        </p>
      ) : (
        <ul>
          {sorted.map((r, i) => (
            <li key={r.user.id}>
              <Link href={`/profile/${r.user.username}`} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                <span className="tabular w-5 text-[13px] font-bold text-fg-faint">{i + 1}</span>
                <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={32} className="rounded-md" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-fg">
                    {r.lastActiveRank === 0 && <span className="size-2 shrink-0 rounded-full bg-ok" />}
                    <span className="truncate">{r.user.name}</span>
                  </span>
                  <span className="hidden truncate text-[12.5px] text-fg-muted sm:block">
                    {r.lastActive} · {r.weakest}
                  </span>
                </span>
                <span className={cn("tabular text-[14px] font-semibold", r.accuracy >= 70 ? "text-ok" : r.accuracy < 50 ? "text-bad" : "text-fg-muted")}>{r.accuracy}%</span>
                <span className="tabular w-12 text-right text-[15px] font-bold text-fg">{r.rating}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
