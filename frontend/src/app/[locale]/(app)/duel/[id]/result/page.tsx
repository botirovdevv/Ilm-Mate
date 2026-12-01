"use client";

import { use, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { fetchDuelRecord, type DuelRecord } from "@/lib/realtime/duel-records";
import { useRematch, type RematchState } from "@/lib/realtime/rematch";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { DuelResultCard } from "@/components/game/duel-result-card";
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

  const keyClass = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12 text-[16px] font-bold");
  // Mock mode leaves this undefined: the card's default link starts a bot rematch (the bot accepts at once).
  const rematchSlot = isDaily ? (
    <Link href="/daily-duels" className={keyClass}>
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
  ) : undefined;

  const notice =
    rematch.state === "offered" && rematch.offerFrom ? (
      <div className="flex items-center gap-3 rounded-md bg-brand-tint px-3 py-2.5">
        <PlayerAvatar name={rematch.offerFrom.name} color={rematch.offerFrom.avatarColor} size={32} className="rounded-md" />
        <p className="min-w-0 flex-1 text-[14px] font-semibold text-fg">{rematch.offerFrom.name.split(" ")[0]} revansh taklif qildi</p>
        <button type="button" onClick={rematch.decline} className="min-h-11 px-2 text-[13px] font-semibold text-fg-muted hover:text-fg">
          Rad etish
        </button>
      </div>
    ) : null;

  return (
    <DuelResultCard
      outcome={end.outcome}
      reason={end.reason}
      integrity={end.integrity}
      me={me}
      opponent={opponent}
      score={end.score}
      rated={record.rated}
      rating={end.rating}
      accuracy={accuracy}
      avg={avg}
      xp={end.xp}
      reviewHref={`/duel/${record.duelId}/review`}
      rematchHref={`/duel/live?subject=${record.subjectId}&mode=${record.mode}&rated=${record.rated ? 1 : 0}&bot=1`}
      rematchSlot={rematchSlot}
      notice={notice}
      friendSent={friendSent}
      onAddFriend={() => {
        sendFriendRequest(opponent.id);
        setFriendSent(true);
        toast.success("So‘rov yuborildi");
      }}
      onShare={share}
    />
  );
}
