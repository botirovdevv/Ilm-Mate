"use client";

/**
 * Live room on the real backend (NEXT_PUBLIC_USE_MOCK=0): members / roles / chat from /api/rooms + Socket.IO
 * (`room.updated`, `room.message`, `room.kicked`), audio / video / screen share on LiveKit with a token from
 * POST /api/rooms/:code/token. Without LiveKit on the server (GET /rooms/config → livekit:false) the room still works
 * with chat and members, and the stage says media is off. Pomodoro, whiteboard, goals and the group quiz stay local
 * (same components as the mock room).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Copy, DoorOpen, Hand, Loader2, MessageSquare, Mic, MicOff, MonitorUp, MoreHorizontal, PenLine, SearchX, Timer, Users, Video, VideoOff, Volume2, X,
} from "lucide-react";
import { toast } from "sonner";
import { Track, type Participant } from "livekit-client";
import {
  LiveKitRoom, RoomAudioRenderer, VideoTrack, useAudioPlayback, useConnectionState, useLocalParticipant, useParticipants,
  useSpeakingParticipants, useTracks, type TrackReference,
} from "@livekit/components-react";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { EmptyState, Modal, SubjectDot, subjectName } from "@/components/kit";
import { cn } from "@/lib/utils";
import { ME_ID, filterProfanity, report } from "@/lib/api";
import { LIVE_AVAILABLE } from "@/lib/api/live";
import { ReportDialog } from "@/components/kit/report-dialog";
import { ROOM_TYPES, TODAY_ROOM_MINUTES, fmtDateTime, roomTypeMeta } from "@/lib/api/rooms";
import {
  closeRoomServer, joinRoomServer, leaveRoomServer, memberToUser, moderateRoomServer, myServerId, roomErrorText, roomMessagesServer,
  roomTokenServer, sendRoomMessageServer, updateRoomServer, useRoomEvents, useRoomsConfig,
} from "@/lib/api/rooms-server";
import { ApiError } from "@/lib/backend";
import type { RoomInfo, RoomMessage, RoomTokenResponse, RoomType } from "@/lib/types/events";
import { Pomodoro } from "./pomodoro";
import { QuizStage } from "./quiz-stage";
import { SidePanel, type ChatMsg } from "./side-panel";
import { Whiteboard } from "./whiteboard";

type Fatal = "not_found" | "kicked" | "closed" | "room_full" | "error";
const FATAL_TEXT: Record<Fatal, string> = {
  not_found: "Room topilmadi",
  kicked: "Siz bu room’dan chiqarilgansiz",
  closed: "Room yopilgan",
  room_full: "Room to‘lgan",
  error: "Room’ga ulanib bo‘lmadi",
};

/** Leaving on unmount is delayed so a StrictMode remount / quick re-render doesn't leave and rejoin. */
const pendingLeave = new Map<string, number>();

let sysSeq = 0;
const sys = (text: string): ChatMsg => ({ id: `sys-${++sysSeq}`, from: "system", text, system: true });

