# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Primary (MVP and demo): **abituriyentlar**, 16–18 years old, preparing for DTM / milliy sertifikat. They study alone, mostly on a phone, often on slow mobile internet, frequently outside Tashkent. Motivation fades without competition; ranking against peers is what brings them back.

Secondary (later): school students (5–11 sinf), SAT/IELTS/CEFR candidates, olympiad students, university students, teachers and learning centers (B2B).

## Product Purpose
Ilm-Mate is a learning platform where students play real-time quiz duels in any subject, earn a per-subject skill rating, review every duel together with their opponent, generate tests from their own materials with AI, and study together in live rooms. Success: a student finishes a first duel within 2 minutes of arriving, comes back for the rating, and leaves every duel having understood their mistakes.

Context: AKHU Hackathon, League 2, EdTech track, 24 hours. Judges check "does it actually work?" — the core chain (duel → result → review → rating) must be real; secondary modules may be design-only.

## Positioning
"Chess.com for learning": rated duels with open matchmaking across **all subjects** (not one exam), a **joint Duel Review** with the opponent after every game, and **duels built from your own source** (PDF → AI test → send to a friend). Uzbek-first, with local exams (DTM, milliy sertifikat). Competitors: prep-zone.uz (SAT-only duel, friend-only), SATashkent 1600.

## Operating Context
- Mobile-first; mobile bottom nav (Home, Play, Rooms, Notebook, Profile), desktop left sidebar.
- Interface languages: uz (Latin, default), ru, en. Uzbek uses ‘ ’ apostrophes (o‘, g‘). Cyrillic must render.
- Questions contain Markdown + LaTeX formulas (KaTeX).
- Duels are timed (Bullet 5×30s, Blitz 7×60s — the main mode, Rapid 10×90s, async daily).
- Live demo on stage: two team members duel on phone/laptop in Matematika Blitz; notebook PDF → test → QR to a judge.

## Capabilities and Constraints
- P0 (must work): auth, onboarding, quick match/bot duel, real-time Blitz duel with server timer, result with Glicko-2 rating change, Duel Review with AI "Tushuntir", profile (ratings + history), leaderboard, friends.
- P1: AI Notebook (PDF upload → AI test → "send as duel", QR link).
- P2 (design-only mockups): leagues, tournaments, streak, badges, rooms, practice/mistakes notebook, progress map, teacher panel.
- Stack: Next.js 16 + TypeScript + Tailwind v4 + shadcn/ui (base-nova), next-intl. Backend (Socket.IO + REST + Supabase) is built by a teammate; frontend runs on mock adapters until it is ready.
- Terminology: Duel, Rated/Unrated, Reyting (start 1200), RD, XP, Liga, Duel Review, Notebook, Study Room, Community, Host. Titles: Yangi boshlovchi (<1000), O‘rganuvchi, Bilimdon, Ekspert, Usta, Katta usta, Grossmeyster (2000+).
- Logo (user, 2026-12-02): green rounded "key" mark (darker bottom lip, like the chunky buttons) with a white open book made of two interlocked loops and a small crown on top, plus the "Ilm-Mate" rounded bold wordmark. Originals in `brand-source/`; app assets in `public/brand/` and `src/app/` (icon, apple-icon, favicon, opengraph-image). Use `Logo` / `LogoMark` / `Wordmark` from `src/components/brand/logo.tsx`.

## Brand Commitments
- Name: **Ilm-Mate**.
- Theme: dark or light both acceptable (user, 2026-12-01); the earlier dark-only pin is lifted.
- Craft-bar references named by the user: **Duolingo / Brilliant** (lively, illustrated, game-like but high quality) and **Chess.com / Lichess** (competitive, rating-driven). They set the quality bar, not the visual world.
- **Chosen direction (user, 2026-12-01, final): Notion/Linear structure + chess.com competitiveness.** Serious, suitable equally for adults and teenagers: dense app shell with sidebar, neutral graphite, small radii, hairlines, one green accent, numbers (rating, score, time) as the hero. Rejected: Duolingo-style (childish), Brilliant-style (still childish).
- **Visual refinement (user, 2026-12-01): "sayt dizaynini chess.com ga o'xshatib ishla"** — chess.com look and feel (warm dark grays, chunky green buttons, bold type, dark sidebar). Do not copy chess.com logo, name, or chess-piece iconography.
- Scope (user): the **whole site** from PRD §9.1 must work with mock data, not just the duel.
- The user rejected generic "AI-looking" UI (dark + neon accent + rounded cards).
- Principles from PRD: accuracy over speed; skill (rating) and effort (XP, league) measured separately; every activity leads to learning; safety first (many users are minors).

## Evidence on Hand
- PRD: `EdTech_Duel_Platformasi_PRD.pdf` (33 pages, the team's spec).
- **No real user numbers, survey results, testimonials or press.** Do not fabricate statistics, user counts or reviews on the landing page or pitch; show how the product works instead.

## Product Principles
1. The duel is the heart; every screen should lead into or out of a duel within one tap.
2. Rating is earned, never bought; numbers are always honest and explained.
3. Every mistake becomes a lesson (review, explanation, mistakes notebook).
4. Works on a cheap phone on slow internet.
5. Safe by default for minors.

## Accessibility & Inclusion
Minors are the main audience. Readable on small screens in bright sunlight and at night; correct/incorrect states must not rely on color alone (icons + text); respect reduced motion.
