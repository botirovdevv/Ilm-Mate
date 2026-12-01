"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Field, Input, Modal, Segmented, Select, SubjectSelect, Toggle } from "@/components/kit";
import { createTournament, tournamentErrorText } from "@/lib/api/tournaments";
import type { TournamentFormat } from "@/lib/types/events";
import { FORMAT_LABEL } from "./tournament-bits";

type Mode = "bullet" | "blitz" | "rapid";

/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
function localInput(ms: number) {
  const d = new Date(ms - new Date().getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/**
 * Create-tournament form (real mode). With `community` it creates a community tournament (admins only); with `cls`
 * a class tournament (the class teacher's "Sinf turniri": only that class's students can join, they get notified).
 */
export function CreateTournamentModal({
  open,
  onClose,
  community,
  cls,
  defaultSubject = "math",
}: {
  open: boolean;
  onClose: () => void;
  community?: { slug: string; name: string };
  cls?: { id: string; name: string };
  defaultSubject?: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [format, setFormat] = useState<TournamentFormat>("arena");
  const [subjectId, setSubjectId] = useState(defaultSubject);
  const [mode, setMode] = useState<Mode>("blitz");
  const [startsAt, setStartsAt] = useState(() => localInput(Date.now() + 60 * 60_000));
  const [duration, setDuration] = useState("60");
  const [rounds, setRounds] = useState("5");
  const [minRating, setMinRating] = useState("");
  const [maxRating, setMaxRating] = useState("");
  const [maxPlayers, setMaxPlayers] = useState(format === "knockout" ? "16" : "");
  const [rated, setRated] = useState(!cls); // class tournaments default to unrated (friendly)
  const [busy, setBusy] = useState(false);
  const num = (s: string) => (s.trim() ? Number(s) : null);

  async function submit() {
    setBusy(true);
    try {
      const t = await createTournament({
        name: name.trim() || `${community?.name ?? cls?.name ?? "Turnir"} — ${FORMAT_LABEL[format]}`,
        format,
        subjectId,
        mode,
        rated,
        startsAt: new Date(startsAt).getTime(),
        ...(format === "arena" ? { durationMin: Number(duration) } : {}),
        ...(format === "swiss" ? { rounds: Number(rounds) } : {}),
        minRating: num(minRating),
        maxRating: num(maxRating),
        maxPlayers: num(maxPlayers),
        ...(community ? { communitySlug: community.slug } : {}),
        ...(cls ? { classId: cls.id } : {}),
      });
      toast.success(`«${t.name}» yaratildi`);
      onClose();
      router.push(`/t/${t.id}`);
    } catch (e) {
      toast.error(tournamentErrorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={community ? `Guruh turniri · ${community.name}` : cls ? `Sinf turniri · ${cls.name}` : "Turnir yaratish"}
      footer={
        <PressKey tone="primary" size="lg" block disabled={busy} onClick={() => void submit()}>
          Yaratish
        </PressKey>
      }
    >
      <div className="space-y-3">
        <Field label="Nomi">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Shanba Arenasi — Matematika" />
        </Field>
        <Field label="Format">
          <Segmented size="sm" value={format} onChange={(v) => setFormat(v as TournamentFormat)} options={(["arena", "swiss", "knockout"] as const).map((f) => ({ value: f, label: FORMAT_LABEL[f] }))} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fan">
            <SubjectSelect value={subjectId} onChange={setSubjectId} />
          </Field>
          <Field label="Rejim">
            <Select value={mode} onChange={(e) => setMode(e.target.value as Mode)} aria-label="Rejim">
              <option value="bullet">Bullet</option>
              <option value="blitz">Blitz</option>
              <option value="rapid">Rapid</option>
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Boshlanishi">
            <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </Field>
          {format === "arena" && (
            <Field label="Davomiyligi (daq.)">
              <Input type="number" min={10} max={180} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </Field>
          )}
          {format === "swiss" && (
            <Field label="Turlar">
              <Input type="number" min={3} max={9} value={rounds} onChange={(e) => setRounds(e.target.value)} />
            </Field>
          )}
          {format === "knockout" && (
            <Field label="O‘rinlar (max 64)">
              <Input type="number" min={2} max={64} value={maxPlayers} onChange={(e) => setMaxPlayers(e.target.value)} placeholder="16" />
            </Field>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Min. reyting">
            <Input type="number" min={0} max={4000} value={minRating} onChange={(e) => setMinRating(e.target.value)} placeholder="—" />
          </Field>
          <Field label="Max. reyting">
            <Input type="number" min={0} max={4000} value={maxRating} onChange={(e) => setMaxRating(e.target.value)} placeholder="—" />
          </Field>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[13.5px] font-semibold text-fg">Reytingli</span>
          <Toggle checked={rated} onChange={setRated} label="Reytingli" />
        </div>
      </div>
    </Modal>
  );
}
