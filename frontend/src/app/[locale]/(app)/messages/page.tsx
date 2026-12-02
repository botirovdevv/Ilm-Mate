"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle, ArrowLeft, Ban, BookOpen, Flag, Lock, MessageSquarePlus, Plus, SendHorizontal, Swords, User, UserPlus,
} from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { Modal } from "@/components/kit";
import { ReportDialog } from "@/components/kit/report-dialog";
import { PresenceAvatar, PresenceText } from "@/components/social/presence";
import { EmptyLine, RowMenu, TitleRow } from "@/components/social/ui";
import {
  ALL_QUESTIONS, ME_ID, blockUser, inviteToDuel, looksLikePersonalData, markThreadRead, report, sendFriendRequest, sendMessage, timeAgo,
  useFriends, useThread, useThreads, userById, waitingPath,
} from "@/lib/api";
import { clockTime, useMounted, useNow } from "@/lib/api/social";
import { USE_BACKEND } from "@/lib/backend";
import { subjectName } from "@/components/kit";
import type { ChatChallenge } from "@/lib/types/events";

const MODE_NAME: Record<string, string> = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Kunlik" };
import { cn } from "@/lib/utils";

const QUESTION_PREFIX = "Savol ulashildi: ";

export default function MessagesPage() {
  return (
    <Suspense fallback={<MessagesView initialUser={null} />}>
      <MessagesWithParams />
    </Suspense>
  );
}

function MessagesWithParams() {
  const u = useSearchParams().get("u");
  // Real mode: ?u is a server user id that may not be loaded yet; the chat loads the peer itself.
  return <MessagesView initialUser={u && (USE_BACKEND || userById(u)) ? u : null} />;
}

