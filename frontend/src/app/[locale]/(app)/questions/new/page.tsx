"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Loader2, Pencil, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge, Field, Input, Select, SubjectSelect, Tabs, subjectName } from "@/components/kit";
import { MathText } from "@/components/game/math-text";
import { PressKey } from "@/components/game/press-key";
import { draftQuestions, questionErrorText, submitQuestion, useBankStats, useMyQuestions, withdrawQuestion } from "@/lib/api/questions";
import type { QuestionDraft, QuestionLicense } from "@/lib/types/events";
import { cn } from "@/lib/utils";

const card = "rounded-lg bg-elev";
const LETTERS = ["A", "B", "C", "D"];
const LICENSES: { value: QuestionLicense; label: string }[] = [
  { value: "CC BY 4.0", label: "O‘zim tuzdim (CC BY 4.0 — muallif sifatida ismingiz ko‘rsatiladi)" },
  { value: "CC BY-SA 4.0", label: "Vikipediya va shu kabi ochiq manba (CC BY-SA 4.0)" },
  { value: "Public domain", label: "Rasmiy hujjat / jamoat mulki" },
  { value: "Ilm-Mate", label: "Ilm-Mate’ga to‘liq beraman" },
];
const STATUS = {
  pending: { label: "Tekshiruvda", tone: "info" },
  approved: { label: "Tasdiqlangan", tone: "ok" },
  rejected: { label: "Rad etilgan", tone: "bad" },
  archived: { label: "Olib tashlangan", tone: "neutral" },
  draft: { label: "Qoralama", tone: "neutral" },
} as const;

export default function NewQuestionPage() {
  return (
    <Suspense>
      <NewQuestionView />
    </Suspense>
  );
}

function NewQuestionView() {
  const params = useSearchParams();
  const initial = params.get("tab");
  const [tab, setTab] = useState<"new" | "ai" | "mine">(initial === "mine" || initial === "ai" ? initial : "new");
  const mine = useMyQuestions();
  return (
    <div className="mx-auto max-w-[720px] space-y-4">
      <h1 className="text-[24px] font-bold text-fg">Savol qo‘shish</h1>
      <BankInfo />
      <section className={card}>
        <Tabs
          className="px-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "new", label: "Yangi savol" },
            { value: "ai", label: "AI bilan" },
            { value: "mine", label: "Mening savollarim", count: mine.items.length },
          ]}
        />
        {tab === "new" ? <QuestionForm onDone={() => setTab("mine")} /> : tab === "ai" ? <AiDrafts onDone={() => setTab("mine")} /> : <MineList />}
      </section>
    </div>
  );
}

function BankInfo() {
  const stats = useBankStats();
  const by = (origin: string) => stats.filter((r) => r.origin === origin).reduce((s, r) => s + r.n, 0);
  return (
    <p className="rounded-lg bg-elev px-4 py-3 text-[13.5px] text-fg-muted">
      Bazada: <b className="text-fg tabular">{by("verified")}</b> ta tasdiqlangan va <b className="text-fg tabular">{by("community")}</b> ta hamjamiyat savoli.
      Siz yuborgan savol moderator tekshiruvidan o‘tgach duellarga qo‘shiladi. Har bir savolning manbasi va litsenziyasi ko‘rsatiladi.
    </p>
  );
}

type Difficulty = "easy" | "medium" | "hard";
const empty = { subjectId: "math", topic: "", stem: "", options: ["", "", "", ""], correct: 0, explanation: "", difficulty: "medium" as Difficulty, license: "CC BY 4.0" as QuestionLicense, sourceName: "", sourceUrl: "" };
type FormState = typeof empty;

const draftForm = (d: QuestionDraft, subjectId: string, difficulty: Difficulty): FormState => ({
  ...empty,
  subjectId,
  difficulty,
  topic: d.topic,
  stem: d.stem,
  options: [...d.options],
  correct: d.correct,
  explanation: d.explanation,
  license: "Ilm-Mate",
  sourceName: "AI yordamida tuzilgan, muallif tekshirgan",
});

