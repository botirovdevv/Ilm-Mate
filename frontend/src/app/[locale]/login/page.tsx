"use client";

import { useEffect, useRef, useState } from "react";
import { Phone, Send, Terminal } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PressKey } from "@/components/game/press-key";
import { Field, Input } from "@/components/kit";
import { useSession } from "@/lib/stores/session-store";
import {
  ApiError,
  chooseUsername,
  DEV_LOGIN,
  getProviders,
  loginWith,
  requestPhoneCode,
  USE_BACKEND,
  type AuthSession,
  type Providers,
} from "@/lib/backend";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const TELEGRAM_BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? "";

type Step = "choose" | "phone" | "code" | "username";

const ERRORS: Record<string, string> = {
  invalid_phone: "Telefon raqam noto‘g‘ri.",
  too_soon: "Kod yaqinda yuborildi. Biroz kuting.",
  too_many_requests: "Juda ko‘p so‘rov. Keyinroq urinib ko‘ring.",
  invalid_code: "Kod noto‘g‘ri.",
  code_expired: "Kod eskirgan. Yangisini oling.",
  too_many_attempts: "Urinishlar tugadi. Yangi kod oling.",
  username_taken: "Bu nom band.",
  invalid_username: "3–20 belgi: lotin harflari, raqam, _ yoki .",
  identity_in_use: "Bu hisob boshqa foydalanuvchiga ulangan.",
  telegram_bad_hash: "Telegram tekshiruvidan o‘tmadi.",
  telegram_expired: "Telegram kirishi eskirgan, qayta urinib ko‘ring.",
  google_invalid_token: "Google tekshiruvidan o‘tmadi.",
};
const errText = (e: unknown) => {
  if (e instanceof ApiError) {
    const base = ERRORS[e.body.error ?? ""] ?? `Xatolik (${e.status}).`;
    if (e.body.error === "invalid_code" && e.body.attemptsLeft != null) return `${base} Qolgan urinishlar: ${e.body.attemptsLeft}.`;
    if (e.body.error === "too_soon" && e.body.retryAfter) return `${base} (${e.body.retryAfter} s)`;
    return base;
  }
  return "Tarmoq xatosi. Server ishlayaptimi?";
};

declare global {
  interface Window {
    onTelegramAuth?: (user: Record<string, string | number>) => void;
    google?: {
      accounts: {
        id: {
          initialize: (o: { client_id: string; callback: (r: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
        };
      };
    };
  }
}

function loadScript(src: string, attrs: Record<string, string> = {}, parent: HTMLElement = document.head) {
  const s = document.createElement("script");
  s.src = src;
  s.async = true;
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
  parent.appendChild(s);
  return s;
}

/** Sign-in (PRD §2.2). Real mode: Telegram widget, Google Identity Services, phone OTP (+ dev login in development). */
export default function LoginPage() {
  return (
    <main className="grid min-h-dvh bg-canvas lg:grid-cols-2">
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12">
        <Link href="/" aria-label="Ilm-Mate">
          <Logo />
        </Link>
        <div className="mx-auto w-full max-w-sm space-y-6 py-12">{USE_BACKEND ? <RealLogin /> : <MockLogin />}</div>
        <p className="text-[12px] text-fg-faint">AKHU Hackathon · EdTech</p>
      </div>
      <Aside />
    </main>
  );
}

function Heading({ title = "Kirish", desc = "Hisobingiz bo‘lmasa, avtomatik yaratiladi." }: { title?: string; desc?: string }) {
  return (
    <div className="space-y-1.5">
      <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-fg">{title}</h1>
      <p className="text-[13.5px] text-fg-muted">{desc}</p>
    </div>
  );
}

const Terms = () => (
  <p className="text-[12px] leading-relaxed text-fg-faint">
    Davom etish orqali foydalanish shartlari va maxfiylik siyosatiga rozilik bildirasiz. 13 yoshdan kichiklar uchun ota-ona roziligi talab qilinadi.
  </p>
);

const GoogleIcon = () => (
  <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
    <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z" />
    <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.8 0-5.2-1.9-6.1-4.5H2.2v2.8A11 11 0 0 0 12 23z" />
    <path fill="#FBBC05" d="M5.9 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.7-2.8z" />
    <path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.1 1.6l3.1-3.1A11 11 0 0 0 2.2 7.1l3.7 2.8C6.8 7.3 9.2 5.4 12 5.4z" />
  </svg>
);

/** NEXT_PUBLIC_USE_MOCK=1: no backend, every button just continues (demo). */
function MockLogin() {
  const router = useRouter();
  const [step, setStep] = useState<"choose" | "phone" | "code">("choose");
  const [phone, setPhone] = useState("+998 ");
  const [code, setCode] = useState("");
  const go = () => router.push("/onboarding");
  return (
    <>
      <Heading />
      {step === "choose" && (
        <div className="space-y-2">
          <PressKey tone="plain" size="lg" block onClick={go}>
            <GoogleIcon /> Google orqali
          </PressKey>
          <PressKey tone="plain" size="lg" block onClick={go}>
            <Send className="text-[#27a6e5]" /> Telegram orqali
          </PressKey>
          <PressKey tone="plain" size="lg" block onClick={() => setStep("phone")}>
            <Phone /> Telefon raqam
          </PressKey>
        </div>
      )}
      {step === "phone" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setStep("code"); }}>
          <Field label="Telefon raqam">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoFocus />
          </Field>
          <PressKey tone="primary" size="lg" block type="submit" disabled={phone.replace(/\D/g, "").length < 12}>
            SMS kod olish
          </PressKey>
          <button type="button" onClick={() => setStep("choose")} className="w-full text-center text-[13px] text-fg-muted hover:text-fg">
            Boshqa usul
          </button>
        </form>
      )}
      {step === "code" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <Field label={`${phone} raqamiga yuborilgan kod`} hint="Demo rejimida istalgan 6 xonali kod qabul qilinadi">
            <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus className="tabular tracking-[0.3em]" />
          </Field>
          <PressKey tone="primary" size="lg" block type="submit" disabled={code.length !== 6}>
            Tasdiqlash
          </PressKey>
        </form>
      )}
      <Terms />
    </>
  );
}

