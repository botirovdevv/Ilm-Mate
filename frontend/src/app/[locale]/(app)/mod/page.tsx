"use client";

import { useMemo, useState } from "react";
import { Ban, Check, ChevronDown, Clock, Flag, ShieldAlert, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Badge, SubjectDot, Tabs } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { decidePending, questionById, resolveReport, timeAgo, usePending, useReports, userById } from "@/lib/api";
import type { PendingQuestion, Report } from "@/mocks/db/world";
import { cn } from "@/lib/utils";
import { USE_BACKEND } from "@/lib/backend";
import { ServerModeration } from "@/components/staff/moderation-server";

type Tab = "reports" | "queue" | "duels";

/** Real mode: the server queue (components/staff/moderation-server.tsx); mock mode: the local mock queues below. */
export default function ModerationPage() {
  return USE_BACKEND ? <ServerModeration /> : <MockModeration />;
}

/** Compact moderation queues: one-line rows with two action keys. */
function MockModeration() {
  const reports = useReports();
  const pending = usePending();
  const [tab, setTab] = useState<Tab>("reports");
  const open = reports.filter((r) => r.status === "open").length;

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">Moderatsiya</h1>
      <section className="rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "reports", label: "Shikoyatlar", count: open },
            { value: "queue", label: "Savollar", count: pending.length },
            { value: "duels", label: "Duellar", count: SUSPICIOUS.length },
          ]}
        />
        {tab === "reports" && <Reports reports={reports} />}
        {tab === "queue" && <Queue pending={pending} />}
        {tab === "duels" && <SuspiciousDuels />}
      </section>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-4 py-10 text-center text-[15px] text-fg-muted">{text}</p>;
}

/** Green ✓ / grey ✗ pair. */
function Actions({ onOk, onNo, okLabel, noLabel }: { onOk: () => void; onNo: () => void; okLabel: string; noLabel: string }) {
  return (
    <span className="flex shrink-0 gap-2">
      <PressKey size="lg" className="size-11 px-0" aria-label={okLabel} title={okLabel} onClick={onOk}>
        <Check className="!size-5" />
      </PressKey>
      <PressKey tone="plain" size="lg" className="size-11 px-0" aria-label={noLabel} title={noLabel} onClick={onNo}>
        <X className="!size-5" />
      </PressKey>
    </span>
  );
}

const STATUS: Record<Report["status"], { label: string; tone: "opp" | "ok" | "neutral" }> = {
  open: { label: "Ochiq", tone: "opp" },
  resolved: { label: "Hal qilindi", tone: "ok" },
  rejected: { label: "Rad etildi", tone: "neutral" },
};
const TARGET: Record<Report["targetType"], string> = { question: "Savol", user: "Foydalanuvchi", room: "Room" };

function Reports({ reports }: { reports: Report[] }) {
  const [all, setAll] = useState(false);
  const list = useMemo(() => (all ? reports : reports.filter((r) => r.status === "open")), [reports, all]);

  return (
    <div>
      <div className="flex justify-end px-4 pt-1">
        <button onClick={() => setAll((v) => !v)} className="min-h-10 text-[13px] font-bold text-fg-muted hover:text-fg">
          {all ? "Faqat ochiq" : `Hammasi (${reports.length})`}
        </button>
      </div>
      {list.length === 0 ? <Empty text="Ochiq shikoyat yo‘q." /> : <ul>{list.map((r) => <ReportRow key={r.id} r={r} />)}</ul>}
    </div>
  );
}

