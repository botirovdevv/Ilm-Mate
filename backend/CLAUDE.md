# Ilm-Mate backend — instructions for Claude / developers

Real-time quiz-duel server for the Ilm-Mate EdTech app (Uzbek "chess.com for learning").
Spec: the team PRD (sections referenced as "PRD §x.y" in code comments). Frontend lives in `../frontend`.

## Stack
- Node.js (ESM) + TypeScript 7, run with `tsx` in dev
- Express 5 (REST under `/api`) + Socket.IO 4 (duels) on one HTTP server — `src/index.ts`
- PostgreSQL + Drizzle ORM (`src/db/schema.ts`), migrations via `drizzle-kit push`
- Glicko-2 ratings (`glicko2` package) — `src/rating/glicko.ts`
- AI via OpenAI Chat Completions (`src/ai/openai.ts`); without `OPENAI_API_KEY` every AI call returns a deterministic fallback
- Package manager: **pnpm**

## Commands
```bash
cp .env.example .env        # then set DATABASE_URL / JWT_SECRET
pnpm install
pnpm db:push                # create/alter tables from src/db/schema.ts
pnpm db:seed                # questions + demo users + bots (idempotent)
pnpm dev                    # http://localhost:4000  (REST: /api, Socket.IO on the same port)
pnpm typecheck
pnpm smoke                  # e2e: two users play a full duel over Socket.IO (server must be running)
pnpm test:auth              # Telegram hash unit checks + (server up) phone OTP / onboarding / Telegram e2e
pnpm smoke:social           # e2e: friend link (/d/:code) duel, rematch accept/decline, bot rematch
```
Local Postgres on this machine runs on port **5434** (`postgres://macbook@localhost:5434/ilm_mate`). Elsewhere use your own URL.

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
  rating/glicko.ts      Glicko-2 wrapper (min RD 50, provisional RD > 110)
  routes/api.ts         REST endpoints (mounts routes/auth.ts at /api/auth)
  routes/auth.ts        login endpoints: dev-login, telegram, google, phone OTP, username onboarding
  login/                accounts.ts (identities → users, default ratings, publicUser), telegram.ts (hash check),
                        google.ts (ID token via JWKS), otp.ts (codes + limits), sms.ts (console / Eskiz stub)
  ai/openai.ts          explainAnswer(), generateQuiz()
