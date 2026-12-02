"use client";

/* The live duel board (moved from app/[locale]/duel/live/page.tsx so the landing demo can render it too).
 * Reads its state through useDuelStore(): the live store by default, or a DuelStoreContext-provided copy. */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { Check, Flag, ShieldCheck, X } from "lucide-react";
import type { DuelTransport } from "@/lib/realtime";
import { useDuelStore, type Pip } from "@/lib/stores/duel-store";
import { MODE_CONFIG, type DuelMode, type PlayerSummary } from "@/lib/types/domain";
import type { ReactionCode } from "@/lib/types/events";
import { PressKey } from "@/components/game/press-key";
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

export function DuelView({
  transport,
  mode,
}: {
  transport: React.RefObject<DuelTransport | null>;
  mode: DuelMode;
}) {
  const t = useTranslations("duel");
  const d = useDuelStore();
  const match = d.match!;
  const total = match.totalQuestions;
  const windowMs = MODE_CONFIG[mode].secondsPerQuestion * 1000;
  const result = d.phase === "reveal" ? d.lastResult : null;
  // The opponent's verdict for the revealed question; it can arrive after mine (independent pace).
  const oppPip = result ? d.pips.opponent[result.index] : undefined;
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
                const oppPicked = result?.opponent?.answer?.includes(o.id);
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
                {match.opponent.name}:{" "}
                {oppPip === "correct" ? t("correct") : oppPip === "wrong" ? t("wrong") : t("opponentPending")}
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
  const reaction = useDuelStore((s) => s.reaction);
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
