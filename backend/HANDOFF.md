# Backend handoff — status and next steps

Last updated: 2026-12-01. Read `CLAUDE.md` first (stack, commands, rules, endpoints).

## Start here (new backend developer)
1. Set up and run both servers: see the root `README.md` (backend `.env` from `.env.example`, `pnpm db:push && pnpm db:seed`, `pnpm dev`; frontend `.env.local` with `NEXT_PUBLIC_USE_MOCK=0`).
2. Confirm it works: `pnpm smoke` (backend) and a bot duel in the browser at `/uz/duel/live?subject=math&mode=blitz&rated=0&bot=1`.
3. Before pushing: `pnpm typecheck` and the contract diff from `CLAUDE.md` rule 2.
4. Pick the next task from **Not done yet** below. The core chain (duel → result → review) is already working end to end.

**Suggested next task:** friends on the real API (`useFriends`, `sendFriendRequest`, … in `frontend/src/lib/api/index.ts` → `/api/friends*`), then review comments and reports. Follow the pattern in `frontend/src/lib/api/server.ts`.

## Done and verified
- PostgreSQL schema (11 tables) + idempotent seed: 34 questions (4 subjects), 12 demo users, 4 bot users, ratings for every subject × mode.
- Dev auth (JWT), REST: profile/ratings, duel history, full duel record for Review, leaderboard (region/friends scopes), friends, review comments, reports.
- Real-time duels over Socket.IO, server-authoritative:
  - matchmaking window ±75 → ±400, bot fallback after 25 s, `vsBot` for an instant bot game;
  - question picking by average rating, easy → hard, max 3 per topic, avoids questions seen in 30 days;
  - Bullet scoring (100 + speed bonus) and Blitz/Rapid scoring with "Ishonchim komil" ±0.5 (2 per duel);
  - winner rules (points → time on correct answers → draw if < 2 s), resign, tab-switch counter;
  - Glicko-2 update + rating history + XP + question answer counters in one transaction;
  - refresh/reconnect re-sync (`queue.join` during a live duel resends `match.found` + current question).
- AI endpoints with OpenAI and offline fallbacks (`/ai/explain`, `/ai/quiz`).
- `pnpm smoke` passes: two users matched, 7 questions, ratings 1386→1364 / 1412→1434, record readable via REST.

## Not done yet (priority order)
1. **Frontend integration** (the frontend still runs on its mock layer):
   - A transport already exists: `frontend/src/lib/realtime/socket.ts` (`SocketDuelTransport`) and the factory `frontend/src/lib/realtime/index.ts` picks it when `NEXT_PUBLIC_USE_MOCK=0` and `NEXT_PUBLIC_SOCKET_URL` are set. It needs the JWT: pass `token` from a login.
   - Add a frontend auth step: call `POST /api/auth/dev-login`, store `token` + user (e.g. extend `frontend/src/lib/stores/session-store.ts`).
   - `frontend/src/app/[locale]/duel/live/page.tsx` sends `queue.join`; add `vsBot: true` when the URL has `bot=1`.
   - Result/Review read `getDuelRecord()` from localStorage (`frontend/src/lib/realtime/duel-records.ts`); in real mode fetch `GET /api/duels/:id` instead.
   - ~~Profile/leaderboard/home hooks~~ done (see progress below). Still mock: friends, messages, comments, reports, notebooks, rooms, etc.
   - Backend gaps the UI shows as zeros: weekly XP / weekly rating growth (leaderboard "Haftalik" tab falls back to all-time order), leagues, online presence.
2. **Real login** (PRD §2.2): Telegram Login Widget, phone OTP, Google → issue the same JWT.
3. **Persistence of the rest of the product** (currently only in the frontend mock DB): messages, notebooks (+ file upload, pgvector RAG per PRD §6.7), rooms (+ LiveKit), communities, leagues/XP weeks, tournaments, notifications, teacher classes/assignments, moderation queue.
4. **Scale-out**: matchmaker queue and `activeDuels` are in-memory → move to Redis if running more than one instance.
5. ~~Anti-cheat signals~~ — done (see "Anti-cheat" below). Follow-ups: a moderator view listing `duel_players.suspicious = true`, tuning thresholds on real data, and acting on repeat flags (e.g. exclude from leaderboard).
6. Daily (async) duels, rematch (`rematch.request`), friend challenges via link (`/d/:code`).