function MessagesView({ initialUser }: { initialUser: string | null }) {
  const router = useRouter();
  const threads = useThreads();
  const friends = useFriends();
  const now = useNow();
  const [selected, setSelected] = useState<string | null>(initialUser);
  const [draftIds, setDraftIds] = useState<string[]>(initialUser ? [initialUser] : []);
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);

  // Sync when ?u changes (e.g. arriving from a notification while on this page).
  const [prevInitial, setPrevInitial] = useState(initialUser);
  if (initialUser !== prevInitial) {
    setPrevInitial(initialUser);
    if (initialUser) {
      setSelected(initialUser);
      setDraftIds((d) => (d.includes(initialUser) ? d : [initialUser, ...d]));
    }
  }

  const rows = useMemo(() => {
    const real = [...threads]
      .map((t) => ({ userId: t.userId, unread: t.unread, last: t.messages[t.messages.length - 1] }))
      .sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0));
    const drafts = draftIds
      .filter((id) => !threads.some((t) => t.userId === id))
      .map((id) => ({ userId: id, unread: 0, last: undefined }));
    return [...drafts, ...real].filter((r) => {
      const u = userById(r.userId);
      return u && (!q || u.name.toLowerCase().includes(q.toLowerCase()));
    });
  }, [threads, draftIds, q]);

  const open = (id: string) => {
    setSelected(id);
    router.replace(`/messages?u=${id}`, { scroll: false });
  };
  const startNew = (id: string) => {
    setDraftIds((d) => (d.includes(id) ? d : [id, ...d]));
    setNewOpen(false);
    open(id);
  };
  const back = () => {
    setSelected(null);
    router.replace("/messages", { scroll: false });
  };

  const acceptedFriends = friends.filter((f) => f.status === "accepted");

  return (
    <>
      <TitleRow
        className={cn("mb-3", selected && "hidden md:flex")}
        title="Xabarlar"
        action={
          <PressKey tone="plain" size="lg" className="px-3.5" aria-label="Yangi xabar" onClick={() => setNewOpen(true)}>
            <MessageSquarePlus className="!size-5" />
          </PressKey>
        }
      />

      <div className={cn("grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-lg bg-elev md:h-[calc(100dvh-170px)] md:min-h-[440px] md:grid-cols-[320px_minmax(0,1fr)]", selected ? "h-[calc(100dvh-140px)] min-h-[420px]" : "min-h-[200px]")}>
        {/* Thread list */}
        <aside className={cn("flex min-h-0 flex-col md:border-r md:border-black/25", selected && "hidden md:flex")}>
          {(threads.length > 6 || q) && (
            <div className="p-2">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Qidirish"
                aria-label="Suhbatni qidirish"
                className="h-11 w-full rounded-md bg-black/20 px-3.5 text-[15px] text-fg outline-none placeholder:text-fg-faint focus:ring-2 focus:ring-brand"
              />
            </div>
          )}
          <ul className="min-h-0 flex-1 overflow-y-auto py-1">
            {rows.length === 0 && <li><EmptyLine text={q ? "Topilmadi" : "Xabarlar yo‘q"} /></li>}
            {rows.map((r) => {
              const u = userById(r.userId)!;
              const active = r.userId === selected;
              const preview = !r.last
                ? "Yangi suhbat"
                : r.last.kind === "duel_invite"
                  ? "Duelga taklif"
                  : `${r.last.from === ME_ID ? "Siz: " : ""}${r.last.text.startsWith(QUESTION_PREFIX) ? "Savol ulashildi" : r.last.text}`;
              return (
                <li key={r.userId}>
                  <button
                    onClick={() => open(r.userId)}
                    className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-black/15", active && "bg-black/20")}
                  >
                    <PresenceAvatar user={u} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[15px] font-bold text-fg">{u.username}</span>
                        {r.last && <span className="shrink-0 text-[12px] text-fg-faint">{timeAgo(r.last.at, now)}</span>}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("truncate text-[14px]", r.unread > 0 ? "font-semibold text-fg" : "text-fg-muted")}>{preview}</span>
                        {r.unread > 0 && <span aria-label="O‘qilmagan" className="size-2.5 shrink-0 rounded-full bg-brand" />}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Chat */}
        <section className={cn("min-h-0 flex-col", selected ? "flex" : "hidden md:flex")}>
          {selected ? (
            <Chat key={selected} userId={selected} onBack={back} />
          ) : (
            <div className="grid flex-1 place-items-center">
              <EmptyLine text="Suhbatni tanlang" action={<PressKey tone="primary" size="lg" onClick={() => setNewOpen(true)}><MessageSquarePlus /> Yangi xabar</PressKey>} />
            </div>
          )}
        </section>
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Yangi xabar">
        {acceptedFriends.length === 0 ? (
          <EmptyLine text="Avval do‘st qo‘shing" action={<Link href="/friends?tab=suggest" className={pressKey({ tone: "primary", size: "lg" })}>Do‘st topish</Link>} />
        ) : (
          <ul className="-mx-4 -my-4 max-h-[60vh] overflow-y-auto py-1">
            {acceptedFriends.map((f) => (
              <li key={f.userId}>
                <button onClick={() => startNew(f.userId)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-black/15">
                  <PresenceAvatar user={f.user} size={36} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">{f.user.username}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}

function Chat({ userId, onBack }: { userId: string; onBack: () => void }) {
  const { thread, peer, hasMore, loadingOlder, loadOlder } = useThread(userId);
  if (!peer) {
    return (
      <div className="grid flex-1 place-items-center">
        <EmptyLine text="Yuklanmoqda…" />
      </div>
    );
  }
  return <ChatView userId={userId} user={peer} thread={thread} hasMore={hasMore} loadingOlder={loadingOlder} loadOlder={loadOlder} onBack={onBack} />;
}

function ChatView({
  userId, user, thread, hasMore, loadingOlder, loadOlder, onBack,
}: {
  userId: string;
  user: NonNullable<ReturnType<typeof useThread>["peer"]>;
  thread: ReturnType<typeof useThread>["thread"];
  hasMore: boolean;
  loadingOlder: boolean;
  loadOlder: () => void;
  onBack: () => void;
}) {
  const router = useRouter();
  const friends = useFriends();
  const status = friends.find((f) => f.userId === userId)?.status;
  const isFriend = status === "accepted";
  const mounted = useMounted();
  const now = useNow();
  const [text, setText] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const messages = useMemo(() => thread?.messages ?? [], [thread]);
  const warn = looksLikePersonalData(text);

  useEffect(() => {
    if (thread && thread.unread > 0) markThreadRead(userId);
  }, [thread, userId]);

  // Scroll to the newest message when one arrives (not when older pages are prepended).
  const lastId = messages[messages.length - 1]?.id;
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [lastId]);

  const send = () => {
    const t = text.trim();
    if (!t || !isFriend) return;
    sendMessage(userId, t);
    setText("");
  };

  const inviteDuel = () => {
    inviteToDuel(userId, { subjectId: "math", mode: "blitz", rated: true })
      .then((challenge) => {
        toast.success("Duel taklifi yuborildi");
        // Real mode: the friend opens /d/:code, so wait for them on the duel page.
        if (challenge) router.push(waitingPath(challenge));
      })
      .catch(() => toast.error("Taklif yuborilmadi"));
  };

  const shareQuestion = (stem: string, topic: string) => {
    sendMessage(userId, `${QUESTION_PREFIX}${topic}\n\n${stem}`);
    setShareOpen(false);
    toast.success("Savol ulashildi");
  };

  return (
    <>
      {/* Header */}
      <header className="flex items-center gap-2 border-b border-black/25 px-2 py-2">
        <button onClick={onBack} aria-label="Orqaga" className="grid size-11 place-items-center rounded-md text-fg-muted hover:bg-black/15 md:hidden">
          <ArrowLeft className="size-5" />
        </button>
        <Link href={`/profile/${user.username}`} className="flex min-w-0 flex-1 items-center gap-2.5 md:pl-2">
          <PresenceAvatar user={user} size={36} />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold text-fg">{user.username}</span>
            <PresenceText user={user} className="block truncate" />
          </span>
        </Link>
        <RowMenu
          items={[
            { label: "Profil", icon: User, href: `/profile/${user.username}` },
            { label: "Shikoyat qilish", icon: Flag, onClick: () => setReportOpen(true) },
            {
              label: "Bloklash",
              icon: Ban,
              danger: true,
              onClick: () => {
                blockUser(userId);
                toast(`${user.username} bloklandi`);
                onBack();
              },
            },
          ]}
        />
      </header>

      {/* Messages */}
      <div ref={scroller} className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-4 sm:px-5">
        {messages.length === 0 && (
          <div className="grid h-full place-items-center">
            <div className="flex flex-col items-center gap-2 text-center">
              <PlayerAvatar name={user.name} color={user.avatarColor} size={56} className="rounded-md" />
              <p className="text-[16px] font-bold text-fg">{user.username}</p>
              {isFriend && (
                <PressKey tone="primary" size="lg" className="mt-2" onClick={inviteDuel}>
                  <Swords /> Duelga chaqirish
                </PressKey>
              )}
            </div>
          </div>
        )}
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button onClick={loadOlder} disabled={loadingOlder} className="h-9 rounded-md px-3 text-[13px] font-bold text-brand-text hover:bg-black/15 disabled:text-fg-faint">
              {loadingOlder ? "Yuklanmoqda…" : "Oldingi xabarlar"}
            </button>
          </div>
        )}
        {messages.map((m) => {
          const mine = m.from === ME_ID;
          const stamp = mounted ? clockTime(m.at) : timeAgo(m.at, now);
          if (m.kind === "duel_invite" && m.challenge) {
            return <InviteCard key={m.id} challenge={m.challenge} mine={mine} stamp={stamp} now={now} />;
          }
          if (m.kind === "duel_invite") {
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div className="w-full max-w-[280px] rounded-lg bg-black/25 p-3">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-brand-tint text-brand-text">
                      <Swords className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-fg">Duelga taklif</p>
                      <p className="text-[12.5px] text-fg-muted">Matematika · Blitz</p>
                    </div>
                  </div>
                  {mine ? (
                    <p className="mt-3 text-[12.5px] text-fg-muted">Kutilmoqda</p>
                  ) : (
                    <Link href="/duel/live?subject=math&mode=blitz&rated=1" className={pressKey({ tone: "primary", size: "lg", block: true, className: "mt-3" })}>
                      Qabul qilish
                    </Link>
                  )}
                  <p className="tabular mt-2 text-right text-[11px] text-fg-faint">{stamp}</p>
                </div>
              </div>
            );
          }
          const isQuestion = m.text.startsWith(QUESTION_PREFIX);
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div
                className={cn(
                  "max-w-[80%] rounded-lg px-3 py-2 text-[15px] leading-snug sm:max-w-[70%]",
                  mine ? "rounded-br-sm bg-brand-tint text-fg" : "rounded-bl-sm bg-black/25 text-fg",
                )}
              >
                {isQuestion ? (
                  <div className="space-y-1.5">
                    <p className="flex items-center gap-1.5 text-[12px] font-semibold text-fg-muted">
                      <BookOpen className="size-3.5" /> {m.text.slice(QUESTION_PREFIX.length).split("\n")[0]}
                    </p>
                    <MathText className="text-[14px]">{m.text.split("\n\n").slice(1).join("\n\n")}</MathText>
                  </div>
                ) : (
                  <p className="whitespace-pre-wrap break-words">{m.text}</p>
                )}
                <p className="tabular mt-1 text-right text-[11px] text-fg-faint">{stamp}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Composer */}
      {isFriend ? (
        <div className="border-t border-black/25 p-2">
          {warn && (
            <p role="alert" className="mb-2 flex items-center gap-2 rounded-md bg-opp-tint px-3 py-2 text-[13px] font-semibold text-opp">
              <AlertTriangle className="size-4 shrink-0" /> Shaxsiy ma’lumot ulashmang
            </p>
          )}
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <RowMenu
              up
              label="Qo‘shish"
              icon={Plus}
              alignLeft
              items={[
                { label: "Duelga taklif", icon: Swords, onClick: inviteDuel },
                { label: "Savol ulashish", icon: BookOpen, onClick: () => setShareOpen(true) },
              ]}
            />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Xabar…"
              aria-label="Xabar"
              maxLength={1000}
              className="h-11 min-w-0 flex-1 rounded-md bg-black/20 px-3.5 text-[16px] text-fg outline-none placeholder:text-fg-faint focus:ring-2 focus:ring-brand"
            />
            <PressKey type="submit" tone="primary" className="h-11 w-12 px-0" disabled={!text.trim()} aria-label="Yuborish">
              <SendHorizontal className="!size-5" />
            </PressKey>
          </form>
        </div>
      ) : (
        <div className="flex items-center gap-3 border-t border-black/25 p-3">
          <Lock className="size-5 shrink-0 text-fg-muted" />
          <p className="min-w-0 flex-1 text-[14px] font-semibold text-fg-muted">
            {status === "blocked" ? "Bloklangan" : "Faqat do‘stlar yozadi"}
          </p>
          {status === "outgoing" ? (
            <span className="text-[13px] font-semibold text-fg-muted">So‘rov yuborilgan</span>
          ) : status !== "blocked" && status !== "incoming" ? (
            <PressKey
              tone="primary"
              onClick={() => {
                sendFriendRequest(userId);
                toast.success("So‘rov yuborildi");
              }}
            >
              <UserPlus /> Do‘st bo‘lish
            </PressKey>
          ) : status === "incoming" ? (
            <Link href="/friends?tab=requests" className={pressKey({ tone: "plain" })}>So‘rovni ko‘rish</Link>
          ) : null}
        </div>
      )}

      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Savol ulashish" width="max-w-lg">
        <ul className="-mx-4 -my-4 max-h-[60vh] overflow-y-auto py-1">
          {ALL_QUESTIONS.slice(0, 5).map((qn) => (
            <li key={qn.id}>
              <button onClick={() => shareQuestion(qn.stem, qn.topic)} className="block w-full px-4 py-3 text-left hover:bg-black/15">
                <span className="mb-1 block text-[12px] font-semibold text-fg-muted">{qn.topic}</span>
                <MathText className="line-clamp-2 text-[13.5px] text-fg">{qn.stem}</MathText>
              </button>
            </li>
          ))}
        </ul>
      </Modal>

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        reasons={["Haqorat yoki so‘kinish", "Qo‘rqitish yoki tahdid", "Odobsiz (18+) xabar yoki rasm", "Shaxsiy ma’lumot so‘rash", "Spam", "Boshqa"]}
        onSubmit={(reason) => {
          report(userId, "user", reason, "chat");
          setReportOpen(false);
          toast.success("Shikoyat moderatorlarga yuborildi");
        }}
      />
    </>
  );
}

/** A duel invite that carries a real `/d/:code` challenge (real backend). */
function InviteCard({ challenge: c, mine, stamp, now }: { challenge: ChatChallenge; mine: boolean; stamp: string; now: number }) {
  const expired = c.expiresAt < now;
  return (
    <div className={cn("flex", mine ? "justify-end" : "justify-start")}>
      <div className="w-full max-w-[280px] rounded-lg bg-black/25 p-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-brand-tint text-brand-text">
            <Swords className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-fg">Duelga taklif</p>
            <p className="text-[12.5px] text-fg-muted">
              {subjectName(c.subjectId)} · {MODE_NAME[c.mode] ?? c.mode}
              {c.rated ? " · reytingli" : ""}
            </p>
          </div>
        </div>
        {expired ? (
          <p className="mt-3 text-[12.5px] text-fg-muted">Muddati o‘tgan</p>
        ) : mine ? (
          <Link href={waitingPath(c)} className={pressKey({ tone: "plain", size: "lg", block: true, className: "mt-3" })}>
            Kutish
          </Link>
        ) : (
          <Link href={`/d/${c.code}`} className={pressKey({ tone: "primary", size: "lg", block: true, className: "mt-3" })}>
            Qabul qilish
          </Link>
        )}
        <p className="tabular mt-2 text-right text-[11px] text-fg-faint">{stamp}</p>
      </div>
    </div>
  );
}
