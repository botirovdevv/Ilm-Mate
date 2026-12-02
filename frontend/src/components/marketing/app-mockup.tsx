"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { Pause, Play } from "lucide-react";
import { useStore } from "zustand";
import HomePage from "@/app/[locale]/(app)/home/page";
import { AppSidebar } from "@/components/shell/app-sidebar";
import { MobileTabBar, MobileTopBar } from "@/components/shell/mobile-nav";
import { DuelView } from "@/components/game/duel-view";
import { DuelResultCard } from "@/components/game/duel-result-card";
import { createDuelStore, DuelStoreContext, type DuelStore } from "@/lib/stores/duel-store";
import { useSession } from "@/lib/stores/session-store";
import type { DuelTransport } from "@/lib/realtime";
import type { PlayerSummary, PublicQuestion } from "@/lib/types/domain";
import { MATH_QUESTIONS } from "@/mocks/questions";
import { EASE, useHydrated } from "./motion";
import { useMktDark } from "./ui";

/*
 * The real Ilm-Mate screens — AppSidebar + HomePage, the live DuelView and the result card — rendered
 * at app size (1280×760 on desktop, 390×760 on phones) and scaled into a browser frame. The duel runs
 * on its own store copy, so nothing here touches a real duel.
 */

type Scene = "home" | "duel" | "result";
type Target = "start" | "rest" | "option" | "confirm";
interface Step {
  scene: Scene;
  ms: number;
  cursor: Target;
  click?: boolean;
  /** what happens to the demo duel store when this step starts */
  duel?: "question" | "select" | "submit" | "opponent" | "reveal";
}

const STEPS: Step[] = [
  { scene: "home", ms: 1100, cursor: "rest" },
  { scene: "home", ms: 800, cursor: "start" },
  // the duel is seeded on the click, so its first frame is ready when the scene switches
  { scene: "home", ms: 350, cursor: "start", click: true, duel: "question" },
  { scene: "duel", ms: 1000, cursor: "rest" },
  { scene: "duel", ms: 700, cursor: "option" },
  { scene: "duel", ms: 500, cursor: "option", click: true, duel: "select" },
  { scene: "duel", ms: 700, cursor: "confirm" },
  { scene: "duel", ms: 600, cursor: "confirm", click: true, duel: "submit" },
  { scene: "duel", ms: 700, cursor: "rest", duel: "opponent" },
  { scene: "duel", ms: 1900, cursor: "rest", duel: "reveal" },
  { scene: "result", ms: 3200, cursor: "rest" },
];

const SOURCE = MATH_QUESTIONS.find((q) => q.id === "m1") ?? MATH_QUESTIONS[0];
const QUESTION: PublicQuestion = {
  id: SOURCE.id,
  type: SOURCE.type,
  stem: SOURCE.stem,
  options: SOURCE.options,
  topic: SOURCE.topic,
  difficultyLabel: SOURCE.difficultyLabel,
};
const CORRECT = SOURCE.correctAnswer[0];
const OPP_PICK = SOURCE.options.find((o) => o.text === "$6$")?.id ?? SOURCE.options.find((o) => o.id !== CORRECT)!.id;
const OPPONENT: PlayerSummary = { id: "demo-madina", username: "madina", name: "Madina", avatarColor: "#9b6bf2", rating: 1402, rd: 80 };
const NO_TRANSPORT = { current: null } as React.RefObject<DuelTransport | null>;

const subscribeLg = (cb: () => void) => {
  const mq = window.matchMedia("(min-width: 1024px)");
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
};
const readLg = () => window.matchMedia("(min-width: 1024px)").matches;

/** The demo duel starts on its last question at 3 : 3. */
function seedDuel(store: DuelStore, me: PlayerSummary) {
  const s = store.getState();
  s.onMatch({ duelId: "demo", mode: "blitz", subjectId: "math", rated: true, totalQuestions: 7, me, opponent: OPPONENT });
  s.onQuestion(6, QUESTION, Date.now() + 60_000, Date.now());
  store.setState({
    score: { me: 3, opponent: 3 },
    pips: {
      me: ["correct", "correct", "wrong", "correct", "wrong", "correct", "pending"],
      opponent: ["correct", "wrong", "correct", "correct", "wrong", "correct", "pending"],
    },
  });
}

