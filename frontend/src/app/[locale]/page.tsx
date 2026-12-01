"use client";

import { MotionConfig } from "motion/react";
import { MktShell } from "@/components/marketing/ui";
import { MktNav } from "@/components/marketing/nav";
import { Hero } from "@/components/marketing/hero";
import { Why } from "@/components/marketing/why";
import { How } from "@/components/marketing/how";
import { DuelSection } from "@/components/marketing/duel-section";
import { ReportSection } from "@/components/marketing/report-section";
import { Faq, FinalCta, Footer } from "@/components/marketing/closing";

export default function LandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <MktShell>
        <div id="top" />
        <MktNav />
        <main>
          <Hero />
          <Why />
          <How />
          <DuelSection />
          <ReportSection />
          <Faq />
          <FinalCta />
        </main>
        <Footer />
      </MktShell>
    </MotionConfig>
  );
}
