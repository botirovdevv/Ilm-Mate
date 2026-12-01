"use client";

import { use, useCallback, useEffect, useMemo, useState } from "react";
import { Copy, DoorOpen, Hand, MessageSquare, MoreHorizontal, SearchX, Users } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { EmptyState, Modal, SubjectDot, subjectName } from "@/components/kit";
import { cn } from "@/lib/utils";
import { Pomodoro } from "@/components/room/pomodoro";
import { VideoStage } from "@/components/room/video-stage";
import { QuizStage } from "@/components/room/quiz-stage";
import { SidePanel, type ChatMsg } from "@/components/room/side-panel";
import { ME_ID, USERS, filterProfanity, useMe, useRoom, userById, type MockUser } from "@/lib/api";
import { CHAT_LINES, ROOM_TYPES, TODAY_ROOM_MINUTES, hashStr, roomTypeMeta, useDbHydrated } from "@/lib/api/rooms";
import type { Room, RoomType } from "@/mocks/db/world";
import { USE_BACKEND } from "@/lib/backend";
import { ServerRoom } from "@/components/room/server-room";

export default function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const upper = decodeURIComponent(code).toUpperCase();
  // Real mode: rooms, chat and members come from the backend, audio/video from LiveKit.
  if (USE_BACKEND) return <ServerRoom key={upper} code={upper} />;
  return <MockRoomPage code={upper} />;
}

function MockRoomPage({ code }: { code: string }) {
  const room = useRoom(code);
  const hydrated = useDbHydrated();

  if (!room) {
    if (!hydrated) return <div className="h-[60vh] animate-pulse rounded-lg bg-elev" aria-busy />;
    return (
      <EmptyState
        icon={<SearchX />}
        title="Room topilmadi"
        action={<Link href="/rooms" className={pressKey({ tone: "primary" })}>Room’lar</Link>}
      />
    );
  }
  return <LiveRoom key={room.code} room={room} />;
}

let msgSeq = 0;
const mid = () => `msg-${++msgSeq}`;

