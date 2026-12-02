"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { toast } from "sonner";
import {
  ArrowLeft, Bell, ChevronRight, Download, Globe, Lock, LogOut, Moon, RotateCcw, Shield, ShieldCheck, Sun, Trash2, User, UserCog, type LucideIcon,
} from "lucide-react";
import { getPathname, usePathname, useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Field, Input, Modal, Select, Toggle } from "@/components/kit";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/lib/api";
import { profileErrorText, saveProfile, updatePrivacy, usePrivacySettings, type Privacy } from "@/lib/api/privacy";
import { meQuery } from "@/lib/api/server";
import { ApiError, changePassword, emailRegister, getProviders, logout, USE_BACKEND } from "@/lib/backend";
import { emailErrText, EMAIL_RE, MIN_PASSWORD } from "@/components/marketing/email-auth";
import { readPref, writePref } from "@/lib/api/social";
import { useDb } from "@/mocks/db/store";
import { REGIONS } from "@/mocks/db/users";
import { cn } from "@/lib/utils";

type Section = "profile" | "privacy" | "notifications" | "appearance" | "account";
const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profil", icon: User },
  { id: "privacy", label: "Maxfiylik", icon: Shield },
  { id: "notifications", label: "Bildirishnomalar", icon: Bell },
  { id: "appearance", label: "Til va mavzu", icon: Globe },
  { id: "account", label: "Akkaunt", icon: UserCog },
];

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsView initial={null} />}>
      <SettingsWithParams />
    </Suspense>
  );
}

function SettingsWithParams() {
  const s = useSearchParams().get("section");
  return <SettingsView initial={SECTIONS.some((x) => x.id === s) ? (s as Section) : null} />;
}

