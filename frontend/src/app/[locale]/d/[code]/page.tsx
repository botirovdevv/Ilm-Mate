"use client";

import { use } from "react";
import { Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LogoMark } from "@/components/brand/logo";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { USERS } from "@/lib/api";

/** Landing for a shared duel link (PRD §4.1.3). */
export default function DuelLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const host = USERS[0];
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4">
      <div className="w-full max-w-sm space-y-6 text-center">
        <LogoMark className="mx-auto size-8" />
        <div className="space-y-3">
          <PlayerAvatar name={host.name} color={host.avatarColor} size={56} className="mx-auto" ring="var(--brand)" />
          <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">{host.name.split(" ")[0]} sizni duelga chaqirdi</h1>
          <p className="text-[13.5px] text-fg-muted">
            Matematika · Blitz · 7 savol · reyting <span className="tabular text-fg">{host.ratings.math.rating}</span>
          </p>
          <p className="tabular text-[12px] text-fg-faint">Kod: {code}</p>
        </div>
        <div className="space-y-2">
          <Link href="/duel/live?subject=math&mode=blitz&rated=0&bot=1" className={pressKey({ tone: "primary", size: "xl", block: true })}>
            <Swords /> Qabul qilish
          </Link>
          <Link href="/login" className={pressKey({ tone: "plain", size: "lg", block: true })}>
            Hisobim yo‘q — ro‘yxatdan o‘tish
          </Link>
        </div>
      </div>
    </main>
  );
}
