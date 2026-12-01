"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/navigation";
import { emailReset } from "@/lib/backend";
import { AuthField, AuthShell } from "@/components/marketing/auth-shell";
import { emailErrText, MIN_PASSWORD, PasswordInput } from "@/components/marketing/email-auth";
import { pill } from "@/components/marketing/ui";
import { cn } from "@/lib/utils";

/** Emailed reset link `/reset-password?token=…`: set a new password → logged in → /home. */
export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="Yangi parol"
      lead="Hisobingiz uchun yangi parol o‘rnating."
      footer={
        <Link href="/forgot-password" className="font-semibold text-m-accent-text hover:underline">
          Yangi havola so‘rash
        </Link>
      }
    >
      <Suspense fallback={null}>
        <ResetForm />
      </Suspense>
    </AuthShell>
  );
}

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const errors = {
    password: password.length < MIN_PASSWORD ? `Parol kamida ${MIN_PASSWORD} ta belgidan iborat bo‘lsin.` : "",
    repeat: repeat !== password ? "Parollar mos emas." : "",
  };

  if (!token) return <p className="text-[15px] text-m-bad">Havola yaroqsiz: token yo‘q.</p>;

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setTried(true);
        setError("");
        if (errors.password || errors.repeat) return;
        setBusy(true);
        try {
          const s = await emailReset(token, password);
          router.replace(s.needsUsername ? "/login" : "/home");
        } catch (err) {
          setError(emailErrText(err));
          setBusy(false);
        }
      }}
    >
      <AuthField id="reset-password" label="Yangi parol" hint={`Kamida ${MIN_PASSWORD} ta belgi.`} error={tried ? errors.password : ""}>
        <PasswordInput id="reset-password" value={password} onChange={setPassword} autoComplete="new-password" invalid={tried && !!errors.password} />
      </AuthField>
      <AuthField id="reset-repeat" label="Parolni takrorlang" error={tried ? errors.repeat : ""}>
        <PasswordInput id="reset-repeat" value={repeat} onChange={setRepeat} autoComplete="new-password" invalid={tried && !!errors.repeat} />
      </AuthField>
      {error && (
        <p role="alert" className="text-[14px] font-medium text-m-bad">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy} className={cn(pill.primaryLg, "w-full disabled:opacity-60")}>
        {busy ? "Kuting…" : "Parolni saqlash"}
      </button>
    </form>
  );
}
