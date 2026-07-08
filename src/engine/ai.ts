import type { Personality, Rank } from './types';
import { Rng } from './rng';

export interface AiView {
  /** own hand, sorted ascending, length 3 */
  hand: number[];
  prize: number;
  stake: number;
  nOpponents: number;
  bankroll: number;
  personality: Personality;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Heuristic EV per card:
 *  - Opponents' played card is modeled as the min/median/max of 3 unknown uniform
 *    cards, mixed by how juicy the pot is (big pot -> everyone fights with highs,
 *    trash pot -> everyone dumps lows).
 *  - Burning a premium card has a future cost proportional to a typical pot.
 * Softmax over EVs gives human-feeling variability.
 */
export function aiChooseRank(view: AiView, rng: Rng): Rank {
  const { hand, prize, stake, nOpponents, personality } = view;
  const staked = stake * (nOpponents + 1);
  const ratio = prize / staked;

  // Pot-mood mix: what rank are opponents likely throwing?
  let wLow = clamp01((1.0 - ratio) / 0.6);
  let wHigh = clamp01((ratio - 0.7) / 0.9);
  let wMid = 0.5;
  const wSum = wLow + wMid + wHigh;
  wLow /= wSum;
  wMid /= wSum;
  wHigh /= wSum;

  const unknownBelow = (c: number) => {
    const below = c - 1 - hand.filter((x) => x < c).length;
    return below / 97;
  };

  const pOppBelow = (c: number) => {
    const u = unknownBelow(c);
    const pMin = 1 - (1 - u) ** 3;
    const pMed = 3 * u * u - 2 * u ** 3;
    const pMax = u ** 3;
    return wLow * pMin + wMid * pMed + wHigh * pMax;
  };

  const desperate = view.bankroll < 3 * stake;
  const aggr = clamp01(personality.aggression + (desperate ? 0.25 : 0));
  const burnScale = 0.5 * staked * (0.7 + 0.6 * personality.discipline);

  const evs = hand.map((c) => {
    const pWin = pOppBelow(c) ** nOpponents;
    const burn = burnScale * Math.max(0, (c - 50) / 50) ** 1.6;
    return prize * pWin * (0.8 + 0.4 * aggr) - burn;
  });

  // Softmax in dollar units; temperature scales with table size + chaos.
  const temp = Math.max(1, staked * (0.05 + 0.2 * personality.chaos));
  const maxEv = Math.max(...evs);
  const weights = evs.map((ev) => Math.exp((ev - maxEv) / temp));
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = rng.next() * total;
  const ranks: Rank[] = ['low', 'mid', 'high'];
  for (let i = 0; i < 3; i++) {
    roll -= weights[i];
    if (roll <= 0) return ranks[i];
  }
  return 'high';
}

export interface AiCharacter {
  name: string;
  emoji: string;
  personality: Personality;
  /** short flavor line for the setup screen */
  blurb: string;
}

export const AI_ROSTER: AiCharacter[] = [
  {
    name: 'Nova',
    emoji: '🦊',
    personality: { aggression: 0.75, discipline: 0.55, chaos: 0.35 },
    blurb: 'fights for every sweet pot',
  },
  {
    name: 'Bruno',
    emoji: '🐻',
    personality: { aggression: 0.35, discipline: 0.85, chaos: 0.2 },
    blurb: 'hoards his big cards',
  },
  {
    name: 'Vex',
    emoji: '🦈',
    personality: { aggression: 0.9, discipline: 0.3, chaos: 0.5 },
    blurb: 'smells blood, swings wild',
  },
  {
    name: 'Momo',
    emoji: '🐙',
    personality: { aggression: 0.5, discipline: 0.5, chaos: 0.85 },
    blurb: 'nobody knows. Not even Momo',
  },
];
