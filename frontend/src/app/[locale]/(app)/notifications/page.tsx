"use client";

import { toast } from "sonner";
import {
  Award, Bell, ClipboardList, DoorOpen, Flag, Flame, Hourglass, Medal, RotateCcw, Settings, ShieldAlert, Swords, Trophy, UserCheck, UserPlus, UsersRound, type LucideIcon,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { EmptyLine, TitleRow } from "@/components/social/ui";
import { markAllRead, timeAgo, useNotifications } from "@/lib/api";
import { markNotificationRead, useNow } from "@/lib/api/social";
import { cn } from "@/lib/utils";

type Kind = ReturnType<typeof useNotifications>[number]["kind"];

const KIND: Record<Kind, { icon: LucideIcon; color: string }> = {
  duel_invite: { icon: Swords, color: "#81b64c" },
  daily_turn: { icon: Hourglass, color: "#e8a33d" },
  friend_request: { icon: UserPlus, color: "#6aa6ff" },
  friend_accepted: { icon: UserCheck, color: "#6aa6ff" },
  rematch_missed: { icon: RotateCcw, color: "#e8a33d" },
  duel_result: { icon: Flag, color: "#81b64c" },
  streak: { icon: Flame, color: "#fa8a3c" },
  league: { icon: Trophy, color: "#f2c14e" },
  room: { icon: DoorOpen, color: "#4bbf8c" },
  badge: { icon: Award, color: "#c58af9" },
  assignment: { icon: ClipboardList, color: "#4b9bea" },
  community: { icon: UsersRound, color: "#e8a33d" },
  tournament: { icon: Medal, color: "#f2c14e" },
  moderation: { icon: ShieldAlert, color: "#fa6a5b" },
  class_duel: { icon: Swords, color: "#4b9bea" },
};

export default function NotificationsPage() {
  const all = useNotifications();
  const now = useNow();
  const unread = all.filter((n) => !n.read).length;
  const list = [...all].sort((a, b) => b.at - a.at);

  return (
    <div className="mx-auto max-w-[760px] space-y-3">
      <TitleRow
        title="Bildirishnomalar"
        action={
          <Link href="/settings?section=notifications" aria-label="Sozlamalar" className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-elev hover:text-fg">
            <Settings className="size-5" />
          </Link>
        }
      />

      {unread > 0 && (
        <div className="flex justify-end">
          <button
            onClick={() => {
              markAllRead();
              toast.success("Hammasi o‘qildi");
            }}
            className="h-11 px-1 text-[14px] font-bold text-brand-text hover:underline"
          >
            Hammasini o‘qish
          </button>
        </div>
      )}

      <ul className="rounded-lg bg-elev py-1">
        {list.length === 0 ? (
          <li>
            <EmptyLine text="Bildirishnomalar yo‘q" />
          </li>
        ) : (
          list.map((n) => {
            const k = KIND[n.kind] ?? { icon: Bell, color: "#bab9b7" };
            const Icon = k.icon;
            return (
              <li key={n.id}>
                <Link
                  href={n.href}
                  onClick={() => markNotificationRead(n.id)}
                  className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-black/15"
                >
                  <Icon className="size-6 shrink-0" style={{ color: k.color }} />
                  <span className={cn("min-w-0 flex-1 truncate text-[15px]", n.read ? "text-fg-muted" : "font-bold text-fg")}>{n.text}</span>
                  <span className="shrink-0 text-[12px] text-fg-faint">{timeAgo(n.at, now)}</span>
                  {!n.read && <span aria-label="O‘qilmagan" className="size-2.5 shrink-0 rounded-full bg-brand" />}
                </Link>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
