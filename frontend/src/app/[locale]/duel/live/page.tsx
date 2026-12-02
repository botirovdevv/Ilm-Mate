"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AnimatePresence, motion } from "motion/react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { createDuelTransport, type DuelTransport } from "@/lib/realtime";
import { ensureLogin, USE_BACKEND } from "@/lib/backend";
import { getClassMatch } from "@/lib/api/teacher-server";
import { useDuel } from "@/lib/stores/duel-store";
import { DuelView } from "@/components/game/duel-view";
import { useSession } from "@/lib/stores/session-store";
import { type DuelMode, type PlayerSummary } from "@/lib/types/domain";
import type { ChallengeErrorReason, ClassMatchErrorReason, ClassMatchInfo } from "@/lib/types/events";
import { PressKey, pressKey } from "@/components/game/press-key";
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
  // Friend link (/d/:code): the challenger waits (`host=1`), the friend accepts. Real backend only.
  const challenge = USE_BACKEND ? params.get("challenge") : null;
  const isHost = params.get("host") === "1";
  // Tournament game (/t/:id paired me): re-sync that duel. Real backend only.
  const tournament = USE_BACKEND ? params.get("tournament") : null;
  const [challengeError, setChallengeError] = useState<ChallengeErrorReason | null>(null);
  // Teacher-run class duel: wait until the paired classmate is on this screen too. Mock mode plays a bot.
  const classMatchId = USE_BACKEND ? params.get("classMatch") : null;
  const [classMatch, setClassMatch] = useState<ClassMatchInfo | null>(null);
  const [classError, setClassError] = useState<ClassMatchErrorReason | null>(null);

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
        t.on("opponent.answered", (p) => useDuel.getState().onOpponentAnswered(p)),
        t.on("question.result", (p) => useDuel.getState().onResult(p)),
        t.on("reaction.send", (p) => useDuel.getState().onReaction(p.from, p.code)),
        t.on("duel.end", (p) => {
          useDuel.getState().onEnd(p);
          useSession.getState().applyDuelResult(p.rating.after, p.xp);
          // Tournament game: back to the tournament (the next pairing happens there).
          if (tournament) {
            toast(p.outcome === "win" ? "G‘alaba!" : p.outcome === "draw" ? "Durang" : "Mag‘lubiyat", { description: "Turnirga qaytamiz…" });
            setTimeout(() => router.replace(`/t/${tournament}`), 2500);
          } else setTimeout(() => router.replace(`/duel/${p.duelId}/result`), 900);
        }),
        t.on("challenge.error", (p) => setChallengeError(p.reason)),
        t.on("classduel.update", (p) => p.id === classMatchId && setClassMatch(p)),
        t.on("classduel.error", (p) => p.matchId === classMatchId && setClassError(p.reason)),
      ];
      let noGame: ReturnType<typeof setTimeout> | null = null;
      if (tournament) {
        // Re-sync the running tournament game (never the matchmaking queue); none → back to the tournament.
        offs.push(t.on("match.found", () => noGame && clearTimeout(noGame)));
        t.emit("tournament.watch", { tournamentId: tournament });
        noGame = setTimeout(() => !useDuel.getState().match && router.replace(`/t/${tournament}`), 6000);
      } else if (challenge) t.emit(isHost ? "challenge.wait" : "challenge.accept", { code: challenge });
      else if (classMatchId) {
        void getClassMatch(classMatchId).then(setClassMatch, () => setClassError("not_found"));
        t.emit("classduel.ready", { matchId: classMatchId });
      } else if (params.get("classMatch")) t.emit("queue.join", { subjectId, mode, rated: false, language: "uz", vsBot: true });
      else t.emit("queue.join", { subjectId, mode, rated: vsBot ? false : rated, language: "uz", vsBot });
      cleanup = () => {
        if (noGame) clearTimeout(noGame);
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

  // Stall guard: if the server stops answering (restart, network loss) the question timer runs out and nothing
  // follows. After a grace period, tell the player and offer a way out instead of waiting forever.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!USE_BACKEND || duel.phase !== "question") return;
    const st = useDuel.getState();
    const left = st.deadline - (Date.now() + st.clockOffset);
    const id = window.setTimeout(() => {
      const now = useDuel.getState();
      if (now.phase === "question" && now.index === duel.index) setStalled(true);
    }, Math.max(0, left) + 15_000);
    return () => window.clearTimeout(id);
  }, [duel.phase, duel.index]);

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
      {stalled && duel.phase === "question" && (
        <div role="alert" className="fixed inset-x-3 bottom-4 z-50 mx-auto flex max-w-xl items-center gap-3 rounded-lg bg-elev p-4 shadow-lg">
          <p className="flex-1 text-[14px] font-semibold text-fg">Server bilan aloqa uzildi. Duel davom eta olmaydi.</p>
          <Link href="/play" className={pressKey({ tone: "plain" })}>Chiqish</Link>
        </div>
      )}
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
      {classError && duel.phase === "queue" && <ClassMatchErrorView reason={classError} />}
      {!classError && duel.phase === "queue" && classMatchId && (
        <ClassMatchWaitView
          match={classMatch}
          meId={me.id}
          onCancel={() => {
            transport.current?.emit("queue.leave");
            router.replace("/classes");
          }}
        />
      )}
      {!challengeError && duel.phase === "queue" && !challenge && !classMatchId && (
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

const CLASS_ERRORS: Record<ClassMatchErrorReason, string> = {
  not_found: "Bunday sinf dueli topilmadi.",
  not_yours: "Bu duel sizga tayinlanmagan.",
  expired: "Duel muddati tugadi (10 daqiqa). Ustozdan qayta tayinlashni so‘rang.",
  cancelled: "Ustoz bu duelni bekor qildi.",
  finished: "Bu duel allaqachon tugagan.",
  busy: "Siz hozir boshqa duelda o‘ynayapsiz.",
};

function ClassMatchErrorView({ reason }: { reason: ClassMatchErrorReason }) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-[16px] text-fg-muted">{CLASS_ERRORS[reason]}</p>
      <Link href="/classes" className={pressKey({ tone: "primary", size: "lg" })}>Sinfga qaytish</Link>
    </section>
  );
}

