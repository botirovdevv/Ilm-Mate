"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff, MailCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { ApiError, emailLogin, emailRegister, emailResend, type AuthSession } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { AuthField, authInput } from "./auth-shell";
import { pill } from "./ui";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const MIN_PASSWORD = 8;
export const RESEND_SECONDS = 60;

/** Backend error codes of the email + password endpoints (backend/src/login/email-auth.ts) → Uzbek. */
const ERRORS: Record<string, string> = {
  invalid_email: "Email noto‘g‘ri.",
  weak_password: `Parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.`,
  password_too_long: "Parol juda uzun (ko‘pi bilan 128 belgi).",
  invalid_credentials: "Email yoki parol noto‘g‘ri.",
  email_not_verified: "Email hali tasdiqlanmagan. Pochtangizdagi havolani bosing.",
  too_soon: "Xat yaqinda yuborildi. Biroz kuting.",
  too_many_requests: "Juda ko‘p so‘rov. Keyinroq urinib ko‘ring.",
  too_many_attempts: "Urinishlar juda ko‘p. 15 daqiqadan keyin qayta urinib ko‘ring.",
  invalid_token: "Havola yaroqsiz yoki allaqachon ishlatilgan.",
  token_expired: "Havola muddati tugagan. Yangisini so‘rang.",
  email_in_use: "Bu email boshqa hisobga ulangan.",
  already_linked: "Bu hisobga email allaqachon ulangan.",
  wrong_password: "Joriy parol noto‘g‘ri.",
  no_password: "Bu hisobda parol yo‘q. Avval email va parol qo‘shing.",
  email_send_failed: "Xatni yuborib bo‘lmadi. Keyinroq urinib ko‘ring.",
  email_disabled: "Email orqali kirish hozircha o‘chirilgan.",
  banned: "Hisobingiz bloklangan.",
};

export function emailErrText(e: unknown) {
  if (e instanceof ApiError) {
    const base = ERRORS[e.body.error ?? ""] ?? `Xatolik (${e.status}).`;
    if (e.body.error === "too_soon" && e.body.retryAfter) return `${base} (${e.body.retryAfter} s)`;
    return base;
  }
  return "Tarmoq xatosi. Internetni tekshiring.";
}

export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: "new-password" | "current-password";
  invalid?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        aria-describedby={`${id}-note`}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        aria-invalid={invalid}
        maxLength={128}
        className={cn(authInput, "pr-14")}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Parolni yashirish" : "Parolni ko‘rsatish"}
        className="absolute right-2 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full text-m-muted hover:bg-m-sunk hover:text-m-ink"
      >
        {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
      </button>
    </div>
  );
}

