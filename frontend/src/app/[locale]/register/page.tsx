"use client";

import { Link } from "@/i18n/navigation";
import { USE_BACKEND } from "@/lib/backend";
import { AuthShell } from "@/components/marketing/auth-shell";
import { AuthForm } from "@/components/marketing/auth-form";
import { RealLogin } from "@/components/marketing/real-login";

/** Sign-up. Real mode: the same provider list as /login; the email form registers (verification link) instead of logging in. */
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
      {USE_BACKEND ? (
        <div className="space-y-5">
          <RealLogin mode="register" />
        </div>
      ) : (
        <AuthForm mode="register" />
      )}
    </AuthShell>
  );
}
