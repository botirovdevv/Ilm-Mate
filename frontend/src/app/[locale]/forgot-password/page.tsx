"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { emailForgot } from "@/lib/backend";
import { AuthField, AuthShell, authInput } from "@/components/marketing/auth-shell";
import { EMAIL_RE, emailErrText } from "@/components/marketing/email-auth";
import { pill } from "@/components/marketing/ui";
import { cn } from "@/lib/utils";

/** Forgot password: always the same answer (the backend does not reveal whether the address has an account). */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const invalid = !EMAIL_RE.test(email.trim());

  return (
    <AuthShell
      title="Parolni tiklash"
      lead="Emailingizni kiriting — parolni tiklash havolasini yuboramiz."
      footer={
        <>
          Parol esingizga tushdimi?{" "}
          <Link href="/login" className="font-semibold text-m-accent-text hover:underline">
            Kirish
          </Link>
        </>
      }
    >
      {sent ? (
        <div className="space-y-3 text-center">
          <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-m-accent-tint text-m-accent-text">
            <MailCheck className="size-8" />
          </span>
          <h2 className="m-display text-[22px] font-bold text-m-ink">Pochtangizni tekshiring</h2>
          <p className="text-[15px] leading-relaxed text-m-muted">
            Agar <strong className="break-all font-semibold text-m-ink">{sent}</strong> bilan hisob bo‘lsa, unga parolni tiklash havolasi
            yuborildi. Havola 60 daqiqa amal qiladi. Spam papkasini ham tekshiring.
          </p>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setTried(true);
            setError("");
            if (invalid) return;
            setBusy(true);
            try {
              await emailForgot(email.trim());
              setSent(email.trim());
            } catch (err) {
              setError(emailErrText(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <AuthField id="forgot-email" label="Email" error={tried && invalid ? "To‘g‘ri email kiriting." : ""}>
            <input
              id="forgot-email"
              aria-describedby="forgot-email-note"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              inputMode="email"
              placeholder="aziz@gmail.com"
              autoFocus
              className={authInput}
            />
          </AuthField>
          {error && (
            <p role="alert" className="text-[14px] font-medium text-m-bad">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className={cn(pill.primaryLg, "w-full disabled:opacity-60")}>
            {busy ? "Kuting…" : "Havola yuborish"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