export function AppMockup() {
  const frame = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const inView = useInView(frame, { amount: 0.3 });
  const hydrated = useHydrated();
  const prefersReduced = useReducedMotion();
  const live = hydrated && !prefersReduced;
  const dark = useMktDark();
  const lg = useSyncExternalStore(subscribeLg, readLg, () => true);
  const W = lg ? 1280 : 390;
  const H = 760;

  const user = useSession((s) => s.user);
  const store = useMemo(() => createDuelStore(), []);
  const seeded = useStore(store, (s) => s.match !== null);
  const [i, setI] = useState(0);
  // Loops while visible; the visitor can pause it (WCAG 2.2.2). Hover no longer pauses it.
  const [paused, setPaused] = useState(false);
  const [scale, setScale] = useState(0);
  const [cursor, setCursor] = useState({ x: 0, y: 0, ready: false });

  const step = STEPS[live ? i % STEPS.length : 0];
  const round = live ? Math.floor(i / STEPS.length) : 0;
  const before = user.rating + round * 14; // each round continues the story

  // Fit the app canvas to the frame.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / W);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W]);

  // Advance the script.
  useEffect(() => {
    if (!live || !inView || paused) return;
    const id = setTimeout(() => setI((n) => n + 1), STEPS[i % STEPS.length].ms);
    return () => clearTimeout(id);
  }, [i, live, inView, paused]);

  // Drive the demo duel store.
  useEffect(() => {
    const s = store.getState();
    switch (step.duel) {
      case "question":
        seedDuel(store, { ...user, rating: before });
        break;
      case "select":
        s.select(CORRECT);
        break;
      case "submit":
        s.markSubmitted();
        break;
      case "opponent":
        s.onOpponentAnswered({ index: 6 });
        break;
      case "reveal":
        s.onResult({
          index: 6,
          correctAnswer: [CORRECT],
          me: { answer: [CORRECT], isCorrect: true, timeMs: 6400, confident: false, points: 1 },
          opponent: { answer: [OPP_PICK], isCorrect: false, timeMs: 8100, confident: false, points: 0 },
          score: { me: 4, opponent: 3 },
        });
        break;
    }
    // Only the step index drives the script.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i]);

  // Move the cursor to the real element it is about to press.
  useLayoutEffect(() => {
    if (!live || !scale) return;
    const vp = viewport.current?.getBoundingClientRect();
    const root = canvas.current;
    if (!vp || !root) return;
    let el: Element | undefined;
    if (step.cursor === "start") el = [...root.querySelectorAll("a")].find((a) => a.textContent?.trim() === "Boshlash");
    if (step.cursor === "option") el = root.querySelectorAll('[role="radio"]')[CORRECT.charCodeAt(0) - 97];
    if (step.cursor === "confirm") el = [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Tasdiqlash");
    if (!el) {
      setCursor((c) => ({ ...c, x: vp.width * 0.62, y: vp.height * 0.78, ready: true }));
      return;
    }
    const r = el.getBoundingClientRect();
    setCursor({ x: r.left - vp.left + r.width * 0.55, y: r.top - vp.top + r.height * 0.55, ready: true });
  }, [step, live, scale, i]);

  const appShell = (content: React.ReactNode) => (
    <div className="flex h-full bg-canvas [&_aside]:!h-full">
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileTopBar />
        <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">{content}</main>
      </div>
      <MobileTabBar />
    </div>
  );

  return (
    <figure
      ref={frame}
      className="overflow-hidden rounded-[22px] border border-m-line bg-m-card shadow-m-lg"
      aria-label="Ilm-Mate ilovasi: bosh sahifa, duel va natija"
    >
      <div className="flex h-10 items-center gap-2 border-b border-m-line pl-4 pr-2">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" aria-hidden />
        <span className="size-2.5 rounded-full bg-[#febc2e]" aria-hidden />
        <span className="size-2.5 rounded-full bg-[#28c840]" aria-hidden />
        {live && (
          <button
            type="button"
            onClick={() => setPaused((v) => !v)}
            aria-label={paused ? "Namoyishni davom ettirish" : "Namoyishni to‘xtatish"}
            className="ml-auto grid size-8 place-items-center rounded-full text-m-muted transition-colors hover:bg-m-sunk hover:text-m-ink"
          >
            {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          </button>
        )}
      </div>
      <div ref={viewport} className="relative overflow-hidden" style={{ aspectRatio: `${W} / ${H}` }} aria-hidden>
        {scale > 0 && (
          <div
            ref={canvas}
            inert
            data-theme={dark ? "dark" : "light"}
            className="absolute left-0 top-0 overflow-hidden bg-canvas text-fg"
            style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "0 0", fontSize: 14 }}
          >
            <div key={`${step.scene}-${round}`} className={live ? "m-scene-in h-full" : "h-full"}>
              {step.scene === "home" && appShell(<HomePage />)}
              {step.scene === "duel" && seeded && (
                <DuelStoreContext.Provider value={store}>
                  <div className="mkt-duel mx-auto flex h-full w-full max-w-xl flex-col bg-canvas lg:max-w-6xl">
                    <DuelView transport={NO_TRANSPORT} mode="blitz" />
                  </div>
                </DuelStoreContext.Provider>
              )}
              {step.scene === "result" &&
                appShell(
                  <DuelResultCard
                    outcome="win"
                    me={user}
                    opponent={OPPONENT}
                    score={{ me: 4, opponent: 3 }}
                    rated
                    rating={{ before, after: before + 14, delta: 14 }}
                    accuracy={71}
                    avg={8.4}
                    xp={10}
                    reviewHref="/register"
                    rematchHref="/register"
                    animateRating={live}
                  />,
                )}
            </div>
          </div>
        )}

        {live && cursor.ready && (
          <motion.div
            className="pointer-events-none absolute left-0 top-0 z-20"
            initial={false}
            animate={{ x: cursor.x, y: cursor.y, scale: step.click ? 0.82 : 1 }}
            transition={{ x: { duration: 0.6, ease: EASE }, y: { duration: 0.6, ease: EASE }, scale: { duration: 0.15 } }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" className="drop-shadow-[0_2px_4px_rgb(0_0_0/0.3)]">
              <path d="M4 2l16 9.5-7 1.6-3.6 6.9L4 2z" fill="#1d1d1f" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
          </motion.div>
        )}
      </div>
    </figure>
  );
}
