"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Eraser, Pen, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

const W = 1600;
const H = 1000;
// Ink on a white board — fixed colours so the exported PNG looks the same in both themes.
const INKS = [
  { id: "ink", color: "#1f1d1a", label: "Qora" },
  { id: "red", color: "#d8433b", label: "Qizil" },
  { id: "blue", color: "#2f6fd6", label: "Ko‘k" },
];

export function Whiteboard() {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const [ink, setInk] = useState(INKS[0].color);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");

  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = point(e);
    move(e);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const from = drawing.current;
    const ctx = ref.current?.getContext("2d");
    if (!from || !ctx) return;
    const to = point(e);
    ctx.strokeStyle = tool === "eraser" ? "#ffffff" : ink;
    ctx.lineWidth = tool === "eraser" ? 36 : 5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    drawing.current = to;
  };
  const up = () => {
    drawing.current = null;
  };

  const clear = () => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
  };

  const download = () => {
    const url = ref.current?.toDataURL("image/png");
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = "ilm-mate-doska.png";
    a.click();
  };

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-elev">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2.5 py-2">
        <ToolButton active={tool === "pen"} onClick={() => setTool("pen")} label="Qalam">
          <Pen className="size-4" />
        </ToolButton>
        {INKS.map((c) => (
          <button
            key={c.id}
            onClick={() => {
              setInk(c.color);
              setTool("pen");
            }}
            aria-label={c.label}
            className={cn("grid size-8 place-items-center rounded-md hover:bg-subtle", tool === "pen" && ink === c.color && "bg-subtle")}
          >
            <span
              className="size-4 rounded-full ring-1 ring-line-strong"
              style={{ background: c.color, boxShadow: tool === "pen" && ink === c.color ? "0 0 0 2px var(--elev), 0 0 0 3.5px var(--fg)" : undefined }}
            />
          </button>
        ))}
        <ToolButton active={tool === "eraser"} onClick={() => setTool("eraser")} label="O‘chirg‘ich">
          <Eraser className="size-4" />
        </ToolButton>
        <ToolButton onClick={clear} label="Tozalash">
          <Trash2 className="size-4" />
        </ToolButton>
        <button
          onClick={download}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-fg-muted hover:bg-subtle hover:text-fg"
        >
          <Download className="size-3.5" /> PNG yuklab olish
        </button>
      </div>
      <canvas
        ref={ref}
        width={W}
        height={H}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className={cn("block aspect-[16/10] w-full touch-none bg-white", tool === "eraser" ? "cursor-cell" : "cursor-crosshair")}
        aria-label="Doska"
      />
    </div>
  );
}

function ToolButton({ active, onClick, label, children }: { active?: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn("grid size-8 place-items-center rounded-md transition-colors", active ? "bg-subtle text-fg" : "text-fg-muted hover:bg-subtle hover:text-fg")}
    >
      {children}
    </button>
  );
}
