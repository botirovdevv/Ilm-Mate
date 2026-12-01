"use client";

import { use, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { animate, motion } from "motion/react";
import { RotateCcw, Share2, ShieldAlert, Swords, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { fetchDuelRecord, type DuelRecord } from "@/lib/realtime/duel-records";
import { useRematch, type RematchState } from "@/lib/realtime/rematch";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { friendStatus, sendFriendRequest } from "@/lib/api";
import { cn } from "@/lib/utils";

/** chess.com game-over modal: verdict, two players, rating, one green key + two grey keys. */
export default function DuelResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("result");
  const [record, setRecord] = useState<DuelRecord | null | undefined>(undefined);
  const [friendSent, setFriendSent] = useState(false);
  // Daily (async) duels have no live rematch: their "again" key opens the daily list instead.
  const isDaily = record?.mode === "daily";
  const rematch = useRematch(isDaily ? undefined : record?.duelId);

  useEffect(() => {
    const msg: Partial<Record<RematchState, string>> = {
      declined: "Raqib revanshni rad etdi",
      expired: "Revansh muddati tugadi",
      unavailable: "Revansh hozir mumkin emas",
    };
    if (msg[rematch.state]) toast(msg[rematch.state]);
  }, [rematch.state]);

  useEffect(() => {
    let alive = true;
    void fetchDuelRecord(id).then((found) => {
      if (!alive) return;
      const r = found ?? null;
      setRecord(r);
      if (r) setFriendSent(friendStatus(r.opponent.id) !== undefined);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  if (record === undefined) return null;
  if (record === null)
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-[15px] text-fg-muted">{t("notFound")}</p>
        <Link href="/play" className={pressKey({ tone: "primary", size: "lg" })}>{t("newDuel")}</Link>
      </div>
    );

  const { end, me, opponent, questions } = record;
  const myCorrect = questions.filter((q) => q.me.isCorrect).length;
  const accuracy = questions.length ? Math.round((myCorrect / questions.length) * 100) : 0;
  const answered = questions.filter((q) => q.me.answer);
  const avg = answered.length ? answered.reduce((s, q) => s + q.me.timeMs, 0) / answered.length / 1000 : 0;

  const share = () => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/duel/${record.duelId}/review` : "";
    if (navigator.share) void navigator.share({ title: t(end.outcome), url }).catch(() => {});
    else {
      void navigator.clipboard?.writeText(url);
      toast.success("Havola nusxalandi");
    }
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-[420px] overflow-hidden rounded-lg bg-elev"
    >
      {/* Verdict */}
      <div className={cn("px-5 pb-4 pt-6 text-center", end.outcome === "win" ? "bg-ok-tint" : end.outcome === "loss" ? "bg-bad-tint" : "bg-black/15")}>
        <h1 className={cn("text-[30px] font-bold leading-tight", end.outcome === "win" ? "text-ok" : end.outcome === "loss" ? "text-bad" : "text-fg")}>
          {t(end.outcome)}
        </h1>
        {end.reason === "resign" && <p className="mt-1 text-[13px] font-semibold text-fg-muted">{t("resigned")}</p>}
        {end.reason === "timeout" && (
          <p className="mt-1 text-[13px] font-semibold text-fg-muted">{end.outcome === "win" ? "Raqib vaqtida o‘ynamadi" : "Vaqtingiz tugadi"}</p>
        )}
        {(end.integrity?.me.suspicious || end.integrity?.opponent.suspicious) && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-black/20 px-2.5 py-1 text-[12px] font-semibold text-fg-muted">
            <ShieldAlert className="size-3.5" /> {t(end.integrity?.me.suspicious ? "flaggedMe" : "flaggedOpponent")}
          </p>
        )}
      </div>

      <div className="space-y-5 p-5">
        {/* Two players + score */}
        <div className="flex items-center justify-between gap-3">
          <Player name={me.name} color={me.avatarColor} ring="var(--brand)" winner={end.outcome === "win"} />
          <span className="tabular text-[34px] font-bold text-fg">
            {fmt(end.score.me)}<span className="px-2 text-fg-faint">:</span>{fmt(end.score.opponent)}
          </span>
          <Player name={opponent.name} color={opponent.avatarColor} ring="var(--opp)" winner={end.outcome === "loss"} />
        </div>

        {/* Rating */}
        <div className="text-center">
          {record.rated ? (
            <RatingTick before={end.rating.before} after={end.rating.after} delta={end.rating.delta} />
          ) : (
            <p className="text-[14px] font-semibold text-fg-muted">{t("unratedLabel")}</p>
          )}
          <p className="tabular mt-1 text-[13px] font-semibold text-fg-muted">
            {t("accuracy")} {accuracy}% · {avg.toFixed(1)} s · +{end.xp} XP
          </p>
        </div>

        {rematch.state === "offered" && rematch.offerFrom && (
          <div className="flex items-center gap-3 rounded-md bg-brand-tint px-3 py-2.5">
            <PlayerAvatar name={rematch.offerFrom.name} color={rematch.offerFrom.avatarColor} size={32} className="rounded-md" />
            <p className="min-w-0 flex-1 text-[14px] font-semibold text-fg">{rematch.offerFrom.name.split(" ")[0]} revansh taklif qildi</p>
            <button type="button" onClick={rematch.decline} className="min-h-11 px-2 text-[13px] font-semibold text-fg-muted hover:text-fg">
              Rad etish
            </button>
          </div>
        )}

        {/* Keys */}
        <div className="space-y-2">
          <Link href={`/duel/${record.duelId}/review`} className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-14 text-[19px]")}>
            {t("review")}
          </Link>
          <div className="grid grid-cols-2 gap-2">
            {isDaily ? (
              <Link href="/daily-duels" className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold")}>
                <RotateCcw /> Kunlik duellar
              </Link>
            ) : rematch.enabled ? (
              <button
                type="button"
                disabled={rematch.state !== "idle" && rematch.state !== "offered"}
                onClick={rematch.state === "offered" ? rematch.accept : rematch.request}
                className={cn(pressKey({ tone: rematch.state === "offered" ? "primary" : "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold")}
              >
                <RotateCcw />{" "}
                {rematch.state === "requested"
                  ? "Kutilmoqda…"
                  : rematch.state === "offered"
                    ? "Qabul qilish"
                    : rematch.state === "idle"
                      ? t("rematch")
                      : rematch.state === "declined"
                        ? "Rad etildi"
                        : "Mumkin emas"}
              </button>
            ) : (
              // Mock mode: the opponent is always a bot, which accepts at once → straight into a new duel.
              <Link href={`/duel/live?subject=${record.subjectId}&mode=${record.mode}&rated=${record.rated ? 1 : 0}&bot=1`} className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold")}>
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
              onClick={() => {
                sendFriendRequest(opponent.id);
                setFriendSent(true);
                toast.success("So‘rov yuborildi");
              }}
            >
              <UserPlus className="size-4" /> {t("addFriend")}
            </button>
          )}
          <button className="flex min-h-11 items-center gap-1.5 hover:text-fg" onClick={share}>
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

function RatingTick({ before, after, delta }: { before: number; after: number; delta: number }) {
  const [value, setValue] = useState(before);
  useEffect(() => {
    const controls = animate(before, after, {
      duration: 1.1,
      delay: 0.4,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => setValue(Math.round(v)),
    });
    return () => controls.stop();
  }, [before, after]);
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