const toPayload = (f: FormState, aiAssisted: boolean) => ({
  subjectId: f.subjectId,
  topic: f.topic.trim() || "Umumiy",
  stem: f.stem.trim(),
  options: f.options.map((o) => o.trim()),
  correct: f.correct,
  explanation: f.explanation.trim(),
  difficulty: f.difficulty,
  license: f.license,
  ...(f.sourceName.trim() ? { sourceName: f.sourceName.trim() } : {}),
  ...(f.sourceUrl.trim() ? { sourceUrl: f.sourceUrl.trim() } : {}),
  ...(aiAssisted ? { aiAssisted: true } : {}),
});

function QuestionForm({ onDone, initial, aiAssisted = false, onCancel }: { onDone: () => void; initial?: FormState; aiAssisted?: boolean; onCancel?: () => void }) {
  const [f, setF] = useState(initial ?? empty);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const needsSource = f.license !== "CC BY 4.0" && f.license !== "Ilm-Mate";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.stem.trim().length < 10) return toast.error("Savol matni kamida 10 belgi");
    if (f.options.some((o) => !o.trim())) return toast.error("4 ta variantni to‘ldiring");
    if (f.explanation.trim().length < 10) return toast.error("Izoh (yechim) kamida 10 belgi");
    if (needsSource && !f.sourceName.trim()) return toast.error("Manbani ko‘rsating");
    setBusy(true);
    try {
      const saved = await submitQuestion(toPayload(f, aiAssisted));
      toast.success(saved.status === "approved" ? "Savol bazaga qo‘shildi" : "Savol yuborildi. Moderator tekshiradi");
      setF({ ...empty, subjectId: f.subjectId, topic: f.topic, license: f.license });
      onDone();
    } catch (err) {
      toast.error(questionErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fan">
          <SubjectSelect value={f.subjectId} onChange={(v) => set("subjectId", v)} className="h-11 text-[15px]" />
        </Field>
        <Field label="Mavzu">
          <Input value={f.topic} onChange={(e) => set("topic", e.target.value.slice(0, 60))} placeholder="Masalan: Logarifmlar" className="h-11 text-[15px]" />
        </Field>
      </div>
      <Field label="Savol" hint="Formulalar uchun $...$ ishlating: $x^2 + 1$">
        <textarea
          value={f.stem}
          onChange={(e) => set("stem", e.target.value.slice(0, 600))}
          rows={3}
          className="w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-[15px] text-fg outline-none focus:border-brand focus:ring-2 focus:ring-brand-tint"
        />
      </Field>
      {f.stem.includes("$") && (
        <div className="rounded-md bg-black/20 px-3 py-2 text-[14px] text-fg"><MathText>{f.stem}</MathText></div>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-[12.5px] font-medium text-fg-muted">Variantlar (to‘g‘risini belgilang)</legend>
        {f.options.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`${LETTERS[i]} — to‘g‘ri javob`}
              aria-pressed={f.correct === i}
              onClick={() => set("correct", i)}
              className={cn("grid size-11 shrink-0 place-items-center rounded-md text-[15px] font-black", f.correct === i ? "bg-ok text-white" : "bg-key text-fg-muted")}
            >
              {f.correct === i ? <Check className="size-5" /> : LETTERS[i]}
            </button>
            <Input value={o} onChange={(e) => set("options", f.options.map((x, k) => (k === i ? e.target.value.slice(0, 200) : x)))} className="h-11 text-[15px]" />
          </div>
        ))}
      </fieldset>
      <Field label="Izoh (yechim)">
        <textarea
          value={f.explanation}
          onChange={(e) => set("explanation", e.target.value.slice(0, 1500))}
          rows={3}
          className="w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-[15px] text-fg outline-none focus:border-brand focus:ring-2 focus:ring-brand-tint"
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Qiyinlik">
          <Select value={f.difficulty} onChange={(e) => set("difficulty", e.target.value as typeof f.difficulty)} className="h-11 text-[15px]">
            <option value="easy">Oson</option>
            <option value="medium">O‘rta</option>
            <option value="hard">Qiyin</option>
          </Select>
        </Field>
        <Field label="Litsenziya">
          <Select value={f.license} onChange={(e) => set("license", e.target.value as QuestionLicense)} className="h-11 text-[15px]">
            {LICENSES.map((l) => (
              <option key={l.value} value={l.value}>{l.label}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={needsSource ? "Manba (majburiy)" : "Manba (ixtiyoriy)"}>
          <Input value={f.sourceName} onChange={(e) => set("sourceName", e.target.value.slice(0, 120))} placeholder="Kitob, sayt yoki muallif" className="h-11 text-[15px]" />
        </Field>
        <Field label="Manba havolasi">
          <Input type="url" value={f.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value.slice(0, 300))} placeholder="https://" className="h-11 text-[15px]" />
        </Field>
      </div>
      <p className="text-[12.5px] text-fg-faint">Boshqa kitob yoki saytdan so‘zma-so‘z ko‘chirmang: savolni o‘z so‘zlaringiz bilan yozing va manbasini ko‘rsating.</p>
      <div className="flex gap-2">
        {onCancel && <PressKey type="button" tone="plain" size="xl" onClick={onCancel}>Bekor qilish</PressKey>}
        <PressKey type="submit" size="xl" block disabled={busy}>{busy ? "Yuborilmoqda…" : "Yuborish"}</PressKey>
      </div>
    </form>
  );
}

/** "AI bilan": the AI drafts questions; the user checks/edits each one and sends it (or sends all as they are). */
function AiDrafts({ onDone }: { onDone: () => void }) {
  const [subjectId, setSubjectId] = useState("math");
  const [topic, setTopic] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [count, setCount] = useState(5);
  const [sourceText, setSourceText] = useState("");
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<{ d: QuestionDraft; key: string }[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [gen, setGen] = useState({ subjectId, difficulty });

  const generate = async () => {
    setBusy(true);
    try {
      const list = await draftQuestions({ subjectId, count, difficulty, ...(topic.trim() ? { topic: topic.trim() } : {}), ...(sourceText.trim() ? { sourceText: sourceText.trim() } : {}) });
      setGen({ subjectId, difficulty });
      setDrafts(list.map((d, i) => ({ d, key: `${Date.now()}-${i}` })));
      toast.success(`${list.length} ta qoralama tayyor. Tekshirib, yuboring`);
    } catch (e) {
      toast.error(questionErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  const drop = (key: string) => setDrafts((x) => x.filter((d) => d.key !== key));

  const sendAll = async () => {
    setSending(true);
    let ok = 0;
    for (const { d, key } of drafts) {
      try {
        await submitQuestion(toPayload(draftForm(d, gen.subjectId, gen.difficulty), true));
        drop(key);
        ok++;
      } catch (e) {
        toast.error(`«${d.stem.slice(0, 40)}…»: ${questionErrorText(e)}`);
      }
    }
    setSending(false);
    if (ok) {
      toast.success(`${ok} ta savol yuborildi`);
      if (ok === drafts.length) onDone();
    }
  };

  return (
    <div className="space-y-4 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fan">
          <SubjectSelect value={subjectId} onChange={setSubjectId} className="h-11 text-[15px]" />
        </Field>
        <Field label="Mavzu (ixtiyoriy)">
          <Input value={topic} onChange={(e) => setTopic(e.target.value.slice(0, 60))} placeholder="Masalan: Fotosintez" className="h-11 text-[15px]" />
        </Field>
        <Field label="Qiyinlik">
          <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)} className="h-11 text-[15px]">
            <option value="easy">Oson</option>
            <option value="medium">O‘rta</option>
            <option value="hard">Qiyin</option>
          </Select>
        </Field>
        <Field label="Nechta savol">
          <Select value={String(count)} onChange={(e) => setCount(Number(e.target.value))} className="h-11 text-[15px]">
            {[3, 5, 10].map((n) => (
              <option key={n} value={n}>{n} ta</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Matn (ixtiyoriy)" hint="Darslik parchasini qo‘ysangiz, savollar shu matn asosida tuziladi">
        <textarea
          value={sourceText}
          onChange={(e) => setSourceText(e.target.value.slice(0, 20000))}
          rows={3}
          className="w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-[15px] text-fg outline-none focus:border-brand focus:ring-2 focus:ring-brand-tint"
        />
      </Field>
      <PressKey size="xl" block onClick={generate} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} {busy ? "AI savol tuzmoqda…" : "Qoralama yaratish"}
      </PressKey>

      {drafts.length > 0 && (
        <section className="space-y-3">
          <p className="text-[13px] text-fg-muted">AI xato qilishi mumkin: har bir savol va to‘g‘ri javobni tekshiring. Yuborilgan savollarni moderator ko‘rib chiqadi.</p>
          {drafts.map(({ d, key }) =>
            editing === key ? (
              <div key={key} className="rounded-md bg-black/20">
                <QuestionForm
                  initial={draftForm(d, gen.subjectId, gen.difficulty)}
                  aiAssisted
                  onCancel={() => setEditing(null)}
                  onDone={() => {
                    setEditing(null);
                    drop(key);
                  }}
                />
              </div>
            ) : (
              <article key={key} className="space-y-2 rounded-md bg-black/20 p-3">
                <p className="text-[12.5px] font-semibold text-fg-muted">{d.topic}</p>
                <MathText className="text-[15px] text-fg">{d.stem}</MathText>
                <ul className="space-y-1">
                  {d.options.map((o, i) => (
                    <li key={i} className={cn("flex gap-2 text-[14px]", i === d.correct ? "font-bold text-ok" : "text-fg-muted")}>
                      <span>{LETTERS[i]})</span>
                      <MathText>{o}</MathText>
                      {i === d.correct && <Check className="size-4 shrink-0" />}
                    </li>
                  ))}
                </ul>
                {d.explanation && <MathText className="block text-[13px] text-fg-faint">{d.explanation}</MathText>}
                <div className="flex gap-2 pt-1">
                  <PressKey tone="plain" size="md" onClick={() => setEditing(key)}><Pencil /> Tahrirlash</PressKey>
                  <PressKey tone="plain" size="md" onClick={() => drop(key)} aria-label="O‘chirish"><Trash2 /></PressKey>
                </div>
              </article>
            ),
          )}
          <PressKey size="xl" block onClick={sendAll} disabled={sending || editing !== null}>
            {sending ? "Yuborilmoqda…" : `Hammasini yuborish (${drafts.length})`}
          </PressKey>
        </section>
      )}
    </div>
  );
}

function MineList() {
  const { items, loading } = useMyQuestions();
  if (loading) return <p className="px-4 py-10 text-center text-[14px] text-fg-muted">Yuklanmoqda…</p>;
  if (items.length === 0) return <p className="px-4 py-10 text-center text-[14px] text-fg-muted">Hali savol yubormagansiz.</p>;
  return (
    <ul className="divide-y divide-black/20">
      {items.map((q) => {
        const st = STATUS[q.status];
        return (
          <li key={q.id} className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <MathText className="line-clamp-2 text-[15px] text-fg">{q.stem}</MathText>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-fg-muted">
                <Badge tone={st.tone}>{st.label}</Badge>
                {subjectName(q.subjectId)} · {q.topic}
                {q.timesAnswered > 0 && <span className="tabular">· {q.timesAnswered} marta yechilgan, {Math.round((q.timesCorrect / q.timesAnswered) * 100)}% to‘g‘ri</span>}
              </p>
            </div>
            {q.status === "pending" && (
              <button
                aria-label="Qaytarib olish"
                onClick={() => withdrawQuestion(q.id).then(() => toast("Savol qaytarib olindi"), (e) => toast.error(questionErrorText(e)))}
                className="grid size-11 shrink-0 place-items-center rounded-md text-fg-faint hover:bg-black/20 hover:text-bad"
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
