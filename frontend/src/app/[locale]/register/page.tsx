"use client";

import { Link } from "@/i18n/navigation";
import { USE_BACKEND } from "@/lib/backend";
import { AuthShell } from "@/components/marketing/auth-shell";
import { AuthForm } from "@/components/marketing/auth-form";
import { RealLogin } from "@/components/marketing/real-login";

/** Sign-up. Real mode: the backend creates the account on first sign-in, so this is the same provider list as /login. */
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
          <RealLogin />
        </div>
      ) : (
        <AuthForm mode="register" />
      )}
    </AuthShell>
  );
}