/** chess.com Settings: section rows on mobile (tap → section), left nav on desktop. */
function SettingsView({ initial }: { initial: Section | null }) {
  const router = useRouter();
  const [section, setSectionState] = useState<Section | null>(initial);
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setSectionState(initial);
  }
  const setSection = (s: Section | null) => {
    setSectionState(s);
    router.replace(s ? `/settings?section=${s}` : "/settings", { scroll: false });
  };
  const shown = section ?? "profile";
  const label = SECTIONS.find((x) => x.id === shown)!.label;

  return (
    <div className="mx-auto max-w-[900px]">
      <h1 className={cn("mb-4 text-[22px] font-bold leading-tight text-fg sm:text-[24px]", section && "hidden md:block")}>Sozlamalar</h1>
      <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Sozlamalar bo‘limlari" className={cn(section && "hidden md:block")}>
          <ul className="overflow-hidden rounded-lg bg-elev py-1">
            {SECTIONS.map(({ id, label: l, icon: Icon }) => (
              <li key={id}>
                <button
                  onClick={() => setSection(id)}
                  aria-current={shown === id ? "page" : undefined}
                  className={cn(
                    "flex h-14 w-full items-center gap-3 px-4 text-left text-[16px] font-bold text-fg transition-colors hover:bg-black/15 md:h-12 md:text-[15px]",
                    shown === id && "md:bg-black/20",
                  )}
                >
                  <Icon className="size-5 shrink-0 text-fg-muted" />
                  <span className="flex-1">{l}</span>
                  <ChevronRight className="size-5 text-fg-faint md:hidden" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className={cn("min-w-0", !section && "hidden md:block")}>
          <div className="mb-3 flex items-center gap-1">
            <button onClick={() => setSection(null)} aria-label="Orqaga" className="-ml-2 grid size-11 place-items-center rounded-md text-fg-muted hover:bg-elev md:hidden">
              <ArrowLeft className="size-5" />
            </button>
            <h2 className="text-[20px] font-bold text-fg">{label}</h2>
          </div>
          {shown === "profile" && <ProfileSection />}
          {shown === "privacy" && <PrivacySection />}
          {shown === "notifications" && <NotificationsSection />}
          {shown === "appearance" && <AppearanceSection />}
          {shown === "account" && <AccountSection />}
        </div>
      </div>
    </div>
  );
}

const card = "overflow-hidden rounded-lg bg-elev";

/** One setting row: label left, control right (or below when `stack`). */
function Row({ title, hint, children, disabled, stack }: { title: string; hint?: React.ReactNode; children: React.ReactNode; disabled?: boolean; stack?: boolean }) {
  return (
    <div className={cn("flex min-h-14 gap-3 px-4 py-3", stack ? "flex-col sm:flex-row sm:items-center sm:justify-between" : "items-center justify-between", disabled && "opacity-60")}>
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-fg">{title}</p>
        {hint && <div className="mt-0.5 text-[12.5px] text-fg-muted">{hint}</div>}
      </div>
      <div className="shrink-0 [&_[role=switch]>span]:left-0">{children}</div>
    </div>
  );
}

/** Bigger segmented control for touch. */
function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[] }) {
  return (
    <div role="tablist" className="flex w-full gap-1 rounded-md bg-black/20 p-1 sm:w-auto">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[5px] px-3 text-[14px] font-bold transition-colors sm:flex-none",
            value === o.value ? "bg-key text-fg shadow-[0_2px_0_var(--key-lip)]" : "text-fg-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const bigInput = "h-12 text-[16px]";

// ---------- Profil ----------
function ProfileSection() {
  const me = useMe();
  const { data: server } = useQuery({ ...meQuery, enabled: USE_BACKEND });
  const base = { name: me.name, username: me.username, region: me.region, school: me.school, birthYear: server?.birthYear ? String(server.birthYear) : "" };
  const [form, setForm] = useState(base);
  const [saving, setSaving] = useState(false);
  // Real mode: the form follows the server profile; mock: the locally saved demo profile.
  useEffect(() => setForm(USE_BACKEND ? base : readPref("profile", base)), [server?.id, server?.birthYear]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const usernameOk = /^[a-z0-9_.]{3,20}$/.test(form.username);
  const year = new Date().getFullYear();
  const birthLocked = USE_BACKEND && !!server?.birthYear;
  const by = form.birthYear ? Number(form.birthYear) : null;
  const birthOk = by === null || (Number.isInteger(by) && by >= year - 100 && by <= year - 6);

  return (
    <section>
      <div className={card}>
        <form
          className="grid gap-4 p-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!form.name.trim()) return toast.error("Ism bo‘sh bo‘lmasligi kerak");
            if (!usernameOk) return toast.error("Foydalanuvchi nomi noto‘g‘ri");
            if (!birthOk) return toast.error("Tug‘ilgan yil noto‘g‘ri");
            setSaving(true);
            try {
              await saveProfile({
                name: form.name.trim(),
                username: form.username,
                region: form.region || null,
                school: form.school.trim() || null,
                ...(!birthLocked && by ? { birthYear: by } : {}),
              });
              toast.success("Profil saqlandi");
            } catch (err) {
              toast.error(profileErrorText(err instanceof ApiError ? err.body.error : undefined));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Field label="Ism">
            <Input value={form.name} onChange={set("name")} maxLength={40} className={bigInput} />
          </Field>
          <Field label="Login">
            <Input value={form.username} onChange={(e) => setForm((f) => ({ ...f, username: e.target.value.toLowerCase() }))} aria-invalid={!usernameOk} className={cn(bigInput, !usernameOk && "border-bad")} />
            {!usernameOk && <span className="block text-[12px] text-bad">a–z, 0–9, _ . · 3–20</span>}
          </Field>
          <Field label="Viloyat">
            <Select value={form.region} onChange={set("region")} className={bigInput}>
              {REGIONS.map((r) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
          <Field label="Maktab" hint="Faqat sizga va o‘qituvchingizga ko‘rinadi">
            <Input value={form.school} onChange={set("school")} maxLength={60} className={bigInput} />
          </Field>
          <Field label="Tug‘ilgan yil" hint={birthLocked ? "Bir marta kiritiladi va o‘zgartirilmaydi" : "Hech kimga ko‘rsatilmaydi. 18 yoshgacha bo‘lganlar uchun qo‘shimcha himoya yoqiladi."}>
            <Input
              inputMode="numeric"
              value={form.birthYear}
              disabled={birthLocked}
              onChange={(e) => setForm((f) => ({ ...f, birthYear: e.target.value.replace(/\D/g, "").slice(0, 4) }))}
              placeholder="2009"
              aria-invalid={!birthOk}
              className={cn(bigInput, !birthOk && "border-bad", birthLocked && "opacity-60")}
            />
          </Field>
          <div className="flex gap-2 sm:col-span-2 sm:justify-end">
            <PressKey type="button" tone="plain" size="lg" className="flex-1 sm:flex-none" onClick={() => setForm(base)}>Bekor</PressKey>
            <PressKey type="submit" tone="primary" size="lg" className="flex-1 sm:flex-none" disabled={saving}>{saving ? "Saqlanmoqda…" : "Saqlash"}</PressKey>
          </div>
        </form>
      </div>
    </section>
  );
}

// ---------- Maxfiylik ----------
function PrivacySection() {
  const { privacy: p, minor } = usePrivacySettings();
  const change = <K extends keyof Privacy>(key: K, label: string) => async (v: Privacy[K]) => {
    try {
      await updatePrivacy({ [key]: v } as Partial<Privacy>);
      toast.success(`${label}: saqlandi`);
    } catch (err) {
      toast.error(profileErrorText(err instanceof ApiError ? err.body.error : undefined));
    }
  };
  return (
    <div className="space-y-4">
      {minor && (
        <p className="flex items-start gap-2 rounded-lg bg-elev px-4 py-3 text-[13.5px] text-fg-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ok" />
          18 yoshgacha bo‘lgan foydalanuvchilar uchun himoya yoqilgan: notanishlar sizga xabar yoza olmaydi, ochiq xonalaringiz moderator tekshiruvidan o‘tadi, tug‘ilgan yilingiz va maktabingiz hech kimga ko‘rinmaydi.
        </p>
      )}
      <section className={cn(card, "divide-y divide-black/20")}>
        <Row stack title="Profil">
          <Seg
            value={p.profile}
            onChange={change("profile", "Profil")}
            options={[{ value: "public", label: "Hamma" }, { value: "friends", label: "Do‘stlar" }, { value: "private", label: "Faqat men" }]}
          />
        </Row>
        <Row stack title="Duelga chaqirish">
          <Seg
            value={p.challenge}
            onChange={change("challenge", "Duel chaqiruvlari")}
            options={[{ value: "everyone", label: "Hamma" }, { value: "friends", label: "Do‘stlar" }, { value: "nobody", label: "Hech kim" }]}
          />
        </Row>
        <Row stack title="Do‘stlik so‘rovi">
          <Seg
            value={p.friendReq}
            onChange={change("friendReq", "Do‘stlik so‘rovlari")}
            options={[{ value: "everyone", label: "Hamma" }, { value: "fof", label: "Do‘st do‘sti" }, { value: "nobody", label: "Hech kim" }]}
          />
        </Row>
        <Row title="Reytingni ko‘rsatish">
          <Toggle label="Reytingni ko‘rsatish" checked={p.showRating} onChange={change("showRating", "Reyting ko‘rinishi")} />
        </Row>
        <Row title="Haftalik liga">
          <Toggle label="Ligada qatnashish" checked={p.league} onChange={change("league", "Liga")} />
        </Row>
        <Row
          disabled={minor}
          title="Notanishlardan xabar"
          hint={minor ? <span className="inline-flex items-center gap-1"><Lock className="size-3.5" /> 18+</span> : "Faqat kattalar uchun. Bloklangan foydalanuvchilar baribir yoza olmaydi."}
        >
          <div className={cn(minor && "pointer-events-none")} aria-disabled={minor}>
            <Toggle label="Notanishlardan xabarlar" checked={minor ? false : p.dmStrangers} onChange={change("dmStrangers", "Notanishlardan xabarlar")} />
          </div>
        </Row>
      </section>
      <section className={cn(card, "px-4 py-3")}>
        <p className="text-[15px] font-semibold text-fg">Ota-onalar nazorati</p>
        <p className="mt-0.5 text-[13px] text-fg-muted">Tez orada: ota-ona farzandining faolligi, o‘yin vaqti va xabarlar sozlamalarini kuzata oladi.</p>
      </section>
    </div>
  );
}

// ---------- Bildirishnomalar ----------
const NOTIF_EVENTS = [
  { id: "duelInvite", title: "Duel taklifi", description: "Do‘stingiz sizni duelga chaqirganda" },
  { id: "dailyTurn", title: "Kunlik duelda navbat", description: "Raqib o‘z navbatini tugatganda" },
  { id: "friendRequest", title: "Do‘stlik so‘rovi", description: "Yangi so‘rov kelganda" },
  { id: "streak", title: "Streak eslatmasi", description: "Har kuni 20:00 da, agar bugun hali o‘ynamagan bo‘lsangiz" },
  { id: "league", title: "Liga natijasi", description: "Hafta yakunida ko‘tarilish yoki tushish" },
  { id: "room", title: "Xona boshlanmoqda", description: "Siz qo‘shilgan xona 15 daqiqadan keyin boshlanganda" },
  { id: "badge", title: "Yangi nishon", description: "Nishon qo‘lga kiritilganda" },
  { id: "assignment", title: "O‘qituvchi topshirig‘i", description: "Yangi topshiriq yoki muddat yaqinlashganda" },
] as const;
const NOTIF_DEFAULT: Record<string, boolean> = { ...Object.fromEntries(NOTIF_EVENTS.map((e) => [e.id, true])), quiet: true };

function NotificationsSection() {
  const [prefs, setPrefs] = useState(NOTIF_DEFAULT);
  useEffect(() => setPrefs(readPref("notif-prefs", NOTIF_DEFAULT)), []);
  const toggle = (id: string, v: boolean) => {
    const next = { ...prefs, [id]: v };
    setPrefs(next);
    writePref("notif-prefs", next);
  };
  return (
    <section className="space-y-4">
      <div className={cn(card, "divide-y divide-black/20")}>
        {NOTIF_EVENTS.map((e) => (
          <Row key={e.id} title={e.title}>
            <Toggle label={e.title} checked={!!prefs[e.id]} onChange={(v) => toggle(e.id, v)} />
          </Row>
        ))}
      </div>
      <div className={card}>
        <Row title="Tinch soatlar" hint={<span className="tabular">23:00–07:00</span>}>
          <Toggle label="Tinch soatlar" checked={!!prefs.quiet} onChange={(v) => toggle("quiet", v)} />
        </Row>
      </div>
    </section>
  );
}

// ---------- Til va ko‘rinish ----------
const THEME_KEY = "ilm-mate:theme";

function AppearanceSection() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
  }, []);

  const applyTheme = (v: "dark" | "light") => {
    setTheme(v);
    document.documentElement.setAttribute("data-theme", v);
    document.documentElement.setAttribute("data-theme-pref", v);
    try {
      localStorage.setItem(THEME_KEY, v);
    } catch {}
  };

  return (
    <section className={cn(card, "divide-y divide-black/20")}>
        <Row stack title="Til">
          <Seg
            value={locale as "uz" | "ru" | "en"}
            onChange={(l) => router.replace(pathname, { locale: l })}
            options={[{ value: "uz", label: "O‘zbekcha" }, { value: "ru", label: "Русский" }, { value: "en", label: "English" }]}
          />
        </Row>
        <Row stack title="Mavzu">
          <Seg
            value={theme}
            onChange={applyTheme}
            options={[
              { value: "dark", label: <><Moon className="size-4" /> Qorong‘i</> },
              { value: "light", label: <><Sun className="size-4" /> Yorug‘</> },
            ]}
          />
        </Row>
    </section>
  );
}

// ---------- Akkaunt ----------
function AccountSection() {
  const locale = useLocale();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  /** Full page load, so nothing cached for this user (queries, sockets) is left for the next one. */
  const signOut = () => {
    logout();
    window.location.assign(getPathname({ href: "/login", locale }));
  };

  const exportData = () => {
    const data: Record<string, unknown> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith("ilm-mate:")) continue;
        const raw = localStorage.getItem(key);
        try {
          data[key] = raw ? JSON.parse(raw) : raw;
        } catch {
          data[key] = raw;
        }
      }
    } catch {}
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ilm-mate-malumotlar.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`${Object.keys(data).length} ta bo‘lim eksport qilindi`);
  };

  return (
    <section>
      {USE_BACKEND && <LoginMethods />}
      {USE_BACKEND && (
        <div className={cn(card, "mb-4 py-1")}>
          <button onClick={signOut} className="flex h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-bold text-fg hover:bg-black/15">
            <LogOut className="size-5 shrink-0" /> Hisobdan chiqish
          </button>
        </div>
      )}
      <div className={cn(card, "py-1")}>
        {([
          [Download, "Ma’lumotlarni yuklab olish", exportData, false],
          [RotateCcw, "Demo ma’lumotlarni tiklash", () => setResetOpen(true), false],
          [Trash2, "Akkauntni o‘chirish", () => setDeleteOpen(true), true],
        ] as const).map(([Icon, l, onClick, danger]) => (
          <button
            key={l}
            onClick={onClick}
            className={cn("flex h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-bold hover:bg-black/15", danger ? "text-bad" : "text-fg")}
          >
            <Icon className="size-5 shrink-0" /> {l}
          </button>
        ))}
      </div>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Demo ma’lumotlarni tiklash"
        footer={
          <>
            <PressKey tone="ghost" onClick={() => setResetOpen(false)}>Bekor qilish</PressKey>
            <PressKey
              onClick={() => {
                useDb.getState().reset();
                setResetOpen(false);
                toast.success("Demo ma’lumotlar tiklandi");
              }}
            >
              Tiklash
            </PressKey>
          </>
        }
      >
        <p className="text-[14px] text-fg-muted">Barcha o‘zgarishlar bekor qilinadi.</p>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Akkauntni o‘chirasizmi?"
        footer={
          <>
            <PressKey tone="ghost" onClick={() => setDeleteOpen(false)}>Bekor qilish</PressKey>
            <PressKey
              tone="danger"
              onClick={() => {
                setDeleteOpen(false);
                toast.success("So‘rov qabul qilindi", { description: "30 kun ichida fikringizni o‘zgartirsangiz, shunchaki qayta kiring." });
              }}
            >
              <Trash2 /> Ha, o‘chirish
            </PressKey>
          </>
        }
      >
        <p className="text-[14px] text-fg-muted">30 kundan keyin qaytarib bo‘lmaydi.</p>
      </Modal>
    </section>
  );
}