export function ServerRoom({ code }: { code: string }) {
  const router = useRouter();
  const config = useRoomsConfig();
  const [info, setInfo] = useState<RoomInfo | null>(null);
  const [fatal, setFatal] = useState<Fatal | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [media, setMedia] = useState<RoomTokenResponse | null>(null);
  const [mediaNote, setMediaNote] = useState<string | null>(null);
  const prevMembers = useRef<Map<string, string> | null>(null);

  // My id is read at call time: on a first visit the JWT only exists after the join request logged in.
  const toChat = useCallback((m: RoomMessage): ChatMsg => {
    const me = myServerId();
    return { id: m.id, from: m.from.id === me ? ME_ID : m.from.id, text: m.text, author: { name: m.from.name, avatarColor: m.from.avatarColor } };
  }, []);

  /** Adds "X qo‘shildi / chiqdi" lines by diffing the member list. */
  const applyInfo = useCallback(
    (r: RoomInfo) => {
      const me = myServerId();
      setInfo(r);
      const now = new Map(r.members.map((m) => [m.id, m.name.split(" ")[0]]));
      const before = prevMembers.current;
      if (before) {
        const lines: ChatMsg[] = [];
        for (const [id, name] of now) if (!before.has(id) && id !== me) lines.push(sys(`${name} qo‘shildi`));
        for (const [id, name] of before) if (!now.has(id) && id !== me) lines.push(sys(`${name} chiqdi`));
        if (lines.length) setMessages((m) => [...m, ...lines]);
      }
      prevMembers.current = now;
      if (r.status === "closed") setFatal("closed");
    },
    [],
  );

  const load = useCallback(async () => {
    try {
      const r = await joinRoomServer(code);
      applyInfo(r);
      const hist = await roomMessagesServer(code);
      setMessages((cur) => {
        const ids = new Set(hist.messages.map((m) => m.id));
        return [sys("Siz room’ga qo‘shildingiz"), ...hist.messages.map(toChat), ...cur.filter((m) => !m.system && !ids.has(m.id))];
      });
    } catch (e) {
      const err = e instanceof ApiError ? e.body.error : undefined;
      setFatal(err === "not_found" || err === "kicked" || err === "closed" || err === "room_full" ? err : "error");
    }
  }, [code, applyInfo, toChat]);

  useEffect(() => {
    window.clearTimeout(pendingLeave.get(code));
    void load();
    const onHide = () => void leaveRoomServer(code, true);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      pendingLeave.set(code, window.setTimeout(() => void leaveRoomServer(code), 400));
    };
  }, [code, load]);

  useRoomEvents(info?.id ?? null, {
    updated: applyInfo,
    message: (m) => setMessages((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, toChat(m)])),
    kicked: () => {
      setFatal("kicked");
      setMedia(null);
    },
    reconnect: () => void load(),
  });

  // Media token once I'm in the room (and LiveKit is configured). Members wait for a scheduled start.
  const inRoom = !!info?.myRole;
  const scheduledAt = info?.scheduledAt ?? null;
  const roleKey = info?.myRole ?? null;
  const typeKey = info?.type ?? null;
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!config?.livekit || !inRoom || fatal) return;
    let cancelled = false;
    let retry = 0;
    roomTokenServer(code)
      .then((t) => {
        if (cancelled) return;
        setMedia(t);
        setMediaNote(null);
      })
      .catch((e) => {
        if (cancelled) return;
        const err = e instanceof ApiError ? e.body : null;
        if (err?.error === "not_started" && typeof err.startsAt === "number") {
          setMediaNote(`Room ${fmtDateTime(err.startsAt)} da boshlanadi — audio/video shunda ochiladi`);
          // Ask again right after the start time (capped to the max timer delay).
          retry = window.setTimeout(() => setRetryTick((t) => t + 1), Math.min(Math.max(1000, err.startsAt - Date.now() + 500), 2 ** 31 - 1));
        } else setMediaNote("Audio/video’ga ulanib bo‘lmadi");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(retry);
    };
    // A role / mode change needs a token with new grants.
  }, [config?.livekit, inRoom, fatal, code, scheduledAt, roleKey, typeKey, retryTick]);

  if (fatal) {
    return (
      <EmptyState
        icon={<SearchX />}
        title={FATAL_TEXT[fatal]}
        action={<Link href="/rooms" className={pressKey({ tone: "primary" })}>Room’lar</Link>}
      />
    );
  }
  if (!info || !config) return <div className="h-[60vh] animate-pulse rounded-lg bg-elev" aria-busy />;

  const body = (mutedIds: Set<string>, stage: React.ReactNode) => (
    <RoomBody
      info={info}
      messages={messages}
      mutedIds={mutedIds}
      stage={stage}
      onLeave={async () => {
        window.clearTimeout(pendingLeave.get(code));
        await leaveRoomServer(code);
        router.push("/rooms");
      }}
      onSend={async (text) => {
        try {
          await sendRoomMessageServer(code, filterProfanity(text));
        } catch (e) {
          toast.error(roomErrorText(e));
        }
      }}
    />
  );

  if (config.livekit && media) {
    return (
      <LiveKitRoom
        serverUrl={media.url}
        token={media.token}
        connect
        audio={false}
        video={false}
        onError={(e) => toast.error("Audio/video xatosi", { description: e.message })}
        onMediaDeviceFailure={() => toast.error("Mikrofon yoki kameraga ruxsat berilmadi")}
      >
        <LiveBody info={info} media={media} render={body} />
        <RoomAudioRenderer />
      </LiveKitRoom>
    );
  }
  return body(
    new Set(),
    <StaticStage info={info} note={config.livekit ? (mediaNote ?? "Audio/video’ga ulanmoqda…") : "Bu serverda audio/video o‘chirilgan — chat va a’zolar ishlaydi"} />,
  );
}

