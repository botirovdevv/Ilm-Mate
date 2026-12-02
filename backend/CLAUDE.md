# Ilm-Mate backend — instructions for Claude / developers

Real-time quiz-duel server for the Ilm-Mate EdTech app (Uzbek "chess.com for learning").
Spec: the team PRD (sections referenced as "PRD §x.y" in code comments). Frontend lives in `../frontend`.

## Stack
- Node.js (ESM) + TypeScript 7, run with `tsx` in dev
- Express 5 (REST under `/api`) + Socket.IO 4 (duels) on one HTTP server — `src/index.ts`
- PostgreSQL + Drizzle ORM (`src/db/schema.ts`), migrations via `drizzle-kit push`
- Glicko-2 ratings (`glicko2` package) — `src/rating/glicko.ts`
- AI via OpenAI Chat Completions + Embeddings (`src/ai/openai.ts`); without `OPENAI_API_KEY` every AI call returns a deterministic fallback
- Study rooms: audio/video on self-hosted **LiveKit** (`livekit-server-sdk`: tokens, RoomService, webhooks); rooms + chat work without it
- AI Notebook: uploads on local disk (`UPLOAD_DIR`, multer), text via `pdfjs-dist` (legacy build, Node 20 OK) / `mammoth` (DOCX), chunks + embeddings in Postgres with **pgvector**
- Package manager: **pnpm**

## Commands
```bash
cp .env.example .env        # then set DATABASE_URL / JWT_SECRET
pnpm install
pnpm db:push                # CREATE EXTENSION vector (src/db/extensions.ts), then create/alter tables from src/db/schema.ts
pnpm db:seed                # questions + demo users + bots (idempotent)
pnpm dev                    # http://localhost:4000  (REST: /api, Socket.IO on the same port)
pnpm typecheck
pnpm smoke                  # e2e: two users play a full duel over Socket.IO (server must be running)
pnpm smoke:pace             # e2e: players at different speeds — the faster one gets opponent null (not "wrong"),
                            #   the slower one's verdict + score arrive later in opponent.answered (needs DATABASE_URL to read answer keys)
pnpm test:auth              # Telegram hash unit checks + (server up) phone OTP / onboarding / Telegram e2e
pnpm test:email             # e2e: email sign-up → emailed link (dev outbox) → verify → login, wrong password, unverified, resend,
                            #   forgot/reset, change password, link to an existing account, rate limits
                            #   (server in development without RESEND_API_KEY; start it AND the script with EMAIL_RESEND_SEC=3)
pnpm smoke:social           # e2e: friend link (/d/:code) duel, rematch accept/decline, bot rematch
pnpm smoke:daily            # e2e: daily (async) duels over REST; start the server with DAILY_SWEEP_MS=2000 and pass the same env
pnpm smoke:messages         # e2e: friends, DMs (live + pagination + unread), duel invite via message, notifications, block
pnpm smoke:leagues          # e2e: daily-duel notifications + remind, weekly XP, daily cap, weekly leaderboard, simulated week rollover
                            #   (start the server with LEAGUE_SWEEP_MS=2000 and pass the same env to test the server's job; otherwise the script runs it)
pnpm smoke:notebooks        # e2e: notebook CRUD, PDF/TXT/DOCX/text uploads, type/size/quota limits, ask with citations, quiz, catalog/copy, delete
pnpm smoke:communities      # e2e: communities: create/join/leave, closed + join requests, feed (posts, @mentions, reactions, comments),
                            #   duel posts, leaderboard, roles, kick/ban, group-vs-group, notifications
pnpm smoke:rooms            # e2e: rooms create/list/join/capacity, LiveKit token grants (validated by a running LiveKit), real media join
                            #   via the `lk` CLI + webhooks (live count), chat, moderation, close. Needs LiveKit: ../deploy/livekit/dev.sh
pnpm smoke:teacher          # e2e: teacher role, classes (join by code, roster, remove, leave), assignments (attempts, server timing, reveal,
                            #   time limit, expiry), analytics, leaderboard, notebook-quiz assignment, due-soon/due-date job, classmate duel
pnpm smoke:tournaments      # e2e: REST rules + a full arena, swiss and knockout played by scripted users over live duels
                            #   (start the server with TOURNEY_TICK_MS=500 TOURNEY_NOSHOW_MS=3000)
pnpm smoke:moderation       # e2e: roles + make-admin CLI, reports (question/user-from-chat/message/post/comment/room), queue actions,
                            #   bans (REST + socket + login refused), anti-cheat flags, pending questions, audit log, admin, class tournament
pnpm smoke:safety           # e2e: security headers/limits, privacy settings, minors, report severity, open-room approval,
                            #   community questions (start the server with RATE_LIMIT_SCALE=50 for repeated runs)
pnpm smoke:livequiz         # e2e: Live Quiz (Kahoot-style) host + 3 players: lobby, kick, scoring, streak, timeout, podium, history
pnpm smoke:classduels       # e2e: teacher-run class duels (pair → ready → live scores → finished), notebook quiz size,
                            #   /questions/ai-draft offline, teacher auto-approve, AI draft → community on approval, new subjects
pnpm test:aiquiz            # unit (no network): AI quiz parsing + "asked 10, got 1" retry
pnpm check:questions        # validates the seed bank (ids, 4 distinct options, answer, explanation, licence, duplicate stems, KaTeX)
pnpm make-admin <username> [admin|moderator|teacher|student]   # set a platform role from the CLI (default admin)
```
All smoke scripts take `BASE_URL=http://localhost:<port>`.
Local Postgres on this machine runs on port **5434** (`postgres://macbook@localhost:5434/ilm_mate`). Elsewhere use your own URL.
**pgvector is required** (`notebook_chunks.embedding`): macOS `brew install pgvector` (Homebrew Postgres 16 picks it up), Debian/Ubuntu `apt install postgresql-<ver>-pgvector`; the production Docker `postgres:16-alpine` does NOT (see HANDOFF "Deployment"). `pnpm db:push` enables it (needs a role allowed to `CREATE EXTENSION`).

