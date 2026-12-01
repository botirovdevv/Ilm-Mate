import { Globe, Lock, Users } from "lucide-react";
import type { Notebook } from "@/mocks/db/world";

export const VISIBILITY: Record<Notebook["visibility"], { label: string; icon: typeof Lock; tone: "neutral" | "info" | "brand" }> = {
  private: { label: "Shaxsiy", icon: Lock, tone: "neutral" },
  friends: { label: "Do‘stlarga", icon: Users, tone: "info" },
  public: { label: "Ochiq", icon: Globe, tone: "brand" },
};
