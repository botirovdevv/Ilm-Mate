# Backend handoff — status and next steps

Last updated: 2026-12-02. Read `CLAUDE.md` first (stack, commands, rules, endpoints).

## Start here (new backend developer)
1. Set up and run both servers: see the root `README.md` (backend `.env` from `.env.example`, `pnpm db:push && pnpm db:seed`, `pnpm dev`; frontend `.env.local` with `NEXT_PUBLIC_USE_MOCK=0`).
2. Confirm it works: `pnpm smoke` (backend) and a bot duel in the browser at `/uz/duel/live?subject=math&mode=blitz&rated=0&bot=1`.
3. Before pushing: `pnpm typecheck` and the contract diff from `CLAUDE.md` rule 2.
4. Pick the next task from **Not done yet** below. The core chain (duel → result → review) is already working end to end.

**Suggested next task:** review comments and reports on the real API (`useComments`/`addComment`/`report` in `frontend/src/lib/api/index.ts` → `/api/duels/:id/comments`, `/api/reports`), following the server/mock split in `frontend/src/lib/api/server.ts` and `social-server.ts`. Friends, messages and notifications are done (see "Social layer" below).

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
   - ~~Profile/leaderboard/home hooks~~ and ~~friends / messages / notifications~~ done (see below). Still mock: comments, reports, notebooks, rooms, the friends "Lenta" feed, etc.
   - Backend gaps the UI shows as zeros: weekly XP / weekly rating growth (leaderboard "Haftalik" tab falls back to all-time order), leagues, online presence.
2. ~~Real login~~ — done 2026-12-01, see "Real login" below. Remaining: real Eskiz account test, profile/settings UI to link more methods (the API already links when the request carries a JWT).
3. **Persistence of the rest of the product** (currently only in the frontend mock DB): notebooks (+ file upload, pgvector RAG per PRD §6.7), rooms (+ LiveKit), communities, leagues/XP weeks, tournaments, teacher classes/assignments, moderation queue. (~~messages, notifications~~ done.)
4. **Scale-out**: matchmaker queue and `activeDuels` are in-memory → move to Redis if running more than one instance.
5. ~~Anti-cheat signals~~ — done (see "Anti-cheat" below). Follow-ups: a moderator view listing `duel_players.suspicious = true`, tuning thresholds on real data, and acting on repeat flags (e.g. exclude from leaderboard).
6. ~~Daily (async) duels~~ — done 2026-12-02 (see "Daily duels" below). Rematch and friend links are done too.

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

## Real login (2026-12-01)
- Backend: `src/routes/auth.ts` + `src/login/*` (see `CLAUDE.md` → Auth). Schema: new `users` columns `telegram_id`, `google_sub`, `phone`, `email`, `username_set` and a `phone_otps` table → run `pnpm db:push` on every database.
- Frontend: `/login` (`frontend/src/app/[locale]/login/page.tsx`) shows Google (GIS button), Telegram (widget), phone OTP and, in development, a dev-login box. Each button shows only when its frontend env is set **and** `GET /api/auth/providers` says the backend can verify it. New users pick a username, then go to `/onboarding`; returning users go to `/home`. Mock mode (`NEXT_PUBLIC_USE_MOCK=1`) keeps the old click-through demo.
- `frontend/src/lib/backend.ts`: `loginWith()`, `requestPhoneCode()`, `chooseUsername()`, `setSession()`, `logout()`. `ensureLogin()` still dev-logins silently in development; in production builds it redirects to `/login` when there is no token.
- Public endpoints no longer leak private columns (`/users/:username`, `/friends` use `publicUser()`).
- Verified: `pnpm test:auth` (17 checks: Telegram hash with a fake bot token incl. tampering/expiry/wrong token; OTP request → resend limit → wrong code → right code → reuse blocked → 5-attempt lock; default ratings; username onboarding; Telegram login + linking to an existing account; dev-login), `pnpm smoke`, a forged RS256 Google token → 401, and the phone flow in a browser (code → username → /onboarding).
- Not verified (needs real credentials): a real Google sign-in, a real Telegram widget login, Eskiz SMS delivery (the adapter is an untested stub).