// ---------- Kirish usullari (real mode): email + password ----------
function LoginMethods() {
  const qc = useQueryClient();
  const { data: me } = useQuery(meQuery);
  const { data: providers } = useQuery({ queryKey: ["auth-providers"], queryFn: getProviders, staleTime: 5 * 60_000 });
  const [open, setOpen] = useState<null | "add" | "change">(null);
  const linked = me?.linked;
  if (!linked || !providers?.email) return null;
  const rows: [string, string | null][] = [
    ["Google", linked.google ? "Ulangan" : null],
    ["Telegram", linked.telegram ? "Ulangan" : null],
    ["Telefon", linked.phone],
  ];
  return (
    <div className={cn(card, "mb-4 py-1")}>
      <div className="px-4 pb-1 pt-3 text-[13px] font-bold uppercase tracking-wide text-fg-faint">Kirish usullari</div>
      {rows
        .filter(([, v]) => v)
        .map(([label, v]) => (
          <Row key={label} title={label} hint={v}>
            <span className="text-[13px] text-fg-muted">✓</span>
          </Row>
        ))}
      <Row title="Email va parol" hint={linked.email ?? "Ulanmagan — email va parol bilan ham kira olasiz"}>
        <PressKey tone="plain" size="sm" onClick={() => setOpen(linked.email ? "change" : "add")}>
          <Lock className="size-4" /> {linked.email ? "Parolni o‘zgartirish" : "Qo‘shish"}
        </PressKey>
      </Row>
      <AddPasswordModal open={open === "add"} onClose={() => setOpen(null)} />
      <ChangePasswordModal
        open={open === "change"}
        onClose={() => {
          setOpen(null);
          void qc.invalidateQueries({ queryKey: meQuery.queryKey });
        }}
      />
    </div>
  );
}

function AddPasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const close = () => {
    setError("");
    setSent(null);
    setPassword("");
    onClose();
  };
  const submit = async () => {
    setError("");
    if (!EMAIL_RE.test(email.trim())) return setError("To‘g‘ri email kiriting.");
    if (password.length < MIN_PASSWORD) return setError(`Parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.`);
    setBusy(true);
    try {
      setSent((await emailRegister({ email: email.trim(), password }, { link: true })).email);
    } catch (e) {
      setError(emailErrText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title="Email va parol qo‘shish"
      footer={
        sent ? (
          <PressKey onClick={close}>Yopish</PressKey>
        ) : (
          <>
            <PressKey tone="ghost" onClick={close}>Bekor qilish</PressKey>
            <PressKey onClick={() => void submit()} disabled={busy}>
              {busy ? "Kuting…" : "Davom etish"}
            </PressKey>
          </>
        )
      }
    >
      {sent ? (
        <p className="text-[14px] text-fg-muted">
          <strong className="break-all text-fg">{sent}</strong> manziliga tasdiqlash havolasini yubordik. Havolani ochganingizdan so‘ng shu email va
          parol bilan kira olasiz.
        </p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Field label="Email">
            <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="aziz@gmail.com" className={bigInput} />
          </Field>
          <Field label="Parol" hint={`Kamida ${MIN_PASSWORD} ta belgi.`}>
            <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} className={bigInput} />
          </Field>
          {error && <p role="alert" className="text-[13px] font-medium text-bad">{error}</p>}
          <button type="submit" className="hidden" />
        </form>
      )}
    </Modal>
  );
}

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => {
    setCurrent("");
    setNext("");
    setRepeat("");
    setError("");
    onClose();
  };
  const submit = async () => {
    setError("");
    if (next.length < MIN_PASSWORD) return setError(`Yangi parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.`);
    if (next !== repeat) return setError("Yangi parollar mos emas.");
    setBusy(true);
    try {
      await changePassword(current, next);
      toast.success("Parol o‘zgartirildi");
      close();
    } catch (e) {
      setError(emailErrText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title="Parolni o‘zgartirish"
      footer={
        <>
          <PressKey tone="ghost" onClick={close}>Bekor qilish</PressKey>
          <PressKey onClick={() => void submit()} disabled={busy}>
            {busy ? "Kuting…" : "Saqlash"}
          </PressKey>
        </>
      }
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field label="Joriy parol">
          <Input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={bigInput} />
        </Field>
        <Field label="Yangi parol" hint={`Kamida ${MIN_PASSWORD} ta belgi.`}>
          <Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} maxLength={128} className={bigInput} />
        </Field>
        <Field label="Yangi parolni takrorlang">
          <Input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} maxLength={128} className={bigInput} />
        </Field>
        {error && <p role="alert" className="text-[13px] font-medium text-bad">{error}</p>}
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
