"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Eye, EyeOff, MailCheck } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "@/lib/stores/session-store";
import { cn } from "@/lib/utils";
import { AuthField, authInput, Divider, GoogleIcon } from "./auth-shell";
import { OtpInput } from "./otp-input";
import { pill } from "./ui";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

/**
 * Mock sign-in / sign-up: Google, or email + password. Email sign-up confirms the address with a 6-digit code
 * (demo: any 6 digits). Everything ends on /home.
 * Real build: Google OAuth and email/password issuing the backend JWT (see backend/HANDOFF.md).
 */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const setName = useSession((s) => s.setName);
  const [name, setNameInput] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<"form" | "verify">("form");

  const errors = {
    name: mode === "register" && name.trim().length < 2 ? "Ismingizni kiriting." : "",
    email: !EMAIL.test(email.trim()) ? "To‘g‘ri email kiriting, masalan aziz@gmail.com." : "",
    password:
      mode === "register"
        ? password.length < MIN_PASSWORD
          ? `Parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.`
          : ""
        : password.length === 0
          ? "Parolni kiriting."
          : "",
  };
  const valid = !errors.name && !errors.email && !errors.password;

  const finish = () => {
    setBusy(true);
    if (mode === "register" && name.trim()) setName(name.trim());
    router.push("/home");
  };

  if (step === "verify") return <VerifyEmail email={email.trim()} onBack={() => setStep("form")} onDone={finish} busy={busy} />;

  return (
    <div>
      <button type="button" onClick={finish} disabled={busy} className={pill.outline}>
        <GoogleIcon /> Google orqali davom etish
      </button>
      <Divider />
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTried(true);
          if (!valid) return;
          if (mode === "register") setStep("verify");
          else finish();
        }}
      >
        {mode === "register" && (
          <AuthField id="auth-name" label="Ism" error={tried ? errors.name : ""}>
            <input
              id="auth-name"
              aria-describedby="auth-name-note"
              value={name}
              onChange={(e) => setNameInput(e.target.value)}
              autoComplete="given-name"
              placeholder="Masalan, Aziz"
              aria-invalid={tried && !!errors.name}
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
          <div className="relative">
            <input
              id="auth-password"
              aria-describedby="auth-password-note"
              type={show ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              aria-invalid={tried && !!errors.password}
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
        </AuthField>
        <button type="submit" disabled={busy} className={cn(pill.primaryLg, "w-full disabled:opacity-60")}>
          {mode === "login" ? "Kirish" : "Hisob yaratish"}
        </button>
        {mode === "register" && (
          <p className="text-center text-[13px] leading-relaxed text-m-muted">
            Ro‘yxatdan o‘tib, foydalanish shartlari va maxfiylik siyosatiga rozilik bildirasiz. 13 yoshdan kichiklar uchun ota-ona roziligi
            kerak.
          </p>
        )}
      </form>
    </div>
  );
}

const RESEND_SECONDS = 60;

/** Step 2 of email sign-up: the code we "sent" to the address. */
function VerifyEmail({ email, onBack, onDone, busy }: { email: string; onBack: () => void; onDone: () => void; busy: boolean }) {
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState(RESEND_SECONDS);
  const [resent, setResent] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [resent]);

  const complete = code.length === 6;
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (complete) onDone();
      }}
    >
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[14px] font-medium text-m-muted hover:text-m-ink">
        <ArrowLeft className="size-4" /> Emailni o‘zgartirish
      </button>

      <div className="space-y-3 text-center">
        <span className="m-bounce-in mx-auto grid size-16 place-items-center rounded-2xl bg-m-accent-tint text-m-accent-text">
          <MailCheck className="size-8" />
        </span>
        <h2 className="m-display text-[24px] font-bold text-m-ink">Emailingizni tasdiqlang</h2>
        <p className="text-[15px] leading-relaxed text-m-muted">
          <strong className="break-all font-semibold text-m-ink">{email}</strong> manziliga 6 xonali kod yubordik. Kod 10 daqiqa amal qiladi.
        </p>
      </div>

      <div className="space-y-2">
        <OtpInput value={code} onChange={setCode} invalid={tried && !complete} autoFocus />
        {tried && !complete ? (
          <p role="alert" className="text-center text-[13px] font-medium text-m-bad">
            Koddagi 6 ta raqamni to‘liq kiriting.
          </p>
        ) : (
          <p className="text-center text-[13px] text-m-muted">Demo rejimida istalgan 6 xonali kod qabul qilinadi.</p>
        )}
      </div>

      <button type="submit" disabled={busy} className={cn(pill.primaryLg, "w-full disabled:opacity-60")}>
        Tasdiqlash
      </button>

      <p className="text-center text-[14px] text-m-muted">
        Kod kelmadimi? Spam papkasini tekshiring yoki{" "}
        {left > 0 ? (
          <span className="tabular font-semibold text-m-ink">{mm} dan keyin qayta yuboring</span>
        ) : (
          <button
            type="button"
            onClick={() => {
              setLeft(RESEND_SECONDS);
              setResent((n) => n + 1);
              setCode("");
              setTried(false);
            }}
            className="font-semibold text-m-accent-text hover:underline"
          >
            kodni qayta yuboring
          </button>
        )}
        .
      </p>
    </form>
  );
}