function RealLogin() {
  const router = useRouter();
  const [providers, setProviders] = useState<Providers | null>(null);
  const [offline, setOffline] = useState(false);
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("+998 ");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | undefined>();
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [devName, setDevName] = useState(() => useSession.getState().user.username);
  const isNewRef = useRef(false);

  useEffect(() => {
    getProviders().then(setProviders, () => setOffline(true));
  }, []);

  const showGoogle = !!GOOGLE_CLIENT_ID && !!providers?.google;
  const showTelegram = !!TELEGRAM_BOT && !!providers?.telegram;
  const showPhone = !!providers?.phone;
  const showDev = DEV_LOGIN && !!providers?.dev;

  const finish = (s: AuthSession) => {
    setError("");
    isNewRef.current ||= s.isNew;
    if (s.needsUsername) {
      setUsername(s.user.username.startsWith("user_") ? "" : s.user.username);
      setName(s.user.name === "Foydalanuvchi" ? "" : s.user.name);
      setStep("username");
      return;
    }
    router.push(isNewRef.current ? "/onboarding" : "/home");
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  // Stable handle for third-party callbacks that are registered once.
  const finishRef = useRef(finish);
  const runRef = useRef(run);
  useEffect(() => {
    finishRef.current = finish;
    runRef.current = run;
  });

  // Google Identity Services button.
  const googleEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showGoogle || step !== "choose" || !googleEl.current) return;
    const el = googleEl.current;
    const render = () => {
      if (!window.google) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: ({ credential }) => void runRef.current(async () => finishRef.current(await loginWith("google", { credential }))),
      });
      window.google.accounts.id.renderButton(el, { theme: "outline", size: "large", text: "continue_with", shape: "rectangular", width: el.clientWidth || 320, locale: "uz" });
    };
    if (window.google) render();
    else {
      const s = loadScript("https://accounts.google.com/gsi/client");
      s.onload = render;
    }
  }, [showGoogle, step]);

  // Telegram Login Widget (the bot's domain must be set with BotFather /setdomain).
  const telegramEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showTelegram || step !== "choose" || !telegramEl.current) return;
    const el = telegramEl.current;
    window.onTelegramAuth = (user) => void runRef.current(async () => finishRef.current(await loginWith("telegram", user)));
    el.innerHTML = "";
    loadScript(
      "https://telegram.org/js/telegram-widget.js?22",
      { "data-telegram-login": TELEGRAM_BOT, "data-size": "large", "data-radius": "8", "data-onauth": "onTelegramAuth(user)", "data-request-access": "write" },
      el,
    );
    return () => {
      el.innerHTML = "";
    };
  }, [showTelegram, step]);

  if (offline) return <><Heading /><p className="text-[13.5px] text-bad">Server bilan aloqa yo‘q. Keyinroq urinib ko‘ring.</p></>;
  if (!providers) return <><Heading /><p className="text-[13.5px] text-fg-muted">Yuklanmoqda…</p></>;

  const errorLine = error ? <p className="text-[13px] text-bad" role="alert">{error}</p> : null;

  if (step === "username")
    return (
      <>
        <Heading title="Foydalanuvchi nomi" desc="Profilingiz va reyting jadvalida shu nom ko‘rinadi." />
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => finish(await chooseUsername(username, name.trim() || undefined))); }}>
          <Field label="Ism">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Aziz" maxLength={60} />
          </Field>
          <Field label="Foydalanuvchi nomi" hint="3–20 belgi: lotin harflari, raqam, _ yoki .">
            <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoFocus placeholder="aziz_dtm" />
          </Field>
          {errorLine}
          <PressKey tone="primary" size="lg" block type="submit" disabled={busy || username.length < 3}>
            Davom etish
          </PressKey>
        </form>
      </>
    );

  if (step === "phone")
    return (
      <>
        <Heading />
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await requestPhoneCode(phone);
              setPhone(r.phone);
              setDevCode(r.devCode);
              setCode("");
              setStep("code");
            });
          }}
        >
          <Field label="Telefon raqam">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" autoFocus />
          </Field>
          {errorLine}
          <PressKey tone="primary" size="lg" block type="submit" disabled={busy || phone.replace(/\D/g, "").length < 12}>
            SMS kod olish
          </PressKey>
          <button type="button" onClick={() => { setError(""); setStep("choose"); }} className="w-full text-center text-[13px] text-fg-muted hover:text-fg">
            Boshqa usul
          </button>
        </form>
      </>
    );

  if (step === "code")
    return (
      <>
        <Heading />
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(async () => finish(await loginWith("phone/verify", { phone, code }))); }}>
          <Field label={`${phone} raqamiga yuborilgan kod`} hint={devCode ? `Dev rejim: kod ${devCode} (server logida ham bor)` : "Kod 5 daqiqa amal qiladi"}>
            <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus className="tabular tracking-[0.3em]" />
          </Field>
          {errorLine}
          <PressKey tone="primary" size="lg" block type="submit" disabled={busy || code.length !== 6}>
            Tasdiqlash
          </PressKey>
          <button type="button" onClick={() => { setError(""); setStep("phone"); }} className="w-full text-center text-[13px] text-fg-muted hover:text-fg">
            Raqamni o‘zgartirish yoki qayta yuborish
          </button>
        </form>
      </>
    );

  const none = !showGoogle && !showTelegram && !showPhone && !showDev;
  return (
    <>
      <Heading />
      <div className="space-y-2">
        {showGoogle && <div ref={googleEl} className="flex min-h-11 justify-center" aria-label="Google orqali" />}
        {showTelegram && <div ref={telegramEl} className="flex min-h-11 justify-center" aria-label="Telegram orqali" />}
        {showPhone && (
          <PressKey tone="plain" size="lg" block onClick={() => setStep("phone")}>
            <Phone /> Telefon raqam
          </PressKey>
        )}
        {none && <p className="text-[13.5px] text-fg-muted">Kirish usullari hali sozlanmagan.</p>}
      </div>
      {showDev && (
        <form
          className="space-y-2 rounded-lg border border-dashed border-line p-3"
          onSubmit={(e) => { e.preventDefault(); void run(async () => finish(await loginWith("dev-login", { username: devName }))); }}
        >
          <p className="flex items-center gap-1.5 text-[12px] text-fg-faint">
            <Terminal className="size-3.5" /> Dev login (faqat development)
          </p>
          <div className="flex gap-2">
            <Input value={devName} onChange={(e) => setDevName(e.target.value.toLowerCase())} placeholder="aziz_dtm" aria-label="Dev username" />
            <PressKey tone="plain" type="submit" disabled={busy || devName.length < 3}>
              Kirish
            </PressKey>
          </div>
        </form>
      )}
      {errorLine}
      <Terms />
    </>
  );
}

function Aside() {
  return (
    <div className="hidden border-l border-line bg-elev lg:flex lg:flex-col lg:justify-center lg:px-16">
      <p className="text-[13px] text-fg-muted">Oxirgi duel</p>
      <div className="mt-3 max-w-md space-y-px overflow-hidden rounded-lg border border-line bg-line">
        {[
          ["Aziz", "1386", "5"],
          ["Madina", "1402", "4"],
        ].map(([n, r, s], i) => (
          <div key={n} className="flex items-center gap-3 bg-canvas px-4 py-3">
            <span className="grid size-7 place-items-center rounded-full text-[12px] font-semibold text-white" style={{ background: i ? "#9b6bf2" : "#3f8a24" }}>
              {n[0]}
            </span>
            <span className="flex-1 text-[14px] text-fg">
              {n} <span className="tabular text-fg-muted">({r})</span>
            </span>
            <span className="tabular text-[20px] font-semibold text-fg">{s}</span>
          </div>
        ))}
      </div>
      <p className="mt-6 max-w-md text-[22px] font-semibold leading-snug tracking-[-0.015em] text-fg">
        Har duel — yangi reyting, har xato — yangi dars.
      </p>
    </div>
  );
}