## Layout
```
src/
  index.ts              Express + Socket.IO bootstrap
  config.ts             env (zod-validated)
  auth.ts               JWT sign/verify, authOptional/authRequired middleware
  contract/             events.ts + domain.ts — SHARED with frontend/src/lib/types (keep identical!)
  db/                   schema.ts, index.ts (pool + drizzle), seed.ts, questions-data.ts (seed bank)
  realtime/
    socket.ts           handshake auth (auth.token = JWT), per-user rooms `user:<id>`, event routing
    matchmaker.ts       in-memory queue, rating window ±75 → +50/5 s → ±400, bot after 25 s
    duel.ts             Duel class: server clock, scoring, winner rules, Glicko-2, persistence
    data.ts             player summaries, question picker (PRD §4.5), bot selection
    anticheat.ts        PRD §4.11 statistical checks at duel end → `suspicious` + reasons per player
    rematch.ts          rematch offers after duel.end (in-memory, 2 min window)
    challenges.ts       friend challenge links /d/:code (DB table `challenges`, waiting hosts in memory)
    hub.ts              `emitToUser()` / `isOnline()` so REST handlers and services can push to `user:<id>` rooms
  daily/daily.ts        daily (async) duels: create/join seek, serve question + server timer, answer, settle, expiry job,
                        turn/result notifications, remind
  leagues/
    week.ts             league calendar: ISO week key + start/end and day key on the Asia/Tashkent clock (UTC+5)
    leagues.ts          awardXp() (all XP goes through it: daily cap, users.xp, weekly league row + group placement),
                        week-end job closeDueGroups() (rank, promote/demote, notify), standing + history reads
  social/
    messages.ts         1:1 conversations + messages, unread via per-side read markers, cursor pagination
    notifications.ts    notify() (insert + `notification.new`), typed helpers per kind, list/read/unread
  rating/glicko.ts      Glicko-2 wrapper (min RD 50, provisional RD > 110)
  routes/api.ts         REST endpoints (mounts routes/auth.ts at /api/auth)
  routes/daily.ts       /api/daily REST (mounted from api.ts)
  routes/auth.ts        login endpoints: dev-login, telegram, google, phone OTP, email + password, username onboarding
  routes/social.ts      friends, suggestions, block, messages, notifications, unread (mounted on /api)
  routes/leagues.ts     /api/leagues REST (mounted from api.ts)
  login/                accounts.ts (identities → users, default ratings, publicUser), telegram.ts (hash check),
                        google.ts (ID token via JWKS), otp.ts (codes + limits), sms.ts (console / Eskiz stub),
                        email-auth.ts (email + password flows, argon2id, tokens, limits), mailer.ts (Resend / console + Uzbek templates)
  db/schema-email.ts    email_logins (verified email + password hash per user), email_tokens (verify / reset links, hashed)
  ai/openai.ts          explainAnswer(), generateQuiz(), embedTexts(), answerFromPassages(), imageToText()
  notebooks/
    extract.ts          file type check (extension + magic bytes), text extraction (PDF/DOCX/TXT, images via AI), chunking
    notebooks.ts        access rules, DTOs, quota (reserveSource), ingest (extract → chunk → embed), retrieval
                        (pgvector / keyword), ask() with citations + offline fallback, makeQuiz(), copyNotebook()
  routes/notebooks.ts   /api/notebooks REST (mounted from api.ts), multer upload
  communities/communities.ts  communities: access rules (open/closed, roles, bans), DTOs, join requests, moderation,
                        feed (posts, comments, reactions, @mentions, duel posts), member leaderboard, group-vs-group
  routes/communities.ts /api/communities REST (mounted from api.ts); CommunityError → status + `{ error }`
  db/extensions.ts      CREATE EXTENSION vector (run by `pnpm db:push`)
  db/schema-rooms.ts    rooms, room_members, room_messages (re-exported from schema.ts)
  rooms/rooms.ts        rooms: list/create/join (capacity under a row lock)/leave/close, roles + moderation, chat, `room.updated`
                        broadcast (per viewer), LiveKit webhook → live presence
  rooms/livekit.ts      LiveKit: access token with grants per role, RoomService (kick/mute/close), webhook receiver; off when env empty
  routes/rooms.ts       /api/rooms REST + /api/livekit/webhook (raw body, signature checked)
  db/schema-tournaments.ts  tournaments, tournament_players, tournament_games (re-exported from schema.ts)
  tournaments/
    pairing.ts          pure rules: points, standings order, swiss pairing (no rematches, byes), arena pairing, knockout bracket state
    tournaments.ts      DTOs (viewer fields: registered / canManage / joinBlock), create / join / withdraw / cancel, list + detail
    engine.ts           job (TOURNEY_TICK_MS): reminder, start, pairing → Duel.launch(source "tournament"), results, finish
                        (ranks + prize XP), no-show forfeits, `tournament.updated` push, watchers, restart recovery, evening arena
  routes/tournaments.ts /api/tournaments REST (mounted from api.ts); TournamentError → status + `{ error, ...extra }`
scripts/smoke-tournaments.ts tournaments end to end (pnpm smoke:tournaments)
db/schema-moderation.ts  user_sanctions (warn/ban), moderation_log (audit), duel_flag_reviews, user_badges (re-exported from schema.ts)
moderation/bans.ts    in-memory active-ban cache (boot + every 30 s + instant on ban/unban) read by authOptional + socket handshake
moderation/moderation.ts  reports (createReport + snapshots), queue reads, actions, sanctions, flags, pending questions, audit, admin
routes/moderation.ts  /api/mod/* (moderator + admin) and /api/admin/* (admin)
badges/badges.ts      awardBadge() / badgesOf() — `champion` ("Turnir g‘olibi") at tournament finish
scripts/smoke-moderation.ts, scripts/make-admin.ts
scripts/smoke-duel.ts   end-to-end duel test
scripts/test-auth.ts    auth tests
scripts/test-email.ts   email + password login end to end (pnpm test:email)
scripts/smoke-social.ts friend link duel + rematch (human and bot) + error cases  (pnpm smoke:social)
scripts/smoke-daily.ts  daily duels: full play, per-question timeout, late answer, expiry job, forfeit/decline/resign, random seek, bot (pnpm smoke:daily)
scripts/smoke-messages.ts social layer between two users (pnpm smoke:messages)
scripts/smoke-leagues.ts  daily-duel notifications/remind, weekly XP + cap, weekly leaderboard, week rollover (pnpm smoke:leagues)
scripts/smoke-rooms.ts  study rooms + LiveKit end to end (pnpm smoke:rooms)
scripts/smoke-notebooks.ts AI Notebook end to end (pnpm smoke:notebooks); scripts/make-pdf.ts = tiny PDF writer for tests
scripts/smoke-communities.ts communities end to end (pnpm smoke:communities)
db/schema-teacher.ts  classes, class_members, assignments (question snapshot), assignment_attempts, assignment_answers
teacher/teacher.ts    teacher role, classes, assignments, server-timed attempts, analytics, leaderboard, classmate duels, sweep job
routes/teacher.ts     /api/teacher, /api/classes, /api/assignments REST (mounted from api.ts)
scripts/smoke-teacher.ts teacher classes end to end (pnpm smoke:teacher)
```

## Rules that must not be broken
1. **The server is authoritative** (PRD §4.11): timer deadlines, question order and scoring are computed here. `question.show` never includes the correct answer; it is sent only in `question.result` after the question closes.
2. **Contract**: `src/contract/events.ts` must stay byte-identical (except the first comment line and `.js` import suffix) with `frontend/src/lib/types/events.ts`. Change both together. Check with:
   `diff <(tail -n +2 src/contract/events.ts | sed 's|domain.js|domain|') ../frontend/src/lib/types/events.ts`
3. Events are emitted **per user perspective**: each player receives `me`/`opponent` from their own side.
4. Bot duels are always unrated. Rated + human-vs-human only updates `ratings` and inserts `rating_history`.
5. One live duel per user (`activeDuels`). A `queue.join` while in a duel re-syncs (page refresh) instead of queueing.
6. ESM: relative imports need the `.js` suffix.
7. **XP only through `awardXp(tx, userId, amount)`** (`leagues/leagues.ts`), inside the transaction that earns it. Never `update users set xp = …` directly: the daily cap and the weekly league row would drift.

## Security, privacy, content (2026-12-02)
- `helmet` headers; `src/lib/rate-limit.ts` = in-memory sliding-window limiter (pruned every minute) + `rateLimit(max, ms, name)`
  middleware (per user, else per IP). API-wide 1200/min per IP; tighter limits on AI, comments, friend requests, reports,
  challenges, question submissions, live quiz create/join. `RATE_LIMIT_SCALE` multiplies HTTP limits (tests only).
- dev-login: still only outside production (or `ALLOW_DEV_LOGIN=1`), and it refuses any account that has a real login
  method (Telegram / Google / phone / email). The systemd unit sets `NODE_ENV=production`. JWT lifetime 14 days.
- Privacy (`src/social/privacy.ts`, column `users.privacy` jsonb): profile (public/friends/private), challenge, friendReq
  (everyone/fof/nobody), showRating, league, dmStrangers. **Minors = birth year < 18 years ago OR unknown**: never stranger
  DMs. Birth year can be set once (`birth_year_locked`). `publicUser()` never returns birth year, school, last seen or privacy
  (last seen only to friends). Teacher role needs an adult birth year (`adult_only`). League off = no league group, XP on the
  profile only.
