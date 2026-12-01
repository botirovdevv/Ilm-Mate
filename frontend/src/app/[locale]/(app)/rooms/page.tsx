"use client";

import { useMemo, useState } from "react";
import { ArrowRight, BookOpen, Coffee, Lock, Plus, Trophy, Users, Video } from "lucide-react";
import { toast } from "sonner";
import { Link, useRouter } from "@/i18n/navigation";
import { PressKey, pressKey } from "@/components/game/press-key";
import { Field, Input, Modal, Segmented, Select, SubjectDot, SubjectSelect } from "@/components/kit";
import { ME_ID, createRoom, useRooms } from "@/lib/api";
import { ROOM_TYPES, fmtDateTime, roomTypeMeta } from "@/lib/api/rooms";
import { roomErrorText } from "@/lib/api/rooms-server";
import type { RoomType } from "@/mocks/db/world";
import { cn } from "@/lib/utils";

type Filter = "all" | RoomType;

const TYPE_ICON: Record<RoomType, typeof Video> = { focus: Video, lesson: BookOpen, quiz: Trophy, coop: Users, free: Coffee };

export default function RoomsPage() {
  const router = useRouter();
  const rooms = useRooms();
  const [filter, setFilter] = useState<Filter>("all");
  const [code, setCode] = useState("");
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());

  const list = useMemo(() => (filter === "all" ? rooms : rooms.filter((r) => r.type === filter)), [rooms, filter]);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length === 6) router.push(`/rooms/${code}`);
  };

  return (
    <div className="mx-auto max-w-[900px] space-y-4">
      <h1 className="text-[24px] font-bold leading-tight text-fg">Room’lar</h1>

      <div className="flex flex-col gap-2 sm:flex-row">
        <PressKey tone="primary" size="xl" className="h-14 text-[19px] sm:flex-1" onClick={() => setOpen(true)}>
          <Plus className="!size-6" /> Room yaratish
        </PressKey>
        <form onSubmit={join} className="flex gap-2 sm:w-[300px]">
          <Input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6))}
            placeholder="KOD"
            aria-label="Room kodi"
            className="tabular h-14 text-center font-mono text-[18px] font-bold tracking-[0.2em]"
          />
          <PressKey tone="plain" size="xl" type="submit" disabled={code.length !== 6} className="h-14 px-5">
            <ArrowRight className="!size-5" />
          </PressKey>
        </form>
      </div>

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[{ value: "all", label: "Hammasi" }, ...ROOM_TYPES.map((t) => ({ value: t.value as Filter, label: t.label }))]}
        />
      </div>

      <div className="overflow-hidden rounded-lg bg-elev">
        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-10">
            <p className="text-[15px] font-semibold text-fg-muted">Bu turdagi room yo‘q</p>
            <PressKey tone="primary" onClick={() => setOpen(true)}>Room yaratish</PressKey>
          </div>
        ) : (
          <ul>
            {list.map((r) => {
              const meta = roomTypeMeta(r.type);
              const Icon = TYPE_ICON[r.type];
              const count = r.memberIds.length;
              const full = count >= r.capacity;
              const locked = r.visibility === "closed" && r.hostId !== ME_ID;
              return (
                <li key={r.code} className="flex items-center gap-3 px-4 py-3 hover:bg-black/15">
                  <span className="grid size-11 shrink-0 place-items-center rounded-md bg-black/20 text-fg-muted">
                    <Icon className="size-5" />
                  </span>
                  <Link href={`/rooms/${r.code}`} className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-bold text-fg">{r.name}</span>
                      {r.visibility === "closed" && <Lock className="size-3.5 shrink-0 text-fg-faint" aria-label="Yopiq" />}
                    </span>
                    <span className="mt-0.5 flex items-center gap-2 text-[13px] font-semibold text-fg-muted">
                      <SubjectDot subjectId={r.subjectId} />
                      {meta.label}
                      <span className={cn("tabular inline-flex items-center gap-1", full && "text-bad")}>
                        <Users className="size-3.5" /> {count}/{r.capacity}
                      </span>
                      {r.scheduledAt && r.scheduledAt > now && <span className="tabular truncate">{fmtDateTime(r.scheduledAt)}</span>}
                    </span>
                  </Link>
                  <Link
                    href={`/rooms/${r.code}`}
                    className={cn(pressKey({ tone: "plain", size: "lg" }), "px-4")}
                    onClick={(e) => {
                      if (locked) {
                        e.preventDefault();
                        toast("So‘rov yuborildi");
                      }
                    }}
                  >
                    {locked ? "So‘rov" : "Kirish"}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <CreateRoomModal open={open} onClose={() => setOpen(false)} onCreated={(c) => router.push(`/rooms/${c}`)} />
    </div>
  );
}

function CreateRoomModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (code: string) => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<RoomType>("focus");
  const [subjectId, setSubjectId] = useState("math");
  const [capacity, setCapacity] = useState(6);
  const [visibility, setVisibility] = useState<"open" | "closed">("open");
  const [topic, setTopic] = useState("");
  const [startAt, setStartAt] = useState(""); // datetime-local value, empty = start now
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const n = name.trim();
    if (n.length < 3) {
      toast.error("Room nomi kamida 3 ta belgidan iborat bo‘lsin");
      return;
    }
    const scheduledAt = startAt ? new Date(startAt).getTime() : null;
    if (scheduledAt !== null && !(scheduledAt > Date.now())) {
      toast.error("Boshlanish vaqti kelajakda bo‘lsin");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const code = await createRoom({ name: n, type, subjectId, capacity, visibility, topic: topic.trim() || undefined, scheduledAt });
      toast.success(`Room yaratildi · kod ${code}`);
      onClose();
      setName("");
      setTopic("");
      setStartAt("");
      onCreated(code);
    } catch (e) {
      toast.error(roomErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Room yaratish"
      footer={
        <>
          <PressKey tone="primary" size="lg" block onClick={() => void submit()} disabled={busy}>Yaratish</PressKey>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Nomi">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Kechki matematika" maxLength={48} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Turi">
            <Select value={type} onChange={(e) => setType(e.target.value as RoomType)}>
              {ROOM_TYPES.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Fan">
            <SubjectSelect value={subjectId} onChange={setSubjectId} />
          </Field>
        </div>
        <Field label="Mavzu (ixtiyoriy)">
          <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Logarifmlar, 2-qism" maxLength={120} />
        </Field>
        <Field label="Boshlanish (ixtiyoriy)">
          <Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} aria-label="Boshlanish vaqti" />
        </Field>
        <Field label={`Sig‘im: ${capacity}`}>
          <input
            type="range"
            min={2}
            max={30}
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="w-full accent-[var(--brand)]"
          />
        </Field>
        <Field
          label="Kirish"
          hint={
            visibility === "open"
              ? "Ochiq xona moderator tekshirgach ro‘yxatda ko‘rinadi. Kamera kirganda doim o‘chiq turadi."
              : "Faqat kod orqali kiriladi. Kamera kirganda doim o‘chiq turadi."
          }
        >
          <Segmented
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: "open", label: "Ochiq" },
              { value: "closed", label: <><Lock className="size-3.5" /> Yopiq</> },
            ]}
          />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
