"use client";

import { use, useEffect, useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  BookOpen, BookmarkPlus, Check, ChevronDown, ChevronLeft, ChevronRight, Flag, RotateCcw, Shuffle, Sparkles, Star, Swords, UserPlus, X,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { fetchDuelRecord, type DuelRecord } from "@/lib/realtime/duel-records";
import { PressKey, pressKey } from "@/components/game/press-key";
import { PlayerAvatar } from "@/components/game/player-avatar";
import { MathText } from "@/components/game/math-text";
import { Badge, Tabs } from "@/components/kit";
import { CONTENT_SOURCES, questionProvenance } from "@/lib/content-source";
import { addComment, addMistakes, friendStatus, report, sendFriendRequest, useComments, ALL_QUESTIONS } from "@/lib/api";
import type { Question } from "@/lib/types/domain";
import { cn } from "@/lib/utils";
import { ReportDialog } from "@/components/kit/report-dialog";

type Row = DuelRecord["questions"][number];
type Tag = "brilliant" | "good" | "rushed" | "mistake" | "timeout";
type MoreTab = "actions" | "time" | "comments";

const TAGS: Record<Tag, { label: string; tone: "ok" | "info" | "bad" | "opp" | "neutral" }> = {
  brilliant: { label: "Ajoyib", tone: "info" },
  good: { label: "Yaxshi", tone: "ok" },
  rushed: { label: "Shoshilinch", tone: "opp" },
  mistake: { label: "Xato", tone: "bad" },
  timeout: { label: "Vaqt tugadi", tone: "neutral" },
};

/** PRD §5.1.3 classification. */
function tagFor(row: Row, myRating: number): Tag {
  const avg = row.question.avgTimeSec * 1000;
  if (!row.me.answer) return "timeout";
  if (row.me.isCorrect) return row.question.difficultyRating >= myRating + 200 || row.me.timeMs < avg * 0.6 ? "brilliant" : "good";
  return row.me.timeMs < avg / 2 ? "rushed" : "mistake";
}
const isKeyMoment = (row: Row) => row.me.isCorrect !== row.opponent.isCorrect;
const fmt = (n: number) => (n % 1 ? n.toFixed(1) : String(n));

/** chess.com Game Review: question "board" on the left, review panel on the right. */
export default function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [record, setRecord] = useState<DuelRecord | null | undefined>(undefined);
  const [active, setActive] = useState(0);
  const [friendSent, setFriendSent] = useState(false);
  const [explain, setExplain] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [retry, setRetry] = useState<{ q: Question; picked: string | null } | null>(null);
  const [more, setMore] = useState(false);
  const [moreTab, setMoreTab] = useState<MoreTab>("actions");
  const [reportOpen, setReportOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchDuelRecord(id).then((found) => {
    if (!alive) return;
    const r = found ?? null;
    setRecord(r);
    if (r) {
      // Open the first key moment by default — that's where the duel was decided.
      const k = r.questions.findIndex(isKeyMoment);
      setActive(k >= 0 ? k : 0);
      setFriendSent(friendStatus(r.opponent.id) !== undefined);
    }
    });
    return () => {
      alive = false;
    };
  }, [id]);
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  if (record === undefined) return null;
  if (record === null)
    return (
      <div className="flex flex-col items-center gap-4 py-24 text-center">
        <p className="text-[15px] text-fg-muted">Bu duel topilmadi.</p>
        <Link href="/home" className={pressKey({ tone: "primary", size: "lg" })}>Bosh sahifa</Link>
      </div>
    );

  const { me, opponent, questions, end } = record;
  const myRating = end.rating.before;
  const acc = (k: "me" | "opponent") => Math.round((questions.filter((q) => q[k].isCorrect).length / questions.length) * 100);
  const avgTime = (k: "me" | "opponent") => {
    const a = questions.filter((q) => q[k].answer);
    return a.length ? a.reduce((s, q) => s + q[k].timeMs, 0) / a.length / 1000 : 0;
  };
  const chart = questions.map((q, i) => ({ n: i + 1, me: +(q.me.timeMs / 1000).toFixed(1), opp: +(q.opponent.timeMs / 1000).toFixed(1) }));
  const row = questions[active];
  const q = row.question;

  const go = (i: number) => {
    if (i < 0 || i >= questions.length) return;
    if (timer.current) clearInterval(timer.current);
    setStreaming(false);
    setExplain("");
    setRetry(null);
    setActive(i);
  };

  /** Mock of POST /ai/explain — grounded in the question, its solution and the distractor note. */
  const runExplain = () => {
    const myPick = row.me.answer?.[0];
    const note = myPick && !row.me.isCorrect ? q.distractorNotes?.[myPick] : undefined;
    const pickedText = q.options.find((o) => o.id === myPick)?.text;
    const text = row.me.isCorrect
      ? `To‘g‘ri yechdingiz. Asosiy g‘oya: ${q.explanation}\n\nTezroq yechish uchun: bu turdagi savollarda avval formulani yozib oling — hisob ikkinchi navbatda.`
      : `Siz ${pickedText ?? "javob bermadingiz"} ni tanladingiz. ${note ?? "Bu variant tuzoq: shartdagi asosiy miqdorni boshqasi bilan almashtirib yubordingiz."}\n\nTo‘g‘ri yo‘l: ${q.explanation}\n\nKeyingi safar: javobni tanlashdan oldin shartni qayta o‘qing va natijani tez tekshiring.`;
    setRetry(null);
    setExplain("");
    setStreaming(true);
    let i = 0;
    if (timer.current) clearInterval(timer.current);
    timer.current = setInterval(() => {
      i += 3;
      setExplain(text.slice(0, i));
      if (i >= text.length) {
        clearInterval(timer.current!);
        setStreaming(false);
      }
    }, 16);
  };

  const similar = () => {
    const pool = ALL_QUESTIONS.filter((x) => x.topic === q.topic && x.id !== q.id);
    const pick = pool[0] ?? ALL_QUESTIONS.filter((x) => x.id !== q.id)[Math.floor(Math.random() * 10)];
    setExplain("");
    setRetry({ q: pick, picked: null });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const retrySame = () => {
    setExplain("");
    setRetry({ q, picked: null });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const saveMistakes = () => {
    const wrong = questions.filter((x) => !x.me.isCorrect).map((x) => x.question.id);
    addMistakes(wrong, "duel");
    toast.success(`${wrong.length} ta savol daftarga qo‘shildi`);
  };
  const addFriend = () => {
    sendFriendRequest(opponent.id);
    setFriendSent(true);
    toast.success("So‘rov yuborildi");
  };

  return (
    <div className="mx-auto grid max-w-[1100px] gap-4 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-5">
      {/* Board */}
      <div className="flex min-w-0 flex-col gap-2">
        <PlayerStrip name={opponent.name} color={opponent.avatarColor} rating={opponent.rating} score={end.score.opponent} />
        <Board
          key={`${q.id}-${retry?.q.id ?? ""}`}
          index={active}
          row={row}
          tag={tagFor(row, myRating)}
          meName={me.name}
          meColor={me.avatarColor}
          opp={opponent}
          retry={retry}
          setRetry={setRetry}
          explain={explain}
          streaming={streaming}
        />
        <PlayerStrip name={me.name} color={me.avatarColor} rating={end.rating.after} score={end.score.me} you />
      </div>

      {/* Review panel */}
      <aside className="flex min-w-0 flex-col gap-4 lg:gap-0 lg:overflow-hidden lg:rounded-lg lg:bg-elev">
        <h1 className="hidden items-center gap-2 px-4 pt-4 text-[18px] font-bold text-fg lg:flex">
          <Star className="size-5 text-brand-text" /> Duel tahlili
        </h1>

        {/* Question chips (mobile) */}
        <div className="order-1 flex flex-wrap gap-1.5 lg:hidden">
          {questions.map((x, i) => (
            <button
              key={x.question.id}
              onClick={() => go(i)}
              aria-label={`${i + 1}-savol`}
              className={cn(
                "tabular relative grid h-11 w-10 place-items-center rounded-md text-[15px] font-bold",
                x.me.isCorrect ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad",
                i === active && "ring-2 ring-fg",
              )}
            >
              {i + 1}
              <span className={cn("absolute right-1 top-1 size-1.5 rounded-full", x.opponent.isCorrect ? "bg-ok" : "bg-bad")} />
            </button>
          ))}
        </div>

        {/* Accuracy */}
        <div className="order-3 grid grid-cols-2 gap-2 rounded-lg bg-elev p-4 lg:order-none lg:bg-transparent">
          <Accuracy name={me.name} color={me.avatarColor} value={acc("me")} />
          <Accuracy name={opponent.name} color={opponent.avatarColor} value={acc("opponent")} />
        </div>

        {/* AI key + arrows */}
        <div className="order-2 flex gap-2 lg:order-none lg:px-4">
          <PressKey tone="plain" size="xl" className="w-14 shrink-0 px-0 lg:hidden" aria-label="Oldingi" disabled={active === 0} onClick={() => go(active - 1)}>
            <ChevronLeft className="!size-7" />
          </PressKey>
          <PressKey tone="primary" size="xl" className="flex-1" onClick={runExplain} disabled={streaming || !!retry}>
            <Sparkles className="!size-5" /> Tushuntir (AI)
          </PressKey>
          <PressKey tone="plain" size="xl" className="w-14 shrink-0 px-0 lg:hidden" aria-label="Keyingi" disabled={active === questions.length - 1} onClick={() => go(active + 1)}>
            <ChevronRight className="!size-7" />
          </PressKey>
        </div>

        {/* Move list (desktop) */}
        <ul className="hidden lg:mt-4 lg:block">
          <li className="grid grid-cols-[28px_1fr_32px_32px] items-center gap-2 px-4 pb-1.5 text-fg-faint">
            <span />
            <span />
            <PlayerAvatar name={me.name} color={me.avatarColor} size={20} className="mx-auto rounded" />
            <PlayerAvatar name={opponent.name} color={opponent.avatarColor} size={20} className="mx-auto rounded" />
          </li>
          {questions.map((x, i) => {
            const tag = TAGS[tagFor(x, myRating)];
            return (
              <li key={x.question.id}>
                <button
                  onClick={() => go(i)}
                  className={cn(
                    "grid w-full grid-cols-[28px_1fr_32px_32px] items-center gap-2 px-4 py-2 text-left",
                    i === active ? "bg-black/25" : "hover:bg-black/15",
                  )}
                >
                  <span className="tabular text-[14px] font-bold text-fg-muted">{i + 1}.</span>
                  <span className="flex items-center gap-1.5">
                    <Badge tone={tag.tone}>{tag.label}</Badge>
                    {isKeyMoment(x) && <Star className="size-3.5 fill-current text-brand-text" aria-label="Asosiy lahza" />}
                  </span>
                  <Mark ok={x.me.isCorrect} />
                  <Mark ok={x.opponent.isCorrect} />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="hidden grid-cols-2 gap-2 p-4 lg:grid">
          <PressKey tone="plain" size="lg" aria-label="Oldingi" disabled={active === 0} onClick={() => go(active - 1)}>
            <ChevronLeft className="!size-6" />
          </PressKey>
          <PressKey tone="plain" size="lg" aria-label="Keyingi" disabled={active === questions.length - 1} onClick={() => go(active + 1)}>
            <ChevronRight className="!size-6" />
          </PressKey>
        </div>

        {/* Ko‘proq */}
        <div className="order-4 rounded-lg bg-elev lg:order-none lg:rounded-none lg:border-t lg:border-line">
          <button onClick={() => setMore((v) => !v)} className="flex min-h-12 w-full items-center justify-between px-4 text-[15px] font-bold text-fg">
            Ko‘proq
            <ChevronDown className={cn("size-5 text-fg-muted transition-transform", more && "rotate-180")} />
          </button>
          {more && (
            <div className="px-4 pb-4">
              <Tabs
                className="mb-3"
                value={moreTab}
                onChange={setMoreTab}
                options={[
                  { value: "actions", label: "Amallar" },
                  { value: "time", label: "Vaqt" },
                  { value: "comments", label: "Izohlar" },
                ]}
              />
              {moreTab === "actions" && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <MoreKey icon={RotateCcw} label="Qayta" onClick={retrySame} />
                    <MoreKey icon={Shuffle} label="O‘xshash" onClick={similar} />
                    <MoreKey icon={BookmarkPlus} label="Saqlash" onClick={saveMistakes} />
                    <Link href="/learn" className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12")}>
                      <BookOpen /> Mavzu
                    </Link>
                    {!friendSent && <MoreKey icon={UserPlus} label="Do‘st" onClick={addFriend} />}
                    <Link href={`/duel/live?subject=${record.subjectId}&mode=${record.mode}&rated=1`} className={cn(pressKey({ tone: "plain", size: "lg", block: true }), "h-12")}>
                      <Swords /> Revansh
                    </Link>
                  </div>
                  <button onClick={() => setReportOpen(true)} className="flex min-h-11 items-center gap-1.5 text-[13px] font-semibold text-fg-faint hover:text-fg">
                    <Flag className="size-3.5" /> Savolda xato bor
                  </button>
                </div>
              )}
              {moreTab === "time" && (
                <div>
                  <p className="tabular mb-2 text-[13px] font-semibold text-fg-muted">
                    O‘rtacha: <span className="text-brand-text">{avgTime("me").toFixed(1)} s</span> · <span className="text-opp">{avgTime("opponent").toFixed(1)} s</span>
                  </p>
                  <div className="h-[140px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chart} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                        <CartesianGrid stroke="var(--line)" vertical={false} />
                        <XAxis dataKey="n" tick={{ fill: "var(--fg-faint)", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: "var(--fg-faint)", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip
                          contentStyle={{ background: "var(--elev)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12 }}
                          labelFormatter={(n) => `${n}-savol`}
                          formatter={(v, k) => [`${v} s`, k === "me" ? me.name : opponent.name]}
                        />
                        <Line type="monotone" dataKey="me" stroke="var(--brand)" strokeWidth={2} dot={{ r: 2.5 }} />
                        <Line type="monotone" dataKey="opp" stroke="var(--opp)" strokeWidth={2} dot={{ r: 2.5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
              {moreTab === "comments" && <Comments key={q.id} duelId={record.duelId} questionId={q.id} meName={me.name} />}
            </div>
          )}
        </div>
      </aside>

      <ReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        onSubmit={(reason) => {
          report(q.id, "question", reason);
          setReportOpen(false);
          toast.success("Moderatorga yuborildi");
        }}
      />
    </div>
  );
}

function PlayerStrip({ name, color, rating, score, you }: { name: string; color: string; rating: number; score: number; you?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <PlayerAvatar name={name} color={color} size={36} className="rounded-md" />
      <span className="min-w-0 truncate text-[15px] font-bold text-fg">
        {name} <span className="tabular font-semibold text-fg-muted">({rating})</span>
      </span>
      <span className={cn("tabular ml-auto rounded-md px-4 py-1 text-[22px] font-bold", you ? "bg-elev text-fg" : "bg-elev text-fg-muted")}>{fmt(score)}</span>
    </div>
  );
}

function Accuracy({ name, color, value }: { name: string; color: string; value: number }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="flex max-w-full items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
        <PlayerAvatar name={name} color={color} size={20} className="rounded" />
        <span className="truncate">{name.split(" ")[0]}</span>
      </span>
      <span className="tabular w-full rounded-md bg-canvas/60 py-2 text-center text-[28px] font-bold leading-none text-fg">{value}%</span>
    </div>
  );
}

function Mark({ ok }: { ok: boolean }) {
  return (
    <span className={cn("mx-auto grid size-6 place-items-center rounded", ok ? "bg-ok-tint text-ok" : "bg-bad-tint text-bad")}>
      {ok ? <Check className="size-3.5" strokeWidth={3} /> : <X className="size-3.5" strokeWidth={3} />}
    </span>
  );
}

function MoreKey({ icon: Icon, label, onClick }: { icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void }) {
  return (
    <PressKey tone="plain" size="lg" block className="h-12" onClick={onClick}>
      <Icon /> {label}
    </PressKey>
  );
}

function Board({
  index,
  row,
  tag,
  meName,
  meColor,
  opp,
  retry,
  setRetry,
  explain,
  streaming,
}: {
  index: number;
  row: Row;
  tag: Tag;
  meName: string;
  meColor: string;
  opp: DuelRecord["opponent"];
  retry: { q: Question; picked: string | null } | null;
  setRetry: (r: { q: Question; picked: string | null } | null) => void;
  explain: string;
  streaming: boolean;
}) {
  const q = row.question;
  const shown = retry?.q ?? q;
  const retryDone = retry && retry.picked !== null;
  const reveal = !retry || retryDone;
  const myPick = row.me.answer?.[0];
  const oppPick = row.opponent.answer?.[0];

  return (
    <section className="rounded-lg bg-elev p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[15px] font-bold text-fg">
          {retry ? (retry.q.id === q.id ? "Qayta urinish" : "O‘xshash savol") : `${index + 1}-savol`}
        </span>
        {retry ? (
          <button onClick={() => setRetry(null)} className="ml-auto min-h-9 text-[13px] font-semibold text-fg-muted hover:text-fg">
            Asl savol
          </button>
        ) : (
          <>
            <Badge tone={TAGS[tag].tone}>{TAGS[tag].label}</Badge>
            <span className="tabular ml-auto text-[13px] font-semibold text-fg-faint">{q.difficultyRating}</span>
          </>
        )}
      </div>
      <MathText className="text-[17px] leading-relaxed text-fg">{shown.stem}</MathText>
      <QuestionSource id={shown.id} src={shown.source} />
      <ul className="mt-4 space-y-2">
        {shown.options.map((o, i) => {
          const correct = shown.correctAnswer.includes(o.id);
          const mine = retry ? retry.picked === o.id : myPick === o.id;
          const theirs = !retry && oppPick === o.id;
          return (
            <li key={o.id}>
              <button
                disabled={!retry || !!retryDone}
                onClick={() => {
                  if (!retry) return;
                  setRetry({ ...retry, picked: o.id });
                  if (correct) toast.success("To‘g‘ri! +3 XP");
                }}
                className={cn(
                  "flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[15px]",
                  reveal && correct ? "bg-ok-tint ring-2 ring-ok" : reveal && mine ? "bg-bad-tint ring-2 ring-bad" : "bg-black/20",
                  retry && !retryDone && "hover:bg-black/30",
                )}
              >
                <span className="grid size-7 shrink-0 place-items-center rounded bg-key text-[13px] font-bold text-fg-muted">{String.fromCharCode(65 + i)}</span>
                <MathText className="flex-1 text-fg">{o.text}</MathText>
                {mine && <PlayerAvatar name={meName} color={meColor} size={24} className="rounded" />}
                {theirs && <PlayerAvatar name={opp.name} color={opp.avatarColor} size={24} className="rounded" />}
              </button>
            </li>
          );
        })}
      </ul>

      {explain ? (
        <div className="mt-4 rounded-md bg-brand-tint px-4 py-3">
          <p className="mb-1 flex items-center gap-1.5 text-[13px] font-bold text-brand-text">
            <Sparkles className="size-4" /> AI
          </p>
          <MathText className="whitespace-pre-line text-[15px] leading-relaxed text-fg">{explain + (streaming ? "▍" : "")}</MathText>
        </div>
      ) : (
        reveal && (
          <details className="group mt-4 rounded-md bg-black/20">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-[14px] font-bold text-fg-muted">
              Yechim <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <MathText className="block px-4 pb-3 text-[15px] text-fg">{shown.explanation}</MathText>
          </details>
        )
      )}
    </section>
  );
}

function Comments({ duelId, questionId, meName }: { duelId: string; questionId: string; meName: string }) {
  const comments = useComments(duelId, questionId);
  const [text, setText] = useState("");
  return (
    <div>
      {comments.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {comments.map((c) => (
            <li key={c.id} className="rounded-md bg-black/20 px-3 py-2 text-[14px] text-fg">
              <b>{meName.split(" ")[0]}</b> <MathText className="inline">{c.text}</MathText>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          addComment(duelId, questionId, text.trim());
          setText("");
          toast.success("Saqlandi · +2 XP");
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Izoh ($x^2$)"
          className="h-11 min-w-0 flex-1 rounded-md bg-canvas px-3 text-[15px] text-fg outline-none placeholder:text-fg-faint focus:ring-2 focus:ring-brand"
        />
        <PressKey tone="plain" size="lg" type="submit">Yuborish</PressKey>
      </form>
    </div>
  );
}

/** Where the question comes from and under which licence (content strategy). */
function QuestionSource({ id, src }: { id: string; src?: Question["source"] }) {
  const p = questionProvenance(id, src);
  const s = CONTENT_SOURCES[p.source];
  return (
    <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-fg-muted">
      <Badge tone={s.tone}>{s.label}</Badge>
      {p.url ? (
        <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" className="underline decoration-dotted">{p.origin}</a>
      ) : (
        <span>{p.origin}</span>
      )}
      <span className="text-fg-faint">· Litsenziya: {p.license}</span>
    </p>
  );
}
