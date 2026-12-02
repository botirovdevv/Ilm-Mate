# Ilm-Mate

Istalgan fan bo‘yicha jonli test-duel, reyting va duel’dan keyin birgalikdagi tahlil. AKHU Hackathon · EdTech.

```
frontend/   Next.js 16 + TypeScript + Tailwind (veb-ilova)
backend/    Node.js + TypeScript · Express (REST /api) · Socket.IO · PostgreSQL + Drizzle · Glicko-2
```

## Backend dasturchi uchun — shu yerdan boshlang

1. [`backend/HANDOFF.md`](backend/HANDOFF.md) — nima tayyor, nima qolgan (ustuvorlik tartibida).
2. [`backend/CLAUDE.md`](backend/CLAUDE.md) — stek, buyruqlar, buzilmasligi kerak bo‘lgan qoidalar, barcha endpoint va eventlar.
3. Kontrakt (frontend bilan umumiy): `backend/src/contract/events.ts` ⇄ `frontend/src/lib/types/events.ts` — ikkalasini birga o‘zgartiring.

## Ikkala serverni lokal ishga tushirish

Talab: Node 20+, pnpm, PostgreSQL 16 + pgvector (macOS: `brew install postgresql@16 pgvector`), bo‘sh `ilm_mate` bazasi (`createdb ilm_mate`).

```bash
# 1) Backend — http://localhost:4000
cd backend
cp .env.example .env          # DATABASE_URL va JWT_SECRET ni to‘ldiring
pnpm install
pnpm db:push && pnpm db:seed  # jadvallar + savollar, demo userlar, botlar
pnpm dev

# 2) Frontend — http://localhost:3000
cd frontend
cp .env.example .env.local    # real backend uchun NEXT_PUBLIC_USE_MOCK=0 qiling
pnpm install
pnpm dev
```

Tekshirish:
- `cd backend && pnpm smoke` — ikki foydalanuvchi Socket.IO orqali to‘liq duel o‘ynaydi.
- Brauzerda: `http://localhost:3000/uz/duel/live?subject=math&mode=blitz&rated=0&bot=1` — bot bilan duel → natija → tahlil.

`NEXT_PUBLIC_USE_MOCK=1` bo‘lsa frontend backend’siz ishlaydi (mock bot, lokal ma’lumotlar).
