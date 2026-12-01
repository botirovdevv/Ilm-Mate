import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { cn } from "@/lib/utils";

/** Renders question stems / options / explanations (Markdown + LaTeX). */
export function MathText({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("math-text [&_p]:m-0 [&_p+p]:mt-2", className)}>
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[rehypeKatex]}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
