"use client";

import { Dropdown } from "@/components/kit/dropdown";

import { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, ChevronDown, Copy, Grid2x2, Link2, Plus, Settings2, Swords, Timer, Trophy, Users } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { ResultChip } from "@/components/game/rating";
import { Modal, Toggle, SubjectDot, subjectName } from "@/components/kit";
import { SUBJECT_TREE, subjectById } from "@/mocks/db/content";
import { inviteToDuel, useDuelHistory, useFriends, useMe, USERS, waitingPath } from "@/lib/api";
import { MODE_CONFIG, type DuelMode } from "@/lib/types/domain";
import type { ChallengeInfo } from "@/lib/types/events";
import { createChallenge, USE_BACKEND } from "@/lib/backend";
import { cn } from "@/lib/utils";

const MODES: { id: DuelMode; name: string }[] = [
  { id: "bullet", name: "Bullet · 5 savol" },
  { id: "blitz", name: "Blitz · 7 savol" },
  { id: "rapid", name: "Rapid · 10 savol" },
];

type Tab = "new" | "games" | "players";

/** chess.com /play/online: board preview on the left, one control column on the right. */
export default function PlayPage() {
  const router = useRouter();
  const me = useMe();
  const friends = useFriends().filter((f) => f.status === "accepted");
  const history = useDuelHistory(8);
  const [tab, setTab] = useState<Tab>("new");
  const [subjectId, setSubjectId] = useState("math");
  const [mode, setMode] = useState<DuelMode>("blitz");
  const [rated, setRated] = useState(true);
  const [topic, setTopic] = useState("mixed");
  const [custom, setCustom] = useState(false);
  const [invite, setInvite] = useState(false);
  const [invited, setInvited] = useState<string | null>(null);
  const localCode = useMemo(() => Math.random().toString(36).slice(2, 8).toUpperCase(), []);
  // Real mode: the link is a server-side challenge (single use, expires); mock mode keeps a local code.
  const [created, setCreated] = useState<{ key: string; info: ChallengeInfo } | null>(null);
  const challengeKey = `${subjectId}|${mode}|${rated}`;
  const challenge = created?.key === challengeKey ? created.info : null;
  useEffect(() => {
    if (!USE_BACKEND || !invite) return;
    let alive = true;
    createChallenge(subjectId, mode, rated)
      .then((info) => alive && setCreated({ key: `${subjectId}|${mode}|${rated}`, info }))
      .catch(() => alive && toast.error("Havola yaratilmadi — server bilan aloqa yo‘q"));
    return () => {
      alive = false;
    };
  }, [invite, subjectId, mode, rated]);
  const code = challenge?.code ?? localCode;
  const link = typeof window !== "undefined" ? `${window.location.origin}/d/${code}` : `/d/${code}`;
  const subject = subjectById(subjectId);
  const start = () => router.push(`/duel/live?subject=${subjectId}&mode=${mode}&rated=${rated ? 1 : 0}`);
  const online = USERS.filter((u) => u.online !== "offline").length * 1043 + 211;

  return (
    <div className="mx-auto grid max-w-[1100px] gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      {/* Board preview (desktop) */}
      <div className="hidden flex-col gap-2 lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-md bg-elev text-fg-faint"><Users className="size-5" /></span>
          <span className="text-[15px] font-bold text-fg">Raqib</span>
          <span className="tabular ml-auto rounded-md bg-elev px-4 py-1.5 text-[24px] font-bold text-fg-muted">0</span>
        </div>
        <div className="grid aspect-[4/3] place-items-center rounded-lg bg-elev">
          <div className="text-center">
            <SubjectDot subjectId={subjectId} className="mx-auto size-3" />
            <p className="mt-3 text-[28px] font-bold text-fg">{subject.name}</p>
            <p className="tabular mt-1 text-[15px] font-semibold text-fg-muted">
              {MODE_CONFIG[mode].questions} savol · {MODE_CONFIG[mode].secondsPerQuestion} s
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <PlayerAvatar name={me.name} color={me.avatarColor} size={40} className="rounded-md" />
          <span className="text-[15px] font-bold text-fg">
            {me.username} <span className="tabular text-fg-muted">({me.ratings[subjectId].rating})</span>
          </span>
          <span className="tabular ml-auto rounded-md bg-elev px-4 py-1.5 text-[24px] font-bold text-fg">0</span>
        </div>
      </div>

      {/* Control column */}
      <section className="flex flex-col overflow-hidden rounded-lg bg-elev">
        <div className="grid grid-cols-3 bg-sunk">
          {([
            ["new", Plus, "Yangi duel"],
            ["games", Grid2x2, "Duellar"],
            ["players", Users, "O‘yinchilar"],
          ] as const).map(([id, Icon, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn("flex h-16 flex-col items-center justify-center gap-1 text-[13px] font-bold", tab === id ? "bg-elev text-fg" : "text-fg-muted hover:text-fg")}
            >
              <Icon className="size-5" /> {label}
            </button>
          ))}
        </div>

        {tab === "new" && (
          <div className="space-y-3 p-4">
            <SelectKey icon={<SubjectDot subjectId={subjectId} className="size-3" />} value={subjectId} onChange={setSubjectId} options={SUBJECT_TREE.map((s) => [s.id, s.name])} />
            <SelectKey icon={<Timer className="size-5 text-brand-text" />} value={mode} onChange={(v) => setMode(v as DuelMode)} options={MODES.map((m) => [m.id, m.name])} />
            <PressKey tone="primary" size="xl" block className="h-16 text-[22px]" onClick={start}>
              Boshlash
            </PressKey>
            <div className="space-y-2 pt-3">
              <RowKey icon={Settings2} color="var(--fg-muted)" label="Maxsus duel" onClick={() => setCustom(true)} />
              <RowKey icon={Users} color="#c58af9" label="Do‘st bilan" onClick={() => setInvite(true)} />
              <RowKey icon={Trophy} color="#f2c14e" label="Turnirlar" href="/tournaments" />
            </div>
          </div>
        )}

        {tab === "games" && (
          <ul className="flex-1">
            {history.map((d) => (
              <li key={d.duelId}>
                <Link href={`/duel/${d.duelId}/review`} className="flex items-center gap-3 px-4 py-3 hover:bg-hover">
                  <ResultChip outcome={d.end.outcome} label={d.end.outcome === "win" ? "G" : d.end.outcome === "loss" ? "M" : "D"} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{d.opponent.name}</span>
                  <span className="text-[12.5px] text-fg-muted">{subjectName(d.subjectId)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {tab === "players" && (
          <ul className="flex-1">
            {friends.slice(0, 8).map(({ user: u }) => (
              <li key={u.id} className="flex items-center gap-3 px-4 py-3">
                <PlayerAvatar name={u.name} color={u.avatarColor} size={32} className="rounded-md" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-fg">{u.name.split(" ")[0]}</span>
                <span className="tabular text-[13px] text-fg-muted">{u.ratings[subjectId].rating}</span>
                <PressKey tone="plain" size="sm" onClick={start}><Swords /></PressKey>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-auto py-4 text-center text-[13px] text-fg-muted">
          <span className="tabular font-bold text-fg">{online.toLocaleString("en").replace(/,/g, " ")}</span> o‘ynayapti
        </p>
      </section>

      {/* Custom duel */}
      <Modal open={custom} onClose={() => setCustom(false)} title="Maxsus duel" footer={<PressKey tone="primary" onClick={start}>Boshlash</PressKey>}>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[{ id: "mixed", name: "Aralash" }, ...subject.sections.flatMap((s) => s.topics)].map((t) => (
              <button key={t.id} onClick={() => setTopic(t.id)} className={cn("h-9 rounded-md px-3 text-[13px] font-semibold", topic === t.id ? "bg-brand text-brand-fg" : "bg-key text-fg")}>
                {t.name}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-[14px] font-semibold text-fg">
            Reytingli
            <Toggle checked={rated} onChange={setRated} label="Reytingli" />
          </label>
        </div>
      </Modal>

      {/* Play a friend */}
      <Modal open={invite} onClose={() => setInvite(false)} title="Do‘st bilan">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="rounded-md bg-white p-2"><QRCodeSVG value={link} size={88} /></div>
            <div className="min-w-0 flex-1 space-y-2">
              <PressKey tone="plain" block onClick={() => { void navigator.clipboard?.writeText(link); toast.success("Havola nusxalandi"); }}>
                <Copy /> Havolani nusxalash
              </PressKey>
              <a href={`https://t.me/share/url?url=${encodeURIComponent(link)}`} target="_blank" rel="noreferrer" className={pressKey({ tone: "primary", block: true })}>
                <Link2 /> Telegram
              </a>
            </div>
          </div>
          {USE_BACKEND && (
            <PressKey
              tone="primary"
              size="lg"
              block
              disabled={!challenge}
              onClick={() => challenge && router.push(`/duel/live?challenge=${challenge.code}&host=1&subject=${challenge.subjectId}&mode=${challenge.mode}&rated=${challenge.rated ? 1 : 0}`)}
            >
              <Swords /> {challenge ? "Do‘stni kutish" : "Havola yaratilmoqda…"}
            </PressKey>
          )}
          <ul className="-mx-2 max-h-64 overflow-y-auto">
            {friends.map(({ user: u }) => (
              <li key={u.id} className="flex items-center gap-3 rounded-md px-2 py-2">
                <PlayerAvatar name={u.name} color={u.avatarColor} size={30} className="rounded-md" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-fg">{u.name.split(" ")[0]}</span>
                {invited === u.id ? (
                  <Check className="size-5 text-ok" />
                ) : (
                  <PressKey
                    tone="plain"
                    size="sm"
                    onClick={() => {
                      setInvited(u.id);
                      inviteToDuel(u.id, { subjectId, mode, rated })
                        .then((c) => {
                          // Real mode: the friend got a /d/:code link as a message; wait for them on the duel page.
                          if (c) {
                            toast.success(`${u.name.split(" ")[0]}ga taklif yuborildi`);
                            return router.push(waitingPath(c));
                          }
                          toast.success(`${u.name.split(" ")[0]} qabul qildi`, { action: { label: "Boshlash", onClick: start } });
                        })
                        .catch(() => {
                          setInvited(null);
                          toast.error("Taklif yuborilmadi");
                        });
                    }}
                  >
                    Chaqirish
                  </PressKey>
                )}
              </li>
            ))}
          </ul>
        </div>
      </Modal>
    </div>
  );
}

function SelectKey({ icon, value, onChange, options }: { icon: React.ReactNode; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <Dropdown
      value={value}
      onChange={onChange}
      ariaLabel="Tanlash"
      chevron={false}
      options={options.map(([v, l]) => ({ value: v, label: l }))}
      className="relative flex h-14 w-full items-center justify-center gap-2.5 rounded-md bg-key text-[18px] font-bold text-fg shadow-[0_3px_0_var(--key-lip)]"
    >
      {icon}
      {options.find(([v]) => v === value)?.[1]}
      <ChevronDown className="absolute right-4 size-5 text-fg-muted" />
    </Dropdown>
  );
}

function RowKey({ icon: Icon, color, label, onClick, href }: { icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; color: string; label: string; onClick?: () => void; href?: string }) {
  const cls = cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-14 text-[17px]");
  const inner = (
    <>
      <Icon className="!size-6" style={{ color }} /> {label}
    </>
  );
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button onClick={onClick} className={cls}>{inner}</button>;
}
