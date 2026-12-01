"use client";

import { useState } from "react";
import { Check, CircleHelp, Flame, Lock, Pause, Plus, Shuffle, Trophy } from "lucide-react";
import { toast } from "sonner";
import { PressKey } from "@/components/game/press-key";
import { Badge, Modal } from "@/components/kit";
import { cn } from "@/lib/utils";
import { setTournamentRegistered, tournamentErrorText, type TournamentInfo } from "@/lib/api/tournaments";
import type { DuelMode } from "@/lib/types/domain";

export type TournamentFormat = "arena" | "swiss" | "knockout";

export const FORMAT_LABEL: Record<TournamentFormat, string> = { arena: "Arena", swiss: "Swiss", knockout: "Olimpiya" };
const FORMAT_TONE: Record<TournamentFormat, "brand" | "info" | "opp"> = { arena: "brand", swiss: "info", knockout: "opp" };

export const MODE_LABEL: Record<DuelMode, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Kunlik" };

export const FORMAT_INFO: { format: TournamentFormat; text: string }[] = [
  { format: "arena", text: "Belgilangan vaqt ichida (masalan 60 daqiqa) imkon qadar ko‘p duel. G‘alaba — 2 ochko, durang — 1. Ketma-ket 2 g‘alabadan keyin olov seriyasi: ochkolar ikki barobar." },
  { format: "swiss", text: "Har turda o‘xshash ochkoli o‘yinchilar juftlanadi, hech kim chiqib ketmaydi. 5–7 tur, eng ko‘p ochko to‘plagan g‘olib." },
  { format: "knockout", text: "Olimpiya tizimi: 16 kishilik setka, yutqazgan chiqib ketadi. Har bosqich — 7 savollik duel, final esa 3 duellik seriya." },
];

export const FORMAT_ICON: Record<TournamentFormat, { icon: typeof Trophy; color: string }> = {
  arena: { icon: Flame, color: "#e8a33d" },
  swiss: { icon: Shuffle, color: "#6aa6ff" },
  knockout: { icon: Trophy, color: "#f2c14e" },
};

export function FormatBadge({ format }: { format: TournamentFormat }) {
  return <Badge tone={FORMAT_TONE[format]}>{FORMAT_LABEL[format]}</Badge>;
}

export function LivePulse({ label = "Jonli" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-bad">
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-bad opacity-60" />
        <span className="relative inline-flex size-2 rounded-full bg-bad" />
      </span>
      {label}
    </span>
  );
}

const BLOCK_TEXT: Record<NonNullable<TournamentInfo["joinBlock"]>, string> = {
  closed: "Yopilgan",
  rating_low: "Reyting past",
  rating_high: "Reyting baland",
  full: "To‘lgan",
  members_only: "A’zolar uchun",
};

/** Join / leave key. Real mode: REST join / withdraw (in a live arena: pause / continue); shows why joining is blocked. */
export function RegisterButton({ t, size = "md", block, className }: { t: TournamentInfo; size?: "sm" | "md" | "lg" | "xl"; block?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);
  const on = t.registered;
  const live = t.status === "live";
  const blocked = !on ? t.joinBlock : null;
  return (
    <PressKey
      size={size}
      block={block}
      tone={on ? "plain" : "primary"}
      className={className}
      disabled={busy || !!blocked}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setBusy(true);
        try {
          await setTournamentRegistered(t, !on);
          if (on) toast(live ? `«${t.name}» — pauza` : `«${t.name}» ro‘yxatidan chiqdingiz`);
          else toast.success(live ? `«${t.name}» — juftlash kutilmoqda` : `«${t.name}» — yozildingiz`);
        } catch (err) {
          toast.error(tournamentErrorText(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {blocked ? <Lock /> : on ? live ? <Pause /> : <Check /> : <Plus />}
      {blocked ? BLOCK_TEXT[blocked] : on ? (live ? "Pauza" : "Yozilgansiz") : "Qo‘shilish"}
    </PressKey>
  );
}

/** Small "?" key that explains tournament formats (and optionally the prize) in a Modal. */
export function FormatHelp({ only, prize, className }: { only?: TournamentFormat; prize?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const items = FORMAT_INFO.filter((f) => !only || f.format === only);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Formatlar haqida"
        className={cn("grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15 hover:text-fg", className)}
      >
        <CircleHelp className="size-5" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={only ? FORMAT_LABEL[only] : "Formatlar"}>
        <div className="space-y-4">
          {items.map((f) => (
            <div key={f.format} className="space-y-1">
              {!only && <p className="text-[15px] font-bold text-fg">{FORMAT_LABEL[f.format]}</p>}
              <p className="text-[14px] leading-relaxed text-fg-muted">{f.text}</p>
            </div>
          ))}
          {prize && (
            <div className="space-y-1">
              <p className="text-[15px] font-bold text-fg">Mukofot</p>
              <p className="text-[14px] text-fg-muted">{prize}</p>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
