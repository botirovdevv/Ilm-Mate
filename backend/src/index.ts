// Ilm-Mate backend entry: Express REST (/api) + Socket.IO (duels) on one HTTP server.
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { config, corsOrigins } from "./config.js";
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
app.use(cors({ origin: corsOrigins, credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use("/api", api);
app.get("/", (_req, res) => res.json({ name: "ilm-mate-backend", api: "/api", socket: "socket.io" }));

const http = createServer(app);
const realtime = createRealtime(http);
startDailyJobs(); // settles overdue daily (async) duel turns every DAILY_SWEEP_MS
startLeagueJobs(); // closes finished league weeks (promotion / demotion) every LEAGUE_SWEEP_MS
startTeacherJobs(); // closes expired assignment attempts, due-soon / due-date notifications every TEACHER_SWEEP_MS
startTournaments(realtime.io, realtime.mm); // starts / pairs / finishes tournaments every TOURNEY_TICK_MS
startBanSync(); // loads active bans (auth middleware + socket handshake check them) and refreshes every 30 s

http.listen(config.PORT, () => {
  console.log(`ilm-mate backend on http://localhost:${config.PORT} (cors: ${corsOrigins.join(", ")})`);
});