## Deployment notes (Oracle Cloud VM planned)
- Node 20+ and PostgreSQL on the VM; run `pnpm build && pnpm start` under PM2 (or systemd).
- Put Nginx in front with HTTPS (needed: the Vercel frontend is HTTPS, browsers block ws:// from https pages). Proxy both `/api` and `/socket.io` (WebSocket upgrade headers).
- Env: `DATABASE_URL`, `JWT_SECRET` (long random), `CORS_ORIGIN=https://<vercel-domain>`, `OPENAI_API_KEY` (optional).
- Frontend env on Vercel: `NEXT_PUBLIC_USE_MOCK=0`, `NEXT_PUBLIC_SOCKET_URL=https://<api-domain>`, `NEXT_PUBLIC_API_URL=https://<api-domain>/api`.

## Frontend integration — progress (2026-12-01, end of session)
- Added `frontend/src/lib/backend.ts` (dev-login → JWT cached in localStorage, `apiGet`/`apiPost`).
- Duel page connects with the JWT and sends `vsBot` when the URL has `bot=1` (all "Bot bilan" links now add it).
- Result/Review use `fetchDuelRecord()` → local record or `GET /api/duels/:id`.
- Enable real mode: `frontend/.env.local` = `NEXT_PUBLIC_USE_MOCK=0`, `NEXT_PUBLIC_SOCKET_URL=http://localhost:4000`, `NEXT_PUBLIC_API_URL=http://localhost:4000/api`, then restart `pnpm dev`.
- Verified in a browser end-to-end (2026-12-01, headless Chrome at 390px): `/uz/duel/live?subject=math&mode=blitz&rated=0&bot=1` → dev-login → bot match (bot_madina) → 7 questions → result → review. Result/Review load from `GET /api/duels/:id` (also in a fresh browser with no local record). Duel stored unrated with 14 answers. No console errors or failed requests.
- ~~Known gap: header rating from mock session store~~ fixed: on app start (real mode) `AppProviders` prefetches `GET /api/me`, which copies the server math/blitz rating, name, xp and streak into the session store.
- `/d/[code]` "Qabul qilish" currently starts a bot game (friend link matching is not implemented on the backend).
- Profile/home/leaderboard use the real API (2026-12-01): `frontend/src/lib/api/server.ts` has `useMeServer`, `useUserServer`, `useDuelHistoryServer`, `useLeaderboardServer` (TanStack Query + `apiGet`), mapping `/me`, `/users/:username`, `/users/:username/duels`, `/leaderboard` to the existing `MockUser` / `DuelRecord` shapes. `lib/api/index.ts` picks server or mock implementations once at module load (`USE_BACKEND`), so hook names and screens are unchanged and `NEXT_PUBLIC_USE_MOCK=1` behaves as before. Ratings shown are the **blitz** mode (`DISPLAY_MODE`). Concurrent first-load requests share one dev-login.
- Verified (headless Chrome, 390px, fresh profile): `/uz/home`, `/uz/profile/me`, `/uz/profile/jahongir80`, `/uz/leaderboard` render server data (header 1412 = server math/blitz for aziz_dtm), one dev-login, no console errors or failed requests. `pnpm smoke` passes.
- Limitations: another user's profile shows only duels against you (the hook reads your history); the profile page briefly shows "Foydalanuvchi topilmadi" while `/users/:username` loads.

## Anti-cheat (PRD §4.11) — done 2026-12-01
- `src/realtime/anticheat.ts` → `assessPlayer()` runs once per player in `Duel.finish()` (bots are never flagged). It only flags; outcome and rating are unchanged.
- Reasons (`IntegrityReason` in the contract):
  - `fast_correct` — ≥ 3 correct answers (and ≥ 50 % of correct ones) faster than the plausible minimum: max(1.2 s, min(read time of stem + options at 40 chars/s, 15 % of the question's `avgTimeSec`)).
  - `accuracy_vs_rating` — ≥ 5 answered, correct count is ≥ 2.5 σ above the Elo expectation (player rating vs `difficultyRating`) and the median correct time is < 40 % of the question average.
  - `tab_switches` — ≥ 3 focus losses, or ≥ 2 with ≥ 85 % accuracy.
  - Thresholds live in the `ANTICHEAT` constant.
- Persisted: `duel_players.suspicious` (bool) + `duel_players.suspicion_reasons` (jsonb string[]). Apply with `pnpm db:push`.
- Contract: optional `DuelEndPayload.integrity = { me, opponent }` of `IntegrityFlag { suspicious, reasons }` (mirrored in the frontend). Sent in `duel.end` and in `end` of `GET /api/duels/:id`.
- Frontend: Result page shows a small "flagged for review" badge when either side is flagged (i18n keys `result.flaggedMe` / `result.flaggedOpponent`).
- `pnpm smoke` now also checks that the REST record includes `end.integrity`.
