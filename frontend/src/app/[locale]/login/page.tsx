"use client";

import { Link } from "@/i18n/navigation";
import { USE_BACKEND } from "@/lib/backend";
import { AuthShell } from "@/components/marketing/auth-shell";
import { AuthForm } from "@/components/marketing/auth-form";
import { RealLogin } from "@/components/marketing/real-login";

/** Sign-in (PRD §2.2). Real mode: the backend's providers (Google, Telegram, phone OTP, dev login). Mock mode: email/Google demo form. */
export default function LoginPage() {
  return (
    <AuthShell
      title="Hisobingizga kiring"
      lead="Duellaringiz, reytingingiz va tahlillaringiz sizni kutmoqda."
      footer={
        <>
          Hisobingiz yo‘qmi?{" "}
          <Link href="/register" className="font-semibold text-m-accent-text hover:underline">
            Ro‘yxatdan o‘ting
          </Link>
        </>
      }
    >
      {USE_BACKEND ? (
        <div className="space-y-5">
          <RealLogin />
        </div>
      ) : (
        <AuthForm mode="login" />
      )}
    </AuthShell>
  );
}
