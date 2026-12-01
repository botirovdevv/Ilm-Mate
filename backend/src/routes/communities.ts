// REST for communities (PRD §5.6) — mounted at /api/communities. Logic: src/communities/communities.ts.
// Reads take an optional JWT (open communities are public); every write needs one.
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { authOptional, authRequired } from "../auth.js";
import {
  CommunityError,
  REACTIONS,
  addComment,
  banMember,
  communityInfo,
  createBattle,
  createCommunity,
  createDuelPost,
  createPost,
  decideBattle,
  decideRequest,
  deleteCommunity,
  joinCommunity,
  kickMember,
  leaderboard,
  leaveCommunity,
  listBattles,
  listComments,
  listCommunities,
  listMembers,
  listPosts,
  removeComment,
  removePost,
  setRole,
  toggleReaction,
  unbanMember,
  updateCommunity,
} from "../communities/communities.js";
import { wrap } from "./wrap.js";

export const communitiesRouter = Router();
const SUBJECTS = ["math", "physics", "uzlang", "history"] as const;

/** wrap() + CommunityError → its status and `{ error }`. */
const cw = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  wrap(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof CommunityError) return res.status(e.status).json({ error: e.code });
      throw e;
    }
  });

const me = (req: Request) => req.user!;
const slugOf = (req: Request) => String(req.params.slug);

const createBody = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(500).optional(),
  subjectId: z.enum(SUBJECTS),
  region: z.string().trim().max(40).optional(),
  visibility: z.enum(["open", "closed"]).optional(),
});
const patchBody = z.object({
  name: z.string().trim().min(3).max(60).optional(),
  description: z.string().trim().max(500).optional(),
  region: z.string().trim().max(40).nullable().optional(),
  visibility: z.enum(["open", "closed"]).optional(),
});

