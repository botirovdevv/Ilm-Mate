"use client";

/**
 * Daily (async) duels on the real backend: list (active / finished), create (friend by username or a
 * random opponent) and the play screen. The server serves one question at a time and owns the timer;
 * correctness is revealed only on the Result / Review pages once both players are done.
 */
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { BellRing, Clock, Plus, Shuffle, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { ResultChip } from "@/components/game/rating";
import { MathText } from "@/components/game/math-text";
import { TimeBar } from "@/components/game/time-bar";
import { Field, Input, Modal, SubjectDot, SubjectSelect, Tabs, Toggle, subjectName } from "@/components/kit";
import { EmptyLine, TitleRow } from "@/components/social/ui";
import { ApiError } from "@/lib/backend";
import { timeUntil } from "@/lib/api";
import {
  answerDaily, createDailyDuel, dailyErrorText, dailyFocusLost, nextDailyQuestion, remindDailyDuel, resignDaily, useDailyServer, useRefreshDaily,
} from "@/lib/api/daily";
import type { DailyDuelInfo, DailyNextResponse } from "@/lib/types/events";
import { cn } from "@/lib/utils";

type Tab = "active" | "done";
const fmt = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

export function DailyDuelsServer() {
  const [tab, setTab] = useState<Tab>("active");
  const [playing, setPlaying] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const active = useDailyServer("active");
  const done = useDailyServer("done");
  const refresh = useRefreshDaily();

  if (playing) {
    return (
      <DailyPlay
        duelId={playing}
        onExit={() => {
          setPlaying(null);
          void refresh();
        }}
      />
    );
  }

  const list = tab === "active" ? active.list : done.list;
  const loading = tab === "active" ? active.isLoading : done.isLoading;

  return (
    <div className="mx-auto max-w-[760px] space-y-4">
      <TitleRow
        title="Kunlik duellar"
        action={
          <PressKey tone="plain" size="lg" className="px-3.5" aria-label="Yangi kunlik duel" onClick={() => setCreating(true)}>
            <Plus className="!size-5" />
          </PressKey>
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "active", label: "Joriy", count: active.list.length },
          { value: "done", label: "Tugagan", count: done.list.length },
        ]}
      />
      <ul className="rounded-lg bg-elev py-1">
        {loading ? (
          <li className="px-4 py-10 text-center text-[14px] text-fg-muted">Yuklanmoqda…</li>
        ) : list.length === 0 ? (
          <li>
            <EmptyLine
              text={tab === "active" ? "Faol kunlik duel yo‘q" : "Tugagan duel yo‘q"}
              action={
                <PressKey tone="primary" size="xl" className="px-10" onClick={() => setCreating(true)}>
                  O‘ynash
                </PressKey>
              }
            />
          </li>
        ) : (
          list.map((d) => <DailyRow key={d.duelId} d={d} onPlay={() => setPlaying(d.duelId)} />)
        )}
      </ul>
      <CreateDaily
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(d) => {
          setCreating(false);
          setTab("active");
          void refresh();
          toast.success(d.opponent ? `${d.opponent.username} bilan kunlik duel boshlandi` : "Raqib qidirilmoqda — o‘z savollaringizni hozir yechishingiz mumkin");
        }}
      />
    </div>
  );
}

