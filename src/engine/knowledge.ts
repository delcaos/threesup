import { Rng } from './rng';
import type { Rank } from './types';
import { RANK_LABEL } from './types';

/**
 * Public-information belief tracking.
 *
 * Everything here is derived ONLY from what everyone at the table can see:
 * "player X played card v and announced it as their LOW/MID/HIGH". Announcing a
 * rank pins the played card's position among the 3 cards held at that moment,
 * which puts interval constraints on the two kept cards (e.g. played 50 as MID
 * => kept low < 50 and kept high > 50). The replacement draw is a fresh unknown.
 *
 * A hand is modeled as a small set of "worlds": each world assigns each of the
 * 3 hidden cards an inclusive value interval, with a weight ~ how many card
 * assignments are consistent with it. Distributions come from Monte Carlo
 * sampling over worlds (jointly across players so no card is used twice).
 */

export interface Interval {
  lo: number;
  hi: number;
}

const FULL: Interval = { lo: 1, hi: 100 };
const width = (iv: Interval) => Math.max(0, iv.hi - iv.lo + 1);

interface World {
  /** Unordered card variables — ranks emerge from sorting sampled values. */
  cards: [Interval, Interval, Interval];
  w: number;
}

export interface Fact {
  round: number;
  text: string;
}

const MAX_WORLDS = 64;

export class HandBelief {
  worlds: World[] = [{ cards: [FULL, FULL, FULL], w: 1 }];
  facts: Fact[] = [];

  /** Player revealed card `v` announced as `rank`, then drew a fresh card. */
  observePlay(round: number, v: number, rank: Rank): void {
    const next: World[] = [];

    for (const world of this.worlds) {
      for (let i = 0; i < 3; i++) {
        const played = world.cards[i];
        if (v < played.lo || v > played.hi) continue;
        const keptA = world.cards[(i + 1) % 3];
        const keptB = world.cards[(i + 2) % 3];
        // P(this variable equals v) under uniform-in-interval approximation.
        const baseW = world.w / width(played);

        const push = (a: Interval, b: Interval) => {
          if (width(a) <= 0 || width(b) <= 0) return;
          const frac = (width(a) / width(keptA)) * (width(b) / width(keptB));
          next.push({ cards: [a, b, { ...FULL }], w: baseW * frac });
        };

        if (rank === 'high') {
          push({ lo: keptA.lo, hi: Math.min(keptA.hi, v - 1) }, { lo: keptB.lo, hi: Math.min(keptB.hi, v - 1) });
        } else if (rank === 'low') {
          push({ lo: Math.max(keptA.lo, v + 1), hi: keptA.hi }, { lo: Math.max(keptB.lo, v + 1), hi: keptB.hi });
        } else {
          // mid: one kept card below v, one above — both assignments possible
          push({ lo: keptA.lo, hi: Math.min(keptA.hi, v - 1) }, { lo: Math.max(keptB.lo, v + 1), hi: keptB.hi });
          push({ lo: Math.max(keptA.lo, v + 1), hi: keptA.hi }, { lo: keptB.lo, hi: Math.min(keptB.hi, v - 1) });
        }
      }
    }

    if (next.length === 0) {
      // Shouldn't happen with sound tracking; recover rather than crash.
      this.worlds = [{ cards: [{ ...FULL }, { ...FULL }, { ...FULL }], w: 1 }];
    } else {
      this.worlds = coalesce(next);
    }

    const consequence =
      rank === 'high'
        ? `both kept cards are below ${v}`
        : rank === 'low'
          ? `both kept cards are above ${v}`
          : `one kept card is below ${v}, one is above`;
    this.facts.push({
      round,
      text: `played ${v} as ${RANK_LABEL[rank]} → ${consequence}, then drew an unknown card`,
    });
  }

  /** Hard bounds per rank across all worlds (what is *certain*, not just likely). */
  certainBounds(): Record<Rank, Interval> {
    const agg: Record<Rank, Interval> = {
      low: { lo: 101, hi: 0 },
      mid: { lo: 101, hi: 0 },
      high: { lo: 101, hi: 0 },
    };
    for (const world of this.worlds) {
      // Order-statistic bounds from unordered interval variables: sort by lo for
      // mins and by hi for maxes (min of k-th smallest lo, max of k-th smallest hi).
      const los = world.cards.map((c) => c.lo).sort((a, b) => a - b);
      const his = world.cards.map((c) => c.hi).sort((a, b) => a - b);
      (['low', 'mid', 'high'] as Rank[]).forEach((r, k) => {
        agg[r].lo = Math.min(agg[r].lo, los[k]);
        agg[r].hi = Math.max(agg[r].hi, his[k]);
      });
    }
    return agg;
  }
}

