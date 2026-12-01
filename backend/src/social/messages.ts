// 1:1 direct messages (PRD §5.3). One `conversations` row per user pair; per-side read markers give unread counts.
// Messages are sent over REST and pushed live to both sides as `message.new`.
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "../db/index.js";
import type { ChatChallenge, ChatMessage, ChatMessageKind } from "../contract/events.js";
import { emitToUser } from "../realtime/hub.js";

type Conv = typeof schema.conversations.$inferSelect;
type Msg = typeof schema.messages.$inferSelect;

const pair = (x: string, y: string) => (x < y ? ([x, y] as const) : ([y, x] as const));
const peerOf = (c: Conv, me: string) => (c.userA === me ? c.userB : c.userA);
const myReadAt = (c: Conv, me: string) => (c.userA === me ? c.aReadAt : c.bReadAt);

export function toChatMessage(m: Msg, c: Pick<Conv, "userA" | "userB">): ChatMessage {
  return {
    id: m.id,
    conversationId: m.conversationId,
    from: m.senderId,
    to: m.senderId === c.userA ? c.userB : c.userA,
    kind: m.kind,
    text: m.text,
    ...(m.challenge ? { challenge: m.challenge } : {}),
    at: m.createdAt.getTime(),
  };
}

export async function findConversation(me: string, peer: string) {
  const [a, b] = pair(me, peer);
  return db.query.conversations.findFirst({ where: and(eq(schema.conversations.userA, a), eq(schema.conversations.userB, b)) });
}

async function getOrCreateConversation(me: string, peer: string): Promise<Conv> {
  const [a, b] = pair(me, peer);
  const [created] = await db.insert(schema.conversations).values({ userA: a, userB: b }).onConflictDoNothing().returning();
  return created ?? (await findConversation(me, peer))!;
}

/** Stores a message, bumps the conversation and pushes `message.new` to both users (all tabs). */
export async function sendMessage(from: string, to: string, input: { kind: ChatMessageKind; text: string; challenge?: ChatChallenge }) {
  const conv = await getOrCreateConversation(from, to);
  const msg = await db.transaction(async (tx) => {
    const [m] = await tx.insert(schema.messages).values({ conversationId: conv.id, senderId: from, kind: input.kind, text: input.text, challenge: input.challenge }).returning();
    // The sender has obviously read everything up to their own message.
    // now() is the transaction start, i.e. exactly this message's created_at.
    const mine = conv.userA === from ? { aReadAt: sql`now()` } : { bReadAt: sql`now()` };
    await tx.update(schema.conversations).set({ lastMessageAt: m.createdAt, ...mine }).where(eq(schema.conversations.id, conv.id));
    return m;
  });
  const dto = toChatMessage(msg, conv);
  emitToUser(to, "message.new", dto);
  emitToUser(from, "message.new", dto);
  return dto;
}

/** Unread = messages from the other side created after my read marker. */
/** Columns are written fully qualified: drizzle renders bare column refs unqualified inside select(), which would bind to `m`. */
const unreadExpr = (me: string) => sql<number>`(
  select count(*)::int from "messages" m
  where m.conversation_id = "conversations"."id"
    and m.sender_id <> ${me}
    and m.created_at > coalesce(case when "conversations"."user_a" = ${me} then "conversations"."a_read_at" else "conversations"."b_read_at" end, 'epoch'::timestamptz)
)`;

const mine = (me: string) => or(eq(schema.conversations.userA, me), eq(schema.conversations.userB, me));

/** Conversation list (newest first) with the last message and unread count. */
export async function listConversations(me: string, limit = 50) {
  const convs = await db
    .select({ c: schema.conversations, unread: unreadExpr(me) })
    .from(schema.conversations)
    .where(mine(me))
    .orderBy(desc(schema.conversations.lastMessageAt))
    .limit(limit);
  if (!convs.length) return [];
  const last = await db
    .selectDistinctOn([schema.messages.conversationId])
    .from(schema.messages)
    .where(inArray(schema.messages.conversationId, convs.map((x) => x.c.id)))
    .orderBy(schema.messages.conversationId, desc(schema.messages.createdAt), desc(schema.messages.id));
  const lastBy = new Map(last.map((m) => [m.conversationId, m]));
  return convs
    .filter(({ c }) => lastBy.has(c.id))
    .map(({ c, unread }) => ({
      conversationId: c.id,
      peerId: peerOf(c, me),
      unread,
      lastMessage: toChatMessage(lastBy.get(c.id)!, c),
      readAt: myReadAt(c, me)?.getTime() ?? null,
    }));
}

export async function unreadMessages(me: string) {
  const [r] = await db
    .select({ messages: sql<number>`coalesce(sum(${unreadExpr(me)}), 0)::int`, conversations: sql<number>`count(*) filter (where ${unreadExpr(me)} > 0)::int` })
    .from(schema.conversations)
    .where(mine(me));
  return { messages: r?.messages ?? 0, conversations: r?.conversations ?? 0 };
}

/** One page of history, oldest → newest. `before` is a message id (cursor = older than that message). */
export async function history(me: string, peer: string, opts: { limit: number; before?: string }) {
  const conv = await findConversation(me, peer);
  if (!conv) return { conversationId: null, messages: [] as ChatMessage[], hasMore: false, peerReadAt: null as number | null };
  const conds = [eq(schema.messages.conversationId, conv.id)];
  if (opts.before) {
    // Row comparison in SQL keeps microsecond precision (JS Dates would truncate to ms).
    conds.push(sql`(${schema.messages.createdAt}, ${schema.messages.id}) < (select m2.created_at, m2.id from ${schema.messages} m2 where m2.id = ${opts.before} and m2.conversation_id = ${conv.id})`);
  }
  const rows = await db
    .select()
    .from(schema.messages)
    .where(and(...conds))
    .orderBy(desc(schema.messages.createdAt), desc(schema.messages.id))
    .limit(opts.limit + 1);
  const page = rows.slice(0, opts.limit).reverse();
  return {
    conversationId: conv.id,
    messages: page.map((m) => toChatMessage(m, conv)),
    hasMore: rows.length > opts.limit,
    /** The other side's read marker (for "seen" ticks). */
    peerReadAt: myReadAt(conv, peer)?.getTime() ?? null,
  };
}

/** Moves my read marker to now and tells both sides (`message.read`). */
export async function markRead(me: string, peer: string) {
  const conv = await findConversation(me, peer);
  if (!conv) return null;
  const [row] = await db
    .update(schema.conversations)
    .set(conv.userA === me ? { aReadAt: sql`now()` } : { bReadAt: sql`now()` })
    .where(eq(schema.conversations.id, conv.id))
    .returning();
  const at = (myReadAt(row, me) ?? new Date()).getTime();
  const payload = { conversationId: conv.id, readerId: me, peerId: peer, at };
  emitToUser(me, "message.read", payload);
  emitToUser(peer, "message.read", payload);
  return payload;
}
