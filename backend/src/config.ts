import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(8),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  NODE_ENV: z.string().default("development"),
  // ---- Login (PRD §2.2). A method is disabled when its env is empty. ----
  /** Telegram Login Widget: token of the bot linked to the site domain (BotFather /setdomain). */
  TELEGRAM_BOT_TOKEN: z.string().optional().default(""),
  /** Max age of a Telegram widget login (auth_date), seconds. */
  TELEGRAM_AUTH_MAX_AGE: z.coerce.number().default(86400),
  /** Google Identity Services OAuth client id(s), comma-separated. */
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  /** SMS sender for phone OTP: "console" (logs the code; dev only) or "eskiz" (eskiz.uz). */
  SMS_PROVIDER: z.enum(["console", "eskiz"]).default("console"),
  ESKIZ_EMAIL: z.string().optional().default(""),
  ESKIZ_PASSWORD: z.string().optional().default(""),
  ESKIZ_FROM: z.string().default("4546"),
  // ---- Email + password login (src/login/email-auth.ts). Production needs RESEND_API_KEY; dev prints emails to the log. ----
  /** Resend API key (sending access). Empty = console sender (development only). */
  RESEND_API_KEY: z.string().optional().default(""),
  /** From header, e.g. "Ilm-Mate <no-reply@mail.usm0n.uz>" (the domain must be verified in Resend). */
  EMAIL_FROM: z.string().default("Ilm-Mate <no-reply@mail.usm0n.uz>"),
  /** Public frontend origin used in emailed links (verify / reset), no trailing slash. */
  APP_URL: z.string().default("http://localhost:3000"),
  /** Min seconds between two emails (verify / reset) to the same address. Tests lower it. */
  EMAIL_RESEND_SEC: z.coerce.number().int().min(1).default(60),
  /** Dev login is on outside production; set to 1 to force it on (e.g. a demo deployment). */
  ALLOW_DEV_LOGIN: z.string().optional().default(""),
  // ---- Daily (async) duels ----
  /** Time each player has to play their whole set after joining, hours. */
  DAILY_TURN_HOURS: z.coerce.number().positive().default(24),
  /** A random seek nobody joined gets a bot opponent after this many hours. */
  DAILY_SEEK_BOT_HOURS: z.coerce.number().positive().default(12),
  /** How often the expiry job looks for overdue daily turns, ms. */
  DAILY_SWEEP_MS: z.coerce.number().int().min(500).default(60_000),
  /** A player can nudge an opponent who hasn't finished a daily duel once per this many hours (per duel). */
  DAILY_REMIND_HOURS: z.coerce.number().positive().default(6),
  // ---- Weekly XP leagues (PRD §8.3) ----
  /** Players per league group. */
  LEAGUE_GROUP_SIZE: z.coerce.number().int().min(2).default(30),
  /** Max XP a player can earn per (Tashkent) day. */
  XP_DAILY_CAP: z.coerce.number().int().positive().default(1000),
  /** How often the week-end job looks for groups whose week has ended, ms. */
  LEAGUE_SWEEP_MS: z.coerce.number().int().min(500).default(60_000),
  // ---- AI Notebook (PRD §6.7) ----
  /** Uploaded notebook files are stored here (one folder per user). Relative paths resolve from the working dir. */
  UPLOAD_DIR: z.string().default("./uploads"),
  /** Max size of one uploaded file, MB. */
  UPLOAD_MAX_MB: z.coerce.number().positive().default(20),
  /** Per-user storage quota (all notebook sources: files + pasted text), MB. */
  UPLOAD_QUOTA_MB: z.coerce.number().positive().default(200),
  /** Max sources per notebook. */
  NOTEBOOK_MAX_SOURCES: z.coerce.number().int().positive().default(50),
  /** OpenAI embeddings model (1536 dimensions = the `notebook_chunks.embedding` column size). */
  OPENAI_EMBED_MODEL: z.string().default("text-embedding-3-small"),
  // ---- Study rooms: LiveKit audio/video (src/rooms/livekit.ts). Rooms + chat work without it; media is off. ----
  /** Public signaling URL given to browsers, e.g. wss://livekit.usm0n.uz (dev: ws://localhost:7880). */
  LIVEKIT_URL: z.string().optional().default(""),
  LIVEKIT_API_KEY: z.string().optional().default(""),
  LIVEKIT_API_SECRET: z.string().optional().default(""),
  /** Server API URL (RoomService) when it differs from LIVEKIT_URL, e.g. http://127.0.0.1:7880 on the same host. */
  LIVEKIT_API_URL: z.string().optional().default(""),
  // ---- Teacher assignments (src/teacher/teacher.ts) ----
  /** How often the job closes expired attempts and sends due-soon / due-date notifications. */
  TEACHER_SWEEP_MS: z.coerce.number().int().min(500).default(60_000),
  /** "Due soon" notification this many hours before an assignment's due date. */
  ASSIGNMENT_DUE_SOON_HOURS: z.coerce.number().positive().default(24),
  // ---- Tournaments (src/tournaments/) ----
  /** How often the tournament job starts / pairs / finishes tournaments, ms. */
  TOURNEY_TICK_MS: z.coerce.number().int().min(200).default(2000),
  /** Swiss / knockout: a paired player who isn't online (or is in another duel) this long forfeits the game, ms. */
  TOURNEY_NOSHOW_MS: z.coerce.number().int().min(500).default(60_000),
  /** "Starting soon" notification this many minutes before the start. */
  TOURNEY_REMIND_MIN: z.coerce.number().positive().default(5),
  /** Keep a platform arena scheduled every evening (20:00 Tashkent) — set 0 to turn off. */
  TOURNEY_AUTO_SCHEDULE: z.string().optional().default("1"),
});

export const config = Env.parse(process.env);
export const corsOrigins = config.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean);
export const isProduction = config.NODE_ENV === "production";
export const devLoginEnabled = !isProduction || config.ALLOW_DEV_LOGIN === "1";
if (isProduction && config.JWT_SECRET.length < 32) {
  console.warn("WARNING: JWT_SECRET is shorter than 32 characters in production — generate one with `openssl rand -hex 32`.");
}
export const googleClientIds = config.GOOGLE_CLIENT_ID.split(",").map((s) => s.trim()).filter(Boolean);
