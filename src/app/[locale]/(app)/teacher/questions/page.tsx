"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, ChevronDown, FileSpreadsheet, Send, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Field, Input, Select, SubjectSelect, Tabs } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { MathText } from "@/components/game/math-text";
import { submitPending } from "@/lib/api/staff";
import { allTopics } from "@/mocks/db/content";
import { Checkbox, textareaCls } from "@/components/staff/ui";
import { cn } from "@/lib/utils";

const LETTERS = ["A", "B", "C", "D"] as const;
const COPYRIGHT = "Bu material menga tegishli yoki foydalanishga ruxsatim bor";

export default function TeacherQuestionsPage() {
  const [tab, setTab] = useState<"form" | "csv">("form");
  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/teacher" aria-label="Orqaga" className={cn(pressKey({ tone: "ghost", size: "md" }), "size-11 px-0")}>
          <ArrowLeft className="!size-5" />
        </Link>
        <h1 className="text-[22px] font-bold text-fg">Savol yuklash</h1>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "form", label: "Bitta savol" },
          { value: "csv", label: "CSV" },
        ]}
      />
      {tab === "form" ? <QuestionForm /> : <CsvImport />}
    </div>
  );
}

function QuestionForm() {
  const [subject, setSubject] = useState("math");
  const topics = useMemo(() => allTopics(subject), [subject]);
  const [topic, setTopic] = useState(topics[0]?.name ?? "");
  const [stem, setStem] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState(0);
  const [explanation, setExplanation] = useState("");
  const [owns, setOwns] = useState(false);

  const valid = stem.trim().length > 4 && options.every((o) => o.trim()) && owns;

  const changeSubject = (s: string) => {
    setSubject(s);
    setTopic(allTopics(s)[0]?.name ?? "");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      toast.error(owns ? "Savol matni va barcha variantlarni to‘ldiring" : "Mualliflik huquqini tasdiqlang");
      return;
    }
    submitPending({ stem: stem.trim(), subjectId: subject, topic, source: "teacher" });
    toast.success("Moderatsiyaga yuborildi", { description: "Odatda 24 soat ichida ko‘rib chiqiladi." });
    setStem("");
    setOptions(["", "", "", ""]);
    setCorrect(0);
    setExplanation("");
    setOwns(false);
  };

  const preview = (
    <div className="space-y-3">
      {stem.trim() ? <MathText className="text-[16px] text-fg">{stem}</MathText> : <p className="text-[14px] text-fg-faint">Savol matni</p>}
      <div className="grid gap-2">
        {options.map((o, i) => (
          <div key={i} className={cn("flex min-h-11 items-center gap-2.5 rounded-md px-3 py-2 text-[15px]", correct === i ? "bg-ok-tint ring-2 ring-ok" : "bg-black/20")}>
            <span className={cn("text-[13px] font-bold", correct === i ? "text-ok" : "text-fg-muted")}>{LETTERS[i]}</span>
            {o.trim() ? <MathText className="text-fg">{o}</MathText> : <span className="text-fg-faint">—</span>}
          </div>
        ))}
      </div>
      {explanation.trim() && (
        <div className="rounded-md bg-black/20 px-3 py-2 text-[14px] text-fg-muted">
          <MathText>{explanation}</MathText>
        </div>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} className="grid gap-4 lg:grid-cols-[1.25fr_1fr] lg:gap-5">
      <section className="space-y-4 rounded-lg bg-elev p-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fan">
            <SubjectSelect value={subject} onChange={changeSubject} />
          </Field>
          <Field label="Mavzu">
            <Select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Mavzu">
              {topics.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Savol" hint="LaTeX: $x^2$">
          <textarea value={stem} onChange={(e) => setStem(e.target.value)} className={textareaCls} placeholder="$x^2 - 9 = 0$ ning musbat ildizi" />
        </Field>
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-[12.5px] font-medium text-fg-muted">Variantlar · to‘g‘risini bosing</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <label className={cn("grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-[14px] font-bold", correct === i ? "bg-ok-tint text-ok ring-2 ring-ok" : "bg-key text-fg-muted")}>
                <input type="radio" name="correct" checked={correct === i} onChange={() => setCorrect(i)} className="sr-only" aria-label={`${LETTERS[i]} to‘g‘ri javob`} />
                {LETTERS[i]}
              </label>
              <Input value={o} onChange={(e) => setOptions((p) => p.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`${LETTERS[i]} variant`} className="h-11" />
            </div>
          ))}
        </fieldset>
        <Field label="Yechim">
          <textarea value={explanation} onChange={(e) => setExplanation(e.target.value)} className={cn(textareaCls, "min-h-20")} />
        </Field>
        <Checkbox checked={owns} onChange={setOwns} label={COPYRIGHT} />
        <PressKey type="submit" size="xl" block disabled={!valid}>
          <Send className="!size-5" /> Yuborish
        </PressKey>
      </section>

      {/* Preview: always visible on desktop, a disclosure on phones */}
      <section className="hidden rounded-lg bg-elev p-4 lg:sticky lg:top-4 lg:block lg:self-start">
        <h2 className="mb-3 text-[15px] font-bold text-fg">Ko‘rinishi</h2>
        {preview}
      </section>
      <details className="group rounded-lg bg-elev lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-[15px] font-bold text-fg">
          Ko‘rinishi <ChevronDown className="size-5 text-fg-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4">{preview}</div>
      </details>
    </form>
  );
}

