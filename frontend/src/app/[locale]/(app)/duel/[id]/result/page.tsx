"use client";

import { use, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { fetchDuelRecord, type DuelRecord } from "@/lib/realtime/duel-records";
import { pressKey } from "@/components/game/press-key";
import { DuelResultCard } from "@/components/game/duel-result-card";
import { friendStatus, sendFriendRequest } from "@/lib/api";

/** chess.com game-over modal: verdict, two players, rating, one green key + two grey keys. */
export default function DuelResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useTranslations("result");
  const [record, setRecord] = useState<DuelRecord | null | undefined>(undefined);
  const [friendSent, setFriendSent] = useState(false);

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
    <DuelResultCard
      outcome={end.outcome}
      reason={end.reason}
      me={me}
      opponent={opponent}
      score={end.score}
      rated={record.rated}
      rating={end.rating}
      accuracy={accuracy}
      avg={avg}
      xp={end.xp}
      reviewHref={`/duel/${record.duelId}/review`}
      rematchHref={`/duel/live?subject=${record.subjectId}&mode=${record.mode}&rated=${record.rated ? 1 : 0}`}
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
