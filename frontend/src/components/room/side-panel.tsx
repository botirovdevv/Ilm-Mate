"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Crown, Flag, Mic, MicOff, Plus, Send, Shield, UserMinus, X } from "lucide-react";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { Badge, Tabs, inputCls } from "@/components/kit";
import { ME_ID, type MockUser } from "@/lib/api";
import { GOAL_POOL, hashStr } from "@/lib/api/rooms";
import { cn } from "@/lib/utils";

/** `author` = sender name/colour for messages from people no longer in the room (real mode). */
export interface ChatMsg { id: string; from: string; text: string; system?: boolean; author?: { name: string; avatarColor: string } }
export interface Goal { id: string; text: string; done: boolean }

type Tab = "chat" | "members" | "goals";

export function SidePanel({
  members,
  hostId,
  coHostId,
  isHost,
  messages,
  onSend,
  hostMuted,
  onMute,
  onKick,
  onReport,
  className,
  onClose,
}: {
  /** Real mode: report someone's chat message to moderators. */
  onReport?: (m: ChatMsg) => void;
  className?: string;
  onClose?: () => void;
  members: MockUser[];
  hostId: string;
  coHostId?: string;
  isHost: boolean;
  messages: ChatMsg[];
  onSend: (text: string) => void;
  hostMuted: Set<string>;
  onMute: (id: string) => void;
  onKick: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("chat");
  return (
    <div className={cn("flex flex-col overflow-hidden rounded-lg bg-elev lg:h-[calc(100dvh-160px)] lg:min-h-[480px]", className)}>
      <div className="flex shrink-0 items-center gap-2 px-4">
        <Tabs
          value={tab}
          onChange={setTab}
          className="min-w-0 flex-1 border-b-0"
          options={[
            { value: "chat", label: "Chat" },
            { value: "members", label: "A’zolar", count: members.length },
            { value: "goals", label: "Maqsadlar" },
          ]}
        />
        {onClose && (
          <button onClick={onClose} aria-label="Yopish" className="grid size-10 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-subtle lg:hidden">
            <X className="size-5" />
          </button>
        )}
      </div>
      {/* Panes stay mounted so drafts and goals survive tab switches. */}
      <div className={tab === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <Chat members={members} messages={messages} onSend={onSend} onReport={onReport} />
      </div>
      <div className={tab === "members" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <Members members={members} hostId={hostId} coHostId={coHostId} isHost={isHost} hostMuted={hostMuted} onMute={onMute} onKick={onKick} />
      </div>
      <div className={tab === "goals" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <Goals members={members} />
      </div>
    </div>
  );
}

function Chat({ members, messages, onSend, onReport }: { members: MockUser[]; messages: ChatMsg[]; onSend: (t: string) => void; onReport?: (m: ChatMsg) => void }) {
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);
  const byId = (id: string) => members.find((m) => m.id === id);

  return (
    <>
      <div ref={listRef} className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {messages.map((m) => {
          if (m.system) {
            return (
              <p key={m.id} className="text-center text-[12px] text-fg-faint">
                {m.text}
              </p>
            );
          }
          const u = byId(m.from) ?? m.author;
          const me = m.from === ME_ID;
          return (
            <div key={m.id} className={cn("flex items-start gap-2", me && "flex-row-reverse")}>
              <PlayerAvatar name={u?.name ?? "?"} color={u?.avatarColor ?? "var(--line-strong)"} size={24} />
              <div className={cn("max-w-[80%] rounded-lg px-2.5 py-1.5 text-[13px]", me ? "bg-brand-tint text-fg" : "bg-subtle text-fg")}>
                {!me && <p className="text-[11.5px] font-semibold text-fg-muted">{u?.name.split(" ")[0] ?? "Mehmon"}</p>}
                <p className="break-words">{m.text}</p>
              </div>
              {!me && onReport && (
                <button onClick={() => onReport(m)} aria-label="Xabar ustidan shikoyat" className="grid size-8 shrink-0 place-items-center rounded-md text-fg-faint hover:bg-subtle hover:text-bad">
                  <Flag className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <form
        className="flex shrink-0 gap-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          onSend(text.trim());
          setText("");
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Xabar…" maxLength={300} className={cn(inputCls, "h-11 text-[15px]")} aria-label="Xabar" />
        <button type="submit" aria-label="Yuborish" className="grid size-11 shrink-0 place-items-center rounded-md bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-45" disabled={!text.trim()}>
          <Send className="size-4" />
        </button>
      </form>
    </>
  );
}

function Members({
  members, hostId, coHostId, isHost, hostMuted, onMute, onKick,
}: {
  members: MockUser[]; hostId: string; coHostId?: string; isHost: boolean; hostMuted: Set<string>; onMute: (id: string) => void; onKick: (id: string) => void;
}) {
  return (
    <ul className="flex-1 overflow-y-auto">
      {members.map((m) => {
        const me = m.id === ME_ID;
        const role = m.id === hostId ? "Host" : m.id === coHostId ? "Co-host" : "A’zo";
        return (
          <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
            <PlayerAvatar name={m.name} color={m.avatarColor} size={30} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium text-fg">{me ? `${m.name} (siz)` : m.name}</p>
              <p className="flex items-center gap-1.5 text-[12px] text-fg-muted">
                {role === "Host" ? <Crown className="size-3 text-opp" /> : role === "Co-host" ? <Shield className="size-3 text-info" /> : null}
                {role}
                {hostMuted.has(m.id) && <Badge tone="bad" className="ml-1">ovozsiz</Badge>}
              </p>
            </div>
            {isHost && !me && (
              <div className="flex gap-1">
                <button
                  onClick={() => onMute(m.id)}
                  aria-label={hostMuted.has(m.id) ? "Ovozini yoqish" : "Ovozsiz qilish"}
                  title={hostMuted.has(m.id) ? "Ovozini yoqish" : "Ovozsiz qilish"}
                  className="grid size-9 place-items-center rounded-md text-fg-muted hover:bg-subtle hover:text-fg"
                >
                  {hostMuted.has(m.id) ? <Mic className="size-3.5" /> : <MicOff className="size-3.5" />}
                </button>
                <button
                  onClick={() => onKick(m.id)}
                  aria-label="Chiqarish"
                  title="Chiqarish"
                  className="grid size-9 place-items-center rounded-md text-fg-muted hover:bg-bad-tint hover:text-bad"
                >
                  <UserMinus className="size-3.5" />
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Goals({ members }: { members: MockUser[] }) {
  const [mine, setMine] = useState<Goal[]>([{ id: "g0", text: "Pomodoro davomida telefonni olmaslik", done: false }]);
  const [text, setText] = useState("");
  const others = members.filter((m) => m.id !== ME_ID).slice(0, 6);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-4 py-3">
      <section className="space-y-2">
        <h3 className="text-[12.5px] font-semibold text-fg-muted">Mening maqsadlarim</h3>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            setMine((g) => [...g, { id: `g${g.length + 1}-${text.length}`, text: text.trim(), done: false }]);
            setText("");
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Sessiya maqsadi…" maxLength={80} className={inputCls} aria-label="Yangi maqsad" />
          <button type="submit" aria-label="Qo‘shish" className="grid size-9 shrink-0 place-items-center rounded-md bg-subtle text-fg hover:bg-line">
            <Plus className="size-4" />
          </button>
        </form>
        <ul className="space-y-0.5">
          {mine.map((g) => (
            <li key={g.id}>
              <button
                onClick={() => setMine((all) => all.map((x) => (x.id === g.id ? { ...x, done: !x.done } : x)))}
                className="flex w-full items-start gap-2.5 rounded-md px-1.5 py-1.5 text-left text-[13.5px] hover:bg-subtle/60"
              >
                <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded border", g.done ? "border-brand bg-brand text-brand-fg" : "border-line-strong")}>
                  {g.done && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className={g.done ? "text-fg-faint line-through" : "text-fg"}>{g.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h3 className="text-[12.5px] font-semibold text-fg-muted">Boshqalar</h3>
        <ul className="space-y-2">
          {others.map((m) => {
            const h = hashStr(m.id);
            const done = h % 4 === 0;
            return (
              <li key={m.id} className="flex items-start gap-2.5">
                <PlayerAvatar name={m.name} color={m.avatarColor} size={22} />
                <div className="min-w-0 text-[13px]">
                  <p className="text-[12px] text-fg-muted">{m.name.split(" ")[0]}</p>
                  <p className={cn("flex items-center gap-1", done ? "text-fg-faint line-through" : "text-fg")}>
                    {done && <Check className="size-3 text-ok" strokeWidth={3} />}
                    {GOAL_POOL[h % GOAL_POOL.length]}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
