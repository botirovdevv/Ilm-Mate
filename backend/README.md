# Ilm-Mate — backend

Node.js + TypeScript · Express (REST `/api`) · Socket.IO (real-time duels) · PostgreSQL + Drizzle · Glicko-2.

```bash
cp .env.example .env     # DATABASE_URL, JWT_SECRET
pnpm install
pnpm db:push && pnpm db:seed
pnpm dev                 # http://localhost:4000
pnpm smoke               # two users play a full duel (server must be running)
```

- Developer/Claude guide: [CLAUDE.md](CLAUDE.md) — stack, rules, endpoints, events
- Status and next steps: [HANDOFF.md](HANDOFF.md)
- Contract shared with the frontend: `src/contract/events.ts` ⇄ `../frontend/src/lib/types/events.ts`
