import type { CommunityInfo, CommunityPost } from "@/lib/types/events";

/** What community screens render (both modes): the server DTO + scheduled events (mock only; the backend has none yet). */
export type CommunityView = CommunityInfo & { events: { id: string; title: string; at: number }[] };

export interface CommunityFeed {
  posts: CommunityPost[];
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
  loaded: boolean;
}
