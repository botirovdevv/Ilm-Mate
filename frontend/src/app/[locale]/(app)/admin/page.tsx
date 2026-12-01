"use client";

import { useMemo, useState } from "react";
import { Save, Search } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Badge, Input, Select, Tabs, Toggle } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { ALL_QUESTIONS, USERS, useReports, type MockUser } from "@/lib/api";
import { ContentTreeEditor } from "@/components/staff/content-tree-editor";
import { cn } from "@/lib/utils";
import { USE_BACKEND } from "@/lib/backend";
import { ServerUsersTable, useAdminServerStats } from "@/components/staff/admin-server";

type Tab = "content" | "users" | "settings";
type Role = MockUser["role"];

const ROLES: { value: Role; label: string }[] = [
  { value: "student", label: "O‘quvchi" },
  { value: "teacher", label: "O‘qituvchi" },
  { value: "moderator", label: "Moderator" },
  { value: "admin", label: "Admin" },
];

/** Deterministic "duels today" figure for the mock dashboard. */
const DUELS_TODAY = USERS.reduce((n, u) => n + (u.ratings.math?.games ?? 0), 0) * 3 + 418;

/** Headline numbers: real mode from /admin/stats (components/staff/admin-server.tsx), mock from the mock DB. */
const useStats: () => { denied: boolean; users: string; duels: string; reports: number } = USE_BACKEND ? useAdminServerStats : useMockStats;
function useMockStats() {
  const reports = useReports();
  return { denied: false, users: nf(USERS.length), duels: nf(DUELS_TODAY), reports: reports.filter((r) => r.status === "open").length };
}

export default function AdminPage() {
  const stats = useStats();
  const [tab, setTab] = useState<Tab>("content");
  const open = stats.reports;

  if (stats.denied) {
    return (
      <div className="mx-auto max-w-[1000px] space-y-4">
        <h1 className="text-[22px] font-bold text-fg">Admin</h1>
        <p className="rounded-lg bg-elev px-4 py-10 text-center text-[15px] text-fg-muted">Bu bo‘lim faqat adminlar uchun.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1000px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">Admin</h1>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        <BigStat label="O‘yinchi" value={stats.users} />
        <BigStat label="Bugun duel" value={stats.duels} />
        <Link href="/mod" className="rounded-lg hover:brightness-110">
          <BigStat label="Shikoyat" value={<span className={cn(open > 0 && "text-bad")}>{open}</span>} />
        </Link>
      </div>
      <section className="rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "content", label: "Kontent", count: ALL_QUESTIONS.length },
            { value: "users", label: "Foydalanuvchilar", count: USE_BACKEND ? undefined : USERS.length },
            { value: "settings", label: "Sozlamalar" },
          ]}
        />
        <div className="py-3">
          {tab === "content" && <ContentTreeEditor />}
          {tab === "users" && (USE_BACKEND ? <ServerUsersTable /> : <UsersTable />)}
          {tab === "settings" && <SystemSettings />}
        </div>
      </section>
    </div>
  );
}

const nf = (n: number) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");

function BigStat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="h-full rounded-lg bg-elev px-3 py-3 text-center sm:py-4">
      <p className="tabular text-[22px] font-bold leading-tight text-fg sm:text-[30px]">{value}</p>
      <p className="text-[12.5px] font-semibold text-fg-muted">{label}</p>
    </div>
  );
}

