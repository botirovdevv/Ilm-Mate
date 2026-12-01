"use client";

import { useState } from "react";
import { PressKey } from "@/components/game/press-key";
import { Modal } from "@/components/kit";

export function ReportDialog({
  open,
  onClose,
  onSubmit,
  reasons = ["Javob noto‘g‘ri", "Savol tushunarsiz", "Imlo xatosi", "Takror savol"],
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
  reasons?: string[];
}) {
  const [reason, setReason] = useState(reasons[0]);
  const list = reasons;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Shikoyat"
      footer={
        <>
          <PressKey tone="ghost" onClick={onClose}>
            Bekor qilish
          </PressKey>
          <PressKey tone="primary" onClick={() => onSubmit(reason)}>
            Yuborish
          </PressKey>
        </>
      }
    >
      <div className="space-y-1">
        {list.map((r) => (
          <label key={r} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-2 text-[13.5px] text-fg hover:bg-subtle/60">
            <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} className="accent-[var(--brand)]" />
            {r}
          </label>
        ))}
      </div>
    </Modal>
  );
}
