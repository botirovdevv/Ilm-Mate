"use client";

import { Link } from "@/i18n/navigation";
import { AuthShell } from "@/components/marketing/auth-shell";
import { AuthForm } from "@/components/marketing/auth-form";

export default function RegisterPage() {
  return (
    <AuthShell
      title="Hisob yarating"
      lead="Bir daqiqada ro‘yxatdan o‘ting va birinchi duelingizni o‘ynang."
      footer={
        <>
          Hisobingiz bormi?{" "}
          <Link href="/login" className="font-semibold text-m-accent-text hover:underline">
            Kirish
          </Link>
        </>
      }
    >
      <AuthForm mode="register" />
    </AuthShell>
  );
}
