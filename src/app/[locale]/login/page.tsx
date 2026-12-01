"use client";

import { useState } from "react";
import { Phone, Send } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { Logo } from "@/components/brand/logo";
import { PressKey } from "@/components/game/press-key";
import { Field, Input } from "@/components/kit";

/** Mock sign-in (PRD §2.2). Real build: Supabase auth (Google, Telegram Login Widget, phone OTP). */
export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"choose" | "phone" | "code">("choose");
  const [phone, setPhone] = useState("+998 ");
  const [code, setCode] = useState("");
  const go = () => router.push("/onboarding");

  return (
    <main className="grid min-h-dvh bg-canvas lg:grid-cols-2">
      <div className="flex flex-col justify-between px-6 py-8 sm:px-12">
        <Link href="/" aria-label="Ilm-Mate">
          <Logo />
        </Link>
        <div className="mx-auto w-full max-w-sm space-y-6 py-12">
          <div className="space-y-1.5">
            <h1 className="text-[24px] font-semibold tracking-[-0.015em] text-fg">Kirish</h1>
            <p className="text-[13.5px] text-fg-muted">Hisobingiz bo‘lmasa, avtomatik yaratiladi.</p>
          </div>

          {step === "choose" && (
            <div className="space-y-2">
              <PressKey tone="plain" size="lg" block onClick={go}>
                <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
                  <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2-1.9 3.2-4.7 3.2-8z" />
                  <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1-3.7 1-2.8 0-5.2-1.9-6.1-4.5H2.2v2.8A11 11 0 0 0 12 23z" />
                  <path fill="#FBBC05" d="M5.9 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.7-2.8z" />
                  <path fill="#EA4335" d="M12 5.4c1.6 0 3 .6 4.1 1.6l3.1-3.1A11 11 0 0 0 2.2 7.1l3.7 2.8C6.8 7.3 9.2 5.4 12 5.4z" />
                </svg>
                Google orqali
              </PressKey>
              <PressKey tone="plain" size="lg" block onClick={go}>
                <Send className="text-[#27a6e5]" /> Telegram orqali
              </PressKey>
              <PressKey tone="plain" size="lg" block onClick={() => setStep("phone")}>
                <Phone /> Telefon raqam
              </PressKey>
            </div>
          )}

          {step === "phone" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setStep("code"); }}>
              <Field label="Telefon raqam">
                <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoFocus />
              </Field>
              <PressKey tone="primary" size="lg" block type="submit" disabled={phone.replace(/\D/g, "").length < 12}>
                SMS kod olish
              </PressKey>
              <button type="button" onClick={() => setStep("choose")} className="w-full text-center text-[13px] text-fg-muted hover:text-fg">
                Boshqa usul
              </button>
            </form>
          )}

          {step === "code" && (
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }}>
              <Field label={`${phone} raqamiga yuborilgan kod`} hint="Demo rejimida istalgan 6 xonali kod qabul qilinadi">
                <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoFocus className="tabular tracking-[0.3em]" />
              </Field>
              <PressKey tone="primary" size="lg" block type="submit" disabled={code.length !== 6}>
                Tasdiqlash
              </PressKey>
            </form>
          )}

          <p className="text-[12px] leading-relaxed text-fg-faint">
            Davom etish orqali foydalanish shartlari va maxfiylik siyosatiga rozilik bildirasiz. 13 yoshdan kichiklar uchun ota-ona roziligi talab qilinadi.
          </p>
        </div>
        <p className="text-[12px] text-fg-faint">AKHU Hackathon · EdTech</p>
      </div>
      <div className="hidden border-l border-line bg-elev lg:flex lg:flex-col lg:justify-center lg:px-16">
        <p className="text-[13px] text-fg-muted">Oxirgi duel</p>
        <div className="mt-3 max-w-md space-y-px overflow-hidden rounded-lg border border-line bg-line">
          {[
            ["Aziz", "1386", "5"],
            ["Madina", "1402", "4"],
          ].map(([n, r, s], i) => (
            <div key={n} className="flex items-center gap-3 bg-canvas px-4 py-3">
              <span className="grid size-7 place-items-center rounded-full text-[12px] font-semibold text-white" style={{ background: i ? "#9b6bf2" : "#3f8a24" }}>
                {n[0]}
              </span>
              <span className="flex-1 text-[14px] text-fg">
                {n} <span className="tabular text-fg-muted">({r})</span>
              </span>
              <span className="tabular text-[20px] font-semibold text-fg">{s}</span>
            </div>
          ))}
        </div>
        <p className="mt-6 max-w-md text-[22px] font-semibold leading-snug tracking-[-0.015em] text-fg">
          Har duel — yangi reyting, har xato — yangi dars.
        </p>
      </div>
    </main>
  );
}
