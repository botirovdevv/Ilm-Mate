import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** The app's button: chunky keys with a darker bottom edge (chess.com feel). */
export const pressKey = cva(
  [
    "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold",
    "transition-[background-color,border-color,color,transform,box-shadow] duration-100 ease-out",
    "active:translate-y-[2px]",
    "disabled:pointer-events-none disabled:opacity-45",
    "[&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      tone: {
        primary:
          "bg-brand text-brand-fg shadow-[0_3px_0_var(--brand-lip)] hover:bg-brand-hover active:shadow-[0_1px_0_var(--brand-lip)] [text-shadow:0_1px_0_rgb(0_0_0/0.18)]",
        plain:
          "bg-key text-fg shadow-[0_3px_0_var(--key-lip)] hover:brightness-110 active:shadow-[0_1px_0_var(--key-lip)]",
        subtle: "bg-subtle text-fg hover:bg-line",
        ghost: "text-fg-muted hover:bg-subtle hover:text-fg",
        danger: "bg-bad text-white hover:opacity-90",
        ink: "bg-fg text-canvas hover:opacity-90",
      },
      size: {
        sm: "h-8 px-3 text-[13px]",
        md: "h-9 px-4 text-[14px]",
        lg: "h-11 px-5 text-[15px]",
        xl: "h-14 px-6 text-[18px] font-bold",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { tone: "primary", size: "md" },
  },
);

export type PressKeyProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof pressKey>;

export function PressKey({ className, tone, size, block, ...props }: PressKeyProps) {
  return <button className={cn(pressKey({ tone, size, block }), className)} {...props} />;
}
