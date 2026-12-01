# Backend handoff — status and next steps

Last updated: 2026-12-01. Read `CLAUDE.md` first (stack, commands, rules, endpoints).

## Start here (new backend developer)
1. Set up and run both servers: see the root `README.md` (backend `.env` from `.env.example`, `pnpm db:push && pnpm db:seed`, `pnpm dev`; frontend `.env.local` with `NEXT_PUBLIC_USE_MOCK=0`).
2. Confirm it works: `pnpm smoke` (backend) and a bot duel in the browser at `/uz/duel/live?subject=math&mode=blitz&rated=0&bot=1`.
3. Before pushing: `pnpm typecheck` and the contract diff from `CLAUDE.md` rule 2.
4. Pick the next task from **Not done yet** below. The core chain (duel → result → review) is already working end to end.

**Suggested next task:** replace the frontend mock hooks in `frontend/src/lib/api/index.ts` (profile, home, leaderboard) with `fetch` calls via `apiGet` from `frontend/src/lib/backend.ts`. Keep the hook names. The REST endpoints already exist. This also fixes the header rating (see "Known gap" at the end).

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
   - Profile/leaderboard/home read mock hooks in `frontend/src/lib/api/index.ts`; swap their implementations for `fetch` calls to the endpoints above (keep hook names so screens don't change).
2. **Real login** (PRD §2.2): Telegram Login Widget, phone OTP, Google → issue the same JWT.
3. **Persistence of the rest of the product** (currently only in the frontend mock DB): messages, notebooks (+ file upload, pgvector RAG per PRD §6.7), rooms (+ LiveKit), communities, leagues/XP weeks, tournaments, notifications, teacher classes/assignments, moderation queue.
4. **Scale-out**: matchmaker queue and `activeDuels` are in-memory → move to Redis if running more than one instance.
5. **Anti-cheat signals** (PRD §4.11): tab switches are stored; add the statistical checks and the "suspicious" flag on results.
6. Daily (async) duels. (Rematch and friend links are done — see below.)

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
- Known gap: the header rating comes from the mock session store (1386) until the first `duel.end`; the server rating (e.g. 1368) is not loaded on login. Fixing it belongs with the "profile/home → real API" task.
- Profile/home/leaderboard still use the mock hooks in `frontend/src/lib/api/index.ts`.

## Rematch + friend challenge links (2026-12-01)
- **Rematch** (`src/realtime/rematch.ts`): finished duels are kept in memory for 2 min (`finishedDuels` in `duel.ts`). `rematch.request {duelId}` → opponent gets `rematch.offered`; `rematch.accept` / both requesting starts a new duel (seats swapped, same subject/mode/rated); `rematch.decline` → requester gets `rematch.declined`. Vs a bot the bot accepts at once. Offers expire with the window. `Duel.launch()` is now the single way to create a duel (matchmaker, rematch, challenges); `startingUsers` guards double starts.
- **Friend links** (`src/realtime/challenges.ts`, table `challenges` — run `pnpm db:push`): `POST /api/challenges` returns a 6-char code (1 h TTL, single use). The creator sends `challenge.wait`, the friend `challenge.accept`; the code is claimed with an atomic `UPDATE … WHERE status='open'`. Errors via `challenge.error` (not_found / expired / used / cancelled / own / not_owner / host_offline / busy). Requires the creator to be on the waiting screen (in-memory, so single instance only — move to Redis with the matchmaker).
- **Frontend**: Play → "Do‘st bilan" creates the server challenge (real mode) and offers "Do‘stni kutish" (`/duel/live?challenge=CODE&host=1`). `/d/[code]` loads `GET /api/challenges/:code` and shows expired/used/not-found states; "Qabul qilish" → `/duel/live?challenge=CODE`. Result page uses `useRematch()` (`frontend/src/lib/realtime/rematch.ts`): its own socket for offers; on `match.found` it jumps to the live page, whose `queue.join` re-syncs the new duel. Mock mode is unchanged (rematch button and `/d/` link start a bot duel).
- **Verified**: `pnpm smoke` and `pnpm smoke:social` (21 checks: link duel between two users, used/expired/unknown/own/host-offline codes, rematch decline then accept, second rematch rejected, bot rematch) pass; both packages typecheck. Browser e2e (two headless Chrome contexts, 390px): A waits on the link, B accepts on `/d/CODE` → same duel → result → A "Revansh", B sees the offer and accepts → both in the new duel → result; used and unknown codes show their messages.
- Not done: inviting a specific friend from the friend list still uses the mock `sendMessage`; it could send the `/d/:code` link through real messages once messages are persisted.
