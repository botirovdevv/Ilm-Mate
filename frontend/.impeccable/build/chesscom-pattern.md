# Ilm-Mate page pattern — "like chess.com, less information, mobile-first"

User (2026-12-01): "chess comga yanada yaqinroq qil, har bir sahifada ma'lumotlarni juda ko'p qilib yuborma, 70–80% userlar telefon orqali kirishadi."
Reference screens: chess.com /home, /play/online, /member/<name>.

## Rules for every page
1. **One primary action per screen.** One big green key (`pressKey({ tone: "primary", size: "xl", block: true })`, often `h-14`/`h-16 text-[20px]`). Secondary actions are big grey keys (`tone: "plain"`, `size: "lg"`, full width, icon + bold label, stacked) — like chess.com "Play Bots / Play a Friend / Tournaments".
2. **Little text.** No page descriptions/subtitles under titles, no helper paragraphs, no explanatory callouts. Labels are 1–3 words. Prefer numbers + icons over sentences. Delete anything a user wouldn't miss.
3. **Big blocks, few of them.** A screen shows at most ~3–4 cards above the fold on a phone. Cards: `rounded-lg bg-elev` (no border), padding 16–20px, bold 15–17px heading inside the card. Lists inside cards: rows `px-4 py-3`, hover `hover:bg-black/15`, no column header rows unless it is a real data table.
4. **Hide secondary content behind tabs** (chess.com profile: Overview / Games / Stats / Friends / Awards / Clubs). Use `Tabs` from `src/components/kit` — default tab shows the essentials only.
5. **Mobile first (390px).** Single column by default; add a right column only at `lg:`. Touch targets ≥ 44px. No horizontal scroll. Tables collapse to rows on mobile (hide secondary columns with `hidden sm:table-cell` or render as list rows).
6. **Page title:** use `PageHeader` with `title` only (no `description`), or a chess.com-style identity row. Keep header actions to one button max.
7. **Empty states**: one line + one green button (chess.com "You don't have active daily games. [Play]").
8. Visual tokens unchanged (warm dark chess.com palette): bg-canvas, bg-elev, bg-subtle, text-fg / fg-muted / fg-faint, brand (green), ok/bad/opp/info + -tint, `tabular` for numbers, colored lucide icons (`style={{ color }}`), bold type. No emoji icons, no gradient text, no side-stripe borders, no nested cards.
9. Keep every existing feature reachable (move it into a tab, a "Ko‘proq" disclosure, or a Modal) — simplify the presentation, do not delete functionality or data wiring.
10. All copy Uzbek Latin with ‘ (o‘, g‘).

## Reference implementations (match these)
- `src/app/[locale]/(app)/home/page.tsx` — play panel + rating card + short lists.
- `src/app/[locale]/(app)/play/page.tsx` — chess.com /play/online: mode select, big Start, stacked grey keys.
- `src/app/[locale]/(app)/profile/[username]/page.tsx` — chess.com member page: header card + tabs + rating cards with sparkline.