interface CsvRow { stem: string; options: string[]; correct: number; topic: string; error?: string }

function parseCsv(text: string): CsvRow[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^stem;/i.test(l))
    .map((line) => {
      const parts = line.split(";").map((p) => p.trim());
      const [stem = "", a = "", b = "", c = "", d = "", corr = "", topic = ""] = parts;
      const letter = corr.toUpperCase();
      const correct = LETTERS.indexOf(letter as (typeof LETTERS)[number]) >= 0 ? LETTERS.indexOf(letter as (typeof LETTERS)[number]) : Number(corr) - 1;
      let error: string | undefined;
      if (parts.length < 7) error = "Ustunlar yetarli emas";
      else if (!stem || !a || !b || !c || !d) error = "Bo‘sh maydon bor";
      else if (!(correct >= 0 && correct <= 3)) error = "To‘g‘ri javob A–D bo‘lishi kerak";
      return { stem, options: [a, b, c, d], correct: Math.max(0, correct), topic: topic || "—", error };
    });
}

const SAMPLE = "$2^5$ ni hisoblang;16;32;64;10;B;Darajalar\n$\\sqrt{49}$ nechaga teng?;6;7;8;9;B;Darajalar";

function CsvImport() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [subject, setSubject] = useState("math");
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [owns, setOwns] = useState(false);
  const ok = rows.filter((r) => !r.error);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseCsv(await file.text());
    setFileName(file.name);
    setRows(parsed);
    if (parsed.length === 0) toast.error("Faylda savol topilmadi");
  };

  const sendAll = () => {
    if (!owns) return toast.error("Mualliflik huquqini tasdiqlang");
    ok.forEach((r) => submitPending({ stem: r.stem, subjectId: subject, topic: r.topic, source: "teacher" }));
    toast.success("Moderatsiyaga yuborildi", { description: `${ok.length} ta savol navbatga qo‘shildi` });
    setRows([]);
    setFileName(null);
    setOwns(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-lg bg-elev p-4">
        <SubjectSelect value={subject} onChange={setSubject} />
        <input ref={fileRef} type="file" accept=".csv,.txt,text/csv" className="sr-only" id="csv-file" onChange={(e) => onFile(e.target.files?.[0])} />
        <label htmlFor="csv-file" className={cn(pressKey({ tone: "primary", size: "xl", block: true }), "cursor-pointer")}>
          <Upload className="!size-5" /> CSV tanlash
        </label>
        <div className="flex items-center justify-between gap-2">
          <code className="truncate rounded bg-black/25 px-1.5 py-1 font-mono text-[12px] text-fg-muted">stem;a;b;c;d;A–D;topic</code>
          <PressKey type="button" tone="ghost" size="sm" onClick={() => { setRows(parseCsv(SAMPLE)); setFileName("namuna.csv"); }}>
            <FileSpreadsheet /> Namuna
          </PressKey>
        </div>
      </section>

      {rows.length > 0 && (
        <section className="rounded-lg bg-elev">
          <div className="flex items-center gap-2 px-4 pb-1 pt-3">
            <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-fg">
              {fileName} · <span className="tabular text-ok">{ok.length}</span>
              {rows.length - ok.length > 0 && <span className="tabular text-bad"> · {rows.length - ok.length}</span>}
            </h2>
            <PressKey type="button" tone="ghost" size="sm" aria-label="Tozalash" onClick={() => { setRows([]); setFileName(null); }}>
              <Trash2 />
            </PressKey>
          </div>
          <ul>
            {rows.map((r, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-3">
                <span className="tabular w-5 text-[13px] font-bold text-fg-faint">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <MathText className="block truncate text-[15px] text-fg">{r.stem || "—"}</MathText>
                  <span className="block truncate text-[12.5px] text-fg-muted">
                    {r.error ? <span className="text-bad">{r.error}</span> : <>{LETTERS[r.correct]}) {r.options[r.correct]} · {r.topic}</>}
                  </span>
                </span>
                {r.error ? <X className="size-5 shrink-0 text-bad" /> : <Check className="size-5 shrink-0 text-ok" />}
              </li>
            ))}
          </ul>
          <div className="space-y-3 border-t border-line p-4">
            <Checkbox checked={owns} onChange={setOwns} label={COPYRIGHT} />
            <PressKey size="xl" block onClick={sendAll} disabled={ok.length === 0 || !owns}>
              <Send className="!size-5" /> Yuborish ({ok.length})
            </PressKey>
          </div>
        </section>
      )}
    </div>
  );
}
