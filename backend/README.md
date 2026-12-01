# Ilm-Mate — backend

Bu papka backend uchun (NestJS / Express yoki FastAPI + Socket.IO + Supabase/PostgreSQL), PRD §9.4 ga ko‘ra.

## Frontend bilan kontrakt
- Real-time duel hodisalari (Socket.IO, `duel:<id>` kanali): `frontend/src/lib/types/events.ts`
- Ma’lumot tiplari (savol, o‘yinchi, rejimlar): `frontend/src/lib/types/domain.ts`
- Frontend hozir mock rejimida ishlaydi. Haqiqiy serverga ulash uchun `frontend/.env.local`:

```
NEXT_PUBLIC_USE_MOCK=0
NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
NEXT_PUBLIC_API_URL=http://localhost:4000/api
```

## Muhim qoidalar (PRD §4.11)
- Taymer, savollar tartibi va ball hisobi faqat serverda.
- `question.show` da javob yuborilmaydi; to‘g‘ri javob `question.result` da keladi.
- `question.show.deadline` — server vaqti (epoch ms), mijoz faqat ko‘rsatadi.