function DailyRow({ d, onPlay }: { d: DailyDuelInfo; onPlay: () => void }) {
  const opp = d.opponent;
  return (
    <li className="flex min-h-16 items-center gap-3 py-2 pl-4 pr-3">
      {opp ? (
        <PlayerAvatar name={opp.name} color={opp.avatarColor} size={40} className="rounded-md" />
      ) : (
        <span className="grid size-10 place-items-center rounded-md bg-subtle text-fg-faint">
          <Shuffle className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-1.5">
          <span className="truncate text-[15px] font-bold text-fg">{opp ? opp.username : "Tasodifiy raqib"}</span>
          {opp && <span className="tabular shrink-0 text-[13px] text-fg-muted">({opp.rating})</span>}
        </p>
        <p className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-[13px] text-fg-muted">
          <SubjectDot subjectId={d.subjectId} /> {subjectName(d.subjectId)}
          {d.turn !== "done" && d.deadline && (
            <>
              <Clock className="ml-1 size-3.5 shrink-0" /> <span className="truncate">{timeUntil(d.deadline)}</span>
            </>
          )}
          {d.turn === "waiting" && <span className="truncate">· raqib kutilmoqda</span>}
        </p>
      </div>
      {d.turn === "me" && (
        <PressKey tone="primary" className="h-11 px-5 text-[15px] font-bold" onClick={onPlay}>
          {d.progress.me > 0 ? "Davom etish" : "O‘ynash"}
        </PressKey>
      )}
      {(d.turn === "opponent" || d.turn === "waiting") && (
        <span className="tabular text-[14px] font-semibold text-fg-muted">
          {fmt(d.myScore ?? 0)}/{d.totalQuestions}
        </span>
      )}
      {d.turn === "opponent" && d.remindAt !== null && <RemindButton d={d} />}
      {d.turn === "done" &&
        (d.status === "finished" && d.outcome ? (
          <Link href={`/duel/${d.duelId}/result`} className="flex min-h-11 items-center gap-2">
            <ResultChip outcome={d.outcome} label={d.outcome === "win" ? "G" : d.outcome === "loss" ? "M" : "D"} />
            <span className="tabular text-[15px] font-bold text-fg">
              {fmt(d.myScore ?? 0)} : {fmt(d.opponentScore ?? 0)}
            </span>
          </Link>
        ) : (
          <span className="text-[13px] font-semibold text-fg-muted">{d.reason === "declined" ? "Rad etildi" : "Muddati o‘tdi"}</span>
        ))}
    </li>
  );
}

/** Bell: nudge the opponent (server allows once per 6 h per duel; `remindAt` says when it's available again). */
function RemindButton({ d }: { d: DailyDuelInfo }) {
  const refresh = useRefreshDaily();
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), [d.remindAt]);
  const waiting = now !== null && d.remindAt !== null && d.remindAt > now;
  return (
    <PressKey
      tone="plain"
      className={cn("h-11 w-11 px-0", waiting && "opacity-50")}
      aria-label={waiting ? `Eslatish ${timeUntil(d.remindAt!)}` : "Eslatish"}
      title={waiting ? `Yana eslatish: ${timeUntil(d.remindAt!)}` : "Eslatish"}
      disabled={busy}
      onClick={async () => {
        if (waiting) {
          toast(`Eslatma yuborilgan. Yana ${timeUntil(d.remindAt!)} eslatish mumkin`);
          return;
        }
        setBusy(true);
        try {
          await remindDailyDuel(d.duelId);
          toast.success(`${d.opponent?.username ?? "Raqib"}ga eslatma yuborildi`);
        } catch (e) {
          const retryAt = e instanceof ApiError && typeof e.body.retryAt === "number" ? e.body.retryAt : null;
          toast.error(retryAt ? `Yana ${timeUntil(retryAt)} eslatish mumkin` : dailyErrorText(e instanceof ApiError ? e.body.error : undefined));
        } finally {
          setBusy(false);
          void refresh();
        }
      }}
    >
      <BellRing className="!size-5" />
    </PressKey>
  );
}

