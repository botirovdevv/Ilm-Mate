"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { Check, Copy, Flag, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { createDuelTransport, type DuelTransport } from "@/lib/realtime";
import { ensureLogin, USE_BACKEND } from "@/lib/backend";
import { useDuel, type Pip } from "@/lib/stores/duel-store";
import { useSession } from "@/lib/stores/session-store";
import { MODE_CONFIG, type DuelMode, type PlayerSummary } from "@/lib/types/domain";
import type { ChallengeErrorReason, ReactionCode } from "@/lib/types/events";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { TimeBar } from "@/components/game/time-bar";
import { ProgressPills } from "@/components/game/progress-pills";
import { MathText } from "@/components/game/math-text";
import { cn } from "@/lib/utils";

const REACTIONS: { code: ReactionCode; emoji: string }[] = [
  { code: "hi", emoji: "👋" },
  { code: "gl", emoji: "🍀" },
  { code: "wow", emoji: "🔥" },
  { code: "fire", emoji: "😮" },
  { code: "thanks", emoji: "🙏" },
  { code: "gg", emoji: "🤝" },
];

const EASE = [0.16, 1, 0.3, 1] as const;

export default function LiveDuelPage() {
  return (
    <Suspense>
      <LiveDuel />
    </Suspense>
  );
}

