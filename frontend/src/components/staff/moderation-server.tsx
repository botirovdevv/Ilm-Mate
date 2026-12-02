"use client";

/**
 * Moderation queue on the real backend (/mod, moderators + admins): reports grouped by target, anti-cheat flagged
 * duels, pending questions and the audit log. Same compact one-line rows as the mock page; a row expands to the
 * evidence and the actions (dismiss, remove, warn, 7-day ban, permanent ban).
 */
import { useState } from "react";
import { Ban, Check, ChevronDown, Clock, Flag, MessageSquare, ShieldAlert, Trash2, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Badge, SubjectDot, Tabs, subjectName } from "@/components/kit";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { timeAgo } from "@/lib/api";
import { Mod } from "@/lib/api/moderation";
import type { IntegrityReason, ModFlaggedDuel, ModLogEntry, ModPendingQuestion, ModReportItem, ModUserRef, ReportTargetType } from "@/lib/types/events";
import { cn } from "@/lib/utils";

type Tab = "reports" | "queue" | "rooms" | "duels" | "log";

export function ServerModeration() {
  const { summary, denied } = Mod.useModSummaryServer();
  const [tab, setTab] = useState<Tab>("reports");

  if (denied) {
    return (
      <div className="mx-auto max-w-[900px] space-y-4">
        <h1 className="text-[22px] font-bold text-fg">Moderatsiya</h1>
        <p className="rounded-lg bg-elev px-4 py-10 text-center text-[15px] text-fg-muted">Bu bo‘lim faqat moderator va adminlar uchun.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <h1 className="text-[22px] font-bold text-fg">Moderatsiya</h1>
      {!!summary?.urgent && (
        <button onClick={() => setTab("reports")} className="flex w-full items-center gap-2 rounded-lg bg-bad px-4 py-3 text-left text-[15px] font-bold text-white">
          <TriangleAlert className="size-5 shrink-0" /> {summary.urgent} ta shoshilinch shikoyat (bolalar xavfsizligi) — birinchi ko‘rib chiqing
        </button>
      )}
      <section className="rounded-lg bg-elev">
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "reports", label: "Shikoyatlar", count: summary?.reports },
            { value: "queue", label: "Savollar", count: summary?.pending },
            { value: "rooms", label: "Xonalar", count: summary?.rooms },
            { value: "duels", label: "Duellar", count: summary?.flagged },
            { value: "log", label: "Jurnal" },
          ]}
        />
        {tab === "reports" && <Reports />}
        {tab === "queue" && <Queue />}
        {tab === "rooms" && <PendingRooms />}
        {tab === "duels" && <Duels />}
        {tab === "log" && <Log />}
      </section>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-4 py-10 text-center text-[15px] text-fg-muted">{text}</p>;
}

/** Runs a moderator action with a toast for success / the server's error. */
async function run(fn: () => Promise<unknown>, ok: string) {
  try {
    await fn();
    toast.success(ok);
  } catch (e) {
    toast.error(Mod.modErrorText(e));
  }
}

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

const TARGET: Record<ReportTargetType, string> = { question: "Savol", user: "Foydalanuvchi", room: "Room", message: "Xabar", room_message: "Xona chati", post: "Post", comment: "Izoh" };
const STATUS: Record<ModReportItem["status"], { label: string; tone: "opp" | "ok" | "neutral" }> = {
  open: { label: "Ochiq", tone: "opp" },
  resolved: { label: "Hal qilindi", tone: "ok" },
  rejected: { label: "Rad etildi", tone: "neutral" },
};
const ACTION: Record<string, string> = { dismiss: "rad etildi", remove: "o‘chirildi", warn: "ogohlantirildi", ban: "bloklandi" };

const banLabel = (u: ModUserRef) => (u.ban ? (u.ban.until ? `Blok: ${new Date(u.ban.until).toLocaleDateString("uz-UZ")} gacha` : "Blok: muddatsiz") : null);

