"use client";

import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useSession } from "@/lib/stores/session-store";
import { cn } from "@/lib/utils";
import { AuthField, authInput, Divider, GoogleIcon, TelegramIcon } from "./auth-shell";
import { pill } from "./ui";

/**
 * Mock sign-in / sign-up (PRD §2.2): Telegram, Google, or phone + SMS code. Every path ends on /onboarding.
 * Real build: Telegram Login Widget, Google, phone OTP issuing the backend JWT (see backend/HANDOFF.md).
 */
export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const setName = useSession((s) => s.setName);
  const [step, setStep] = useState<"start" | "code">("start");
  const [name, setNameInput] = useState("");
  const [phone, setPhone] = useState("+998 ");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  const digits = phone.replace(/\D/g, "");
  const phoneOk = digits.length === 12 && digits.startsWith("998");
  const nameOk = mode === "login" || name.trim().length >= 2;
  const finish = () => {
    setBusy(true);
    if (mode === "register" && name.trim()) setName(name.trim());
    router.push("/onboarding");
  };

  if (step === "code")
    return (
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          finish();
        }}
      >
        <button
          type="button"
          onClick={() => setStep("start")}
          className="flex items-center gap-1.5 text-[14px] font-medium text-m-muted hover:text-m-ink"
        >
          <ArrowLeft className="size-4" /> Raqamni o‘zgartirish
        </button>
        <AuthField label={`${phone.trim()} raqamiga yuborilgan kod`} hint="Demo rejimida istalgan 6 xonali kod qabul qilinadi.">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="••••••"
            className={cn(authInput, "tabular text-center text-[22px] tracking-[0.5em]")}
          />
        </AuthField>
        <button type="submit" disabled={code.length !== 6 || busy} className={cn(pill.primaryLg, "w-full disabled:border disabled:border-m-line-strong disabled:bg-m-sunk disabled:text-m-muted")}>
          {mode === "login" ? "Kirish" : "Hisob yaratish"}
        </button>
      </form>
    );

  return (
    <div>
      <div className="space-y-3">
        <button type="button" onClick={finish} disabled={busy} className={pill.outline}>
          <TelegramIcon /> Telegram orqali davom etish
        </button>
        <button type="button" onClick={finish} disabled={busy} className={pill.outline}>
          <GoogleIcon /> Google orqali davom etish
        </button>
      </div>
      <Divider />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (phoneOk && nameOk) setStep("code");
        }}
      >
        {mode === "register" && (
          <AuthField label="Ism">
            <input
              value={name}
              onChange={(e) => setNameInput(e.target.value)}
              autoComplete="given-name"
              placeholder="Masalan, Aziz"
              className={authInput}
            />
          </AuthField>
        )}
        <AuthField label="Telefon raqam" hint="SMS orqali 6 xonali tasdiqlash kodi keladi.">
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="tel"
            className={cn(authInput, "tabular")}
          />
        </AuthField>
        <button type="submit" disabled={!phoneOk || !nameOk} className={cn(pill.primaryLg, "w-full disabled:border disabled:border-m-line-strong disabled:bg-m-sunk disabled:text-m-muted")}>
          SMS kod olish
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
