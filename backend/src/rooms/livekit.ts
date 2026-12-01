// LiveKit glue: access tokens with per-role grants, RoomService calls (kick/mute/close) and webhook verification.
// Off when LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET are empty: rooms + chat keep working without media.
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver, type VideoGrant } from "livekit-server-sdk";
import { config } from "../config.js";
import type { RoomMediaSource, RoomRole, RoomType } from "../contract/events.js";

export const livekitEnabled = () => !!(config.LIVEKIT_URL && config.LIVEKIT_API_KEY && config.LIVEKIT_API_SECRET);

/** ws(s):// → http(s):// for the server API. */
const apiUrl = () => (config.LIVEKIT_API_URL || config.LIVEKIT_URL).replace(/^ws(s?):\/\//, "http$1://");

let service: RoomServiceClient | null = null;
export function roomService(): RoomServiceClient | null {
  if (!livekitEnabled()) return null;
  service ??= new RoomServiceClient(apiUrl(), config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  return service;
}

let receiver: WebhookReceiver | null = null;
export function webhookReceiver(): WebhookReceiver | null {
  if (!livekitEnabled()) return null;
  receiver ??= new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  return receiver;
}

const SOURCE: Record<RoomMediaSource, TrackSource> = {
  camera: TrackSource.CAMERA,
  microphone: TrackSource.MICROPHONE,
  screen_share: TrackSource.SCREEN_SHARE,
  screen_share_audio: TrackSource.SCREEN_SHARE_AUDIO,
};

/**
 * What a role may publish. Host / moderators: everything (incl. screen share) + roomAdmin.
 * Members: microphone + camera; in a "lesson" room only the microphone (the host teaches, students ask).
 */
export function sourcesFor(role: RoomRole, type: RoomType): RoomMediaSource[] {
  if (role !== "member") return ["microphone", "camera", "screen_share", "screen_share_audio"];
  return type === "lesson" ? ["microphone"] : ["microphone", "camera"];
}

/** Live permission update for a connected participant after a role change (RoomService.updateParticipant). */
export function permissionFor(role: RoomRole, type: RoomType) {
  return {
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    canUpdateMetadata: true,
    canPublishSources: sourcesFor(role, type).map((s) => SOURCE[s]),
  };
}

export const TOKEN_TTL_S = 2 * 3600;

export async function mediaToken(opts: {
  roomName: string;
  identity: string;
  name: string;
  metadata: Record<string, unknown>;
  role: RoomRole;
  type: RoomType;
}) {
  const sources = sourcesFor(opts.role, opts.type);
  const at = new AccessToken(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET, {
    identity: opts.identity,
    name: opts.name,
    metadata: JSON.stringify(opts.metadata),
    ttl: TOKEN_TTL_S,
  });
  const grant: VideoGrant = {
    roomJoin: true,
    room: opts.roomName,
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    // Hand raise is a participant attribute the client sets itself.
    canUpdateOwnMetadata: true,
    canPublishSources: sources.map((s) => SOURCE[s]),
    roomAdmin: opts.role !== "member",
  };
  at.addGrant(grant);
  return { token: await at.toJwt(), sources, expiresAt: Date.now() + TOKEN_TTL_S * 1000 };
}

/** Best effort: LiveKit may be down or the participant already gone. */
export async function lk<T>(fn: (s: RoomServiceClient) => Promise<T>): Promise<T | null> {
  const s = roomService();
  if (!s) return null;
  try {
    return await fn(s);
  } catch (e) {
    console.warn("livekit:", (e as Error).message);
    return null;
  }
}
