"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "@/i18n/navigation";
import { createDuelTransport, type DuelTransport } from "@/lib/realtime";
import { ensureLogin, USE_BACKEND } from "@/lib/backend";
import { useDuel } from "@/lib/stores/duel-store";
import { DuelView } from "@/components/game/duel-view";
import { useSession } from "@/lib/stores/session-store";
import { type DuelMode, type PlayerSummary } from "@/lib/types/domain";
import { PressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";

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
      ];
      t.emit("queue.join", { subjectId, mode, rated: vsBot ? false : rated, language: "uz", vsBot });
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
      {duel.phase === "queue" && (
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
