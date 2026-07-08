/** Card rank within a 3-card hand. With 3 distinct cards the sort is forced. */
export type Rank = 'low' | 'mid' | 'high';

export const RANKS: Rank[] = ['low', 'mid', 'high'];

export const RANK_LABEL: Record<Rank, string> = {
  low: 'LOW',
  mid: 'MID',
  high: 'HIGH',
};

export interface Personality {
  /** 0..1 — how much they want to fight for pots */
  aggression: number;
  /** 0..1 — how much they protect premium cards for later */
  discipline: number;
  /** 0..1 — how noisy / erratic their choices are */
  chaos: number;
}

export interface PlayerConfig {
  id: string;
  name: string;
  emoji: string;
  isHuman: boolean;
  personality?: Personality;
}

export interface GameConfig {
  players: PlayerConfig[];
  /** $ each player antes per round */
  stake: number;
  /** $ each player starts with */
  bankroll: number;
  seed?: number;
}

export interface PlayerState {
  cfg: PlayerConfig;
  bankroll: number;
  /** Always kept sorted ascending. Length 3 while choosing, 2 after playing. */
  hand: number[];
  /** Card committed this round (face down), null until played. */
  pendingPlay: { card: number; rank: Rank } | null;
  alive: boolean;
  stats: { wins: number; biggestPot: number; roundsPlayed: number };
}

export interface PlayReveal {
  playerId: string;
  card: number;
  rank: Rank;
}

export interface RoundInfo {
  round: number;
  prize: number;
  staked: number;
  /** prize / staked */
  mult: number;
  /** players who busted at ante time this round */
  busted: string[];
}

export interface RevealResult {
  plays: PlayReveal[];
  winnerId: string;
  prize: number;
}

export interface RoundHistoryEntry {
  round: number;
  prize: number;
  staked: number;
  plays: PlayReveal[];
  winnerId: string;
}

/** Rank of a card within a sorted 3-card hand. */
export function rankOf(hand: number[], card: number): Rank {
  const sorted = [...hand].sort((a, b) => a - b);
  const i = sorted.indexOf(card);
  if (i === 0) return 'low';
  if (i === 1) return 'mid';
  return 'high';
}

export function cardAtRank(hand: number[], rank: Rank): number {
  const sorted = [...hand].sort((a, b) => a - b);
  return sorted[rank === 'low' ? 0 : rank === 'mid' ? 1 : 2];
}
