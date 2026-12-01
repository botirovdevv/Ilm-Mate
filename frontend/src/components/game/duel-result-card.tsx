"use client";

/* chess.com game-over card: verdict, two players, rating, one green key + two grey keys.
 * Shared by the result page and the landing page demo. */
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { animate, motion } from "motion/react";
import { RotateCcw, Share2, ShieldAlert, Swords, UserPlus } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import type { DuelEndPayload, DuelOutcome } from "@/lib/types/events";
import { cn } from "@/lib/utils";

export interface DuelResultCardProps {
  outcome: DuelOutcome;
  reason?: DuelEndPayload["reason"];
  /** Anti-cheat flags from the server (shown as a muted note under the verdict). */
  integrity?: DuelEndPayload["integrity"];
  me: { name: string; avatarColor: string };
  opponent: { name: string; avatarColor: string };
  score: { me: number; opponent: number };
  rated: boolean;
  rating: { before: number; after: number; delta: number };
  accuracy: number;
  avg: number;
  xp: number;
  reviewHref: string;
  rematchHref: string;
  /** Replaces the default rematch link (live rematch handshake, daily duels). */
  rematchSlot?: React.ReactNode;
  /** Shown above the keys (e.g. an incoming rematch offer). */
  notice?: React.ReactNode;
  friendSent?: boolean;
  onAddFriend?: () => void;
  onShare?: () => void;
  /** Count the rating up from `before` (default) or show `after` straight away. */
  animateRating?: boolean;
}

export function DuelResultCard({
  outcome,
  reason,
  integrity,
  me,
  opponent,
  score,
  rated,
  rating,
  accuracy,
  avg,
  xp,
  reviewHref,
  rematchHref,
  rematchSlot,
  notice,
  friendSent = false,
  onAddFriend,
  onShare,
  animateRating = true,
}: DuelResultCardProps) {
  const t = useTranslations("result");
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-[420px] overflow-hidden rounded-lg bg-elev"
    >
      {/* Verdict */}
      <div className={cn("px-5 pb-4 pt-6 text-center", outcome === "win" ? "bg-ok-tint" : outcome === "loss" ? "bg-bad-tint" : "bg-black/15")}>
        <h1 className={cn("text-[30px] font-bold leading-tight", outcome === "win" ? "text-ok" : outcome === "loss" ? "text-bad" : "text-fg")}>
          {t(outcome)}
        </h1>
        {reason === "resign" && <p className="mt-1 text-[13px] font-semibold text-fg-muted">{t("resigned")}</p>}
        {reason === "timeout" && (
          <p className="mt-1 text-[13px] font-semibold text-fg-muted">{outcome === "win" ? "Raqib vaqtida o‘ynamadi" : "Vaqtingiz tugadi"}</p>
        )}
        {(integrity?.me.suspicious || integrity?.opponent.suspicious) && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-black/20 px-2.5 py-1 text-[12px] font-semibold text-fg-muted">
            <ShieldAlert className="size-3.5" /> {t(integrity?.me.suspicious ? "flaggedMe" : "flaggedOpponent")}
          </p>
        )}
      </div>

      <div className="space-y-5 p-5">
        {/* Two players + score */}
        <div className="flex items-center justify-between gap-3">
          <Player name={me.name} color={me.avatarColor} ring="var(--brand)" winner={outcome === "win"} />
          <span className="tabular text-[34px] font-bold text-fg">
            {fmt(score.me)}<span className="px-2 text-fg-faint">:</span>{fmt(score.opponent)}
          </span>
          <Player name={opponent.name} color={opponent.avatarColor} ring="var(--opp)" winner={outcome === "loss"} />
        </div>

        {/* Rating */}
        <div className="text-center">
          {rated ? (
            <RatingTick before={rating.before} after={rating.after} delta={rating.delta} animate={animateRating} />
          ) : (
            <p className="text-[14px] font-semibold text-fg-muted">{t("unratedLabel")}</p>
          )}
          <p className="tabular mt-1 text-[13px] font-semibold text-fg-muted">
            {t("accuracy")} {accuracy}% · {avg.toFixed(1)} s · +{xp} XP
          </p>
        </div>

        {notice}

        {/* Keys */}
        <div className="space-y-2">
          <Link href={reviewHref} className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-14 text-[19px]")}>
            {t("review")}
          </Link>
          <div className="grid grid-cols-2 gap-2">
            {rematchSlot ?? (
              <Link href={rematchHref} className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold")}>
                <RotateCcw /> {t("rematch")}
              </Link>
            )}
            <Link href="/play" className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold")}>
              <Swords /> {t("newDuel")}
            </Link>
          </div>
        </div>

        <div className="flex justify-center gap-5 text-[13px] font-semibold text-fg-muted">
          {!friendSent && (
            <button
              className="flex min-h-11 items-center gap-1.5 hover:text-fg"
              onClick={onAddFriend}
            >
              <UserPlus className="size-4" /> {t("addFriend")}
            </button>
          )}
          <button className="flex min-h-11 items-center gap-1.5 hover:text-fg" onClick={onShare}>
            <Share2 className="size-4" /> {t("share")}
          </button>
        </div>
      </div>
    </motion.section>
  );
}

const fmt = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

function Player({ name, color, ring, winner }: { name: string; color: string; ring: string; winner: boolean }) {
  return (
    <div className="flex w-20 flex-col items-center gap-1.5">
      <PlayerAvatar name={name} color={color} size={52} ring={winner ? ring : undefined} className="rounded-md" />
      <span className="w-full truncate text-center text-[13px] font-bold text-fg">{name.split(" ")[0]}</span>
    </div>
  );
}

function RatingTick({ before, after, delta, animate: run }: { before: number; after: number; delta: number; animate: boolean }) {
  const [value, setValue] = useState(run ? before : after);
  useEffect(() => {
    if (!run) return;
    const controls = animate(before, after, {
      duration: 1.1,
      delay: 0.4,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setValue(Math.round(v)),
    });
    return () => controls.stop();
  }, [before, after, run]);
  return (
    <p className="flex items-baseline justify-center gap-2">
      <span className="tabular text-[36px] font-bold leading-none text-fg">{value}</span>
      <motion.span
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 1.3, duration: 0.3 }}
        className={cn("tabular text-[18px] font-bold", delta > 0 ? "text-ok" : delta < 0 ? "text-bad" : "text-fg-muted")}
      >
        {delta > 0 ? "+" : delta < 0 ? "−" : "±"}
        {Math.abs(delta)}
      </motion.span>
    </p>
  );
}
