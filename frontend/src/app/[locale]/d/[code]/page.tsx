"use client";

import { use, useEffect, useState } from "react";
import { Swords } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { LogoMark } from "@/components/brand/logo";
import { pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { subjectName } from "@/components/kit";
import { USERS } from "@/lib/api";
import { fetchChallenge, USE_BACKEND } from "@/lib/backend";
import { MODE_CONFIG } from "@/lib/types/domain";
import type { ChallengeInfo } from "@/lib/types/events";

const MODE_NAME = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Kunlik" } as const;

/** Landing for a shared duel link (PRD §4.1.3). Real mode loads the challenge from the server. */
export default function DuelLinkPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return USE_BACKEND ? <RealLink code={code} /> : <MockLink code={code} />;
}

function MockLink({ code }: { code: string }) {
  const host = USERS[0];
  return (
    <Shell>
      <Host name={host.name} color={host.avatarColor} />
      <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">{host.name.split(" ")[0]} sizni duelga chaqirdi</h1>
      <p className="text-[13.5px] text-fg-muted">
        Matematika · Blitz · 7 savol · reyting <span className="tabular text-fg">{host.ratings.math.rating}</span>
      </p>
      <p className="tabular text-[12px] text-fg-faint">Kod: {code}</p>
      <Keys acceptHref="/duel/live?subject=math&mode=blitz&rated=0&bot=1" />
    </Shell>
  );
}

function RealLink({ code }: { code: string }) {
  const [info, setInfo] = useState<ChallengeInfo | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchChallenge(code)
      .then((c) => alive && setInfo(c))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [code]);

  if (failed) return <Problem text="Server bilan aloqa yo‘q. Keyinroq urinib ko‘ring." />;
  if (info === undefined) return <Shell><p className="text-[13.5px] text-fg-muted">Yuklanmoqda…</p></Shell>;
  if (info === null) return <Problem text="Bunday chaqiruv topilmadi. Havolani tekshiring." />;
  if (info.status === "accepted") return <Problem text="Bu havola allaqachon ishlatilgan." />;
  if (info.status === "expired") return <Problem text="Bu chaqiruvning muddati tugagan. Do‘stingizdan yangi havola so‘rang." />;
  if (info.status === "cancelled") return <Problem text="Bu chaqiruv bekor qilingan." />;

  const query = `challenge=${info.code}&subject=${info.subjectId}&mode=${info.mode}&rated=${info.rated ? 1 : 0}`;
  return (
    <Shell>
      <Host name={info.from.name} color={info.from.avatarColor} />
      <h1 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">
        {info.isMine ? "Sizning chaqiruvingiz" : `${info.from.name.split(" ")[0]} sizni duelga chaqirdi`}
      </h1>
      <p className="text-[13.5px] text-fg-muted">
        {subjectName(info.subjectId)} · {MODE_NAME[info.mode]} · {info.totalQuestions ?? MODE_CONFIG[info.mode].questions} savol ·{" "}
        {info.rated ? "reytingli" : "reytingsiz"} · reyting <span className="tabular text-fg">{info.from.rating}</span>
      </p>
      <p className="tabular text-[12px] text-fg-faint">Kod: {info.code}</p>
      {info.isMine ? (
        <div className="space-y-2">
          <Link href={`/duel/live?${query}&host=1`} className={pressKey({ tone: "primary", size: "xl", block: true })}>
            <Swords /> Do‘stni kutish
          </Link>
        </div>
      ) : (
        <Keys acceptHref={`/duel/live?${query}`} />
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4">
      <div className="w-full max-w-sm space-y-6 text-center">
        <LogoMark className="mx-auto size-8" />
        <div className="space-y-3">{children}</div>
      </div>
    </main>
  );
}

function Host({ name, color }: { name: string; color: string }) {
  return <PlayerAvatar name={name} color={color} size={56} className="mx-auto" ring="var(--brand)" />;
}

function Keys({ acceptHref }: { acceptHref: string }) {
  return (
    <div className="space-y-2 pt-3">
      <Link href={acceptHref} className={pressKey({ tone: "primary", size: "xl", block: true })}>
        <Swords /> Qabul qilish
      </Link>
      <Link href="/login" className={pressKey({ tone: "plain", size: "lg", block: true })}>
        Hisobim yo‘q — ro‘yxatdan o‘tish
      </Link>
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <Shell>
      <p className="text-[15px] text-fg-muted">{text}</p>
      <Link href="/play" className={pressKey({ tone: "primary", size: "lg" })}>
        Yangi duel
      </Link>
    </Shell>
  );
}
