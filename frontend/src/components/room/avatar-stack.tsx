import { PlayerAvatar } from "@/components/game/player-avatar";
import type { MockUser } from "@/lib/api";

export function AvatarStack({ users, max = 4, size = 24 }: { users: MockUser[]; max?: number; size?: number }) {
  const shown = users.slice(0, max);
  const rest = users.length - shown.length;
  return (
    <div className="flex items-center">
      {shown.map((u, i) => (
        <span key={u.id} className="rounded-full ring-2 ring-elev" style={{ marginLeft: i ? -size * 0.3 : 0 }} title={u.name}>
          <PlayerAvatar name={u.name} color={u.avatarColor} size={size} />
        </span>
      ))}
      {rest > 0 && (
        <span
          className="tabular grid place-items-center rounded-full bg-subtle text-[10.5px] font-semibold text-fg-muted ring-2 ring-elev"
          style={{ width: size, height: size, marginLeft: -size * 0.3 }}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}