function ReportRow({ r }: { r: Report }) {
  const [open, setOpen] = useState(false);
  const reporter = userById(r.reporterId);
  const question = r.targetType === "question" ? questionById(r.target) : undefined;
  const user = r.targetType === "user" ? userById(r.target) : undefined;

  const decide = (s: "resolved" | "rejected") => {
    resolveReport(r.id, s);
    toast.success(s === "resolved" ? "Hal qilindi" : "Rad etildi");
  };

  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-2.5">
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
          {user ? (
            <PlayerAvatar name={user.name} color={user.avatarColor} size={32} className="rounded-md" />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-key text-fg-muted"><Flag className="size-4" /></span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-fg">{r.reason}</span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {TARGET[r.targetType]} · {timeAgo(r.at)}
            </span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-fg-muted transition-transform", open && "rotate-180")} />
        </button>
        {r.status === "open" ? (
          <Actions okLabel="Hal qilindi" noLabel="Rad etish" onOk={() => decide("resolved")} onNo={() => decide("rejected")} />
        ) : (
          <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
        )}
      </div>

      {open && (
        <div className="space-y-3 px-4 pb-3">
          <div className="rounded-md bg-black/20 px-3 py-2.5 text-[14px]">
            {r.targetType === "question" ? (
              question ? (
                <MathText className="text-fg">{question.stem}</MathText>
              ) : (
                <span className="text-fg-muted">Savol topilmadi ({r.target})</span>
              )
            ) : r.targetType === "user" ? (
              user ? (
                <Link href={`/profile/${user.username}`} className="font-semibold text-fg hover:underline">@{user.username}</Link>
              ) : (
                <span className="text-fg-muted">Topilmadi</span>
              )
            ) : (
              <span className="text-fg">Room <span className="font-mono font-semibold">{r.target}</span></span>
            )}
            <p className="mt-1 text-[12.5px] text-fg-faint">
              {reporter ? <Link href={`/profile/${reporter.username}`} className="hover:text-fg">{reporter.name}</Link> : "Noma’lum"}
            </p>
          </div>
          {user && r.status === "open" && (
            <div className="grid grid-cols-3 gap-2">
              <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => toast(`${user.name}ga ogohlantirish yuborildi`)}>
                <TriangleAlert /> Ogohlantirish
              </PressKey>
              <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => toast(`${user.name} 7 kunga cheklandi`)}>
                <Clock /> 7 kun
              </PressKey>
              <PressKey tone="danger" size="lg" className="h-11 text-[13px]" onClick={() => toast.error(`${user.name} bloklandi`)}>
                <Ban /> Bloklash
              </PressKey>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

const SOURCE: Record<PendingQuestion["source"], string> = { teacher: "Teacher", ai: "AI", notebook: "Notebook" };

function Queue({ pending }: { pending: PendingQuestion[] }) {
  if (pending.length === 0) return <Empty text="Navbat bo‘sh." />;

  const decide = (p: PendingQuestion, ok: boolean) => {
    decidePending(p.id);
    if (ok) toast.success("Tasdiqlandi");
    else toast("Rad etildi");
  };

  return (
    <ul className="py-1">
      {pending.map((p) => {
        const author = userById(p.authorId);
        return (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
            <SubjectDot subjectId={p.subjectId} className="size-2.5" />
            <span className="min-w-0 flex-1">
              <MathText className="block truncate text-[15px] text-fg">{p.stem}</MathText>
              <span className="block truncate text-[12.5px] text-fg-muted">
                {SOURCE[p.source]} · {p.topic} · {author ? author.name.split(" ")[0] : p.authorId === "system" ? "AI" : "—"} · {timeAgo(p.at)}
              </span>
            </span>
            <Actions okLabel="Tasdiqlash" noLabel="Rad etish" onOk={() => decide(p, true)} onNo={() => decide(p, false)} />
          </li>
        );
      })}
    </ul>
  );
}

const SUSPICIOUS = [
  { id: "d-9f21", userId: "u31", oppId: "u7", signal: "Tab almashtirish", detail: "Bitta duelda 9 marta boshqa oynaga o‘tgan", risk: 82 },
  { id: "d-7c04", userId: "u18", oppId: "u12", signal: "Juda tez to‘g‘ri javoblar", detail: "Qiyin savollarga 10/10 to‘g‘ri, o‘rtacha 1,4 soniya", risk: 74 },
  { id: "d-3a88", userId: "u25", oppId: "u26", signal: "Bir xil qurilma", detail: "Ikki o‘yinchi bir xil qurilma va IP manzildan", risk: 91 },
];

function SuspiciousDuels() {
  return (
    <ul className="py-1">
      {SUSPICIOUS.map((d) => {
        const u = userById(d.userId);
        const opp = userById(d.oppId);
        const Icon = d.signal === "Bir xil qurilma" ? ShieldAlert : Flag;
        return (
          <li key={d.id} className="flex items-center gap-3 px-4 py-2.5" title={d.detail}>
            <span className={cn("tabular grid h-11 w-12 shrink-0 place-items-center rounded-md text-[15px] font-bold", d.risk >= 80 ? "bg-bad-tint text-bad" : "bg-opp-tint text-opp")}>
              {d.risk}%
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-fg">
                <Icon className="size-4 shrink-0 text-fg-muted" />
                <span className="truncate">{d.signal}</span>
              </span>
              <span className="block truncate text-[12.5px] text-fg-muted">
                {u?.name.split(" ")[0] ?? d.userId} vs {opp?.name.split(" ")[0] ?? d.oppId} · {d.id}
              </span>
            </span>
            <Actions
              okLabel="Ko‘rib chiqish"
              noLabel="E’tiborsiz"
              onOk={() => toast(`Duel ${d.id} ko‘rib chiqish navbatiga olindi`)}
              onNo={() => toast(`Duel ${d.id} yopildi`)}
            />
          </li>
        );
      })}
    </ul>
  );
}