function UserLine({ u }: { u: ModUserRef }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Link href={`/profile/${u.username}`} className="font-semibold text-fg hover:underline">@{u.username}</Link>
      {u.role === "moderator" || u.role === "admin" ? <Badge tone="info">{u.role}</Badge> : null}
      {u.warnings > 0 && <Badge tone="opp">{u.warnings} ogohlantirish</Badge>}
      {u.ban && <Badge tone="bad">{banLabel(u)}</Badge>}
    </span>
  );
}

function Reports() {
  const [all, setAll] = useState(false);
  const { items, loading } = Mod.useModReportsServer(all ? "all" : "open");
  return (
    <div>
      <div className="flex justify-end px-4 pt-1">
        <button onClick={() => setAll((v) => !v)} className="min-h-10 text-[13px] font-bold text-fg-muted hover:text-fg">
          {all ? "Faqat ochiq" : "Hammasi"}
        </button>
      </div>
      {loading ? <Empty text="Yuklanmoqda…" /> : items.length === 0 ? <Empty text="Ochiq shikoyat yo‘q." /> : <ul>{items.map((r) => <ReportRow key={r.key} r={r} />)}</ul>}
    </div>
  );
}

function ReportRow({ r }: { r: ModReportItem }) {
  const [open, setOpen] = useState(false);
  const target = { targetType: r.targetType, targetId: r.targetId };
  const reason = r.reasons[0]?.reason ?? "";
  const act = (action: "dismiss" | "remove" | "warn" | "ban", days?: number | null, removeContent?: boolean) =>
    run(() => Mod.actOnReports({ ...target, action, days, removeContent, note: reason }), `Shikoyat ${ACTION[action]}`);
  const removable = r.targetType !== "user" && !r.removed;

  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-2.5">
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
          {r.targetType === "user" && r.user ? (
            <PlayerAvatar name={r.user.name} color={r.user.avatarColor} size={32} className="rounded-md" />
          ) : (
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-key text-fg-muted">
              {r.targetType === "message" ? <MessageSquare className="size-4" /> : <Flag className="size-4" />}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-fg">
              {r.severity === "high" && <Badge tone="bad">Shoshilinch</Badge>}
              <span className="truncate">{reason}</span>
              {r.count > 1 && <Badge tone="bad">×{r.count}</Badge>}
            </span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {TARGET[r.targetType]}
              {r.user ? ` · @${r.user.username}` : ""} · {timeAgo(r.lastAt)}
              {r.status === "open" && Date.now() - r.firstAt > 24 * 3600_000 && <span className="font-semibold text-bad"> · 24 soatdan ortiq kutmoqda</span>}
            </span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-fg-muted transition-transform", open && "rotate-180")} />
        </button>
        {r.status === "open" ? (
          <Actions okLabel={removable ? "O‘chirish" : "Ogohlantirish"} noLabel="Rad etish" onOk={() => (removable ? act("remove") : act("warn"))} onNo={() => act("dismiss")} />
        ) : (
          <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
        )}
      </div>

      {open && (
        <div className="space-y-3 px-4 pb-3">
          <div className="space-y-2 rounded-md bg-black/20 px-3 py-2.5 text-[14px]">
            {r.question ? (
              <>
                <MathText className="text-fg">{r.question.stem}</MathText>
                <ul className="space-y-0.5 text-[13px]">
                  {r.question.options.map((o) => (
                    <li key={o.id} className={cn("flex gap-1.5", r.question!.correctAnswer.includes(o.id) ? "font-semibold text-ok" : "text-fg-muted")}>
                      <span className="uppercase">{o.id})</span> <MathText>{o.text}</MathText>
                    </li>
                  ))}
                </ul>
                <p className="text-[12.5px] text-fg-faint">
                  {subjectName(r.question.subjectId)} · {r.question.topic} · {r.question.reportCount} shikoyat
                  {r.question.reportCount >= 3 && r.question.status === "approved" ? " · duellardan olingan" : ""}
                </p>
              </>
            ) : r.text !== undefined ? (
              <p className="whitespace-pre-wrap text-fg">{r.text}</p>
            ) : null}
            {r.lines && r.lines.length > 0 && (
              <ul className="space-y-1 border-l-2 border-line pl-2.5 text-[13px]">
                {r.lines.map((l, i) => (
                  <li key={i} className="text-fg">
                    {l.text} <span className="text-fg-faint">· {timeAgo(l.at)}</span>
                  </li>
                ))}
              </ul>
            )}
            {r.user && (
              <p className="text-[13px] text-fg-muted">
                {r.targetType === "user" ? "Foydalanuvchi: " : r.targetType === "room" ? "Host: " : "Muallif: "}
                <UserLine u={r.user} />
              </p>
            )}
            {r.removed && <Badge tone="neutral">Kontent o‘chirilgan</Badge>}
            <p className="text-[12.5px] text-fg-faint">
              {r.reasons.map((x) => `${x.reason}${x.count > 1 ? ` ×${x.count}` : ""}`).join(" · ")}
              {" — "}
              {r.reporters.map((u) => u.name.split(" ")[0]).join(", ")}
              {r.href && (
                <>
                  {" · "}
                  <Link href={r.href} className="font-semibold hover:text-fg">Ochish</Link>
                </>
              )}
            </p>
            {r.status !== "open" && r.resolvedBy && (
              <p className="text-[12.5px] text-fg-faint">
                {r.resolvedBy.name.split(" ")[0]}: {ACTION[r.action ?? ""] ?? r.action} · {r.resolvedAt ? timeAgo(r.resolvedAt) : ""}
              </p>
            )}
          </div>
          {r.status === "open" && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {removable && (
                <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => act("remove")}>
                  <Trash2 /> O‘chirish
                </PressKey>
              )}
              {r.user && (
                <>
                  <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => act("warn", undefined, removable)}>
                    <TriangleAlert /> Ogohlantirish
                  </PressKey>
                  <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => act("ban", 7, removable)}>
                    <Clock /> 7 kun
                  </PressKey>
                  <PressKey
                    tone="danger"
                    size="lg"
                    className="h-11 text-[13px]"
                    onClick={() => window.confirm(`@${r.user!.username} muddatsiz bloklansinmi?`) && act("ban", null, removable)}
                  >
                    <Ban /> Bloklash
                  </PressKey>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

const ORIGIN: Record<string, string> = { community: "Hamjamiyat", verified: "O‘qituvchi", ai: "AI" };
const SOURCE: Record<string, string> = { teacher: "Teacher", ai: "AI", notebook: "Notebook", platform: "Platforma" };

function Queue() {
  const { items, loading } = Mod.usePendingQuestionsServer();
  if (loading) return <Empty text="Yuklanmoqda…" />;
  if (items.length === 0) return <Empty text="Navbat bo‘sh." />;
  return (
    <ul className="py-1">
      {items.map((p) => (
        <PendingRow key={p.id} p={p} />
      ))}
    </ul>
  );
}

function PendingRow({ p }: { p: ModPendingQuestion }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-2.5">
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
          <SubjectDot subjectId={p.subjectId} className="size-2.5" />
          <span className="min-w-0 flex-1">
            <MathText className="block truncate text-[15px] text-fg">{p.stem}</MathText>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {ORIGIN[p.origin] ?? SOURCE[p.source] ?? p.source} · {p.topic} · {p.author ? `@${p.author.username}` : "AI"} · {timeAgo(p.at)}
            </span>
          </span>
        </button>
        <Actions
          okLabel="Tasdiqlash"
          noLabel="Rad etish"
          onOk={() => run(() => Mod.decideQuestion(p.id, true), "Tasdiqlandi")}
          onNo={() => {
            const note = window.prompt("Rad etish sababi (muallifga yuboriladi):", "Javob noto‘g‘ri yoki savol tushunarsiz")?.trim();
            if (note === undefined) return;
            void run(() => Mod.decideQuestion(p.id, false, note ? { note } : {}), "Rad etildi");
          }}
        />
      </div>
      {open && (
        <div className="mx-4 mb-3 space-y-2 rounded-md bg-black/20 px-3 py-2.5 text-[13px]">
          <MathText className="text-[14px] text-fg">{p.stem}</MathText>
          <ul className="space-y-0.5">
            {p.options.map((o) => (
              <li key={o.id} className={cn("flex gap-1.5", p.correctAnswer.includes(o.id) ? "font-semibold text-ok" : "text-fg-muted")}>
                <span className="uppercase">{o.id})</span> <MathText>{o.text}</MathText>
              </li>
            ))}
          </ul>
          {p.explanation && <MathText className="text-fg-muted">{p.explanation}</MathText>}
          <p className="text-fg-faint">
            Litsenziya: <b className="text-fg-muted">{p.license}</b>
            {p.sourceName && <> · Manba: {p.sourceUrl ? <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline">{p.sourceName}</a> : p.sourceName}</>}
          </p>
        </div>
      )}
    </li>
  );
}

function PendingRooms() {
  const { items, loading } = Mod.usePendingRoomsServer();
  if (loading) return <Empty text="Yuklanmoqda…" />;
  if (items.length === 0) return <Empty text="Tasdiqlanishi kerak bo‘lgan xona yo‘q." />;
  return (
    <ul className="py-1">
      {items.map((r) => (
        <li key={r.code} className="flex items-center gap-3 px-4 py-2.5">
          <Link href={`/rooms/${r.code}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
            <SubjectDot subjectId={r.subjectId} className="size-2.5" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold text-fg">{r.name}</span>
              <span className="block truncate text-[12.5px] text-fg-muted">
                {subjectName(r.subjectId)}{r.topic ? ` · ${r.topic}` : ""} · @{r.host.username} · {timeAgo(r.createdAt)}
              </span>
            </span>
          </Link>
          <Actions okLabel="Tasdiqlash" noLabel="Rad etish" onOk={() => run(() => Mod.decideRoom(r.code, true), "Xona tasdiqlandi")} onNo={() => run(() => Mod.decideRoom(r.code, false), "Xona ro‘yxatga qo‘yilmadi")} />
        </li>
      ))}
    </ul>
  );
}

const REASON: Record<IntegrityReason, string> = {
  fast_correct: "Juda tez to‘g‘ri javoblar",
  accuracy_vs_rating: "Reytingdan baland aniqlik",
  tab_switches: "Tab almashtirish",
};

function Duels() {
  const { items, loading } = Mod.useFlaggedDuelsServer();
  if (loading) return <Empty text="Yuklanmoqda…" />;
  if (items.length === 0) return <Empty text="Shubhali duel yo‘q." />;
  return (
    <ul className="py-1">
      {items.map((d) => (
        <DuelRow key={`${d.duelId}:${d.user.id}`} d={d} />
      ))}
    </ul>
  );
}

function DuelRow({ d }: { d: ModFlaggedDuel }) {
  const [open, setOpen] = useState(false);
  const act = (action: "dismiss" | "warn" | "ban", days?: number | null) =>
    run(() => Mod.actOnFlag(d.duelId, d.user.id, { action, days }), action === "dismiss" ? "Yopildi" : action === "warn" ? "Ogohlantirildi" : "Bloklandi");
  const detail = [
    `${d.correct}/${d.answered} to‘g‘ri`,
    d.avgCorrectMs !== null ? `o‘rtacha ${(d.avgCorrectMs / 1000).toFixed(1).replace(".", ",")} s` : null,
    d.tabSwitches ? `${d.tabSwitches} marta boshqa oyna` : null,
    d.otherFlags ? `yana ${d.otherFlags} ta belgilangan duel` : null,
  ].filter(Boolean);
  return (
    <li>
      <div className="flex items-center gap-3 px-4 py-2.5" title={detail.join(" · ")}>
        <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cn("tabular grid h-11 w-12 shrink-0 place-items-center rounded-md text-[15px] font-bold", d.risk >= 80 ? "bg-bad-tint text-bad" : "bg-opp-tint text-opp")}>
            {d.risk}%
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold text-fg">
              <ShieldAlert className="size-4 shrink-0 text-fg-muted" />
              <span className="truncate">{d.reasons.map((r) => REASON[r] ?? r).join(", ")}</span>
            </span>
            <span className="block truncate text-[12.5px] text-fg-muted">
              {d.user.name.split(" ")[0]} vs {d.opponent.name.split(" ")[0]} · {subjectName(d.subjectId)} · {timeAgo(d.at)}
            </span>
          </span>
        </button>
        <Actions okLabel="Ogohlantirish" noLabel="E’tiborsiz" onOk={() => act("warn")} onNo={() => act("dismiss")} />
      </div>
      {open && (
        <div className="space-y-3 px-4 pb-3">
          <div className="space-y-1 rounded-md bg-black/20 px-3 py-2.5 text-[13.5px] text-fg-muted">
            <p><UserLine u={d.user} /></p>
            <p>{detail.join(" · ")}</p>
            <p>
              {d.rated ? "Rated" : "Unrated"} · {d.mode} · {d.outcome === "win" ? "yutgan" : d.outcome === "loss" ? "yutqazgan" : "durang"} ·{" "}
              <Link href={`/duel/${d.duelId}/review`} className="font-semibold hover:text-fg">Duelni ko‘rish</Link>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <PressKey tone="plain" size="lg" className="h-11 text-[13px]" onClick={() => act("ban", 7)}>
              <Clock /> 7 kun
            </PressKey>
            <PressKey tone="danger" size="lg" className="h-11 text-[13px]" onClick={() => window.confirm(`@${d.user.username} muddatsiz bloklansinmi?`) && act("ban", null)}>
              <Ban /> Bloklash
            </PressKey>
          </div>
        </div>
      )}
    </li>
  );
}

const LOG_LABEL: Record<string, string> = {
  "report.dismiss": "shikoyatni rad etdi",
  "report.remove": "kontentni o‘chirdi",
  "report.warn": "shikoyat bo‘yicha ogohlantirdi",
  "report.ban": "shikoyat bo‘yicha blokladi",
  "user.warn": "ogohlantirdi",
  "user.ban": "blokladi",
  "user.unban": "blokdan chiqardi",
  "duel.dismiss": "duel belgisini yopdi",
  "duel.warn": "duel uchun ogohlantirdi",
  "duel.ban": "duel uchun blokladi",
  "question.approve": "savolni tasdiqladi",
  "question.reject": "savolni rad etdi",
  "role.set": "rolini o‘zgartirdi",
};

function Log() {
  const { items, loading } = Mod.useModLogServer();
  const list = items;
  if (loading) return <Empty text="Yuklanmoqda…" />;
  if (list.length === 0) return <Empty text="Jurnal bo‘sh." />;
  return (
    <ul className="py-1">
      {list.map((l) => (
        <LogRow key={l.id} l={l} />
      ))}
    </ul>
  );
}

function LogRow({ l }: { l: ModLogEntry }) {
  const extra =
    l.action === "role.set"
      ? `${String(l.details.from)} → ${String(l.details.to)}`
      : l.action.endsWith(".ban")
        ? l.details.days
          ? `${String(l.details.days)} kun`
          : "muddatsiz"
        : typeof l.details.reason === "string"
          ? l.details.reason
          : "";
  return (
    <li className="flex items-center gap-3 px-4 py-2 text-[14px]">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-fg">
          <b>{l.actor ? l.actor.name.split(" ")[0] : "CLI"}</b> {LOG_LABEL[l.action] ?? l.action}
          {l.user ? (
            <>
              {" "}
              <Link href={`/profile/${l.user.username}`} className="font-semibold hover:underline">@{l.user.username}</Link>
            </>
          ) : null}
        </span>
        <span className="block truncate text-[12.5px] text-fg-muted">
          {l.targetType}
          {extra ? ` · ${extra}` : ""} · {timeAgo(l.at)}
        </span>
      </span>
    </li>
  );
}