### Credentials the owner must provide
| Where | Key | How to get it |
|---|---|---|
| backend | `TELEGRAM_BOT_TOKEN` | @BotFather → `/newbot`; then `/setdomain` = the frontend domain (the widget does not work on `localhost`; use a tunnel/real domain) |
| frontend | `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | the same bot's username, without `@` |
| backend | `GOOGLE_CLIENT_ID` | Google Cloud Console → APIs & Services → Credentials → OAuth client ID (Web application); add the frontend origins (incl. `http://localhost:3000`) to "Authorized JavaScript origins" |
| frontend | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | the same client id |
| backend | `SMS_PROVIDER=eskiz`, `ESKIZ_EMAIL`, `ESKIZ_PASSWORD`, `ESKIZ_FROM` | eskiz.uz account; sender id (default `4546`) and an approved SMS template for "Ilm-Mate tasdiqlash kodi: <code>" |
| backend | `JWT_SECRET` | long random string (also keys the OTP hashes) |
Without Eskiz in production, phone login is hidden (console sender is dev only). Behind Nginx, consider `app.set("trust proxy", 1)` so the per-IP OTP limit sees real client IPs.

## Rematch + friend challenge links (2026-12-01)
- **Rematch** (`src/realtime/rematch.ts`): finished duels are kept in memory for 2 min (`finishedDuels` in `duel.ts`). `rematch.request {duelId}` → opponent gets `rematch.offered`; `rematch.accept` / both requesting starts a new duel (seats swapped, same subject/mode/rated); `rematch.decline` → requester gets `rematch.declined`. Vs a bot the bot accepts at once. Offers expire with the window. `Duel.launch()` is now the single way to create a duel (matchmaker, rematch, challenges); `startingUsers` guards double starts.
- **Friend links** (`src/realtime/challenges.ts`, table `challenges` — run `pnpm db:push`): `POST /api/challenges` returns a 6-char code (1 h TTL, single use). The creator sends `challenge.wait`, the friend `challenge.accept`; the code is claimed with an atomic `UPDATE … WHERE status='open'`. Errors via `challenge.error` (not_found / expired / used / cancelled / own / not_owner / host_offline / busy). Requires the creator to be on the waiting screen (in-memory, so single instance only — move to Redis with the matchmaker).
- **Frontend**: Play → "Do‘st bilan" creates the server challenge (real mode) and offers "Do‘stni kutish" (`/duel/live?challenge=CODE&host=1`). `/d/[code]` loads `GET /api/challenges/:code` and shows expired/used/not-found states; "Qabul qilish" → `/duel/live?challenge=CODE`. Result page uses `useRematch()` (`frontend/src/lib/realtime/rematch.ts`): its own socket for offers; on `match.found` it jumps to the live page, whose `queue.join` re-syncs the new duel. Mock mode is unchanged (rematch button and `/d/` link start a bot duel).
- **Verified**: `pnpm smoke` and `pnpm smoke:social` (21 checks: link duel between two users, used/expired/unknown/own/host-offline codes, rematch decline then accept, second rematch rejected, bot rematch) pass; both packages typecheck. Browser e2e (two headless Chrome contexts, 390px): A waits on the link, B accepts on `/d/CODE` → same duel → result → A "Revansh", B sees the offer and accepts → both in the new duel → result; used and unknown codes show their messages.
- ~~Not done: inviting a specific friend from the friend list~~ — done 2026-12-02: it sends the `/d/:code` link as a real message (see "Social layer").