function LiveDuel() {
  const params = useSearchParams();
  const router = useRouter();
  const subjectId = params.get("subject") ?? "math";
  const mode = (params.get("mode") as DuelMode) ?? "blitz";
  const rated = params.get("rated") !== "0";
  // Friend link (/d/:code): the challenger waits (`host=1`), the friend accepts. Real backend only.
  const challenge = USE_BACKEND ? params.get("challenge") : null;
  const isHost = params.get("host") === "1";
  const [challengeError, setChallengeError] = useState<ChallengeErrorReason | null>(null);

  const me = useSession((s) => s.user);
  const duel = useDuel();
  const transport = useRef<DuelTransport | null>(null);

  // Wire transport events → store. One connection per page visit.
  useEffect(() => {
    useDuel.getState().setQueue();
    let cancelled = false;
    let cleanup = () => {};
    const vsBot = params.get("bot") === "1";

    // Real backend needs a JWT first; mock mode connects immediately.
    void (async () => {
      const token = USE_BACKEND ? await ensureLogin().catch(() => undefined) : undefined;
      if (cancelled) return;
      const t = createDuelTransport(useSession.getState().user, token);
      transport.current = t;
      const offs = [
        t.on("match.found", (p) => useDuel.getState().onMatch(p)),
        t.on("duel.countdown", (p) => useDuel.getState().onCountdown(p.seconds)),
        t.on("question.show", (p) =>
          useDuel.getState().onQuestion(p.index, p.question, p.deadline, p.serverNow),
        ),
        t.on("opponent.answered", () => useDuel.getState().onOpponentAnswered()),
        t.on("question.result", (p) => useDuel.getState().onResult(p)),
        t.on("reaction.send", (p) => useDuel.getState().onReaction(p.from, p.code)),
        t.on("duel.end", (p) => {
          useDuel.getState().onEnd(p);
          useSession.getState().applyDuelResult(p.rating.after, p.xp);
          setTimeout(() => router.replace(`/duel/${p.duelId}/result`), 900);
        }),
        t.on("challenge.error", (p) => setChallengeError(p.reason)),
      ];
      if (challenge) t.emit(isHost ? "challenge.wait" : "challenge.accept", { code: challenge });
      else t.emit("queue.join", { subjectId, mode, rated: vsBot ? false : rated, language: "uz", vsBot });
      cleanup = () => {
        offs.forEach((off) => off());
        t.disconnect();
      };
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Anti-cheat signals (PRD §4.11): tab switches are reported to the server.
  useEffect(() => {
    const onVis = () => {
      if (document.hidden && useDuel.getState().phase === "question") {
        useDuel.getState().addFocusLost();
        transport.current?.emit("client.focus_lost", { at: Date.now() });
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  return (
    <main
      className="mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-canvas lg:max-w-6xl"
      onCopy={(e) => duel.phase === "question" && e.preventDefault()}
      onContextMenu={(e) => duel.phase === "question" && e.preventDefault()}
    >
      {challengeError && <ChallengeErrorView reason={challengeError} code={challenge ?? ""} />}
      {!challengeError && duel.phase === "queue" && challenge && (
        <ChallengeWaitView
          code={challenge}
          isHost={isHost}
          onCancel={() => {
            transport.current?.emit("queue.leave");
            router.replace("/play");
          }}
        />
      )}
      {!challengeError && duel.phase === "queue" && !challenge && (
        <QueueView
          me={me}
          onCancel={() => {
            transport.current?.emit("queue.leave");
            router.replace("/play");
          }}
        />
      )}
      {(duel.phase === "found" || duel.phase === "countdown") && duel.match && (
        <FoundView
          me={duel.match.me}
          opponent={duel.match.opponent}
          countdown={duel.phase === "countdown" ? duel.countdown : null}
        />
      )}
      {(duel.phase === "question" || duel.phase === "reveal" || duel.phase === "ended") &&
        duel.match && <DuelView transport={transport} mode={mode} />}
    </main>
  );
}

const CHALLENGE_ERRORS: Record<ChallengeErrorReason, string> = {
  not_found: "Bunday chaqiruv topilmadi.",
  expired: "Chaqiruvning muddati tugagan. Do‘stingizdan yangi havola so‘rang.",
  used: "Bu havola allaqachon ishlatilgan.",
  cancelled: "Bu chaqiruv bekor qilingan.",
  own: "Bu sizning chaqiruvingiz — do‘stingiz uni ochishi kerak.",
  not_owner: "Faqat chaqiruv egasi kuta oladi.",
  host_offline: "Do‘stingiz hozir kutmayapti. U duel sahifasini ochib turganda qayta urinib ko‘ring.",
  busy: "O‘yinchilardan biri hozir boshqa duelda.",
};

function ChallengeErrorView({ reason, code }: { reason: ChallengeErrorReason; code: string }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-[16px] text-fg-muted">{CHALLENGE_ERRORS[reason]}</p>
      <div className="flex gap-2">
        {reason === "host_offline" && code && (
          <Link href={`/d/${code}`} className={pressKey({ tone: "plain", size: "lg" })}>
            Qayta urinish
          </Link>
        )}
        <Link href="/play" className={pressKey({ tone: "primary", size: "lg" })}>
          Yangi duel
        </Link>
      </div>
    </section>
  );
}

function ChallengeWaitView({ code, isHost, onCancel }: { code: string; isHost: boolean; onCancel: () => void }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const link = typeof window !== "undefined" ? `${window.location.origin}/d/${code}` : `/d/${code}`;
  return (
    <section className="flex flex-1 flex-col justify-center gap-8 px-6">
      <div className="space-y-2">
        <p className="tabular text-sm font-medium text-fg-muted">
          {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
        </p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-fg">
          {isHost ? "Do‘stingiz kutilmoqda" : "Ulanmoqda…"}
        </h1>
        {isHost && (
          <p className="text-sm text-fg-muted">
            Havolani yuboring. Do‘stingiz “Qabul qilish”ni bosishi bilan duel boshlanadi. Kod:{" "}
            <span className="tabular font-semibold text-fg">{code}</span>
          </p>
        )}
      </div>
      {isHost && (
        <PressKey
          tone="plain"
          size="lg"
          block
          onClick={() => {
            void navigator.clipboard?.writeText(link);
            toast.success("Havola nusxalandi");
          }}
        >
          <Copy /> Havolani nusxalash
        </PressKey>
      )}
      <PressKey tone="plain" size="lg" onClick={onCancel} className="self-start">
        Bekor qilish
      </PressKey>
    </section>
  );
}

function QueueView({ me, onCancel }: { me: PlayerSummary; onCancel: () => void }) {
  const t = useTranslations("duel");
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, []);
  // PRD §4.4: ±75 widening by 50 every 5s, max ±400.
  const range = Math.min(400, 75 + Math.floor(elapsed / 5) * 50);
  const spread = range / 400;

  return (
    <section className="flex flex-1 flex-col justify-center gap-10 px-6">
      <div className="space-y-2">
        <p className="tabular text-sm font-medium text-fg-muted">
          0:{String(elapsed).padStart(2, "0")}
        </p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-fg">
          {t("searching")}
        </h1>
      </div>

      {/* The search window, drawn on the rating axis */}
      <div className="space-y-3">
        <div className="relative h-14">
          <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
          <motion.div
            className="absolute top-1/2 h-8 -translate-y-1/2 rounded-lg bg-brand-tint ring-1 ring-brand/30"
            animate={{ left: `${50 - spread * 45}%`, right: `${50 - spread * 45}%` }}
            transition={{ duration: 0.6, ease: EASE }}
          />
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <PlayerAvatar name={me.name} color={me.avatarColor} size={40} ring="var(--brand)" />
          </div>
        </div>
        <div className="tabular flex justify-between text-sm font-medium text-fg-muted">
          <span>{me.rating - range}</span>
          <span className="text-fg">{me.rating}</span>
          <span>{me.rating + range}</span>
        </div>
        <p className="text-sm text-fg-muted">{t("searchRange", { range })}</p>
      </div>

      <PressKey tone="plain" size="lg" onClick={onCancel} className="self-start">
        {t("cancel")}
      </PressKey>
    </section>
  );
}

function FoundView({
  me,
  opponent,
  countdown,
}: {
  me: PlayerSummary;
  opponent: PlayerSummary;
  countdown: number | null;
}) {
  const t = useTranslations("duel");
  return (
    <section className="flex flex-1 flex-col justify-center gap-10 px-6">
      <motion.h1
        initial={{ y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, ease: EASE }}
        className="text-[28px] font-semibold tracking-[-0.02em] text-fg"
      >
        {t("found")}
      </motion.h1>

      <div className="divide-y divide-line rounded-2xl border-[1.5px] border-line">
        <FoundRow player={me} label={t("you")} tone="var(--brand)" delay={0} />
        <FoundRow player={opponent} tone="var(--opp)" delay={0.12} />
      </div>

      <div className="flex h-20 items-center">
        <AnimatePresence mode="popLayout">
          {countdown !== null ? (
            <motion.span
              key={countdown}
              initial={{ y: 16, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -16, opacity: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
              className="tabular text-6xl font-semibold tracking-[-0.03em] text-fg"
            >
              {countdown}
            </motion.span>
          ) : (
            <motion.span key="ready" className="text-fg-muted">
              {t("getReady")}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}

function FoundRow({
  player,
  label,
  tone,
  delay,
}: {
  player: PlayerSummary;
  label?: string;
  tone: string;
  delay: number;
}) {
  const t = useTranslations("duel");
  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.45, delay, ease: EASE }}
      className="flex items-center gap-4 px-4 py-4"
    >
      <PlayerAvatar name={player.name} color={player.avatarColor} size={48} ring={tone} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[17px] font-semibold text-fg">
          {label ?? player.name}
          {player.isBot && (
            <span className="rounded-md bg-subtle px-1.5 py-0.5 text-xs font-medium text-fg-muted">
              {t("bot")}
            </span>
          )}
        </p>
        {player.region && <p className="text-sm text-fg-muted">{player.region}</p>}
      </div>
      <span className="tabular text-xl font-semibold text-fg">{player.rating}</span>
    </motion.div>
  );
}

function DuelView({
  transport,
  mode,
}: {
  transport: React.RefObject<DuelTransport | null>;
  mode: DuelMode;
}) {
  const t = useTranslations("duel");
  const d = useDuel();
  const match = d.match!;
  const total = match.totalQuestions;
  const windowMs = MODE_CONFIG[mode].secondsPerQuestion * 1000;
  const result = d.phase === "reveal" ? d.lastResult : null;
  const [confirmResign, setConfirmResign] = useState(false);

  const submit = () => {
    if (!d.selected || d.submitted || !d.question) return;
    transport.current?.emit("answer.submit", {
      questionId: d.question.id,
      answer: [d.selected],
      confident: d.confident,
    });
    d.markSubmitted();
  };

  const react = (code: ReactionCode) => {
    transport.current?.emit("reaction.send", { code });
    d.onReaction("me", code);
  };

  return (
    <section className="flex flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5 lg:px-6 lg:py-6">
      <div className="flex flex-1 flex-col lg:min-h-[calc(100dvh-48px)]">
      {/* Scoreboard (mobile) */}
      <header className="sticky top-0 z-10 space-y-3 border-b border-line bg-canvas px-4 pb-3 pt-3 lg:hidden">
        <div className="flex items-center gap-3">
          <ScoreSide player={match.me} label={t("you")} tone="var(--brand)" />
          <div className="tabular flex items-baseline gap-1.5 text-[26px] font-semibold tracking-[-0.02em] text-fg">
            <Score value={d.score.me} />
            <span className="text-line-strong">:</span>
            <Score value={d.score.opponent} />
          </div>
          <ScoreSide
            player={match.opponent}
            tone="var(--opp)"
            right
            answered={d.opponentAnswered && d.phase === "question"}
          />
        </div>
        <TimeBar
          deadline={d.deadline}
          totalMs={windowMs}
          offset={d.clockOffset}
          paused={d.phase !== "question"}
        />
        <div className="grid grid-cols-2 gap-3">
          <ProgressPills pips={d.pips.me} current={d.index} tone="sky" label={t("you")} />
          <ProgressPills pips={d.pips.opponent} current={d.index} tone="sun" label={match.opponent.name} />
        </div>
      </header>

      <ReactionToast />

      {/* Opponent bar (desktop, chess.com style: opponent above the board) */}
      <PlayerBar
        player={match.opponent}
        score={d.score.opponent}
        pips={d.pips.opponent}
        tone="var(--opp)"
        answered={d.opponentAnswered && d.phase === "question"}
      />

      {/* Question — the "board" */}
      <div className="flex flex-1 flex-col px-4 pb-4 pt-5 lg:my-2 lg:flex-none lg:rounded-lg lg:bg-elev lg:p-8 lg:shadow-[0_3px_0_rgb(0_0_0/0.25)]">
        <AnimatePresence mode="wait">
          <motion.div
            key={d.question?.id}
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -6, opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="flex flex-col gap-4"
          >
            <p className="tabular text-sm text-fg-muted">
              {d.question?.topic} · {t("question", { current: d.index + 1, total })}
            </p>
            {d.question && (
              <MathText className="text-[20px] font-medium leading-[1.45] tracking-[-0.01em] text-fg">
                {d.question.stem}
              </MathText>
            )}
            <div className="mt-2 grid gap-2" role="radiogroup">
              {d.question?.options.map((o, i) => {
                const isSel = d.selected === o.id;
                const isCorrect = result?.correctAnswer.includes(o.id);
                const isMyWrong = result && isSel && !isCorrect;
                const oppPicked = result?.opponent.answer?.includes(o.id);
                return (
                  <button
                    key={o.id}
                    role="radio"
                    aria-checked={isSel}
                    disabled={d.submitted || d.phase !== "question"}
                    onClick={() => d.select(o.id)}
                    className={cn(
                      "flex min-h-[54px] items-center gap-3.5 rounded-xl border-[1.5px] px-4 py-3 text-left text-[17px] transition-[background-color,border-color,box-shadow] duration-150",
                      !result && !isSel && "border-line bg-canvas text-fg hover:border-line-strong hover:bg-subtle",
                      !result && isSel && "border-brand bg-brand-tint text-fg shadow-[0_0_0_3px_var(--brand-tint)]",
                      isCorrect && "border-ok bg-ok-tint text-fg",
                      isMyWrong && "border-bad bg-bad-tint text-fg",
                      result && !isCorrect && !isMyWrong && "border-line bg-canvas text-fg-muted",
                      d.submitted && !result && !isSel && "opacity-60",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-md text-[13px] font-semibold",
                        !result && (isSel ? "bg-brand text-brand-fg" : "bg-subtle text-fg-muted"),
                        isCorrect && "bg-ok text-white",
                        isMyWrong && "bg-bad text-white",
                        result && !isCorrect && !isMyWrong && "bg-subtle text-fg-muted",
                      )}
                    >
                      {isCorrect ? (
                        <Check className="size-4" strokeWidth={3} />
                      ) : isMyWrong ? (
                        <X className="size-4" strokeWidth={3} />
                      ) : (
                        String.fromCharCode(65 + i)
                      )}
                    </span>
                    <MathText className="flex-1">{o.text}</MathText>
                    {oppPicked && (
                      <PlayerAvatar
                        name={match.opponent.name}
                        color={match.opponent.avatarColor}
                        size={24}
                        ring="var(--opp)"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* My bar (desktop) */}
      <PlayerBar player={match.me} score={d.score.me} pips={d.pips.me} tone="var(--brand)" label={t("you")} />

      {/* Footer: verdict or controls */}
      <footer className="sticky bottom-0 border-t border-line bg-canvas px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:static lg:mt-3 lg:rounded-lg lg:border-0 lg:bg-transparent lg:p-0">
        {result ? (
          <motion.div
            initial={{ y: 8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="flex min-h-[98px] items-center gap-3.5"
          >
            <span
              className={cn(
                "grid size-10 place-items-center rounded-full text-white",
                result.me.isCorrect ? "bg-ok" : "bg-bad",
              )}
            >
              {result.me.isCorrect ? <Check strokeWidth={3} /> : <X strokeWidth={3} />}
            </span>
            <div className="flex-1">
              <p className={cn("text-xl font-semibold", result.me.isCorrect ? "text-ok" : "text-bad")}>
                {result.me.answer === null ? t("timeUp") : result.me.isCorrect ? t("correct") : t("wrong")}
                {result.me.confident && (
                  <span className="tabular ml-2 text-base font-medium">
                    {result.me.points > 1 ? "+0.5" : "−0.5"}
                  </span>
                )}
              </p>
              <p className="text-sm text-fg-muted">
                {match.opponent.name}: {result.opponent.isCorrect ? t("correct") : t("wrong")}
              </p>
            </div>
          </motion.div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 lg:hidden">
              <div className="flex">
                {REACTIONS.slice(0, 3).map((r) => (
                  <button
                    key={r.code}
                    onClick={() => react(r.code)}
                    aria-label={t(`reactions.${r.code}`)}
                    className="grid size-9 place-items-center rounded-lg text-lg hover:bg-subtle active:scale-90"
                  >
                    {r.emoji}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={d.toggleConfident}
                  disabled={d.confidenceLeft === 0 || d.submitted}
                  aria-pressed={d.confident}
                  className={cn(
                    "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border-[1.5px] px-2.5 text-[13px] font-medium transition-colors disabled:opacity-40",
                    d.confident ? "border-brand bg-brand-tint text-brand" : "border-line text-fg-muted hover:bg-subtle",
                  )}
                >
                  <ShieldCheck className="size-4" />
                  {t("confident")}
                  <span className="tabular text-xs">· {d.confidenceLeft}</span>
                </button>
                <button
                  onClick={() => setConfirmResign(true)}
                  aria-label={t("resign")}
                  className="grid size-9 place-items-center rounded-lg text-fg-muted hover:bg-subtle"
                >
                  <Flag className="size-[18px]" />
                </button>
              </div>
            </div>
            {d.submitted ? (
              <PressKey tone="plain" size="xl" block disabled>
                {t("waitingOpponent")}
              </PressKey>
            ) : (
              <PressKey tone="primary" size="xl" block disabled={!d.selected} onClick={submit}>
                {t("confirm")}
              </PressKey>
            )}
          </div>
        )}
      </footer>
      </div>

      {/* Side panel (desktop) — clock, question list, controls */}
      <aside className="hidden space-y-3 lg:sticky lg:top-6 lg:block">
        <div className="rounded-lg bg-elev p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-fg-muted">{t("question", { current: d.index + 1, total })}</span>
            <span className="tabular text-[13px] font-semibold text-fg-muted">{mode[0].toUpperCase() + mode.slice(1)}</span>
          </div>
          <div className="mt-3">
            <TimeBar deadline={d.deadline} totalMs={windowMs} offset={d.clockOffset} paused={d.phase !== "question"} />
          </div>
        </div>
        <div className="overflow-hidden rounded-lg bg-elev">
          <div className="grid grid-cols-[32px_1fr_1fr] border-b border-line px-3 py-2 text-[12px] font-semibold text-fg-muted">
            <span>#</span>
            <span>{t("you")}</span>
            <span>{match.opponent.name}</span>
          </div>
          <ol className="max-h-[300px] overflow-y-auto">
            {Array.from({ length: total }, (_, i) => (
              <li key={i} className={cn("grid grid-cols-[32px_1fr_1fr] items-center px-3 py-1.5 text-[13px]", i === d.index && "bg-black/20", i % 2 === 1 && i !== d.index && "bg-black/10")}>
                <span className="tabular text-fg-faint">{i + 1}.</span>
                <PipCell pip={d.pips.me[i]} />
                <PipCell pip={d.pips.opponent[i]} />
              </li>
            ))}
          </ol>
        </div>
        <div className="flex items-center justify-between rounded-lg bg-elev p-2">
          <div className="flex">
            {REACTIONS.map((r) => (
              <button
                key={r.code}
                onClick={() => react(r.code)}
                aria-label={t(`reactions.${r.code}`)}
                title={t(`reactions.${r.code}`)}
                className="grid size-9 place-items-center rounded-md text-lg hover:bg-black/20 active:scale-90"
              >
                {r.emoji}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={d.toggleConfident}
            disabled={d.confidenceLeft === 0 || d.submitted}
            aria-pressed={d.confident}
            className={cn(
              "flex h-10 items-center justify-center gap-1.5 rounded-md text-[13px] font-semibold transition-colors disabled:opacity-40",
              d.confident ? "bg-brand-tint text-brand-text ring-1 ring-brand" : "bg-key text-fg shadow-[0_3px_0_var(--key-lip)]",
            )}
          >
            <ShieldCheck className="size-4" /> {t("confident")} · {d.confidenceLeft}
          </button>
          <button
            onClick={() => setConfirmResign(true)}
            className="flex h-10 items-center justify-center gap-1.5 rounded-md bg-key text-[13px] font-semibold text-fg shadow-[0_3px_0_var(--key-lip)]"
          >
            <Flag className="size-4" /> {t("resign")}
          </button>
        </div>
      </aside>

      {confirmResign && (
        <div
          className="fixed inset-0 z-50 grid place-items-end bg-black/50 p-4 sm:place-items-center"
          onClick={() => setConfirmResign(false)}
        >
          <div
            className="w-full max-w-sm space-y-5 rounded-2xl bg-canvas p-5 shadow-[0_12px_32px_rgba(16,20,24,.18)]"
            onClick={(e) => e.stopPropagation()}
            role="alertdialog"
            aria-modal
          >
            <p className="text-[17px] font-medium text-fg">{t("resignConfirm")}</p>
            <div className="grid grid-cols-2 gap-2">
              <PressKey tone="plain" onClick={() => setConfirmResign(false)}>
                {t("cancel")}
              </PressKey>
              <PressKey
                tone="danger"
                onClick={() => {
                  transport.current?.emit("duel.resign");
                  setConfirmResign(false);
                }}
              >
                {t("resign")}
              </PressKey>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Score({ value }: { value: number }) {
  return (
    <motion.span
      key={value}
      initial={{ y: -6, opacity: 0.4 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.35, ease: EASE }}
    >
      {value % 1 ? value.toFixed(1) : value}
    </motion.span>
  );
}

function ScoreSide({
  player,
  label,
  tone,
  right,
  answered,
}: {
  player: PlayerSummary;
  label?: string;
  tone: string;
  right?: boolean;
  answered?: boolean;
}) {
  const t = useTranslations("duel");
  return (
    <div className={cn("flex min-w-0 flex-1 items-center gap-2.5", right && "flex-row-reverse text-right")}>
      <div className="relative">
        <PlayerAvatar name={player.name} color={player.avatarColor} size={36} ring={tone} />
        <AnimatePresence>
          {answered && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
              className="absolute -bottom-1 -left-1 grid size-[18px] place-items-center rounded-full bg-fg text-white ring-2 ring-white"
              title={t("opponentAnswered")}
            >
              <Check className="size-2.5" strokeWidth={4} />
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-fg">{label ?? player.name}</p>
        <p className="tabular text-[13px] text-fg-muted">{player.rating}</p>
      </div>
    </div>
  );
}

function ReactionToast() {
  const t = useTranslations("duel");
  const reaction = useDuel((s) => s.reaction);
  const [visible, setVisible] = useState<typeof reaction>(null);
  useEffect(() => {
    if (!reaction) return;
    setVisible(reaction);
    const id = setTimeout(() => setVisible(null), 1800);
    return () => clearTimeout(id);
  }, [reaction]);
  const emoji = REACTIONS.find((r) => r.code === visible?.code)?.emoji;
  return (
    <div className="pointer-events-none relative h-0">
      <AnimatePresence>
        {visible && (
          <motion.div
            key={visible.at}
            initial={{ y: -4, opacity: 0 }}
            animate={{ y: 8, opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
            className={cn(
              "absolute top-0 z-20 flex items-center gap-2 rounded-xl border border-line bg-canvas px-3 py-1.5 text-sm font-medium text-fg shadow-[0_6px_20px_rgba(16,20,24,.10)]",
              visible.from === "me" ? "left-4" : "right-4",
            )}
          >
            <span className="text-base">{emoji}</span>
            {t(`reactions.${visible.code}`)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function PlayerBar({
  player,
  score,
  pips,
  tone,
  label,
  answered,
}: {
  player: PlayerSummary;
  score: number;
  pips: Pip[];
  tone: string;
  label?: string;
  answered?: boolean;
}) {
  return (
    <div className="hidden items-center gap-3 py-1 lg:flex">
      <div className="relative">
        <PlayerAvatar name={player.name} color={player.avatarColor} size={40} ring={tone} className="rounded-md" />
        {answered && (
          <span className="absolute -bottom-1 -right-1 grid size-[18px] place-items-center rounded-full bg-brand text-brand-fg ring-2 ring-canvas">
            <Check className="size-2.5" strokeWidth={4} />
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-bold text-fg">
          {label ?? player.name} <span className="tabular font-semibold text-fg-muted">({player.rating})</span>
        </p>
        <div className="mt-1 flex gap-1">
          {pips.map((p, i) => (
            <span key={i} className={cn("h-1.5 w-5 rounded-full", p === "correct" ? "bg-ok" : p === "wrong" ? "bg-bad" : "bg-black/30")} />
          ))}
        </div>
      </div>
      <span className="tabular ml-auto rounded-md bg-elev px-4 py-1.5 text-[26px] font-bold text-fg">
        {score % 1 ? score.toFixed(1) : score}
      </span>
    </div>
  );
}

function PipCell({ pip }: { pip: Pip | undefined }) {
  if (!pip || pip === "pending") return <span className="text-fg-faint">—</span>;
  return pip === "correct" ? (
    <span className="flex items-center gap-1 font-semibold text-ok"><Check className="size-3.5" strokeWidth={3} /> to‘g‘ri</span>
  ) : (
    <span className="flex items-center gap-1 font-semibold text-bad"><X className="size-3.5" strokeWidth={3} /> xato</span>
  );
}