// ---------- Room chrome (top bar, side panel, "more" sheet) ----------
function RoomBody({
  info, messages, mutedIds, stage, onLeave, onSend,
}: {
  info: RoomInfo;
  messages: ChatMsg[];
  mutedIds: Set<string>;
  stage: React.ReactNode;
  onLeave: () => void;
  onSend: (text: string) => void;
}) {
  const me = myServerId();
  const [panelOpen, setPanelOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [reportMsg, setReportMsg] = useState<ChatMsg | null>(null);
  const members = useMemo(() => info.members.map((m) => memberToUser(m, me)), [info.members, me]);
  const serverId = (localId: string) => (localId === ME_ID ? me ?? localId : localId);
  const isMod = info.myRole === "host" || info.myRole === "moderator";
  const hostLocal = info.host.id === me ? ME_ID : info.host.id;
  const coHost = info.members.find((m) => m.role === "moderator");
  const coHostId = coHost ? (coHost.id === me ? ME_ID : coHost.id) : undefined;
  // Moderators show as muted in the list too; the panel hides controls for "me".
  const muted = useMemo(() => new Set([...mutedIds].map((id) => (id === me ? ME_ID : id))), [mutedIds, me]);

  const act = async (localId: string, action: "mute" | "kick" | "promote" | "demote") => {
    const u = members.find((m) => m.id === localId);
    try {
      await moderateRoomServer(info.code, serverId(localId), action);
      toast(
        action === "kick" ? `${u?.name} room’dan chiqarildi` : action === "mute" ? `${u?.name} ovozsiz qilindi` : action === "promote" ? `${u?.name} — co-host` : `${u?.name} — a’zo`,
      );
    } catch (e) {
      toast.error(e instanceof ApiError && e.body.error === "not_live" ? "U audio’ga ulanmagan" : roomErrorText(e));
    }
  };

  const switchMode = async (next: RoomType) => {
    try {
      await updateRoomServer(info.code, { type: next });
      toast(`Rejim: ${roomTypeMeta(next).label}`);
    } catch (e) {
      toast.error(roomErrorText(e));
    }
  };

  const modeOptions = ROOM_TYPES.filter((t) => ["focus", "lesson", "quiz"].includes(t.value) || t.value === info.type);
  const hostName = info.host.name.split(" ")[0];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="truncate text-[20px] font-bold leading-tight text-fg sm:text-[22px]">{info.name}</h1>
          {info.topic && <p className="truncate text-[13px] font-semibold text-fg-muted">{info.topic}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Pomodoro />
          <PressKey tone={panelOpen ? "primary" : "plain"} size="lg" onClick={() => setPanelOpen((v) => !v)} aria-pressed={panelOpen} aria-label="Chat" className="relative px-3.5 lg:hidden">
            <MessageSquare />
          </PressKey>
          <PressKey tone="plain" size="lg" onClick={() => setMoreOpen(true)} aria-label="Ko‘proq" className="px-3.5">
            <MoreHorizontal />
          </PressKey>
          <PressKey tone="danger" size="lg" onClick={onLeave} aria-label="Chiqish" className="px-3.5">
            <DoorOpen />
          </PressKey>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {info.approval === "pending" && (
            <p className="mb-3 rounded-lg bg-elev px-4 py-3 text-[14px] text-fg-muted">
              Xona moderator tekshiruvini kutmoqda. Tasdiqlanguncha ochiq ro‘yxatda ko‘rinmaydi — do‘stlaringiz kod orqali kira oladi: <b className="tabular text-fg">{info.code}</b>
            </p>
          )}
          {info.type === "quiz" ? (
            LIVE_AVAILABLE ? <LiveQuizCta isMod={isMod} hostName={hostName} /> : <QuizStage members={members} subjectId={info.subjectId} isHost={isMod} hostName={hostName} />
          ) : (
            stage
          )}
        </div>
        {panelOpen && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setPanelOpen(false)} />}
        <SidePanel
          className={cn(
            "max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-50 max-lg:h-[78dvh] max-lg:rounded-b-none max-lg:pb-[env(safe-area-inset-bottom)]",
            !panelOpen && "max-lg:hidden",
          )}
          onClose={() => setPanelOpen(false)}
          members={members}
          hostId={hostLocal}
          coHostId={coHostId}
          isHost={isMod}
          messages={messages}
          onSend={onSend}
          hostMuted={muted}
          onMute={(id) => (muted.has(id) ? toast("Mikrofonni faqat egasi yoqa oladi") : void act(id, "mute"))}
          onKick={(id) => void act(id, "kick")}
          onReport={setReportMsg}
        />
      </div>
      <ReportDialog
        open={!!reportMsg}
        onClose={() => setReportMsg(null)}
        reasons={["Haqorat yoki so‘kinish", "Qo‘rqitish yoki tahdid", "Odobsiz (18+) xabar", "Shaxsiy ma’lumot so‘rash", "Spam"]}
        onSubmit={(reason) => {
          if (reportMsg) report(reportMsg.id, "room_message", reason);
          setReportMsg(null);
          toast.success("Shikoyat yuborildi. Moderator tez orada ko‘rib chiqadi");
        }}
      />

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title={info.name} width="max-w-sm">
        <div className="space-y-4">
          <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[14px] font-semibold text-fg-muted">
            <span className="flex items-center gap-1.5">
              <SubjectDot subjectId={info.subjectId} /> {subjectName(info.subjectId)}
            </span>
            <span className="tabular flex items-center gap-1">
              <Users className="size-4" /> {info.memberCount}/{info.capacity}
            </span>
            <span className="tabular flex items-center gap-1" title="Audio/video’da">
              <Volume2 className="size-4" /> {info.liveCount}
            </span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            {modeOptions.map((t) => (
              <button
                key={t.value}
                disabled={!isMod}
                onClick={() => void switchMode(t.value)}
                aria-pressed={info.type === t.value}
                className={cn(
                  "h-12 rounded-md bg-key text-[14px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)] disabled:opacity-50",
                  info.type === t.value && "ring-2 ring-brand disabled:opacity-100",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {info.myRole === "host" && coHost && (
            <PressKey tone="plain" size="lg" block onClick={() => void act(coHost.id === me ? ME_ID : coHost.id, "demote")}>
              {coHost.name.split(" ")[0]} — co-host’likdan olish
            </PressKey>
          )}
          {info.myRole === "host" && !coHost && members.some((m) => m.id !== ME_ID) && (
            <PressKey tone="plain" size="lg" block onClick={() => void act(members.find((m) => m.id !== ME_ID)!.id, "promote")}>
              {members.find((m) => m.id !== ME_ID)!.name.split(" ")[0]} — co-host qilish
            </PressKey>
          )}
          <PressKey
            tone="plain"
            size="lg"
            block
            onClick={() => {
              void navigator.clipboard?.writeText(`${location.origin}${location.pathname}`);
              toast.success("Taklif havolasi nusxalandi");
            }}
          >
            <Copy /> <span className="tabular font-mono tracking-[0.1em]">{info.code}</span>
          </PressKey>
          {info.myRole === "host" && (
            <PressKey
              tone="danger"
              size="lg"
              block
              onClick={async () => {
                if (!confirmClose) return setConfirmClose(true);
                try {
                  await closeRoomServer(info.code);
                } catch (e) {
                  toast.error(roomErrorText(e));
                }
              }}
            >
              <X /> {confirmClose ? "Ha, hamma uchun yopish" : "Room’ni yopish"}
            </PressKey>
          )}
        </div>
      </Modal>
    </div>
  );
}

// ---------- Stage without media ----------
function StaticStage({ info, note }: { info: RoomInfo; note: string }) {
  const me = myServerId();
  const [board, setBoard] = useState(info.type === "lesson");
  return (
    <div className="space-y-3">
      {board && <Whiteboard />}
      <div className={cn("grid gap-2", board ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6" : "grid-cols-2 sm:grid-cols-3")}>
        {info.members.map((m) => (
          <Tile key={m.id} name={m.id === me ? "Siz" : m.name.split(" ")[0]} fullName={m.name} color={m.avatarColor} small={board} muted />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <PressKey tone={board ? "primary" : "plain"} size="lg" onClick={() => setBoard((v) => !v)} aria-pressed={board}>
          <PenLine /> Doska
        </PressKey>
        <p className="ml-1 flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
          {note.endsWith("…") && <Loader2 className="size-4 shrink-0 animate-spin" />}
          <span className="min-w-0">{note}</span>
        </p>
      </div>
    </div>
  );
}

// ---------- LiveKit stage ----------
function LiveBody({ info, media, render }: { info: RoomInfo; media: RoomTokenResponse; render: (muted: Set<string>, stage: React.ReactNode) => React.ReactNode }) {
  const participants = useParticipants();
  const mutedIds = useMemo(() => {
    const live = new Map(participants.map((p) => [p.identity, p]));
    return new Set(info.members.filter((m) => !live.get(m.id)?.isMicrophoneEnabled).map((m) => m.id));
  }, [participants, info.members]);
  return <>{render(mutedIds, <MediaStage info={info} media={media} participants={participants} />)}</>;
}

function MediaStage({ info, media, participants }: { info: RoomInfo; media: RoomTokenResponse; participants: Participant[] }) {
  const me = myServerId();
  const state = useConnectionState();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const speaking = useSpeakingParticipants();
  const { canPlayAudio, startAudio } = useAudioPlayback();
  const cams = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const screens = useTracks([Track.Source.ScreenShare], { onlySubscribed: false });
  const [board, setBoard] = useState(info.type === "lesson");
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const hand = localParticipant.attributes?.hand === "1";
  const can = (s: RoomTokenResponse["canPublishSources"][number]) => media.canPublishSources.includes(s);

  useEffect(() => {
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  const byId = useMemo(() => new Map(participants.map((p) => [p.identity, p])), [participants]);
  const camOf = (id: string) => cams.find((t): t is TrackReference => t.participant.identity === id && !!t.publication && !t.publication.isMuted);
  const speakingIds = new Set(speaking.map((p) => p.identity));
  const screen = screens.find((t): t is TrackReference => !!t.publication);

  const [camAsk, setCamAsk] = useState(false);
  const [camOk, setCamOk] = useState(false);
  const toggle = async (what: "mic" | "cam" | "screen", confirmed = false) => {
    if (busy) return;
    // Child safety (PRD §5.4): the camera starts off; in a public room, ask once before turning it on.
    if (what === "cam" && !isCameraEnabled && info.visibility === "public" && !camOk && !confirmed) return setCamAsk(true);
    setBusy(true);
    try {
      if (what === "mic") await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
      else if (what === "cam") await localParticipant.setCameraEnabled(!isCameraEnabled);
      else await localParticipant.setScreenShareEnabled(!isScreenShareEnabled);
    } catch {
      toast.error(what === "screen" ? "Ekranni ulashib bo‘lmadi" : what === "cam" ? "Kameraga ruxsat berilmadi" : "Mikrofonga ruxsat berilmadi");
    } finally {
      setBusy(false);
    }
  };

  const toggleHand = async () => {
    try {
      await localParticipant.setAttributes({ hand: hand ? "" : "1" });
      if (!hand) toast("Qo‘lingiz ko‘tarildi", { description: "Host sizga so‘z beradi." });
    } catch {
      toast.error("Bo‘lmadi");
    }
  };

  const connecting = state !== "connected";
  return (
    <div className="space-y-3">
      <Modal
        open={camAsk}
        onClose={() => setCamAsk(false)}
        title="Kamerani yoqasizmi?"
        width="max-w-sm"
        footer={
          <>
            <PressKey tone="ghost" onClick={() => setCamAsk(false)}>Yo‘q</PressKey>
            <PressKey onClick={() => { setCamAsk(false); setCamOk(true); void toggle("cam", true); }}>Yoqish</PressKey>
          </>
        }
      >
        <p className="text-[14px] text-fg-muted">Bu ochiq xona: sizni notanish odamlar ham ko‘radi. Uyingiz, maktabingiz yoki shaxsiy ma’lumotlaringiz kadrga tushmasligiga e’tibor bering.</p>
      </Modal>
      {screen && (
        <div className="relative overflow-hidden rounded-lg border border-line bg-black">
          <VideoTrack trackRef={screen} className="aspect-video w-full object-contain" />
          <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-0.5 text-[12px] font-medium text-white">
            {screen.participant.identity === me ? "Siz ekran ulashyapsiz" : `${screen.participant.name ?? "Kimdir"} ekrani`}
          </span>
        </div>
      )}
      {board && <Whiteboard />}

      <div className={cn("grid gap-2", board || screen ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6" : "grid-cols-2 sm:grid-cols-3")}>
        {info.members.map((m) => {
          const p = byId.get(m.id);
          const cam = camOf(m.id);
          return (
            <Tile
              key={m.id}
              name={m.id === me ? "Siz" : m.name.split(" ")[0]}
              fullName={m.name}
              color={m.avatarColor}
              small={board || !!screen}
              muted={!p?.isMicrophoneEnabled}
              offline={!p}
              talking={speakingIds.has(m.id)}
              hand={p?.attributes?.hand === "1"}
              video={cam ? <VideoTrack trackRef={cam} className={cn("absolute inset-0 size-full object-cover", m.id === me && "-scale-x-100")} /> : null}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <PressKey
          tone={isMicrophoneEnabled ? "plain" : "subtle"}
          size="lg"
          onClick={() => void toggle("mic")}
          disabled={connecting || !can("microphone")}
          aria-pressed={isMicrophoneEnabled}
          aria-label={isMicrophoneEnabled ? "Mikrofonni o‘chirish" : "Mikrofonni yoqish"}
          className="px-4"
        >
          {isMicrophoneEnabled ? <Mic /> : <MicOff />}
        </PressKey>
        {can("camera") && (
          <PressKey
            tone={isCameraEnabled ? "plain" : "subtle"}
            size="lg"
            onClick={() => void toggle("cam")}
            disabled={connecting}
            aria-pressed={isCameraEnabled}
            aria-label={isCameraEnabled ? "Kamerani o‘chirish" : "Kamerani yoqish"}
            className="px-4"
          >
            {isCameraEnabled ? <Video /> : <VideoOff />}
          </PressKey>
        )}
        {can("screen_share") && (
          <PressKey
            tone={isScreenShareEnabled ? "primary" : "plain"}
            size="lg"
            onClick={() => void toggle("screen")}
            disabled={connecting}
            aria-pressed={isScreenShareEnabled}
            aria-label={isScreenShareEnabled ? "Ekran ulashishni to‘xtatish" : "Ekranni ulashish"}
            className="px-4"
          >
            <MonitorUp />
          </PressKey>
        )}
        <PressKey tone={hand ? "primary" : "plain"} size="lg" onClick={() => void toggleHand()} disabled={connecting} aria-pressed={hand} aria-label="Qo‘l ko‘tarish" className="px-4">
          <Hand />
        </PressKey>
        <PressKey tone={board ? "primary" : "plain"} size="lg" onClick={() => setBoard((v) => !v)} aria-pressed={board}>
          <PenLine /> Doska
        </PressKey>
        {!canPlayAudio && (
          <PressKey tone="primary" size="lg" onClick={() => void startAudio()}>
            <Volume2 /> Ovozni yoqish
          </PressKey>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-[14px] font-semibold text-fg-muted" title="Bugun room’da">
          {connecting ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Ulanmoqda…
            </>
          ) : (
            <>
              <Timer className="size-4" /> <span className="tabular text-fg">{TODAY_ROOM_MINUTES + Math.floor(seconds / 60)}</span> daq
            </>
          )}
        </span>
      </div>
    </div>
  );
}

function Tile({
  name, fullName, color, small, muted, offline, talking, hand, video,
}: {
  name: string;
  fullName: string;
  color: string;
  small?: boolean;
  muted?: boolean;
  offline?: boolean;
  talking?: boolean;
  hand?: boolean;
  video?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative grid aspect-video place-items-center overflow-hidden rounded-lg border bg-subtle transition-shadow",
        talking ? "border-ok shadow-[0_0_0_2px_var(--ok)]" : "border-line",
        offline && "opacity-60",
      )}
      title={offline ? `${fullName} — audio’ga ulanmagan` : fullName}
    >
      {video ?? <PlayerAvatar name={fullName} color={color} size={small ? 32 : 52} />}
      <div className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1">
        <span className="flex min-w-0 items-center gap-1 rounded bg-black/55 px-1.5 py-0.5 text-[11.5px] font-medium text-white">
          {muted ? <MicOff className="size-3 shrink-0" /> : <Mic className="size-3 shrink-0" />}
          <span className="truncate">{name}</span>
        </span>
      </div>
      {hand && (
        <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-opp text-white">
          <Hand className="size-3.5" />
        </span>
      )}
    </div>
  );
}

/** Quiz rooms on the real backend run the server Live Quiz (Kahoot-style): the host gets a PIN, everyone joins with it. */
function LiveQuizCta({ isMod, hostName }: { isMod: boolean; hostName: string }) {
  return (
    <section className="rounded-lg bg-elev p-6 text-center">
      <p className="text-[20px] font-bold text-fg">Jonli viktorina</p>
      <p className="mx-auto mt-1 max-w-md text-[14px] text-fg-muted">
        {isMod ? "O‘yin oching va PIN’ni chatga yozing — hamma bir vaqtda javob beradi, tezroq to‘g‘ri javob ko‘proq ball." : `${hostName} o‘yin ochib, PIN’ni chatga yozadi. PIN bilan qo‘shiling.`}
      </p>
      <Link href="/live" className={cn(pressKey({ size: "lg" }), "mt-4")}>{isMod ? "O‘yin ochish" : "PIN kiritish"}</Link>
    </section>
  );
}