/** Real email + password form for /login and /register (backend mode, when `providers.email`). */
export function EmailAuthForm({ mode, onSession }: { mode: "login" | "register"; onSession: (s: AuthSession) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [unverified, setUnverified] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const errors = {
    email: !EMAIL_RE.test(email.trim()) ? "To‘g‘ri email kiriting, masalan aziz@gmail.com." : "",
    password:
      mode === "register"
        ? password.length < MIN_PASSWORD
          ? `Parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.`
          : ""
        : password.length === 0
          ? "Parolni kiriting."
          : "",
  };
  const valid = !errors.email && !errors.password;

  if (sentTo) return <CheckEmail email={sentTo} onBack={() => setSentTo(null)} />;

  const submit = async () => {
    setTried(true);
    setError("");
    setUnverified(false);
    if (!valid) return;
    setBusy(true);
    try {
      if (mode === "register") {
        const r = await emailRegister({ email: email.trim(), password, name: name.trim() || undefined });
        setSentTo(r.email);
      } else {
        onSession(await emailLogin(email.trim(), password));
      }
    } catch (e) {
      if (e instanceof ApiError && e.body.error === "email_not_verified") setUnverified(true);
      setError(emailErrText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {mode === "register" && (
        <AuthField id="auth-name" label="Ism" hint="Ixtiyoriy. Keyin o‘zgartirish mumkin.">
          <input
            id="auth-name"
            aria-describedby="auth-name-note"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="given-name"
            placeholder="Masalan, Aziz"
            maxLength={60}
            className={authInput}
          />
        </AuthField>
      )}
      <AuthField id="auth-email" label="Email" error={tried ? errors.email : ""}>
        <input
          id="auth-email"
          aria-describedby="auth-email-note"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          inputMode="email"
          placeholder="aziz@gmail.com"
          aria-invalid={tried && !!errors.email}
          className={authInput}
        />
      </AuthField>
      <AuthField
        id="auth-password"
        label="Parol"
        hint={mode === "register" ? `Kamida ${MIN_PASSWORD} ta belgi.` : undefined}
        error={tried ? errors.password : ""}
      >
        <PasswordInput
          id="auth-password"
          value={password}
          onChange={setPassword}
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          invalid={tried && !!errors.password}
        />
      </AuthField>
      {mode === "login" && (
        <p className="-mt-1 text-right text-[14px]">
          <Link href="/forgot-password" className="font-semibold text-m-accent-text hover:underline">
            Parolni unutdingizmi?
          </Link>
        </p>
      )}
      {error && (
        <div role="alert" className="space-y-2 rounded-2xl bg-m-sunk px-4 py-3 text-[14px] font-medium text-m-bad">
          <p>{error}</p>
          {unverified && <ResendButton email={email.trim()} />}
        </div>
      )}
      <button type="submit" disabled={busy} className={cn(pill.primaryLg, "w-full disabled:opacity-60")}>
        {busy ? "Kuting…" : mode === "login" ? "Kirish" : "Hisob yaratish"}
      </button>
    </form>
  );
}

/** "Resend the verification email" with a 60 s cooldown. */
export function ResendButton({ email, startCooldown = false }: { email: string; startCooldown?: boolean }) {
  const [left, setLeft] = useState(startCooldown ? RESEND_SECONDS : 0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  return (
    <span className="block text-[14px] font-normal text-m-muted">
      {left > 0 ? (
        <span className="tabular font-semibold text-m-ink">{mm} dan keyin qayta yuborish mumkin</span>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setNote("");
            try {
              await emailResend(email);
              setNote("Yangi havola yuborildi.");
              setLeft(RESEND_SECONDS);
            } catch (e) {
              setNote(emailErrText(e));
              if (e instanceof ApiError && typeof e.body.retryAfter === "number") setLeft(Math.min(e.body.retryAfter, 3600));
            } finally {
              setBusy(false);
            }
          }}
          className="font-semibold text-m-accent-text hover:underline disabled:opacity-60"
        >
          Tasdiqlash xatini qayta yuborish
        </button>
      )}
      {note && <span className="mt-1 block">{note}</span>}
    </span>
  );
}

/** After sign-up: the link is in the inbox. */
export function CheckEmail({ email, onBack }: { email: string; onBack?: () => void }) {
  return (
    <div className="space-y-6">
      {onBack && (
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[14px] font-medium text-m-muted hover:text-m-ink">
          <ArrowLeft className="size-4" /> Emailni o‘zgartirish
        </button>
      )}
      <div className="space-y-3 text-center">
        <span className="m-bounce-in mx-auto grid size-16 place-items-center rounded-2xl bg-m-accent-tint text-m-accent-text">
          <MailCheck className="size-8" />
        </span>
        <h2 className="m-display text-[24px] font-bold text-m-ink">Pochtangizni tekshiring</h2>
        <p className="text-[15px] leading-relaxed text-m-muted">
          <strong className="break-all font-semibold text-m-ink">{email}</strong> manziliga tasdiqlash havolasini yubordik. Havola 24 soat amal
          qiladi.
        </p>
      </div>
      <p className="text-center text-[14px] text-m-muted">
        Xat kelmadimi? Spam papkasini tekshiring yoki <ResendButton email={email} startCooldown />
      </p>
    </div>
  );
}