function ClassMatchWaitView({ match, meId, onCancel }: { match: ClassMatchInfo | null; meId: string; onCancel: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const mine = match ? (match.a.user.id === meId ? match.a : match.b) : null;
  const other = match ? (match.a.user.id === meId ? match.b : match.a) : null;
  const left = match ? Math.max(0, Math.round((match.expiresAt - now) / 1000)) : 0;
  return (
    <section className="flex flex-1 flex-col justify-center gap-8 px-6">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-fg-muted">{match ? `${match.className} · ustoz dueli` : "Sinf dueli"}</p>
        <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-fg">
          {other?.ready ? "Raqib tayyor — boshlanmoqda…" : "Sinfdoshingiz kutilmoqda"}
        </h1>
        {match && (
          <p className="tabular text-sm text-fg-muted">
            U ham duel sahifasini ochishi bilan duel boshlanadi · {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
          </p>
        )}
      </div>
      {mine && other && (
        <div className="divide-y divide-line rounded-2xl border-[1.5px] border-line">
          {[mine, other].map((s, i) => (
            <div key={s.user.id} className="flex items-center gap-4 px-4 py-4">
              <PlayerAvatar name={s.user.name} color={s.user.avatarColor} size={44} ring={i === 0 ? "var(--brand)" : "var(--opp)"} />
              <p className="min-w-0 flex-1 truncate text-[17px] font-semibold text-fg">{i === 0 ? "Siz" : s.user.name}</p>
              <span className={`text-sm font-bold ${s.ready || i === 0 ? "text-ok" : "text-fg-muted"}`}>{s.ready || i === 0 ? "Tayyor" : "Kutilmoqda"}</span>
            </div>
          ))}
        </div>
      )}
      <PressKey tone="plain" size="lg" onClick={onCancel} className="self-start">
        Chiqish
      </PressKey>
    </section>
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
