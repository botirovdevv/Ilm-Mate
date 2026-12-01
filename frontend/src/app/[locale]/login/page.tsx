"use client";

import { Link } from "@/i18n/navigation";
import { AuthShell } from "@/components/marketing/auth-shell";
import { AuthForm } from "@/components/marketing/auth-form";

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
      <AuthForm mode="login" />
    </AuthShell>
  );
}