## Daily (async) duels (2026-12-02)
- **Backend** `src/daily/daily.ts` + `src/routes/daily.ts` (`/api/daily`, endpoints in `CLAUDE.md`). New table `daily_seats` → run `pnpm db:push`. New env (optional): `DAILY_TURN_HOURS` (24), `DAILY_SEEK_BOT_HOURS` (12), `DAILY_SWEEP_MS` (60000).
- Flow: `POST /daily {subjectId, opponent?}` creates a duel vs a username (any user; a bot username plays its whole set at once) or joins / opens a random seek (same subject + rated, ±400 daily rating). Both seats get the same 10 questions and 24 h from joining. `POST /daily/:id/next` serves one question and starts its 90 s server timer (`served_at`); refresh returns the same question with the same deadline; an expired open question is recorded as a timeout. `POST /daily/:id/answer` scores with the live rules (1 per correct, ±0.5 "Ishonchim komil" ×2) but does not reveal correctness until the duel ends.
- Settling: when both seats are done, on resign, on any read of an overdue duel, and by the interval job `startDailyJobs()` (index.ts). Never opened a question before the deadline = forfeit (opponent wins, reason `timeout`; both = aborted `expired`); a late seat keeps what it answered, the rest scores 0. Resign before playing = decline (aborted, unrated). Winner rules = `decideOutcome()` (shared with live duels, now exported from `realtime/duel.ts` with `scoreAnswer`, `xpFor`). Glicko-2 on the separate `daily` rating pool (row created on first use), rating history, XP, question counters and `assessPlayer()` anti-cheat (incl. `focus-lost` tab switches) in one transaction. Row locks (`SELECT … FOR UPDATE` on the duel, then seats) make next/answer/settle/join safe to race.
- The finished duel is a normal `duels` + `duel_players` + `duel_answers` record, so `GET /duels/:id`, history and the Result/Review pages work unchanged (`GET /daily/:id/result` returns the same DuelRecord). Leaderboard accepts `mode=daily`.
- **Contract**: `DailyDuelInfo`, `DailyCreatePayload`, `DailyNextResponse`, `DailyAnswerResponse`, `DailyTurn`, `DailyStatus`; `DuelEndPayload.reason` gains `"timeout"` (both copies identical).
- **Frontend**: `/daily-duels` uses `components/game/daily-server.tsx` in real mode (list Joriy/Tugagan, "+" → create modal: subject, username or "Tasodifiy raqib", rated; play screen with server timer, "Ishonchim komil" toggle, decline/resign, tab-switch reporting; summary → Result when finished). REST helpers in `lib/api/daily.ts`. Mock mode (`NEXT_PUBLIC_USE_MOCK=1`) keeps the old local page. Result page shows the timeout reason and links back to daily duels instead of a live rematch for `mode: "daily"`.
- **Verified**: `pnpm smoke:daily` (47 checks: full rated duel incl. refresh, wrong/duplicate answers, per-question timeout, late answer, rating/history/XP, anti-cheat flag, Result record; expiry-job timeout win; partial late seat settled on read; both-expired abort, decline, resign; random seek join; stale seek → bot; bot by username), `pnpm smoke`, `pnpm smoke:social`, `pnpm test:auth`, both typechecks, contract diff. Browser (headless Chrome 390px, real mode): list → play 10 questions → "opponent hasn't played" summary → list shows 3/10; after the opponent played, `/duel/:id/result` renders with the "Kunlik duellar" key; no console errors.
- Not done: notifications when it's your turn / the duel ended (left for the notifications work — hook into `settle()` and the opponent finishing in `closeQuestion()`), a "remind" action (the mock bell button is not shown in real mode), friend-only restriction on challenges by username, seek rating window widening over time.