- Rooms: `rooms.approval` — a public room by a minor (non-staff) is `pending` (unlisted) until `/mod/rooms` approves.
  Room chat messages are reportable (`room_message`). Reports have `category` + `severity` (child-safety → high, sorted
  first, moderators notified).
- Questions (PRD §5.5): `origin` verified/ai/community, `license`, `source_name`, `source_url`, `reviewed_by/at`.
  Community submissions `/api/questions` → pending → `/mod/questions/:id {action, note?, edit?}`. AI questions never enter
  rated duels (`origin <> 'ai'` in the picker). Seed bank: `src/db/bank/*.ts` (mirrored in `frontend/src/mocks/bank/`).
- Live Quiz: `src/livequiz/livequiz.ts`, `routes/live.ts`, socket `lq.*` (see contract "Live Quiz").

## Auth
All methods return the same 14-day JWT (`{ token, user, isNew, needsUsername }`). Socket.IO clients pass it as `io(url, { auth: { token } })`; REST as `Authorization: Bearer <token>`.
- **Telegram** Login Widget (`TELEGRAM_BOT_TOKEN`), **Google** ID token (`GOOGLE_CLIENT_ID`), **phone OTP** (console SMS in dev, `SMS_PROVIDER=eskiz` stub for prod). A method is off when its env is empty; `GET /api/auth/providers` tells the frontend.
- Identities live on `users` (`telegram_id`, `google_sub`, `phone`, all unique). First login creates the user + 12 default ratings with a temporary `user_xxxx` username and `username_set=false`; the client then calls `POST /auth/username`. A login request that carries a valid Bearer token links the identity to that user instead.
- Never return raw user rows: use `publicUser()` (others) / `selfUser()` (own `/me`) from `login/accounts.ts`; they strip phone/email/identity ids.
- OTP: 6 digits, HMAC-hashed with `JWT_SECRET`, 5 min TTL, 5 attempts, 1 request/60 s and 5/hour per phone, 20/hour per IP (in memory). In non-production with the console sender the response includes `devCode`.
- `dev-login` works only when `NODE_ENV != production` (or `ALLOW_DEV_LOGIN=1`).
- **Email + password** (`login/email-auth.ts`, on when `RESEND_API_KEY` is set or outside production; `providers.email`):
  - Credentials live in `email_logins` (user_id PK, unique lower-cased `email`, argon2id `password_hash` via `@node-rs/argon2`), never on `users`, so no user row can leak a hash. `users.email` stays the Google profile email (unrelated).
  - **Sign-up = verify first**: `POST /auth/email/register` stores the pending account (hash + name) in `email_tokens` (kind `verify`, user_id null) and emails a link `APP_URL[/ru|/en]/verify-email?token=…`; the user is created only when the link is opened (`POST /auth/email/verify` → session, `isNew`, `needsUsername` → same username onboarding). Login with an unverified address → 403 `email_not_verified` (only when the password matches the pending sign-up; otherwise 401 `invalid_credentials`).
  - Tokens: 32 random bytes (base64url), only SHA-256 stored, single use (atomic `used_at`), newest link per address+kind wins; verify 24 h, reset 60 min; rows > 7 days are deleted.
  - No enumeration: register / resend / forgot answer the same for known and unknown addresses (an existing owner gets an "already registered" email with a reset link instead); login misses spend a dummy argon2 verify.
  - Linking: register with a Bearer token = add email + password to that account (409 `already_linked` / `email_in_use`); verify then attaches it and returns that account's session (`linked: true`).
  - Limits (in memory, per process): emails per address 1 per `EMAIL_RESEND_SEC` (60 s) + 5/h, 20/h per IP (counted for unknown addresses too); login failures 10 per address / 15 min (also blocks change-password), 50 login attempts per IP / 15 min; 30 token checks per IP / 15 min. Reset / change password send a "password changed" email. Existing JWTs stay valid after a reset (stateless, 30 days).
  - Mailer: Resend REST (`RESEND_API_KEY`, `EMAIL_FROM`), else console (logs + `GET /auth/email/dev-outbox?to=`, non-production only). Templates (Uzbek HTML + text) in `login/mailer.ts`.

