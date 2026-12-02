// Ilm-Mate backend entry: Express REST (/api) + Socket.IO (duels) on one HTTP server.
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "./lib/rate-limit.js";
import { config, corsOrigins, devLoginEnabled } from "./config.js";
import { api } from "./routes/api.js";
import { createRealtime } from "./realtime/socket.js";
import { startDailyJobs } from "./daily/daily.js";
import { startLeagueJobs } from "./leagues/leagues.js";
import { startTeacherJobs } from "./teacher/teacher.js";
import { startTournaments } from "./tournaments/engine.js";
import { startBanSync } from "./moderation/bans.js";

const app = express();
// Behind one reverse proxy (Cloudflare Tunnel / Nginx): take the client IP from X-Forwarded-For (per-IP OTP limit).
app.set("trust proxy", 1);
app.disable("x-powered-by");
// Security headers. The API serves JSON (+ notebook files), never HTML, so CSP is fully locked down.
app.use(
  helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "cross-origin" }, // the frontend (another origin) downloads notebook files
  }),
);
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json({ limit: "2mb" }));
// Coarse per-IP ceiling for the whole API (abuse / scraping); endpoints add their own tighter limits.
app.use("/api", rateLimit(1200, 60_000, "api"));
app.use("/api", api);
app.get("/", (_req, res) => res.json({ name: "ilm-mate-backend", api: "/api", socket: "socket.io" }));

const http = createServer(app);
const realtime = createRealtime(http);
startDailyJobs(); // settles overdue daily (async) duel turns every DAILY_SWEEP_MS
startLeagueJobs(); // closes finished league weeks (promotion / demotion) every LEAGUE_SWEEP_MS
startTeacherJobs(); // closes expired assignment attempts, due-soon / due-date notifications every TEACHER_SWEEP_MS
startTournaments(realtime.io, realtime.mm); // starts / pairs / finishes tournaments every TOURNEY_TICK_MS
startBanSync(); // loads active bans (auth middleware + socket handshake check them) and refreshes every 30 s

if (devLoginEnabled && corsOrigins.some((o) => !/localhost|127\.0\.0\.1/.test(o))) {
  console.warn("WARNING: dev-login is ON while CORS allows a public origin — anyone can sign in as any plain account. Set NODE_ENV=production.");
}

http.listen(config.PORT, () => {
  console.log(`ilm-mate backend on http://localhost:${config.PORT} (cors: ${corsOrigins.join(", ")})`);
});