function LiveRoom({ room }: { room: Room }) {
  const router = useRouter();
  const me = useMe();
  const isHost = room.hostId === ME_ID;
  const host = isHost ? me : userById(room.hostId);

  const [mode, setMode] = useState<RoomType>(room.type);
  const [kicked, setKicked] = useState<Set<string>>(() => new Set());
  const [hostMuted, setHostMuted] = useState<Set<string>>(() => new Set());
  const [guests, setGuests] = useState<MockUser[]>([]);
  const [hand, setHand] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>(() => [
    { id: mid(), from: "system", text: "Siz room’ga qo‘shildingiz", system: true },
    ...(room.memberIds.length > 1
      ? [
          { id: mid(), from: room.hostId, text: "Xush kelibsiz! Bugungi maqsadlaringizni «Maqsadlar»ga yozib qo‘ying." },
          { id: mid(), from: room.memberIds.find((x) => x !== room.hostId) ?? room.hostId, text: "Salom hammaga 👋" },
        ]
      : []),
  ]);

  const members = useMemo(() => {
    const ids = [ME_ID, ...room.memberIds.filter((id) => id !== ME_ID)];
    const base = ids.map((id) => (id === ME_ID ? me : userById(id))).filter(Boolean) as MockUser[];
    return [...base, ...guests].filter((u) => !kicked.has(u.id));
  }, [room.memberIds, me, guests, kicked]);
  const coHostId = members.find((m) => m.id !== room.hostId && m.id !== ME_ID)?.id;

  const system = (text: string) => setMessages((m) => [...m, { id: mid(), from: "system", text, system: true }]);

  // Time in the room today.
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Small rooms (e.g. freshly created) get a few simulated joiners.
  useEffect(() => {
    if (room.memberIds.length >= 4) return;
    const taken = new Set(room.memberIds);
    const start = hashStr(room.code) % 20;
    const pool = USERS.slice(1).filter((u) => !taken.has(u.id)).slice(start, start + Math.min(4, room.capacity - room.memberIds.length));
    const timers = pool.map((u, i) =>
      window.setTimeout(() => {
        setGuests((g) => (g.some((x) => x.id === u.id) ? g : [...g, u]));
        setMessages((m) => [...m, { id: mid(), from: "system", text: `${u.name.split(" ")[0]} qo‘shildi`, system: true }]);
      }, 2500 + i * 3500),
    );
    return () => timers.forEach(clearTimeout);
  }, [room.code, room.memberIds, room.capacity]);

  // Simulated chatter from other members.
  useEffect(() => {
    let t = 0;
    const loop = () => {
      t = window.setTimeout(() => {
        const others = members.filter((m) => m.id !== ME_ID);
        if (others.length) {
          const u = others[Math.floor(Math.random() * others.length)];
          setMessages((m) => [...m, { id: mid(), from: u.id, text: CHAT_LINES[Math.floor(Math.random() * CHAT_LINES.length)] }]);
        }
        loop();
      }, 9000 + Math.random() * 9000);
    };
    loop();
    return () => clearTimeout(t);
  }, [members]);

  const send = useCallback(
    (text: string) => {
      setMessages((m) => [...m, { id: mid(), from: ME_ID, text: filterProfanity(text) }]);
      const others = members.filter((m) => m.id !== ME_ID);
      if (others.length && Math.random() < 0.6) {
        const u = others[Math.floor(Math.random() * others.length)];
        window.setTimeout(
          () => setMessages((m) => [...m, { id: mid(), from: u.id, text: ["👍", "Kelishdik!", "Men ham shunday o‘ylayman", "Rahmat!"][Math.floor(Math.random() * 4)] }]),
          1800 + Math.random() * 2000,
        );
      }
    },
    [members],
  );

  const switchMode = (next: RoomType) => {
    setMode(next);
    const label = roomTypeMeta(next).label;
    system(`Host rejimni o‘zgartirdi: ${label}`);
    toast(`Rejim: ${label}`);
  };

  const toggleHand = () => {
    setHand(!hand);
    if (!hand) {
      system("Siz qo‘l ko‘tardingiz ✋");
      toast("Qo‘lingiz ko‘tarildi", { description: "Host sizga so‘z beradi." });
    }
  };

  const mute = (id: string) => {
    const u = members.find((m) => m.id === id);
    const was = hostMuted.has(id);
    setHostMuted((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    toast(was ? `${u?.name} ovozi yoqildi` : `${u?.name} ovozsiz qilindi`);
  };

  const kick = (id: string) => {
    const u = members.find((m) => m.id === id);
    setKicked((s) => new Set(s).add(id));
    system(`${u?.name.split(" ")[0]} room’dan chiqarildi`);
    toast(`${u?.name} room’dan chiqarildi`);
  };

  const modeOptions = ROOM_TYPES.filter((t) => ["focus", "lesson", "quiz"].includes(t.value) || t.value === room.type);
  const focusMinutes = TODAY_ROOM_MINUTES + Math.floor(seconds / 60);

  return (
    <div className="space-y-3">
      {/* Top bar: name + Pomodoro + leave; everything else in "…" */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 flex-1 basis-40 truncate text-[20px] font-bold leading-tight text-fg sm:text-[22px]">{room.name}</h1>
        <div className="flex items-center gap-2">
          <Pomodoro />
          <PressKey
            tone={panelOpen ? "primary" : "plain"}
            size="lg"
            onClick={() => setPanelOpen((v) => !v)}
            aria-pressed={panelOpen}
            aria-label="Chat"
            className="relative px-3.5 lg:hidden"
          >
            <MessageSquare />
          </PressKey>
          <PressKey tone="plain" size="lg" onClick={() => setMoreOpen(true)} aria-label="Ko‘proq" className="px-3.5">
            <MoreHorizontal />
          </PressKey>
          <PressKey tone="danger" size="lg" onClick={() => router.push("/rooms")} aria-label="Chiqish" className="px-3.5">
            <DoorOpen />
          </PressKey>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {mode === "quiz" ? (
            <QuizStage members={members} subjectId={room.subjectId} isHost={isHost} hostName={host?.name.split(" ")[0] ?? "Host"} />
          ) : (
            <VideoStage key={mode} members={members} hostMuted={hostMuted} handRaised={hand} lesson={mode === "lesson"} focusMinutes={focusMinutes} />
          )}
        </div>
        {/* Mobile: bottom sheet behind the Chat toggle. Desktop: right column. Always mounted. */}
        {panelOpen && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setPanelOpen(false)} />}
        <SidePanel
          className={cn(
            "max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:h-[78dvh] max-lg:rounded-b-none max-lg:pb-[env(safe-area-inset-bottom)]",
            !panelOpen && "max-lg:hidden",
          )}
          onClose={() => setPanelOpen(false)}
          members={members}
          hostId={room.hostId}
          coHostId={coHostId}
          isHost={isHost}
          messages={messages}
          onSend={send}
          hostMuted={hostMuted}
          onMute={mute}
          onKick={kick}
        />
      </div>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title={room.name} width="max-w-sm">
        <div className="space-y-4">
          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[14px] font-semibold text-fg-muted">
            <span className="flex items-center gap-1.5">
              <SubjectDot subjectId={room.subjectId} /> {subjectName(room.subjectId)}
            </span>
            <span className="tabular flex items-center gap-1">
              <Users className="size-4" /> {members.length}/{room.capacity}
            </span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            {modeOptions.map((t) => (
              <button
                key={t.value}
                disabled={!isHost}
                onClick={() => switchMode(t.value)}
                aria-pressed={mode === t.value}
                className={cn(
                  "h-12 rounded-md bg-key text-[14px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)] disabled:opacity-50",
                  mode === t.value && "ring-2 ring-brand disabled:opacity-100",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <PressKey tone={hand ? "primary" : "plain"} size="lg" block onClick={toggleHand} aria-pressed={hand}>
            <Hand /> {hand ? "Qo‘l ko‘tarilgan" : "Qo‘l ko‘tarish"}
          </PressKey>
          <PressKey
            tone="plain"
            size="lg"
            block
            onClick={() => {
              void navigator.clipboard?.writeText(`${location.origin}/rooms/${room.code}`);
              toast.success("Taklif havolasi nusxalandi");
            }}
          >
            <Copy /> <span className="tabular font-mono tracking-[0.1em]">{room.code}</span>
          </PressKey>
        </div>
      </Modal>
    </div>
  );
}