function UsersTable() {
  const [q, setQ] = useState("");
  const [roles, setRoles] = useState<Record<string, Role>>({});
  const [blocked, setBlocked] = useState<Set<string>>(new Set());

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? USERS.filter((u) => u.name.toLowerCase().includes(s) || u.username.toLowerCase().includes(s) || u.region.toLowerCase().includes(s)) : USERS;
  }, [q]);

  return (
    <div>
      <div className="relative px-4 pb-2">
        <Search className="pointer-events-none absolute left-7 top-[22px] size-4 -translate-y-1/2 text-fg-faint" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish" className="h-11 pl-9" aria-label="Foydalanuvchi qidirish" />
      </div>
      {list.length === 0 ? (
        <p className="px-4 py-8 text-center text-[15px] text-fg-muted">Hech kim topilmadi.</p>
      ) : (
        <ul>
          {list.map((u) => {
            const role = roles[u.id] ?? u.role;
            const isBlocked = blocked.has(u.id);
            return (
              <li key={u.id} className={cn("flex items-center gap-3 px-4 py-2.5", isBlocked && "opacity-60")}>
                <Link href={`/profile/${u.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                  <PlayerAvatar name={u.name} color={u.avatarColor} size={32} className="rounded-md" />
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold text-fg">{u.name}</span>
                      {u.isMe && <Badge tone="brand">Siz</Badge>}
                      {isBlocked && <Badge tone="bad">Blok</Badge>}
                    </span>
                    <span className="hidden truncate text-[12.5px] text-fg-muted sm:block">
                      @{u.username} · {u.region} · {nf(u.xp)} XP
                    </span>
                  </span>
                </Link>
                <Select
                  value={role}
                  aria-label={`${u.name} roli`}
                  className="h-10 w-[112px] shrink-0 text-[13px] sm:w-36"
                  onChange={(e) => {
                    const next = e.target.value as Role;
                    setRoles((r) => ({ ...r, [u.id]: next }));
                    toast.success(`${u.name}: ${ROLES.find((x) => x.value === next)?.label}`);
                  }}
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
                <Toggle
                  checked={isBlocked}
                  label={`${u.name}ni bloklash`}
                  onChange={(v) => {
                    setBlocked((b) => {
                      const n = new Set(b);
                      if (v) n.add(u.id);
                      else n.delete(u.id);
                      return n;
                    });
                    if (v) toast.error(`${u.name} bloklandi`);
                    else toast.success(`${u.name} blokdan chiqarildi`);
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const SETTINGS: { key: "signup" | "ai" | "rated"; label: string; hint: string }[] = [
  { key: "signup", label: "Yangi ro‘yxatdan o‘tish", hint: "O‘chirilsa, faqat taklif havolasi orqali qo‘shilish mumkin" },
  { key: "ai", label: "AI generatsiya", hint: "Notebook va o‘qituvchilar uchun AI savol yaratish" },
  { key: "rated", label: "Rated duellar", hint: "Reytingga ta’sir qiluvchi duellar (texnik ishlar paytida o‘chiring)" },
];

function SystemSettings() {
  const [flags, setFlags] = useState({ signup: true, ai: true, rated: true });
  const [xpLimit, setXpLimit] = useState(1000);
  const [dirty, setDirty] = useState(false);

  return (
    <div>
      <ul>
        {SETTINGS.map((s) => (
          <li key={s.key} title={s.hint} className="flex min-h-14 items-center justify-between gap-4 px-4 py-2">
            <span className="text-[15px] font-semibold text-fg">{s.label}</span>
            <Toggle
              checked={flags[s.key]}
              label={s.label}
              onChange={(v) => {
                setFlags((f) => ({ ...f, [s.key]: v }));
                setDirty(true);
              }}
            />
          </li>
        ))}
        <li className="flex min-h-14 items-center justify-between gap-4 px-4 py-2">
          <span className="text-[15px] font-semibold text-fg">Kunlik XP limiti</span>
          <Input
            type="number"
            min={100}
            step={50}
            value={xpLimit}
            aria-label="Kunlik XP limiti"
            onChange={(e) => {
              setXpLimit(Math.max(0, Number(e.target.value) || 0));
              setDirty(true);
            }}
            className="tabular h-10 w-28 text-right"
          />
        </li>
      </ul>
      <div className="px-4 pt-2">
        <PressKey
          size="xl"
          block
          disabled={!dirty}
          onClick={() => {
            setDirty(false);
            toast.success("Saqlandi");
          }}
        >
          <Save className="!size-5" /> Saqlash
        </PressKey>
      </div>
    </div>
  );
}
