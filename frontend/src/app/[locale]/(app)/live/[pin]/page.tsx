"use client";

import { use } from "react";
import { LiveQuizScreen } from "@/components/live/live-quiz";

export default function LiveSessionPage({ params }: { params: Promise<{ pin: string }> }) {
  const { pin } = use(params);
  return <LiveQuizScreen pin={pin} />;
}
