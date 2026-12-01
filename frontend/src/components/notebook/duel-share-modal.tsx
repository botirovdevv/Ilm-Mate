"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Send } from "lucide-react";
import { toast } from "sonner";
import { Modal, inputCls } from "@/components/kit";
import { PressKey, pressKey } from "@/components/game/press-key";
import { shareCode } from "@/lib/api/notebook";
import { cn } from "@/lib/utils";

export function DuelShareModal({
  open,
  onClose,
  quizTitle,
  count,
}: {
  open: boolean;
  onClose: () => void;
  quizTitle: string;
  count: number;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Do‘stga duel" width="max-w-sm">
      {open && <ShareBody quizTitle={quizTitle} count={count} />}
    </Modal>
  );
}

function ShareBody({ quizTitle, count }: { quizTitle: string; count: number }) {
  const [url] = useState(() => `${window.location.origin}/d/${shareCode()}`);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Havola nusxalandi");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Nusxalab bo‘lmadi — havolani qo‘lda belgilang");
    }
  };

  const tg = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`«${quizTitle}» bo‘yicha duelga chaqiraman! ${count} savol.`)}`;

  return (
    <div className="space-y-4">
      <p className="tabular text-center text-[14px] font-semibold text-fg-muted">
        {count} savol · reytingsiz
      </p>
      <div className="mx-auto w-fit rounded-lg bg-white p-3">
        <QRCodeSVG value={url} size={176} level="M" />
      </div>
      <div className="flex gap-2">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(inputCls, "tabular h-11 text-[13px]")}
          aria-label="Duel havolasi"
        />
        <PressKey
          tone="plain"
          onClick={copy}
          aria-label="Nusxalash"
          size="lg"
          className="shrink-0 px-4"
        >
          {copied ? <Check /> : <Copy />}
        </PressKey>
      </div>
      <a href={tg} target="_blank" rel="noreferrer" className={pressKey({ tone: "primary", size: "lg", block: true })}>
        <Send /> Telegram
      </a>
    </div>
  );
}