function CreateDaily({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (d: DailyDuelInfo) => void }) {
  const [subjectId, setSubjectId] = useState("math");
  const [opponent, setOpponent] = useState("");
  const [rated, setRated] = useState(true);
  const [busy, setBusy] = useState(false);
  const submit = async (random: boolean) => {
    if (!random && !opponent.trim()) return toast.error("Raqib foydalanuvchi nomini kiriting");
    setBusy(true);
    try {
      onCreated(await createDailyDuel({ subjectId, rated, opponent: random ? undefined : opponent.trim().replace(/^@/, "") }));
      setOpponent("");
    } catch (e) {
      toast.error(dailyErrorText(e instanceof ApiError ? e.body.error : undefined));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Yangi kunlik duel"
      footer={
        <>
          <PressKey tone="plain" disabled={busy} onClick={() => submit(true)}>
            <Shuffle className="size-4" /> Tasodifiy raqib
          </PressKey>
          <PressKey tone="primary" disabled={busy || !opponent.trim()} onClick={() => submit(false)}>
            <UserRound className="size-4" /> Taklif qilish
          </PressKey>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Fan">
          <SubjectSelect value={subjectId} onChange={setSubjectId} />
        </Field>
        <Field label="Raqib" hint="Do‘stingizning foydalanuvchi nomi. Bo‘sh qoldirsangiz — tasodifiy raqib.">
          <Input value={opponent} onChange={(e) => setOpponent(e.target.value)} placeholder="username" autoCapitalize="none" autoCorrect="off" />
        </Field>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13.5px] text-fg">Reytingli</span>
          <Toggle checked={rated} onChange={setRated} label="Reytingli" />
        </div>
        <p className="text-[12.5px] text-fg-muted">10 savol · har biriga 90 s · har bir o‘yinchiga 24 soat</p>
      </div>
    </Modal>
  );
}

/** One question at a time from the server; the timer is the server's deadline (clock offset from serverNow). */
function DailyPlay({ duelId, onExit }: { duelId: string; onExit: () => void }) {
  const [state, setState] = useState<DailyNextResponse | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [confident, setConfident] = useState(false);
  const [sending, setSending] = useState(false);
  const [offset, setOffset] = useState(0);
  const open = state && !state.done ? state : null;

  const load = useCallback(async () => {
    try {
      const r = await nextDailyQuestion(duelId);
      if (!r.done) setOffset(r.serverNow - Date.now());
      setPicked(null);
      setConfident(false);
      setState(r);
    } catch {
      toast.error("Savolni yuklab bo‘lmadi");
      onExit();
    }
  }, [duelId, onExit]);

  useEffect(() => {
    void load();
  }, [load]);

  // Server timer: when it runs out, ask for the next question (the server records the timeout).
  useEffect(() => {
    if (!open) return;
    const ms = open.deadline - (Date.now() + offset) + 300;
    const id = setTimeout(() => void load(), Math.max(0, ms));
    return () => clearTimeout(id);
  }, [open, offset, load]);

  // Leaving the tab while a question is open is an anti-cheat signal (PRD §4.11).
  useEffect(() => {
    if (!open) return;
    const onVis = () => document.visibilityState === "hidden" && void dailyFocusLost(duelId).catch(() => {});
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [open, duelId]);

  const submit = async () => {
    if (!open || !picked || sending) return;
    setSending(true);
    try {
      const r = await answerDaily(duelId, { questionId: open.question.id, answer: [picked], confident });
      if (r.late) toast("Vaqt tugadi — javob hisoblanmadi");
      if (r.done) setState({ done: true, duel: r.duel });
      else await load();
    } catch {
      await load();
    } finally {
      setSending(false);
    }
  };

  const resign = async () => {
    const msg = open && open.index === 0 ? "Duelni rad etasizmi?" : "Taslim bo‘lasizmi? Bu mag‘lubiyat hisoblanadi.";
    if (!window.confirm(msg)) return;
    try {
      await resignDaily(duelId);
    } finally {
      onExit();
    }
  };

  if (!state) return <p className="py-24 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;

  if (state.done) {
    const d = state.duel;
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <TitleRow title={d.opponent ? `vs ${d.opponent.username}` : "Kunlik duel"} />
        <div className="rounded-lg bg-elev p-5">
          <p className="text-[13px] text-fg-muted">Sizning natijangiz</p>
          <p className="tabular text-[36px] font-semibold tracking-[-0.02em] text-fg">
            {fmt(d.myScore ?? 0)} <span className="text-[18px] text-fg-muted">/ {d.totalQuestions}</span>
          </p>
          <p className="mt-1 text-[14px] text-fg-muted">
            {d.status === "finished"
              ? "Duel yakunlandi — natija va tahlilni ko‘ring."
              : d.turn === "waiting"
                ? "Raqib topilishi bilan u ham shu savollarni yechadi."
                : `${d.opponent?.username ?? "Raqib"} hali o‘ynamadi. To‘g‘ri javoblar duel tugagach ochiladi.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.status === "finished" && (
            <Link href={`/duel/${d.duelId}/result`} className={pressKey({ tone: "primary", size: "lg" })}>
              Natija
            </Link>
          )}
          <PressKey tone={d.status === "finished" ? "plain" : "primary"} size="lg" onClick={onExit}>
            Orqaga
          </PressKey>
        </div>
      </div>
    );
  }

  const q = state.question;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <TitleRow
        title="Kunlik duel"
        action={
          <button type="button" onClick={resign} className="min-h-11 px-2 text-[13px] font-semibold text-fg-muted hover:text-fg">
            {state.index === 0 ? "Rad etish" : "Taslim bo‘lish"}
          </button>
        }
      />
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[12.5px] text-fg-muted">
          <span>{q.topic}</span>
          <span className="tabular">
            {state.index + 1} / {state.total}
          </span>
        </div>
        <div className="flex gap-1">
          {Array.from({ length: state.total }, (_, k) => (
            <span key={k} className={cn("h-1 flex-1 rounded-full", k < state.index ? "bg-fg-muted" : k === state.index ? "bg-brand/50" : "bg-subtle")} />
          ))}
        </div>
        <TimeBar key={q.id} deadline={state.deadline} totalMs={90_000} offset={offset} />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={q.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          <MathText className="text-[18px] font-medium leading-relaxed text-fg">{q.stem}</MathText>
          <div className="grid gap-2" role="radiogroup">
            {q.options.map((o, k) => {
              const sel = picked === o.id;
              return (
                <button
                  key={o.id}
                  role="radio"
                  aria-checked={sel}
                  disabled={sending}
                  onClick={() => setPicked(o.id)}
                  className={cn(
                    "flex min-h-12 items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left text-[15px] transition-colors",
                    sel ? "border-brand bg-brand-tint" : "border-line bg-elev hover:border-line-strong",
                  )}
                >
                  <span className={cn("grid size-6 shrink-0 place-items-center rounded text-[12px] font-semibold", sel ? "bg-brand text-brand-fg" : "bg-subtle text-fg-muted")}>
                    {String.fromCharCode(65 + k)}
                  </span>
                  <MathText className="flex-1 text-fg">{o.text}</MathText>
                </button>
              );
            })}
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {state.confidenceLeft > 0 ? (
          <label className="flex min-h-11 items-center gap-2 text-[13.5px] text-fg">
            <Toggle checked={confident} onChange={setConfident} label="Ishonchim komil" />
            Ishonchim komil <span className="text-fg-muted">(±0.5 · {state.confidenceLeft} ta qoldi)</span>
          </label>
        ) : (
          <span />
        )}
        <PressKey tone="primary" size="lg" disabled={!picked || sending} onClick={submit}>
          Tasdiqlash
        </PressKey>
      </div>
    </div>
  );
}
