"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { emailVerify, type AuthSession } from "@/lib/backend";
import { AuthShell } from "@/components/marketing/auth-shell";
import { emailErrText } from "@/components/marketing/email-auth";
import { UsernameStep } from "@/components/marketing/real-login";
import { pill } from "@/components/marketing/ui";

/** Emailed sign-up / link-email link: `/verify-email?token=…` → session → username onboarding (new account) or home. */
export default function VerifyEmailPage() {
  return (
    <AuthShell title="Emailni tasdiqlash" lead="Bir soniya, havolani tekshiryapmiz." footer={<Link href="/login" className="font-semibold text-m-accent-text hover:underline">Kirish sahifasi</Link>}>
      <Suspense fallback={<p className="text-[15px] text-m-muted">Tekshirilmoqda…</p>}>
        <Verify />
      </Suspense>
    </AuthShell>
  );
}

function Verify() {
  const token = useSearchParams().get("token") ?? "";
  const router = useRouter();
  const [state, setState] = useState<{ kind: "loading" } | { kind: "error"; text: string } | { kind: "username"; s: AuthSession } | { kind: "linked" } | { kind: "done" }>(
    token ? { kind: "loading" } : { kind: "error", text: "Havolada token yo‘q." },
  );
  const started = useRef(false);

  useEffect(() => {
    // Tokens are single use: never send it twice (Strict Mode double effects, re-renders).
    if (!token || started.current) return;
    started.current = true;
    emailVerify(token).then(
      (s) => {
        if (s.linked) setState({ kind: "linked" });
        else if (s.needsUsername) setState({ kind: "username", s });
        else {
          setState({ kind: "done" });
          router.replace("/home");
        }
      },
      (e) => setState({ kind: "error", text: emailErrText(e) }),
    );
  }, [token, router]);

  if (state.kind === "loading" || state.kind === "done") return <p className="text-[15px] text-m-muted">Tekshirilmoqda…</p>;
  if (state.kind === "username")
    return (
      <div className="space-y-5">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-m-ink">
          <CheckCircle2 className="size-5 text-m-accent-text" /> Email tasdiqlandi!
        </p>
        <UsernameStep session={state.s} onDone={() => router.push("/home")} />
      </div>
    );
  if (state.kind === "linked")
    return (
      <div className="space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-12 text-m-accent-text" />
        <h2 className="m-display text-[22px] font-bold text-m-ink">Email va parol ulandi</h2>
        <p className="text-[15px] text-m-muted">Endi shu email va parol bilan ham kira olasiz.</p>
        <button type="button" onClick={() => router.push("/settings?section=account")} className={pill.primaryLg + " w-full"}>
          Sozlamalarga qaytish
        </button>
      </div>
    );
  return (
    <div className="space-y-4 text-center">
      <XCircle className="mx-auto size-12 text-m-bad" />
      <h2 className="m-display text-[22px] font-bold text-m-ink">Tasdiqlab bo‘lmadi</h2>
      <p className="text-[15px] text-m-muted">{state.text}</p>
      <p className="text-[14px] text-m-muted">
        Yangi havola olish uchun{" "}
        <Link href="/login" className="font-semibold text-m-accent-text hover:underline">
          email va parol bilan kiring
        </Link>{" "}
        — tasdiqlanmagan hisob uchun u yerda “qayta yuborish” tugmasi chiqadi.
      </p>
    </div>
  );
}
