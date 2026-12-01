// Glicko-2 update for one duel (PRD §4.8). Server-only; runs inside the duel-finish transaction.
import { Glicko2 } from "glicko2";

const SETTINGS = { tau: 0.5, rating: 1200, rd: 350, vol: 0.06 };
export const MIN_RD = 50;
export const PROVISIONAL_RD = 110;

export interface RatingState {
  rating: number;
  rd: number;
  vol: number;
}

/** score: 1 = A wins, 0.5 = draw, 0 = B wins. Returns new states for A and B. */
export function rateDuel(a: RatingState, b: RatingState, score: 0 | 0.5 | 1): [RatingState, RatingState] {
  const g = new Glicko2(SETTINGS);
  const pa = g.makePlayer(a.rating, a.rd, a.vol);
  const pb = g.makePlayer(b.rating, b.rd, b.vol);
  g.updateRatings([[pa, pb, score]]);
  const out = (p: typeof pa): RatingState => ({ rating: p.getRating(), rd: Math.max(MIN_RD, p.getRd()), vol: p.getVol() });
  return [out(pa), out(pb)];
}
