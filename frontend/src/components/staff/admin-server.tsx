"use client";

/**
 * Admin panel pieces on the real backend (/admin, admins only): headline stats (/admin/stats) and the user table
 * (/admin/users: search, platform role, permanent block / unblock through the moderation API).
 */
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Badge, Input, Select, Toggle } from "@/components/kit";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Mod } from "@/lib/api/moderation";
import type { AdminUserRow, PlatformRole } from "@/lib/types/events";
import { cn } from "@/lib/utils";

const ROLES: { value: PlatformRole; label: string }[] = [
  { value: "student", label: "O‘quvchi" },
  { value: "teacher", label: "O‘qituvchi" },
  { value: "moderator", label: "Moderator" },
  { value: "admin", label: "Admin" },
];
const nf = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** Three big numbers (players, duels in the last 24 h, open report targets → /mod). `null` while loading / denied. */
export function useAdminServerStats() {
  const { stats, denied } = Mod.useAdminStatsServer();
  return { denied, users: stats ? nf(stats.users) : "—", duels: stats ? nf(stats.duelsToday) : "—", reports: stats?.openReports ?? 0 };
}

export function ServerUsersTable() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { users, loading } = Mod.useAdminUsersServer(query);

  return (
    <div>
      <div className="relative px-4 pb-2">
        <Search className="pointer-events-none absolute left-7 top-[22px] size-4 -translate-y-1/2 text-fg-faint" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish" className="h-11 pl-9" aria-label="Foydalanuvchi qidirish" />
      </div>
      {loading && users.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">Yuklanmoqda…</p>
      ) : users.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">Hech kim topilmadi.</p>
      ) : (
        <ul>{users.map((u) => <UserRow key={u.id} u={u} />)}</ul>
      )}
    </div>
  );
}

function UserRow({ u }: { u: AdminUserRow }) {
  const [busy, setBusy] = useState(false);
  const role: PlatformRole = u.role === "bot" ? "student" : u.role;
  const go = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
    } catch (e) {
      toast.error(Mod.modErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className={cn("flex items-center gap-3 px-4 py-2.5", u.ban && "opacity-60")}>
      <Link href={`/profile/${u.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <PlayerAvatar name={u.name} color={u.avatarColor} size={32} className="rounded-md" />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-fg">{u.name}</span>
            {u.ban && <Badge tone="bad">Blok</Badge>}
            {u.warnings > 0 && <Badge tone="opp">{u.warnings}!</Badge>}
          </span>
          <span className="hidden truncate text-[12.5px] text-fg-muted sm:block">
            @{u.username} · {u.region ?? "—"} · {nf(u.xp)} XP
          </span>
        </span>
      </Link>
      <Select
        value={role}
        disabled={busy}
        aria-label={`${u.name} roli`}
        className="h-10 w-[112px] shrink-0 text-[13px] sm:w-36"
        onChange={(e) => {
          const next = e.target.value as PlatformRole;
          void go(() => Mod.setUserRole(u.id, next), `${u.name}: ${ROLES.find((x) => x.value === next)?.label}`);
        }}
      >
        {ROLES.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </Select>
      <Toggle
        checked={!!u.ban}
        label={`${u.name}ni bloklash`}
        onChange={(v) =>
          void (v ? go(() => Mod.banUser(u.id, null, "Admin tomonidan bloklandi"), `${u.name} bloklandi`) : go(() => Mod.unbanUser(u.id), `${u.name} blokdan chiqarildi`))
        }
      />
    </li>
  );
}
