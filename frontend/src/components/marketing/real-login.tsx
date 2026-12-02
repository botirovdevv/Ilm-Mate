"use client";

import { useEffect, useRef, useState } from "react";
import { Phone, Terminal } from "lucide-react";
import { useLocale } from "next-intl";
import { getPathname, Link, useRouter } from "@/i18n/navigation";
import { PressKey } from "@/components/game/press-key";
import { Field, Input } from "@/components/kit";
import { useSession } from "@/lib/stores/session-store";
import { Divider, GoogleIcon, TelegramIcon } from "./auth-shell";
import { EmailAuthForm } from "./email-auth";
import {
  ApiError,
  chooseUsername,
  DEV_LOGIN,
  getProviders,
  getToken,
  loginWith,
  requestPhoneCode,
  type AuthSession,
  type Providers,
} from "@/lib/backend";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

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
/** 403 `banned` from any login (or any request) → "blocked until … / permanently" + the moderator's reason. */
export const bannedText = (b: Record<string, unknown>) => {
  const until = typeof b.until === "number" ? new Date(b.until).toLocaleString("uz-UZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
  return `Hisobingiz bloklangan${until ? ` (${until} gacha)` : " (muddatsiz)"}${typeof b.reason === "string" && b.reason ? `: ${b.reason}` : ""}.`;
};
const errText = (e: unknown) => {
  if (e instanceof ApiError && e.body.error === "banned") return bannedText(e.body);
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
    Telegram?: {
      Login: {
        init: (o: { bot_id: string; request_access?: "write" }, cb: (user: Record<string, string | number> | false) => void) => void;
        open: () => void;
      };
    };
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

function Heading({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="space-y-1.5">
      <h2 className="text-[22px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
      <p className="text-[13.5px] text-fg-muted">{desc}</p>
    </div>
  );
}

const Terms = () => (
  <p className="mt-5 text-center text-[12.5px] leading-relaxed text-m-muted [&_a]:text-m-ink">
    Davom etish orqali foydalanish shartlari va <Link href="/privacy" className="underline">maxfiylik siyosatiga</Link> rozilik bildirasiz. 13 yoshdan kichiklar uchun ota-ona roziligi talab qilinadi.
  </p>
);

/** Onboarding step after a first sign-in (any method): pick the permanent username. Also used by /verify-email. */
export function UsernameStep({ session, onDone }: { session: AuthSession; onDone: (s: AuthSession) => void }) {
  const [username, setUsername] = useState(session.user.username.startsWith("user_") ? "" : session.user.username);
  const [name, setName] = useState(session.user.name === "Foydalanuvchi" ? "" : session.user.name);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Heading title="Foydalanuvchi nomi" desc="Profilingiz va reyting jadvalida shu nom ko‘rinadi." />
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            onDone(await chooseUsername(username, name.trim() || undefined));
          } catch (err) {
            setError(errText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Ism">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Aziz" maxLength={60} />
        </Field>
        <Field label="Foydalanuvchi nomi" hint="3–20 belgi: lotin harflari, raqam, _ yoki .">
          <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, "").slice(0, 20))} autoFocus placeholder="aziz_dtm" />
        </Field>
        {error && <p className="text-[13px] text-bad" role="alert">{error}</p>}
        <PressKey tone="primary" size="lg" block type="submit" disabled={busy || username.length < 3}>
          Davom etish
        </PressKey>
      </form>
    </>
  );
}

/**
 * Real sign-in (PRD §2.2): Telegram widget, Google Identity Services, phone OTP, email + password (+ dev login in
 * development). Used by /login and /register when the backend is on; provider accounts are created on first sign-in,
 * email accounts after the emailed link is opened (/verify-email).
 */
