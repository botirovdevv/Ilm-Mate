import { PlayerAvatar } from "@/components/game/player-avatar";
import type { MockUser } from "@/lib/api";
import { cn } from "@/lib/utils";

type Presence = MockUser["online"];

const DOT: Record<Presence, string> = {
  online: "bg-ok",
  duel: "bg-opp",
  room: "bg-info",
  offline: "bg-fg-faint",
};

export function presenceLabel(u: Pick<MockUser, "online" | "lastSeen">) {
  if (u.online === "online") return "Onlayn";
  if (u.online === "duel") return "Duelda";
  if (u.online === "room") return "Xonada";
  return `Oxirgi marta ${u.lastSeen}`;
}

/** Avatar with a presence dot in the corner. */
export function PresenceAvatar({ user, size = 36, className }: { user: MockUser; size?: number; className?: string }) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <PlayerAvatar name={user.name} color={user.avatarColor} size={size} />
      <span
        aria-label={presenceLabel(user)}
        className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-elev", DOT[user.online])}
      />
    </span>
  );
}

export function PresenceText({ user, className }: { user: MockUser; className?: string }) {
  return (
    <span className={cn("text-[12.5px]", user.online === "offline" ? "text-fg-faint" : "text-fg-muted", className)}>
      {presenceLabel(user)}
    </span>
  );
}