communitiesRouter.get(
  "/",
  authOptional,
  cw(async (req, res) => {
    const q = z
      .object({
        scope: z.enum(["all", "mine"]).default("all"),
        q: z.string().trim().max(60).optional(),
        subject: z.enum(SUBJECTS).optional(),
        member: z.string().trim().max(40).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(req.query);
    res.json(await listCommunities(req.user?.id, q));
  }),
);

communitiesRouter.post("/", authRequired, cw(async (req, res) => res.status(201).json(await createCommunity(me(req).id, createBody.parse(req.body)))));

communitiesRouter.get("/:slug", authOptional, cw(async (req, res) => res.json(await communityInfo(slugOf(req), req.user?.id))));
communitiesRouter.patch("/:slug", authRequired, cw(async (req, res) => res.json(await updateCommunity(slugOf(req), me(req).id, patchBody.parse(req.body)))));
communitiesRouter.delete(
  "/:slug",
  authRequired,
  cw(async (req, res) => {
    await deleteCommunity(slugOf(req), me(req).id);
    res.json({ ok: true });
  }),
);

// ---------- Membership ----------
communitiesRouter.post("/:slug/join", authRequired, cw(async (req, res) => res.json(await joinCommunity(slugOf(req), me(req)))));
communitiesRouter.post("/:slug/leave", authRequired, cw(async (req, res) => res.json(await leaveCommunity(slugOf(req), me(req).id))));

communitiesRouter.get(
  "/:slug/members",
  authOptional,
  cw(async (req, res) => {
    const { status } = z.object({ status: z.enum(["member", "pending", "banned"]).default("member") }).parse(req.query);
    res.json(await listMembers(slugOf(req), req.user?.id, status));
  }),
);
const target = (req: Request) => String(req.params.user);
communitiesRouter.post("/:slug/members/:user/accept", authRequired, cw(async (req, res) => res.json(await decideRequest(slugOf(req), me(req), target(req), true))));
communitiesRouter.post("/:slug/members/:user/decline", authRequired, cw(async (req, res) => res.json(await decideRequest(slugOf(req), me(req), target(req), false))));
communitiesRouter.post("/:slug/members/:user/kick", authRequired, cw(async (req, res) => res.json(await kickMember(slugOf(req), me(req).id, target(req)))));
communitiesRouter.post("/:slug/members/:user/ban", authRequired, cw(async (req, res) => res.json(await banMember(slugOf(req), me(req).id, target(req)))));
communitiesRouter.delete("/:slug/members/:user/ban", authRequired, cw(async (req, res) => res.json(await unbanMember(slugOf(req), me(req).id, target(req)))));
communitiesRouter.post(
  "/:slug/members/:user/role",
  authRequired,
  cw(async (req, res) => {
    const { role } = z.object({ role: z.enum(["admin", "member"]) }).parse(req.body);
    res.json(await setRole(slugOf(req), me(req), target(req), role));
  }),
);

communitiesRouter.get(
  "/:slug/leaderboard",
  authOptional,
  cw(async (req, res) => {
    const { sort } = z.object({ sort: z.enum(["rating", "weekly"]).default("rating") }).parse(req.query);
    res.json(await leaderboard(slugOf(req), req.user?.id, sort));
  }),
);

// ---------- Feed ----------
communitiesRouter.get(
  "/:slug/posts",
  authOptional,
  cw(async (req, res) => {
    const q = z.object({ before: z.string().uuid().optional(), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    res.json(await listPosts(slugOf(req), req.user?.id, q));
  }),
);
communitiesRouter.post(
  "/:slug/posts",
  authRequired,
  cw(async (req, res) => {
    const body = z.object({ text: z.string().trim().min(1).max(2000), kind: z.enum(["post", "announcement"]).default("post") }).parse(req.body);
    res.status(201).json(await createPost(slugOf(req), me(req), body));
  }),
);
communitiesRouter.delete("/:slug/posts/:id", authRequired, cw(async (req, res) => res.json(await removePost(slugOf(req), me(req).id, String(req.params.id)))));
communitiesRouter.post(
  "/:slug/posts/:id/reactions",
  authRequired,
  cw(async (req, res) => {
    const { code } = z.object({ code: z.enum(REACTIONS as [string, ...string[]]) }).parse(req.body);
    res.json(await toggleReaction(slugOf(req), me(req).id, String(req.params.id), code as (typeof REACTIONS)[number]));
  }),
);
communitiesRouter.get("/:slug/posts/:id/comments", authOptional, cw(async (req, res) => res.json(await listComments(slugOf(req), req.user?.id, String(req.params.id)))));
communitiesRouter.post(
  "/:slug/posts/:id/comments",
  authRequired,
  cw(async (req, res) => {
    const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
    res.status(201).json(await addComment(slugOf(req), me(req), String(req.params.id), text));
  }),
);
communitiesRouter.delete(
  "/:slug/posts/:id/comments/:cid",
  authRequired,
  cw(async (req, res) => res.json(await removeComment(slugOf(req), me(req).id, String(req.params.id), String(req.params.cid)))),
);

/** Duel challenge to the community: creates a `/d/:code` link (like POST /challenges) and posts it to the feed. */
communitiesRouter.post(
  "/:slug/challenges",
  authRequired,
  cw(async (req, res) => {
    const body = z
      .object({
        subjectId: z.enum(SUBJECTS).optional(),
        mode: z.enum(["bullet", "blitz", "rapid"]).default("blitz"),
        rated: z.boolean().default(false),
        text: z.string().trim().max(300).optional(),
      })
      .parse(req.body ?? {});
    res.status(201).json(await createDuelPost(slugOf(req), me(req), body));
  }),
);

// ---------- Group vs group ----------
communitiesRouter.get("/:slug/battles", authOptional, cw(async (req, res) => res.json(await listBattles(slugOf(req), req.user?.id))));
communitiesRouter.post(
  "/:slug/battles",
  authRequired,
  cw(async (req, res) => {
    const body = z.object({ rival: z.string().trim().min(1).max(60), subjectId: z.enum(SUBJECTS).optional() }).parse(req.body);
    res.status(201).json(await createBattle(slugOf(req), me(req), body.rival, body.subjectId));
  }),
);
for (const action of ["accept", "decline", "cancel"] as const) {
  communitiesRouter.post(`/:slug/battles/:id/${action}`, authRequired, cw(async (req, res) => res.json(await decideBattle(slugOf(req), me(req), String(req.params.id), action))));
}