## Social layer: friends, direct messages, notifications (2026-12-02)
- **Schema** (run `pnpm db:push`): `conversations` (one row per user pair, `user_a < user_b`, per-side read markers `a_read_at`/`b_read_at`, `last_message_at`), `messages` (`kind` text/duel_invite, `challenge` jsonb), `notifications` (`kind`, rendered `text` + `href`, `actor_id`, `read_at`).
- **Backend**: `src/routes/social.ts` (friends moved here from api.ts + suggestions, block, messages, notifications, `/unread`), `src/social/messages.ts`, `src/social/notifications.ts`, `src/realtime/hub.ts` (`emitToUser`/`isOnline` for REST → socket pushes; `userRoom` now lives here). Endpoints and events: `CLAUDE.md`.
  - DMs only between accepted friends; 20 messages / 10 s per user (in memory). Unread = the other side's messages newer than my read marker. History uses a `(created_at, id)` cursor compared in SQL (µs precision).
  - Notifications are created by: friend request / accept, a `duel_invite` message (challenge link received), `Rematches` when the opponent is offline/busy or the offer expires (`rematch_missed`, once per duel+requester), and `Duel.finish()` (`duel_result`, stored already read if the player was connected at the end). Bots never get notifications.
  - Friend request to someone who already asked me accepts it. Block replaces the relation; the blocked side can't message or re-request, and its `GET /friends` hides the block; only the blocker's DELETE lifts it.
- **Contract** (`events.ts`, mirrored): `ChatChallenge`, `ChatMessage`, `MessagesReadPayload`, `NotificationKind`, `AppNotification`; server → client `message.new`, `message.read`, `notification.new`.
- **Frontend**: `frontend/src/lib/api/social-server.ts` holds the real implementations; `lib/api/index.ts` (and `restoreFriendship`/`markNotificationRead`/`unblockUser` in `lib/api/social.ts`) pick server or mock once at module load — same hook names. New hooks/functions (both modes): `useThread(userId)` (history + `loadOlder`), `useSuggestedUsers()`, `useUnreadCounts()`, `inviteToDuel(userId, {subjectId, mode, rated})`, `waitingPath(challenge)`. `userById()` now also resolves server users seen in social responses.
  - Shared `QueryClient` (`frontend/src/lib/query-client.ts`) so plain functions and socket handlers update caches. `components/shell/social-live.tsx` (mounted in the `(app)` layout) opens one Socket.IO connection per tab and keeps threads/thread/unread/notifications/friends in sync; friend/invite/rematch notifications show a toast with "Ochish".
  - Messages page: real history with "Oldingi xabarlar" paging; duel invites with a challenge render "Qabul qilish" → `/d/CODE` for the friend and "Kutish" → waiting page for the sender (or "Muddati o‘tgan"). Friends page: "Chaqirish" and Play → "Do‘st bilan" → friend "Chaqirish" send the challenge as a message and open the waiting screen. Suggestions come from `/friends/suggestions`. Sidebar/mobile badges use real unread counts (mock: computed from the mock DB).
  - My own messages are mapped to `from: ME_ID` (my id comes from the JWT `sub`), so the screens' "mine" checks are unchanged.
- **Verified**: `pnpm smoke:messages` (43 checks + 11 per-message sends: 403 before friendship, live friend_request/friend_accepted, 12 live messages + sender echo, unread counts, conversation list, 3-page history stitched in order, bad cursor 400, read receipts, invite with server-made and existing code, someone else's code 404, invite → link duel → duel_result for both, offline opponent → rematch_missed, notification paging + mark one/all read, block rules). `pnpm smoke`, `pnpm smoke:social`, `pnpm test:auth` pass; both packages typecheck; contract diff clean. Browser (headless Chrome, two contexts): B sees A's thread + unread dot, history, replies from the UI; A taps "Chaqirish" on the friends list → waiting screen; B gets the invite card live + toast, notifications list shows it, "Qabul qilish" → `/d/CODE` → both in the same duel. Mock mode (`NEXT_PUBLIC_USE_MOCK=1`): messages (incl. canned reply), friends, suggestions, notifications, play render with no backend calls and no console errors.
- **Not done / follow-ups**: "Undo" after removing a friend re-sends a request (the server can't restore a friendship one-sidedly). Invite cards don't know if the code was already used (the `/d/` page shows that). Sharing a question in chat is plain text. The friends "Lenta" feed, presence (online/in duel) and message search are still mock/absent. Socket events and the send limit are single-instance (in memory) — use the Socket.IO Redis adapter when scaling out.
