"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "@/lib/stores/session-store";
import { cn } from "@/lib/utils";
import { AuthField, authInput, Divider, GoogleIcon } from "./auth-shell";
import { pill } from "./ui";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PASSWORD = 8;

/**
 * Mock sign-in / sign-up: Google, or email + password. Both go straight to /home.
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
          if (valid) finish();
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