scripts/smoke-duel.ts   end-to-end duel test
scripts/test-auth.ts    auth tests
scripts/smoke-social.ts friend link duel + rematch (human and bot) + error cases  (pnpm smoke:social)
```

## Rules that must not be broken
1. **The server is authoritative** (PRD §4.11): timer deadlines, question order and scoring are computed here. `question.show` never includes the correct answer; it is sent only in `question.result` after the question closes.
2. **Contract**: `src/contract/events.ts` must stay byte-identical (except the first comment line and `.js` import suffix) with `frontend/src/lib/types/events.ts`. Change both together. Check with:
   `diff <(tail -n +2 src/contract/events.ts | sed 's|domain.js|domain|') ../frontend/src/lib/types/events.ts`
3. Events are emitted **per user perspective**: each player receives `me`/`opponent` from their own side.
4. Bot duels are always unrated. Rated + human-vs-human only updates `ratings` and inserts `rating_history`.
5. One live duel per user (`activeDuels`). A `queue.join` while in a duel re-syncs (page refresh) instead of queueing.
6. ESM: relative imports need the `.js` suffix.

## Auth
All methods return the same 30-day JWT (`{ token, user, isNew, needsUsername }`). Socket.IO clients pass it as `io(url, { auth: { token } })`; REST as `Authorization: Bearer <token>`.
- **Telegram** Login Widget (`TELEGRAM_BOT_TOKEN`), **Google** ID token (`GOOGLE_CLIENT_ID`), **phone OTP** (console SMS in dev, `SMS_PROVIDER=eskiz` stub for prod). A method is off when its env is empty; `GET /api/auth/providers` tells the frontend.
- Identities live on `users` (`telegram_id`, `google_sub`, `phone`, all unique). First login creates the user + 12 default ratings with a temporary `user_xxxx` username and `username_set=false`; the client then calls `POST /auth/username`. A login request that carries a valid Bearer token links the identity to that user instead.
- Never return raw user rows: use `publicUser()` (others) / `selfUser()` (own `/me`) from `login/accounts.ts`; they strip phone/email/identity ids.
- OTP: 6 digits, HMAC-hashed with `JWT_SECRET`, 5 min TTL, 5 attempts, 1 request/60 s and 5/hour per phone, 20/hour per IP (in memory). In non-production with the console sender the response includes `devCode`.
- `dev-login` works only when `NODE_ENV != production` (or `ALLOW_DEV_LOGIN=1`).

## REST endpoints (`/api`)
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | /health | – | `{ ok, ai }` |
| GET | /auth/providers | – | `{ telegram, google, phone, dev }` booleans |
| POST | /auth/dev-login | – | dev only. `{ username, name?, region? }` → session |
| POST | /auth/telegram | opt | widget payload `{ id, first_name, …, auth_date, hash }` → session |
| POST | /auth/google | opt | `{ credential }` (GIS ID token) → session |
| POST | /auth/phone/request | – | `{ phone }` → `{ phone, expiresIn, devCode? }`; 429 `too_soon`/`too_many_requests` |
| POST | /auth/phone/verify | opt | `{ phone, code }` → session; 400 `invalid_code` (+`attemptsLeft`), `code_expired`; 429 `too_many_attempts` |
| POST | /auth/username | ✓ | `{ username, name? }` → session with a fresh token; 409 `username_taken` |
| GET | /auth/username-available?username= | – | `{ available }` |
| GET | /me | ✓ | user + `needsUsername` + `linked{telegram,google,phone}` + `ratings[]` (with `history` last 30) |
| GET | /users/:username | – | public user fields + ratings (no identities / needsUsername) |
| GET | /users/:username/duels?limit= | – | array of DuelRecord (newest first) |
| GET | /duels/:id | opt | DuelRecord from the viewer's perspective (Review/Result screens) |
| GET | /duels/:id/comments | – | review comments |
| POST | /duels/:id/comments | ✓ | `{ questionId, text }` |
| GET | /leaderboard?subject&mode&scope&region&limit | opt | provisional (RD>110) and bots excluded |
| GET/POST/DELETE | /friends, /friends/:username, /friends/:username/accept | ✓ | pending/accepted |
| POST | /reports | ✓ | 3 reports on a question pull it from duels |
| POST | /ai/explain | opt | `{ questionId, picked }` → `{ text, source: "ai" \| "fallback" }` |
| POST | /ai/quiz | opt | `{ subjectId, count, sourceText? }` → AI questions or random bank questions |
| POST | /challenges | ✓ | `{ subjectId, mode: bullet\|blitz\|rapid, rated? }` → 201 ChallengeInfo (6-char code, 1 h TTL) |
| GET | /challenges/:code | opt | ChallengeInfo (`status`: open/accepted/expired/cancelled, `isMine`), 404 if unknown |
| DELETE | /challenges/:code | ✓ | creator cancels an open challenge |

DuelRecord shape = `frontend/src/lib/realtime/duel-records.ts`.

## Socket.IO events
See `src/contract/events.ts`. Client → server: `queue.join {subjectId, mode, rated, language, vsBot?}`, `queue.leave`, `answer.submit`, `reaction.send`, `client.focus_lost`, `duel.resign`, `rematch.request|accept|decline {duelId}`, `challenge.wait|accept {code}`. Server → client: `match.found`, `duel.countdown`, `question.show`, `opponent.answered`, `question.result`, `reaction.send`, `duel.end`, `rematch.offered`, `rematch.declined`, `challenge.error`.

Rematch: either player sends `rematch.request {duelId}` within 2 min of `duel.end`; the other gets `rematch.offered`; `rematch.accept` (or both requesting) starts a new duel with the same subject/mode/rated and sends `match.found` to both. Vs a bot the bot accepts immediately. `rematch.declined.reason`: declined / expired / unavailable (opponent offline, busy, or rematch already played).
Friend link: creator `POST /challenges`, then sends `challenge.wait {code}` from the duel page; the friend sends `challenge.accept {code}` → one duel (source `link`). The code is claimed atomically (single use). `challenge.error.reason`: not_found, expired, used, cancelled, own, not_owner, host_offline (creator isn't waiting), busy. Both events re-sync instead if the user already has a live duel.