## REST endpoints (`/api`)
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | /health | – | `{ ok, ai }` |
| GET | /auth/providers | – | `{ telegram, google, phone, email, dev }` booleans + `telegramBotId` (public id for the login popup, or null) |
| POST | /auth/dev-login | – | dev only. `{ username, name?, region? }` → session |
| POST | /auth/telegram | opt | widget payload `{ id, first_name, …, auth_date, hash }` → session |
| POST | /auth/google | opt | `{ credential }` (GIS ID token) → session |
| POST | /auth/phone/request | – | `{ phone }` → `{ phone, expiresIn, devCode? }`; 429 `too_soon`/`too_many_requests` |
| POST | /auth/phone/verify | opt | `{ phone, code }` → session; 400 `invalid_code` (+`attemptsLeft`), `code_expired`; 429 `too_many_attempts` |
| POST | /auth/username | ✓ | `{ username, name? }` → session with a fresh token; 409 `username_taken` |
| GET | /auth/username-available?username= | – | `{ available }` |
| POST | /auth/email/register | opt | `{ email, password (8–128), name?, locale? uz\|ru\|en }` → `{ ok, email, expiresIn }` + verification email (same answer if the address is taken). With Bearer: link to that account (409 `already_linked` / `email_in_use`). 400 `invalid_email` / `weak_password` (+min) / `password_too_long`; 429 `too_soon` (+retryAfter) / `too_many_requests`; 502 `email_send_failed` |
| POST | /auth/email/verify | – | `{ token }` → session + `linked`; 400 `invalid_token` / `token_expired`, 409 `email_in_use`, 429 `too_many_attempts` |
| POST | /auth/email/resend | – | `{ email, locale? }` → `{ ok }` (new link for a pending sign-up/link, if any); 429 like register |
| POST | /auth/email/login | – | `{ email, password }` → session; 401 `invalid_credentials`, 403 `email_not_verified` (+email) / `banned`, 429 `too_many_attempts` |
| POST | /auth/email/forgot | – | `{ email, locale? }` → `{ ok }` always (reset link `/reset-password?token=` only to an existing login); 429 like register |
| POST | /auth/email/reset | – | `{ token, password }` → session; 400 `invalid_token` / `token_expired` / `weak_password` |
| POST | /auth/email/password | ✓ | `{ currentPassword, newPassword }` → `{ ok }`; 400 `no_password` / `wrong_password` / `weak_password`, 429 `too_many_attempts` |
| GET | /auth/email/dev-outbox?to= | – | dev only (console mailer): emails sent, newest first (tests) |
| GET | /me | ✓ | user + `needsUsername` + `linked{telegram,google,phone,email}` (phone/email masked) + `weeklyXp` + `leagueTier`/`leagueName` + `ratings[]` (with `history` last 30) |
| PATCH | /me | ✓ | `{ name?, username?, region?, school?, birthYear? }` (strict); 403 `birth_year_locked`, 409 `username_taken` |
| GET / PATCH | /me/privacy | ✓ | Privacy + `minor`; PATCH partial; 403 `minor_locked` (dmStrangers for minors) |
| GET / POST / DELETE | /questions/mine, /questions, /questions/:id | ✓ | my submissions / submit QuestionSubmitPayload (201 MyQuestion; 409 `duplicate_question`, 400 `duplicate_options`, 429 `too_many_pending`) / withdraw a pending one |
| GET | /questions/stats | – | approved count per subject × origin |
| POST | /live | ✓ | LiveQuizCreatePayload → 201 LiveQuizState (host, PIN); 409 `not_enough_questions` |
| GET | /live/:pin, /live/mine, /live/history | ✓ | state for me / my open sessions / my hosted finished sessions |
| POST | /live/:pin/join, /live/:pin/leave | ✓ | `{ nickname }` → state; 404, 409 `already_started` / `full` / `host_cannot_play`, 403 `kicked`, 400 `bad_nickname` / `nickname_blocked` |
| GET / POST | /mod/rooms, /mod/rooms/:code | mod | pending public rooms / `{ action: approve\|reject }` |
| GET | /users/:username | opt | public user fields (no birth year / school / last seen); `private: true` card when hidden by privacy, `ratingsHidden` (incl. `weeklyXp`, `leagueTier`, `leagueName`) + ratings (no identities / needsUsername) |
| GET | /users/:username/duels?limit= | – | array of DuelRecord (newest first) |
| GET | /duels/:id | opt | DuelRecord from the viewer's perspective (Review/Result screens) |
| GET | /duels/:id/comments | – | review comments |
| POST | /duels/:id/comments | ✓ | `{ questionId, text }` |
| GET | /leaderboard?subject&mode&scope&region&limit | opt | provisional (RD>110) and bots excluded. `scope`: all / region / friends / weekly. Every row has `growth` = rating now − rating before the first rated game of this league week; `weekly` lists only players with a rated game this week, sorted by growth |
| GET | /friends | ✓ | `[{ user: card, status: accepted\|incoming\|outgoing\|blocked, since, h2h{w,l,d} }]`; `card` = public user + `ratings[]` (no history). Blocks by the other side are hidden |
| GET | /friends/suggestions?limit= | ✓ | cards of humans near my math/blitz rating with no relation to me |
| POST | /friends/:peer | ✓ | request (→ `friend_request` notification); if they already asked me it accepts. 403 `blocked` |
| POST | /friends/:peer/accept | ✓ | accept their request (→ `friend_accepted` notification); 404 `no_request` |
| POST | /friends/:peer/block | ✓ | replaces any relation with my block |
| DELETE | /friends/:peer | ✓ | unfriend / cancel / decline / unblock (my block only) |
| GET | /messages | ✓ | conversations newest first: `{ conversationId, peer: card, unread, lastMessage: ChatMessage, readAt }` |
| GET | /messages/:peer?before=&limit= | ✓ | history page, oldest → newest: `{ conversationId, messages, hasMore, peerReadAt, peer }`; `before` = message id |
| POST | /messages/:peer | ✓ | friends only (403 `not_friends`), 20 per 10 s (429). `{ kind:"text", text }` or `{ kind:"duel_invite", challenge?:{subjectId,mode,rated} \| code? }` → 201 ChatMessage. An invite creates a `/d/:code` challenge (or attaches my open one) + `duel_invite` notification |
| POST | /messages/:peer/read | ✓ | moves my read marker to now → `message.read` to both sides |
| GET | /notifications?before=&limit= | ✓ | `{ items: AppNotification[], hasMore, unread }` newest first |
| POST | /notifications/read | ✓ | `{ ids? }` (all when omitted) → `{ unread }` |
| GET | /unread | ✓ | `{ messages, conversations, notifications }` badge counters |
| POST | /reports | ✓ | ReportPayload `{ targetType: question\|user\|room\|message\|post\|comment, targetId, reason 2–200, context?: "chat" }` → `{ ok, id, duplicate }`. Target must exist (404; messages only by someone in the conversation), own → 400 `own`, same open report again = `duplicate` (no-op), 30/h (429). 3 reports on a question pull it from duels (`report_count < 3`) |
| POST | /ai/explain | ✓ | `{ questionId, picked }` → `{ text, source: "ai" \| "fallback" }` (20/min) |
| POST | /ai/quiz | ✓ | `{ subjectId, count, sourceText? }` → AI questions or random bank questions |
| POST | /challenges | ✓ | `{ subjectId, mode: bullet\|blitz\|rapid, rated? }` → 201 ChallengeInfo (6-char code, 1 h TTL) |
| GET | /challenges/:code | opt | ChallengeInfo (`status`: open/accepted/expired/cancelled, `isMine`), 404 if unknown |
| DELETE | /challenges/:code | ✓ | creator cancels an open challenge |
| GET | /daily?status=active\|done | ✓ | DailyDuelInfo[] (active: my turn first; done: 30 latest). Settles overdue turns on read |
| POST | /daily | ✓ | `{ subjectId, opponent?: username, rated? = true }` → 201 DailyDuelInfo. No opponent = join an open seek (±400) or open one. Errors: 400 `own`, 404 `user_not_found`, 429 `too_many_daily` (30 open), 409 `opponent_busy` |
| GET | /daily/:id | ✓ | DailyDuelInfo (404 if not a player) |
| POST | /daily/:id/next | ✓ | DailyNextResponse: the open question (same one on refresh) with server `deadline`, or `{done, duel}`. An expired open question is recorded as a timeout first |
| POST | /daily/:id/answer | ✓ | `{ questionId, answer[], confident }` → DailyAnswerResponse (`late` = recorded as timeout). 409 `no_open_question` / `wrong_question` / `finished`. Correctness is hidden until the duel ends |
| POST | /daily/:id/focus-lost | ✓ | tab-switch counter (anti-cheat) while a question is open |
| POST | /daily/:id/resign | ✓ | before playing any question = decline (aborted, unrated); after = loss (`resign`) |
| GET | /daily/:id/result | ✓ | DuelRecord once finished (same as /duels/:id); 409 `not_finished` |
| POST | /daily/:id/remind | ✓ | nudge the opponent (`daily_turn` notification) when I'm done and they aren't → DailyDuelInfo. Once per `DAILY_REMIND_HOURS` (6) per duel: 429 `too_soon` + `retryAt`; 409 `not_waiting` / `bot`. `DailyDuelInfo.remindAt` = when it's available |
| GET | /leagues/me | ✓ | LeagueStanding: week key/start/end, tier, my group table with `zone` per row, promote/demote counts, my rank/XP, `todayXp`/`dailyCap`, `lastResult` |
| GET | /leagues/history?limit= | ✓ | LeagueHistoryItem[] (finished weeks, newest first: tier, rank, group size, XP, result, new tier) |
| GET | /notebooks?scope=mine\|public&limit= | ✓ | NotebookInfo[] — mine (newest change first) or other people's public ones (catalog) |
| GET | /notebooks/usage | ✓ | NotebookUsage `{ usedBytes, quotaBytes, maxFileBytes, maxSources }` |
| POST | /notebooks | ✓ | `{ title, subjectId, visibility? }` → 201 NotebookInfo |
| GET | /notebooks/:id | ✓ | NotebookInfo (owner; public; friends-only for friends — else 404) |
| PATCH | /notebooks/:id | ✓ | owner: `{ title?, subjectId?, visibility? }` (403 for others) |
| DELETE | /notebooks/:id | ✓ | owner; cascades sources/chunks/quizzes and deletes the files |
| POST | /notebooks/:id/copy | ✓ | copy a readable notebook → 201 private NotebookInfo (ready sources + chunks, no files/quizzes; text counts to my quota) |
| POST | /notebooks/:id/sources | ✓ | owner, multipart `file` (+ `name?`): PDF / DOCX / TXT·MD / PNG·JPG·WEBP → 201 NotebookSourceInfo (`ready`, or `error` + Uzbek `error`). 413 `file_too_large` (+`maxBytes`) / `quota_exceeded` (+`usedBytes`,`quotaBytes`), 415 `unsupported_type`, 409 `too_many_sources`, 400 `no_file` |
| POST | /notebooks/:id/sources/text | ✓ | owner, `{ name?, text (20+ chars) }` → 201 NotebookSourceInfo |
| PATCH | /notebooks/:id/sources/:sid | ✓ | owner, `{ included?, name? }` |
| DELETE | /notebooks/:id/sources/:sid | ✓ | owner; deletes chunks + file |
| GET | /notebooks/:id/sources/:sid/file | ✓ | original upload (readers), 404 `no_file` for text/copies |
| POST | /notebooks/:id/ask | ✓ | readers, `{ question, kind?: plain\|simple\|example\|steps\|formulas, tutor? }` → NotebookAnswer `{ parts[{text, cite?}], citations[{n, sourceId, sourceName, chunkId, page, excerpt, score}], source: ai\|fallback, retrieval: vector\|keyword\|none }` |
| POST | /notebooks/:id/quiz | ✓ | owner, `{ count 3–20, level? }` → 201 NotebookQuizInfo (`source` ai\|bank + full `questions`, like /ai/quiz), stored on the notebook; 409 `no_sources` |
| DELETE | /notebooks/:id/quizzes/:qid | ✓ | owner |
| GET | /communities?scope=all\|mine&q=&subject=&member=&limit= | opt | CommunityInfo[] (most members first). `mine` = member or pending; `member` = a username's communities |
| POST | /communities | ✓ | `{ name 3–60, description?, subjectId, region?, visibility? open\|closed }` → 201 CommunityInfo (slug from the name, `-2`… on clash; I'm owner). 429 `too_many_communities` (10 owned) |
| GET | /communities/:slug | opt | CommunityInfo (`myStatus` none/pending/member/banned, `myRole`, `pendingCount` for admins, `rating` = avg members' blitz rating in the subject) |
| PATCH | /communities/:slug | ✓ | admin: `{ name?, description?, region?, visibility? }`; closed → open admits all pending requests |
| DELETE | /communities/:slug | ✓ | owner only (cascades everything) |
| POST | /communities/:slug/join | ✓ | open → member; closed → pending + `community` notification to every admin. 403 `banned`. Idempotent |
| POST | /communities/:slug/leave | ✓ | leave or cancel my request; 409 `owner_cannot_leave` |
| GET | /communities/:slug/members?status=member\|pending\|banned | opt | CommunityMember[] (owner, admins, then by date). pending/banned: admins only |
| POST | /communities/:slug/members/:user/accept\|decline | ✓ | admin decides a join request (accept → notification); 404 `no_request` |
| POST | /communities/:slug/members/:user/kick | ✓ | admin; admins only by the owner, never the owner (403 `forbidden`) |
| POST / DELETE | /communities/:slug/members/:user/ban | ✓ | admin: ban (removes + blocks re-join, works on non-members too) / unban. Same hierarchy as kick |
| POST | /communities/:slug/members/:user/role | ✓ | owner: `{ role: admin\|member }` (+ notification) |
| GET | /communities/:slug/leaderboard?sort=rating\|weekly | opt | CommunityLeaderRow[]: blitz rating in the subject + this league week's XP (`league_members`) |
| GET | /communities/:slug/posts?before=&limit= | opt | CommunityPostsPage newest first (`before` = post id). Closed: members only (403 `members_only`); banned → 403 `banned` |
| POST | /communities/:slug/posts | ✓ | member: `{ text ≤2000, kind?: post\|announcement (admins) }` → 201 CommunityPost; @username mentions of members notify them. 20 posts+comments/min (429) |
| DELETE | /communities/:slug/posts/:id | ✓ | author or admin (soft delete: `removed_at`/`removed_by`) |
| POST | /communities/:slug/posts/:id/reactions | ✓ | member: `{ code: like\|fire\|clap\|idea }` toggles mine → updated CommunityPost |
| GET / POST | /communities/:slug/posts/:id/comments | opt / ✓ | CommunityComment[] oldest first / member `{ text ≤1000 }` → 201 (post author + @mentions notified) |
| DELETE | /communities/:slug/posts/:id/comments/:cid | ✓ | author or admin |
| POST | /communities/:slug/challenges | ✓ | member: `{ subjectId? (community's), mode, rated?, text? }` → 201 CommunityPost kind `duel` with a fresh `/d/:code` challenge (same as POST /challenges) |
| GET | /communities/:slug/battles | opt | CommunityBattle[] (sent + received, `incoming`) |
| POST | /communities/:slug/battles | ✓ | admin: `{ rival: slug, subjectId? }` → 201; rival's admins notified; 409 `already_pending` (one per pair) |
| POST | /communities/:slug/battles/:id/accept\|decline\|cancel | ✓ | rival admin accepts/declines (challenger's admins notified; accept posts an announcement to both feeds), challenger admin cancels; 409 `not_pending` |
| GET | /rooms/config | ✓ | RoomsConfig `{ livekit, url }` — media off (rooms + chat only) when LIVEKIT_* is empty |
| GET | /rooms?scope=all\|mine | ✓ | RoomInfo[]: public open rooms + rooms I'm in (incl. private), busiest first; empty public rooms older than 6 h are hidden |
| POST | /rooms | ✓ | `{ name, type: focus\|lesson\|quiz\|coop\|free, subjectId, topic?, visibility?: public\|private, capacity? 2–50, scheduledAt? }` → 201 RoomInfo (I'm host and in the room). 429 `too_many_rooms` (10 open) |
| GET | /rooms/:code | ✓ | RoomInfo (`:code` = 6-char code, any case, or uuid; anyone with the code) |
| PATCH | /rooms/:code | ✓ | host/moderator: `{ name?, type?, topic?, scheduledAt? }` → RoomInfo |
| DELETE | /rooms/:code | ✓ | host closes: everyone leaves, LiveKit room deleted |
| POST | /rooms/:code/join | ✓ | → RoomInfo. 410 `closed`, 403 `kicked`, 409 `room_full` (+capacity). Private rooms: the code is the invite |
| POST | /rooms/:code/leave | ✓ | `{ ok }` (also removes me from the LiveKit call) |
| POST | /rooms/:code/token | ✓ | RoomTokenResponse `{ url, token, identity, role, canPublishSources, expiresAt }` (2 h). Grants: host/moderator roomAdmin + mic/camera/screen share; member mic + camera (lesson: mic only). 503 `livekit_disabled`, 403 `not_member`, 409 `not_started` (+startsAt; members before `scheduledAt`), 410 `closed` |
| POST | /rooms/:code/members/:userId | ✓ | `{ action: promote\|demote\|kick\|mute }`: promote/demote host only; kick/mute host or moderator (not on the host / other moderators). Kick = banned from rejoining + `room.kicked`; mute = LiveKit mutes their mic (409 `not_live`) |
| GET | /rooms/:code/messages?before=&limit= | ✓ | members in the room: `{ messages: RoomMessage[] (oldest → newest), hasMore }` |
| POST | /rooms/:code/messages | ✓ | members: `{ text }` (1–1000) → 201 RoomMessage + `room.message` to everyone in the room; 10 per 10 s (429) |
| POST | /teacher/enable | ✓ | student → `teacher` role (idempotent; moderator/admin unchanged) → `{ role }` |
| GET | /teacher/questions?subject=&topic= | ✓ | teacher: approved bank questions (full, with answers) to pick from; 403 `not_teacher` |
| GET | /classes?role=teacher\|student | ✓ | ClassInfo[] (taught first, then joined); `todoCount` = open assignments to do / open |
| POST | /classes | ✓ | teacher: `{ name, subjectId }` → 201 ClassInfo (6-char code). 403 `not_teacher`, 429 `too_many_classes` (20) |
| POST | /classes/join | ✓ | `{ code }` (any case) → ClassInfo; idempotent. 404 `not_found`, 409 `own_class` |
| GET / PATCH / DELETE | /classes/:id | ✓ | members + teacher read (others 404); teacher renames `{ name }` / deletes (cascades) |
| POST | /classes/:id/leave | ✓ | student leaves (409 `teacher_cannot_leave`) |
| GET | /classes/:id/students | ✓ | teacher: ClassStudent[] (rating, accuracy, avg best score, completed, last active, weakest topic) |
| DELETE | /classes/:id/students/:userId | ✓ | teacher removes a student (404 `not_member`); their attempts stay but drop out of stats |
| GET | /classes/:id/analytics | ✓ | teacher: ClassAnalytics (done %, avg, per-topic accuracy, weak topics <60 %, hardest questions, rating bands, per assignment) |
| GET | /classes/:id/leaderboard | ✓ | members: ClassLeaderRow[] by points (sum of best % per assignment), then rating |
| POST | /classes/:id/duel | ✓ | `{ opponent (id\|username in the class), mode, rated? }` → 201 ChallengeInfo (`/d/:code`, same as POST /challenges) + `duel_invite` notification |
| GET / POST | /classes/:id/assignments | ✓ | list (teacher: `missing`; student: `my`) / teacher creates AssignmentCreatePayload (bank `questionIds` xor own `notebookQuizId`; `dueAt` future (400 `bad_due`), `maxAttempts` 1–10, `timeLimitSec` 60–10800\|null) → 201 + `assignment` notification to each student |
| GET | /assignments | ✓ | my assignments across classes (student), open first by due date |
| GET / DELETE | /assignments/:id | ✓ | AssignmentInfo / teacher deletes |
| GET | /assignments/:id/results | ✓ | teacher: AssignmentStudentResult[] |
| GET | /assignments/:id/attempts?user= | ✓ | my finished AttemptResult[]; teacher with `user` = a student's (always revealed) |
| POST | /assignments/:id/start | ✓ | student: new attempt or resume → AssignmentNextResponse. 409 `past_due` / `no_attempts_left`, 403 `teacher` |
| POST | /assignments/:id/next | ✓ | current open question (same on refresh) or the latest result; 409 `no_attempt` |
| POST | /assignments/:id/answer | ✓ | `{ questionId, answer[] }` → AssignmentAnswerResponse (`late` = after the deadline → attempt closed as timeout). 409 `wrong_question` / `no_open_question` / `no_attempt` |
| POST | /assignments/:id/focus-lost | ✓ | tab-switch counter on the open attempt |
| GET | /tournaments?status=upcoming\|live\|finished\|cancelled\|all&community=&mine=1&limit= | opt | TournamentInfo[] (all = not cancelled; finished newest first, else soonest first). `community` = a community's; `mine` = I'm registered |
| POST | /tournaments | ✓ | TournamentCreatePayload `{ name 3–80, format arena\|swiss\|knockout, subjectId, mode bullet\|blitz\|rapid, rated?, startsAt (≥ 1 min, ≤ 60 days ahead), durationMin? (arena 10–180, def. 60), rounds? (swiss 3–9, def. 5), minRating?, maxRating?, maxPlayers? (knockout ≤ 64, def. 16), communitySlug? (admins only), prize? }` → 201. 400 `starts_too_soon`/`starts_too_late`/`bad_rating_range`, 403 `not_admin`, 429 `too_many_tournaments` (10 upcoming) |
| GET | /tournaments/:id | opt | TournamentDetail: info + `standings` + `games` (arena: last 50) + knockout `bracket` |
| POST | /tournaments/:id/join | ✓ | register (arena: also while live; resumes a pause) → TournamentInfo. 409 `closed` / `full` (+maxPlayers), 403 `members_only` / `rating_low` (+minRating, myRating) / `rating_high` (+maxRating, myRating). Idempotent |
| POST | /tournaments/:id/withdraw | ✓ | upcoming: leave; live arena: pause; live swiss/knockout: withdraw for good (unplayed games forfeited). 404 `not_registered`, 409 `closed` |
| DELETE | /tournaments/:id | ✓ | creator / community admin cancels an upcoming one (players get a `tournament` notification). 403 `forbidden`, 409 `not_upcoming` |
| GET | /mod/summary | mod | ModSummary `{ reports (open targets), flagged, pending }`. `mod` = role moderator or admin, else 403 `forbidden` |
| GET | /mod/reports?status=open\|all&limit= | mod | ModReportItem[]: reports grouped by target (open: most reported first), question / text snapshot / chat lines / author (`ModUserRef` with ban + warnings), reporters, `removed`, how it was closed |
| POST | /mod/reports/action | mod | ModReportActionPayload `{ targetType, targetId, action: dismiss\|remove\|warn\|ban, days? (null = permanent), note?, removeContent? }` → `{ closed, status }`. dismiss: rejected (+ question `report_count` = 0); remove: question archived / post+comment soft-deleted / message text replaced / room closed (users: 400 `not_removable`); warn/ban the reported user or content author (400 `no_author`). 409 `no_open_reports` |
| GET | /mod/duels?limit= | mod | ModFlaggedDuel[]: `duel_players.suspicious` without a review, risk 0–99, answer stats, other flags |
| POST | /mod/duels/:duelId/:userId | mod | `{ action: dismiss\|warn\|ban, days?, note? }`; 404 `not_flagged`, 409 `already_reviewed` |
| GET / POST | /mod/questions, /mod/questions/:id | mod | ModPendingQuestion[] (`status = pending`) / `{ action: approve\|reject }` (404 `not_pending`) |
| GET | /mod/users/:id | mod | ModUserDetail (id or username): sanctions, report + flag counts |
| POST | /mod/users/:id/warn | mod | `{ reason }` → `moderation` notification. Moderators can't act on staff, admins not on admins (403), nobody on themselves (400 `own`) |
| POST / DELETE | /mod/users/:id/ban | mod | `{ days? (1–3650; omitted/null = permanent), reason }` (replaces an active ban, drops the user's sockets) / unban (409 `not_banned`) |
| GET | /mod/log?limit=&user= | mod | ModLogEntry[] audit log, newest first |
| GET | /admin/stats | admin | AdminStats `{ users, duelsToday (24 h), openReports, flagged, pending, banned }` |
| GET | /admin/users?q=&limit= | admin | AdminUserRow[] (username / name / region search, staff first) |
| POST | /admin/users/:id/role | admin | `{ role: student\|teacher\|moderator\|admin }` → ModUserRef (400 `own`) |
| POST | /livekit/webhook | sig | LiveKit server → us (Authorization = LiveKit JWT with the body sha256; 401 otherwise). participant_joined → live + back in the room; participant_left → left; connection_aborted → not live |

DuelRecord shape = `frontend/src/lib/realtime/duel-records.ts`.

### Daily (async) duels
`duels` row with `mode='daily'` + two `daily_seats` rows (per-seat progress, open question `served_at`, score, deadline). 10 questions × 90 s (`MODE_CONFIG.daily`; fewer if the bank is small), rapid-style scoring with "Ishonchim komil", the live winner rules (`decideOutcome` in duel.ts), Glicko-2 on the separate `daily` rating pool, XP and anti-cheat at settle. Each player has `DAILY_TURN_HOURS` (24) from joining. Settling (`settle()` in daily/daily.ts) happens when both seats are done, on resign, on reads of an overdue duel and in the expiry job (`DAILY_SWEEP_MS`): a seat that never opened a question forfeits (other wins, reason `timeout`; both → aborted `expired`); a late seat's unplayed questions score 0. Random seeks nobody joins get a bot after `DAILY_SEEK_BOT_HOURS` (bot duels unrated). Statuses: `waiting` (seek) → `active` → `finished` / `aborted` (`declined`, `expired`).
Notifications: `daily_turn` to the opponent when a duel is created against them, to the seek creator when someone (or the fallback bot) joins and they still have to play, to the other player when one finishes their set, and on remind (`daily_seats.reminded_at` claimed atomically); `duel_result` to both humans on settle (always unread).

### Weekly XP leagues (PRD §8.3)
Week = Monday 00:00 → Monday 00:00 **Asia/Tashkent** (UTC+5, ISO week key `2026-W49`, `leagues/week.ts`). `awardXp()` caps XP at `XP_DAILY_CAP` (1000) per Tashkent day, adds it to `users.xp` and to `league_members` (week, user → group, tier, xp, day/dayXp). The first XP of the week places the player in an open `league_groups` row of their tier (`size < LEAGUE_GROUP_SIZE` (30), claimed with `UPDATE … FOR UPDATE SKIP LOCKED`) or opens a new one. Tiers (`users.league_tier`): Bronza, Kumush, Oltin, Safir, Yoqut, Zumrad, Ametist, Marvarid, Obsidian, Olmos. Week end (`closeDueGroups()`, every `LEAGUE_SWEEP_MS` + on start): each group with `ends_at` passed is claimed (`closed_at`), ranked by XP (ties: who got there first), top `ceil(n·7/30)` promoted, bottom `floor(n·5/30)` demoted (7/5 in a full group; none up from Olmos / down from Bronza), `final_rank`/`result` stored, `users.league_tier` updated, `league` notification. Players with no XP in a week aren't in a group and keep their tier. Duel XP: 10 + 10 for a win (live and daily; bots none).

### AI Notebook (PRD §6.7)
Tables: `notebooks` (owner, title, subject, color, visibility private/friends/public), `notebook_sources` (kind pdf/docx/text/image, `file_path` relative to `UPLOAD_DIR`, `size_bytes` = quota usage, status processing/ready/error, `included`), `notebook_chunks` (~1200-char passages ending on sentence boundaries with ~200 chars overlap, PDF `page`, `embedding vector(1536)` + HNSW cosine index), `notebook_quizzes` (full `Question[]` jsonb).
- **Upload** is synchronous: multer writes to `UPLOAD_DIR/<userId>/<uuid>.<ext>` (limit `UPLOAD_MAX_MB`), the type is checked by extension **and** magic bytes, then `reserveSource()` checks `NOTEBOOK_MAX_SOURCES` and the per-user quota `UPLOAD_QUOTA_MB` under a `FOR UPDATE` lock on the user row, then `ingest()` extracts (max 300k chars), chunks, embeds (when `OPENAI_API_KEY`; embedding failures just leave nulls) and marks the source ready. Extraction failures keep the row with `status=error` + an Uzbek message, delete the file and free the quota. Images need AI (vision OCR) — offline they end up `error`. Sources left `processing` by a restart are marked `error` on boot.
- **Ask**: retrieval = pgvector cosine top-4 over included ready sources when AI is on and chunks have embeddings, else keyword search (SQL `LIKE` prefilter on apostrophe-stripped text + stem scoring in JS). With AI the model answers only from the numbered passages as JSON parts with `cite`; otherwise (or on any AI error) a deterministic answer: intro per `kind` + the best sentence(s) of the top 3 passages (tutor: a quote + a guiding question); no hit → "Yuklangan materiallarda bu haqida ma’lumot yo‘q."
- **Quiz**: with AI, `generateQuiz()` over ~12k chars sampled evenly from the chunks → `Question`s (`nbq-…` ids, options a–d); without AI (or if it returns nothing) random approved bank questions of the subject, preferring `level`.
- Not done: link sources (YouTube / web pages), collaborators, a background queue for large files (uploads are processed inside the request), re-embedding sources uploaded while AI was off.

### Communities (PRD §5.6)
Tables: `communities` (slug, subject, region, visibility open/closed, owner), `community_members` (PK community+user; `role` owner/admin/member, `status` member/pending/banned — leave/kick/decline delete the row, a ban keeps it), `community_posts` (kind post/announcement/duel, `challenge` jsonb for duel posts, soft delete), `community_comments` (soft delete), `community_reactions` (PK post+user+code), `community_battles` (from/to community, status pending/accepted/declined/cancelled).
- Access: open = anyone joins and anyone (even logged out) reads feed/members/board; closed = join requests, everything members-only. Banned users can't read or re-join. Roles: owner (one, can't leave; deletes; promotes/demotes) > admin (requests, announcements, remove posts/comments, kick/ban members, edit, 5×5) > member (post, react, comment, duel post). Service errors are `CommunityError(status, code)`.
- Notifications: one kind `community` (→ `/c/:slug`, `?tab=members` for requests, `?tab=tournaments` for 5×5): join request (to admins), accepted, @mention in a post/comment (members only, max 10), comment on my post, role change, 5×5 sent/accepted/declined. Helpers in `social/notifications.ts`.
- Seed: the 4 frontend mock communities (`dtm-matematika`, `xorazm-fizika`, `11b-sinf` closed, `tarix-ixlosmandlari`) with demo members and two announcements, created once.
- Not done: community chat (the UI has none; reuse `messages.ts` + `hub.ts` if added), live feed push (clients refetch; `community` notifications invalidate the caches), playing out a 5×5 battle (only the challenge handshake), scheduled events, ownership transfer.

### Teacher classes + assignments (PRD §8.8)
Tables (`db/schema-teacher.ts`): `classes` (6-char code, subject, teacher), `class_members` (students only), `assignments` (title, topic, source bank/notebook, **snapshot** `questions` jsonb incl. answers, `due_at`, `max_attempts`, `time_limit_sec`, job claims `due_soon_at` / `closed_at`), `assignment_attempts` (number, `deadline` = min(start + time limit, due), `served_at` of the open question, answered/correct/total, `finished_at`, reason completed/timeout), `assignment_answers` (per index: answer or null, correct, time, topic).
- Role: `users.role` teacher/moderator/admin may create classes; the UI's "O‘qituvchi bo‘lish" calls `POST /teacher/enable`. Seed: `nilu_math` is a teacher with "11-B sinf" (code `B11X7K`, 8 demo students incl. `aziz_dtm`, one assignment).
- Attempts are server-authoritative like daily duels: one question at a time, time measured from `served_at`, deadline + 1.5 s grace; late answers / refreshes after the deadline close the attempt (rest = unanswered, score 0). Single answers are never marked; the result reveals correct answers + explanations only when no attempts are left or the due date passed (the teacher always sees them). Score = % correct; the best attempt counts.
- Job `startTeacherJobs()` every `TEACHER_SWEEP_MS` (60 s): closes expired attempts, "due soon" (`ASSIGNMENT_DUE_SOON_HOURS`, 24) to students without a finished attempt (skipped for assignments created inside the window), due-date summary to the teacher. Expired attempts are also closed lazily on reads.
- Notifications kind `assignment`: new (→ `/assignments/:id`), due soon, graded (stored read when the student finished on the result screen), teacher summary (→ `/teacher?c=…&tab=assignments`).
- Not done: editing an assignment, late submissions, manual grading / open-answer questions, XP for assignments. (Class tournaments: done, see "Moderation, roles, bans".)
### Tournaments
Tables: `tournaments` (format arena/swiss/knockout, subject, mode, rated, status upcoming → live → finished / cancelled, `starts_at`, `duration_min`, `rounds`/`current_round`, rating limits, `max_players`, optional `community_id`, `prize_xp[]`), `tournament_players` (rating at registration, points, W/D/L, arena `streak`, `byes`, knockout `seed`/`eliminated_round`, `withdrawn` = arena pause / swiss-knockout withdrawal, final `rank` + granted `prize_xp`), `tournament_games` (round, slot, a, b (null = bye), `duel_id`, status pending/playing/done, result a/b/draw/bye/void/double_forfeit, `forfeit`, duel scores, tournament points + fire flags).
- **Job** (`engine.ts`, every `TOURNEY_TICK_MS`, serialized per tournament by an in-memory lock): `tournament` notification "starting soon" `TOURNEY_REMIND_MIN` before; at `starts_at` < 2 players → cancelled (+notification), else live. Every game is `Duel.launch({ source: "tournament", tournament: { id, name, round, onEnd } })` with the tournament's `rated` flag; the players get `tournament.paired` and `match.found.tournament`; the duel's `onEnd` hook records the result. Tournament duels never offer a rematch. A `tournament.watch` from a player whose live duel belongs to that tournament re-syncs it (the duel page uses this instead of `queue.join`).
- **Arena**: pairs registered, not paused players who are watching the page (`tournament.watch`), online and not in another duel, neighbours by points, avoiding an immediate rematch. Win 2 / draw 1 / loss 0; 2+ wins in a row before a game = fire → doubled. At `starts_at + duration_min` no new games; it finishes when the last running game ends. Late join allowed while live.
- **Swiss**: rounds = min(`rounds`, players − 1). Pairing by points then rating with backtracking so nobody meets twice; odd → the lowest player without a bye gets a bye (1 point). Win 1 / draw ½. Next round when every game is done. Standings: points, Buchholz, wins, rating.
- **Knockout**: seeds by rating at the start, bracket of the next power of 2 (standard order, byes to the top seeds). Earlier rounds = 1 win (draws replayed, max 3 games), final = first to 2 (max 5); then the better seed. Ranks: champion, finalist, then by the round lost in, then seed.
- **No-shows** (swiss/knockout): a pending game whose player is offline / in another duel for `TOURNEY_NOSHOW_MS` (60 s) is forfeited; both away → `double_forfeit` (0–0; knockout: the better seed goes through). Withdrawn players forfeit at once. Games running at a restart: arena drops them (`void`), swiss/knockout replay them.
- **Finish**: ranks stored; prize XP `prize_xp[rank-1]` (default 300/200/100) via `awardXp()` to players with at least one game; `tournament` result notification to everyone.
- **Live push**: `tournament.updated` (TournamentDetail with each viewer's own `registered`/`joinBlock`, debounced 250 ms) to sockets in `tournament:<id>`.
- **Community tournaments**: created by the community's admins (organizer = community name), only members can join. **Evening arena**: the server keeps a platform blitz arena at 20:00 Tashkent for today/tomorrow (subject rotates; `TOURNEY_AUTO_SCHEDULE=0` turns it off). Seed adds a sample swiss + a `dtm-matematika` knockout once.

### Moderation, roles, bans (backend `src/moderation/`)
- **Roles**: `users.role` moderator / admin = staff (queue); admin also roles + admin panel. Seed makes `aziz_dtm` (the frontend's default demo session) an admin; `pnpm make-admin <username> [role]` for real accounts (logged with actor null, `details.via = "cli"`).
- **Reports** (`reports` + `content_author_id`, `snapshot`, `resolved_by/at`, `action`): queue item = all reports on one target. Chat reports (`context: "chat"`) snapshot the reported user's last 10 messages to the reporter.
- **Bans** (`user_sanctions` kind ban, `until` null = permanent, `lifted_at`): `authOptional` (so every REST route) answers 403 `{ error: "banned", until, reason }`, the socket handshake fails with `banned`, every login endpoint refuses (403 `banned`), live sockets are dropped at ban time. Checked against an in-memory cache (`moderation/bans.ts`; refreshed every 30 s, so a ban from another instance/process applies within 30 s). Public reads without a token still work.
- **Warnings**: `user_sanctions` kind warn + notification kind `moderation`. Every action goes to `moderation_log`.
- **Badges** (`user_badges`): `/me` and `/users/:username` include `badges: UserBadge[]` (`{ code, count, lastAt }`); `champion` is awarded to rank 1 (with ≥ 1 game) when a tournament finishes.
- **Class tournaments**: `TournamentCreatePayload.classId` (the class teacher only: 403 `not_class_teacher`, 404 `class_not_found`, 400 `bad_scope` with `communitySlug`), `tournaments.class_id`, `TournamentInfo.class`. Only the class's students + teacher can join (`members_only`), the list hides them from everyone else (`GET /tournaments?class=<id>` filters), students get a `tournament` notification on create.

## Socket.IO events
Tournaments: client → server `tournament.watch|unwatch {tournamentId}`; server → client `tournament.updated` (TournamentDetail), `tournament.paired` (TournamentPairedPayload). Notification kind `tournament` (→ `/t/:id`: soon / started (arena) / round paired / result / cancelled).
See `src/contract/events.ts`. Client → server: `queue.join {subjectId, mode, rated, language, vsBot?}`, `queue.leave`, `answer.submit`, `reaction.send`, `client.focus_lost`, `duel.resign`, `rematch.request|accept|decline {duelId}`, `challenge.wait|accept {code}`. Server → client: `match.found`, `duel.countdown`, `question.show`, `opponent.answered`, `question.result`, `reaction.send`, `duel.end`, `rematch.offered`, `rematch.declined`, `challenge.error`.

Rematch: either player sends `rematch.request {duelId}` within 2 min of `duel.end`; the other gets `rematch.offered`; `rematch.accept` (or both requesting) starts a new duel with the same subject/mode/rated and sends `match.found` to both. Vs a bot the bot accepts immediately. `rematch.declined.reason`: declined / expired / unavailable (opponent offline, busy, or rematch already played).
Social (server → client, sent to every tab of the user): `message.new` (ChatMessage, to both sender and recipient), `message.read` (`{ conversationId, readerId, peerId, at }`), `notification.new` (AppNotification). Sending is REST only. `:peer` in social routes accepts a user id or a username.
Notification kinds: `friend_request`, `friend_accepted`, `duel_invite` (challenge link received → `/d/:code`), `rematch_missed` (opponent was offline/busy or the offer expired), `duel_result` (→ `/duel/:id/result`; stored already-read when the player was connected at the end of a live duel; daily results are always unread), `daily_turn` (→ `/daily-duels`: challenged / opponent joined / opponent finished / reminder), `league` (→ `/league`: week-end promoted / demoted / stayed), `community` (→ `/c/:slug`: join request / accepted / mention / comment / role / 5×5), `assignment` (→ `/assignments/:id` or `/teacher?c=`: new / due soon / graded / due-date summary).
Rooms (server → client, to each member in the room, own perspective): `room.updated` (RoomInfo: members, roles, live presence, settings), `room.message` (RoomMessage), `room.kicked` (`{ roomId, code }` to the removed user). Join/leave/chat are REST.
Notification kinds: `friend_request`, `friend_accepted`, `duel_invite` (challenge link received → `/d/:code`), `rematch_missed` (opponent was offline/busy or the offer expired), `duel_result` (→ `/duel/:id/result`; stored already-read when the player was connected at the end of a live duel; daily results are always unread), `daily_turn` (→ `/daily-duels`: challenged / opponent joined / opponent finished / reminder), `league` (→ `/league`: week-end promoted / demoted / stayed).

Friend link: creator `POST /challenges`, then sends `challenge.wait {code}` from the duel page; the friend sends `challenge.accept {code}` → one duel (source `link`). The code is claimed atomically (single use). `challenge.error.reason`: not_found, expired, used, cancelled, own, not_owner, host_offline (creator isn't waiting), busy. Both events re-sync instead if the user already has a live duel.