export function RealLogin({ mode = "login" }: { mode?: "login" | "register" }) {
  const router = useRouter();
  const locale = useLocale();
  const [hadSession] = useState(() => !!getToken());
  const [providers, setProviders] = useState<Providers | null>(null);
  const [offline, setOffline] = useState(false);
  const [step, setStep] = useState<Step>("choose");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("+998 ");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | undefined>();
  const [pending, setPending] = useState<AuthSession | null>(null);
  const [devName, setDevName] = useState(() => useSession.getState().user.username);

  useEffect(() => {
    // `?banned=1`: sent here after a request answered 403 `banned` (lib/backend.ts); a login attempt shows the details.
    const banned = new URLSearchParams(window.location.search).get("banned") === "1";
    getProviders()
      .then(setProviders, () => setOffline(true))
      .then(() => banned && setError("Hisobingiz moderator tomonidan bloklangan."));
  }, []);

  // Product decision: sign-in is Google, Telegram or email + password (phone stays in the backend, not offered).
  const [googleFailed, setGoogleFailed] = useState(false);
  const showGoogle = !!GOOGLE_CLIENT_ID && !!providers?.google && !googleFailed;
  const showTelegram = !!providers?.telegram && !!providers.telegramBotId;
  const showPhone: boolean = false; // was: !!providers?.phone
  const showEmail = !!providers?.email;
  const showDev = DEV_LOGIN && !!providers?.dev;

  const finish = (s: AuthSession) => {
    setError("");
    if (s.needsUsername) {
      setPending(s);
      setStep("username");
      return;
    }
    // Switching accounts: full page load, so nothing cached for the previous user (queries, sockets) survives.
    if (hadSession) window.location.assign(getPathname({ href: "/home", locale }));
    else router.push("/home");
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
      window.google.accounts.id.renderButton(el, { theme: "outline", size: "large", text: "continue_with", shape: "pill", width: Math.min(400, Math.max(200, el.clientWidth || 320)), locale: "uz", logo_alignment: "center" });
    };
    if (window.google) render();
    else {
      const s = loadScript("https://accounts.google.com/gsi/client");
      s.onload = render;
      s.onerror = () => setGoogleFailed(true);
    }
    // The button never appeared (script blocked, origin not allowed for this client id): drop it instead of leaving a gap.
    const t = window.setTimeout(() => {
      if (!el.querySelector("iframe, div[role=button]")) setGoogleFailed(true);
    }, 6000);
    return () => window.clearTimeout(t);
  }, [showGoogle, step]);

  // Telegram login popup (the bot's domain must be set with BotFather /setdomain). Same signed data as Telegram's own
  // widget button, but opened from our pill. `init` also picks up the result when Telegram returns by redirect.
  const telegramBotId = providers?.telegramBotId;
  const [telegramReady, setTelegramReady] = useState(false);
  useEffect(() => {
    if (!showTelegram || !telegramBotId) return;
    const init = () => {
      window.Telegram?.Login.init({ bot_id: telegramBotId, request_access: "write" }, (user) => {
        if (user) void runRef.current(async () => finishRef.current(await loginWith("telegram", user))); // false = popup closed
      });
      setTelegramReady(!!window.Telegram);
    };
    if (window.Telegram) init();
    else loadScript("https://telegram.org/js/telegram-widget.js?22").onload = init;
  }, [showTelegram, telegramBotId]);

  if (offline) return <p className="text-[13.5px] text-bad">Server bilan aloqa yo‘q. Keyinroq urinib ko‘ring.</p>;
  if (!providers) return <p className="text-[13.5px] text-fg-muted">Yuklanmoqda…</p>;

  const errorLine = error ? <p className="text-[13px] text-bad" role="alert">{error}</p> : null;

  if (step === "username" && pending) return <UsernameStep session={pending} onDone={finish} />;

  if (step === "phone")
    return (
      <>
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

  const none = !showGoogle && !showTelegram && !showPhone && !showEmail && !showDev;
  const anyProvider = showGoogle || showTelegram || showPhone;
  return (
    <>
      <div className={anyProvider || none ? "space-y-2" : "hidden"}>
        {showGoogle && (
          // Our Uzbek pill (Google's button has no Uzbek); Google's own button sits on top, almost transparent,
          // so the click still goes to Google Identity Services.
          <div className="relative h-14">
            <div aria-hidden className="pointer-events-none flex h-14 w-full items-center justify-center gap-3 rounded-full border border-m-line-strong bg-m-card text-[16px] font-semibold text-m-ink">
              <span className="size-5"><GoogleIcon /></span> Google orqali davom etish
            </div>
            <div ref={googleEl} aria-label="Google orqali davom etish" className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-full opacity-[0.01] [&>div]:!w-full [&_iframe]:!w-full" />
          </div>
        )}
        {showTelegram && (
          <button
            type="button"
            disabled={!telegramReady || busy}
            onClick={() => window.Telegram?.Login.open()}
            className="flex h-14 w-full items-center justify-center gap-3 rounded-full border border-m-line-strong bg-m-card text-[16px] font-semibold text-m-ink"
          >
            <span className="size-5"><TelegramIcon /></span> Telegram orqali davom etish
          </button>
        )}
        {showPhone && (
          <PressKey tone="plain" size="lg" block onClick={() => setStep("phone")}>
            <Phone /> Telefon raqam
          </PressKey>
        )}
        {none && <p className="text-[13.5px] text-fg-muted">Kirish usullari hali sozlanmagan.</p>}
      </div>
      {showEmail && (
        <div>
          {anyProvider && <Divider />}
          <EmailAuthForm mode={mode} onSession={finish} />
        </div>
      )}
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