function coalesce(worlds: World[]): World[] {
  const byKey = new Map<string, World>();
  for (const w of worlds) {
    const key = w.cards
      .map((c) => `${c.lo}-${c.hi}`)
      .sort()
      .join('|');
    const existing = byKey.get(key);
    if (existing) existing.w += w.w;
    else byKey.set(key, { cards: w.cards.map((c) => ({ ...c })) as World['cards'], w: w.w });
  }
  let list = [...byKey.values()].sort((a, b) => b.w - a.w).slice(0, MAX_WORLDS);
  const total = list.reduce((s, w) => s + w.w, 0);
  if (total > 0) list = list.map((w) => ({ ...w, w: w.w / total }));
  return list;
}

/* ------------------------------------------------------------------ */
/* Monte Carlo over beliefs                                            */
/* ------------------------------------------------------------------ */

export interface RankStats {
  /** density over card values, 100 bins (index = value - 1), sums to 1 */
  hist: number[];
  mean: number;
  /** observed sample support */
  lo: number;
  hi: number;
}

export interface BeliefStats {
  perRank: Record<Rank, RankStats>;
  samples: number;
}

export interface JointSample {
  /** playerId -> sorted [low, mid, high] */
  hands: Map<string, [number, number, number]>;
}

export interface SampleResult {
  stats: Map<string, BeliefStats>;
  joint: JointSample[];
}

function pickWorld(worlds: World[], rng: Rng): World {
  let roll = rng.next();
  for (const w of worlds) {
    roll -= w.w;
    if (roll <= 0) return w;
  }
  return worlds[worlds.length - 1];
}

/**
 * Jointly sample all tracked hands, respecting card uniqueness and excluding
 * the observer's own known cards. ~2500 samples runs in a few ms.
 */
export function sampleBeliefs(
  beliefs: Map<string, HandBelief>,
  excludeCards: number[],
  rng: Rng,
  nSamples = 2500,
): SampleResult {
  const ids = [...beliefs.keys()];
  const joint: JointSample[] = [];

  for (let s = 0; s < nSamples; s++) {
    const used = new Set(excludeCards);
    const hands = new Map<string, [number, number, number]>();
    let ok = true;
    // Rotate player order so uniqueness rejections don't bias one player.
    const order = ids.length > 1 ? [...ids.slice(s % ids.length), ...ids.slice(0, s % ids.length)] : ids;
    for (const id of order) {
      const world = pickWorld(beliefs.get(id)!.worlds, rng);
      const vals: number[] = [];
      for (const iv of world.cards) {
        let v = -1;
        for (let t = 0; t < 40; t++) {
          const cand = rng.int(iv.lo, iv.hi);
          if (!used.has(cand)) {
            v = cand;
            break;
          }
        }
        if (v === -1) {
          ok = false;
          break;
        }
        used.add(v);
        vals.push(v);
      }
      if (!ok) break;
      vals.sort((a, b) => a - b);
      hands.set(id, vals as [number, number, number]);
    }
    if (ok) joint.push({ hands });
  }

  const stats = new Map<string, BeliefStats>();
  for (const id of ids) {
    const perRank: Record<Rank, RankStats> = {
      low: emptyStats(),
      mid: emptyStats(),
      high: emptyStats(),
    };
    for (const sample of joint) {
      const hand = sample.hands.get(id)!;
      (['low', 'mid', 'high'] as Rank[]).forEach((r, k) => {
        const v = hand[k];
        const st = perRank[r];
        st.hist[v - 1]++;
        st.mean += v;
        st.lo = Math.min(st.lo, v);
        st.hi = Math.max(st.hi, v);
      });
    }
    for (const r of ['low', 'mid', 'high'] as Rank[]) {
      const st = perRank[r];
      const n = joint.length || 1;
      st.mean /= n;
      st.hist = st.hist.map((x) => x / n);
    }
    stats.set(id, { perRank, samples: joint.length });
  }
  return { stats, joint };
}

function emptyStats(): RankStats {
  return { hist: new Array(100).fill(0), mean: 0, lo: 101, hi: 0 };
}

/**
 * P(card beats every opponent) if each opponent plays the given rank of their
 * (believed) hand. Uses the joint samples so uniqueness is respected.
 */
export function winChanceIfOpponentsPlay(card: number, joint: JointSample[], rank: Rank): number {
  if (joint.length === 0) return 0;
  const k = rank === 'low' ? 0 : rank === 'mid' ? 1 : 2;
  let wins = 0;
  for (const s of joint) {
    let best = 0;
    for (const hand of s.hands.values()) best = Math.max(best, hand[k]);
    if (card > best) wins++;
  }
  return wins / joint.length;
}
