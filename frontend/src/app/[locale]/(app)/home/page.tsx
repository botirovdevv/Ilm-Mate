"use client";

import { useState } from "react";
import { BookMarked, Bot, Flame, GraduationCap, Swords, Trophy, Users } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { useSession } from "@/lib/stores/session-store";
import { useDuelHistory, useMe, useMistakes } from "@/lib/api";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "blitz", label: "Blitz" },
  { id: "bullet", label: "Bullet" },
  { id: "rapid", label: "Rapid" },
] as const;

/** chess.com /home: Play panel on the left, three "continue" cards on the right. */
export default function HomePage() {
  const me = useMe();
  const streak = useSession((s) => s.streak);
  const [mode, setMode] = useState<(typeof MODES)[number]["id"]>("blitz");
  const last = useDuelHistory(1)[0];
  const mistakes = useMistakes().filter((m) => !m.mastered);
  const due = mistakes.filter((m) => m.nextReviewAt <= Date.now()).length;

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <div className="flex items-center gap-3">
        <PlayerAvatar name={me.name} color={me.avatarColor} size={40} className="rounded-md" />
        <span className="text-[20px] font-bold text-fg">{me.username}</span>
        <span className="ml-auto flex items-center gap-1.5 text-[20px] font-bold text-fg">
          <Flame className="size-6 text-opp" /> {streak} kun
        </span>
      </div>

      <div className="grid gap-4 rounded-lg lg:grid-cols-[340px_minmax(0,1fr)] lg:bg-sunk-strong lg:p-4 dark:lg:bg-elev/60">
        {/* Play panel */}
        <section className="space-y-3 rounded-lg bg-elev p-4 lg:bg-transparent lg:p-0">
          <h2 className="text-[18px] font-bold text-fg">Duel o‘ynash</h2>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => (
              <button
                key={m.id}
                onClick={() => setMode(m.id)}
                className={cn(
                  "h-12 rounded-md bg-key text-[15px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]",
                  mode === m.id && "ring-2 ring-brand",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <Link href={`/duel/live?subject=math&mode=${mode}&rated=1`} className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "h-16 text-[22px]")}>
            Boshlash
          </Link>
          <div className="space-y-2 pt-2">
            <BigKey href="/play" icon={Swords} color="#e8a33d" label="Fan tanlash" />
            <BigKey href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" icon={Bot} color="#6aa6ff" label="Bot bilan" />
            <BigKey href="/friends" icon={Users} color="#c58af9" label="Do‘st bilan" />
            <BigKey href="/tournaments" icon={Trophy} color="#f2c14e" label="Turnirlar" />
          </div>
        </section>

        {/* Continue cards */}
        <div className="grid gap-4 sm:grid-cols-3">
          <ContinueCard
            icon={BookMarked}
            color="#fa6a5b"
            title="Xatolar daftari"
            big={`${due}`}
            sub={`${mistakes.length} ta savol`}
            progress={mistakes.length ? 1 - due / mistakes.length : 1}
            preview={mistakes[0] && <MathText className="line-clamp-4 text-[14px] leading-relaxed text-fg">{mistakes[0].question.stem}</MathText>}
            href="/practice?tab=mistakes"
            action="Takrorlash"
          />
          <ContinueCard
            icon={GraduationCap}
            color="#4b9bea"
            title="Keyingi mavzu"
            big="Logarifmlar"
            sub="Algebra · 58%"
            progress={0.58}
            preview={<MathText className="text-[22px] text-fg">{"$\\log_a b = c$"}</MathText>}
            href="/practice?topic=log"
            action="Davom etish"
          />
          {last && (
            <ContinueCard
              avatar={<PlayerAvatar name={last.opponent.name} color={last.opponent.avatarColor} size={36} className="rounded-md" />}
              title={`vs ${last.opponent.name}`}
              big={`${Math.max(0, last.end.score.me)} : ${last.end.score.opponent}`}
              sub={last.end.outcome === "win" ? "G‘alaba" : last.end.outcome === "loss" ? "Mag‘lubiyat" : "Durang"}
              preview={
                <div className="flex gap-1">
                  {last.questions.map((q, i) => (
                    <span key={i} className={cn("h-8 flex-1 rounded", q.me.isCorrect ? "bg-ok/70" : "bg-bad/70")} />
                  ))}
                </div>
              }
              href={`/duel/${last.duelId}/review`}
              action="Tahlil qilish"
            />
          )}
        </div>
      </div>
    </div>
  );
}

function BigKey({ href, icon: Icon, color, label }: { href: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; color: string; label: string }) {
  return (
    <Link href={href} className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 justify-start gap-3 px-5 text-[17px]")}>
      <Icon className="!size-6" style={{ color }} />
      {label}
    </Link>
  );
}

function ContinueCard({
  icon: Icon,
  color,
  avatar,
  title,
  big,
  sub,
  progress,
  preview,
  href,
  action,
}: {
  icon?: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  color?: string;
  avatar?: React.ReactNode;
  title: string;
  big: string;
  sub: string;
  progress?: number;
  preview?: React.ReactNode;
  href: string;
  action: string;
}) {
  return (
    <section className="flex flex-col rounded-lg bg-elev p-4">
      <div className="flex items-center gap-3">
        {avatar ?? (Icon && <Icon className="size-9" style={{ color }} />)}
        <p className="min-w-0 truncate text-[15px] font-bold text-fg">{title}</p>
      </div>
      <p className="tabular mt-4 truncate text-[28px] font-bold leading-tight text-fg">{big}</p>
      <p className="text-[13px] font-semibold text-fg-muted">{sub}</p>
      {preview && <div className="mt-4 flex min-h-[96px] items-center rounded-md bg-sunk p-3">{preview}</div>}
      {progress !== undefined && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-sunk-strong">
          <div className="h-full rounded-full bg-opp" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
      <div className="mt-auto pt-5">
        <Link href={href} className={pressKey({ tone: "plain", size: "lg", block: true })}>
          {action}
        </Link>
      </div>
    </section>
  );
}
