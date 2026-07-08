import { describe, expect, it } from 'vitest';
import { GameEngine } from './game';
import { HandBelief, sampleBeliefs, winChanceIfOpponentsPlay } from './knowledge';
import { Rng, rollPrize } from './rng';
import { aiChooseRank } from './ai';
import type { GameConfig, Rank } from './types';
import { cardAtRank, rankOf } from './types';

function cfg(n: number, seed = 42): GameConfig {
  return {
    players: Array.from({ length: n }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      emoji: '🙂',
      isHuman: i === 0,
    })),
    stake: 10,
    bankroll: 500,
    seed,
  };
}

describe('prize roll', () => {
  it('has min > stake, median ~ stake*N, and stake-scaled precision', () => {
    const rng = new Rng(7);
    for (const [stake, n] of [
      [1, 4],
      [10, 4],
    ] as const) {
      const q = stake / 100; // $1 -> $0.01 quantum, $10 -> $0.10
      const prizes: number[] = [];
      for (let i = 0; i < 10000; i++) prizes.push(rollPrize(rng, stake, n).prize);
      expect(Math.min(...prizes)).toBeGreaterThanOrEqual(stake + q - 1e-9);
      // every prize sits on the stake-scaled grid
      for (const p of prizes.slice(0, 1000)) {
        expect(Math.abs(p / q - Math.round(p / q))).toBeLessThan(1e-6);
      }
      prizes.sort((a, b) => a - b);
      const median = prizes[prizes.length / 2];
      expect(median).toBeGreaterThan(stake * n * 0.9);
      expect(median).toBeLessThan(stake * n * 1.1);
      // spread: both trashy and juicy rounds exist
      expect(prizes[0]).toBeLessThan(stake * n * 0.5);
      expect(prizes[prizes.length - 1]).toBeGreaterThan(stake * n * 3);
    }
  });
});

describe('game engine', () => {
  it('deals 3 unique cards per player and keeps the 1..100 invariant across rounds', () => {
    const g = new GameEngine(cfg(5));
    expect(g.checkInvariant()).toBe(true);
    for (const p of g.players) expect(p.hand).toHaveLength(3);

    for (let r = 0; r < 30; r++) {
      const info = g.startRound();
      expect(info).not.toBeNull();
      for (const p of g.alivePlayers) {
        const rank: Rank = (['low', 'mid', 'high'] as Rank[])[r % 3];
        g.submitPlay(p.cfg.id, rank);
      }
      expect(g.checkInvariant()).toBe(true);
      const res = g.reveal();
      // winner holds the highest played card
      const maxCard = Math.max(...res.plays.map((p) => p.card));
      expect(res.plays.find((p) => p.playerId === res.winnerId)!.card).toBe(maxCard);
      g.redraw();
      expect(g.checkInvariant()).toBe(true);
      for (const p of g.alivePlayers) expect(p.hand).toHaveLength(3);
    }
  });

  it('money conserves: winner gains prize, everyone pays stake', () => {
    const g = new GameEngine(cfg(3));
    const before = g.players.map((p) => p.bankroll);
    const info = g.startRound()!;
    for (const p of g.alivePlayers) g.submitPlay(p.cfg.id, 'high');
    const res = g.reveal();
    g.players.forEach((p, i) => {
      const expected = before[i] - 10 + (p.cfg.id === res.winnerId ? info.prize : 0);
      expect(p.bankroll).toBe(expected);
    });
  });

  it('busts players who cannot cover the stake and returns their cards to the deck', () => {
    const g = new GameEngine(cfg(3));
    g.players[1].bankroll = 5; // below stake
    const info = g.startRound()!;
    expect(info.busted).toEqual(['p1']);
    expect(g.alivePlayers).toHaveLength(2);
    expect(g.checkInvariant()).toBe(true);
  });

  it('rank helpers agree', () => {
    expect(rankOf([10, 40, 90], 40)).toBe('mid');
    expect(cardAtRank([10, 40, 90], 'high')).toBe(90);
  });
});

describe('knowledge tracking', () => {
  it('playing 50 as MID implies their high card is > 50 (even after the redraw)', () => {
    const b = new HandBelief();
    b.observePlay(1, 50, 'mid');
    const bounds = b.certainBounds();
    expect(bounds.high.lo).toBe(51);
    expect(bounds.low.hi).toBe(49);

    const { stats, joint } = sampleBeliefs(new Map([['x', b]]), [], new Rng(1), 1500);
    expect(joint.length).toBeGreaterThan(1000);
    const st = stats.get('x')!;
    expect(st.perRank.high.lo).toBeGreaterThan(50);
    expect(st.perRank.low.hi).toBeLessThan(50);
    // sampled hands never contain the played card value itself as a kept card
    for (const s of joint) {
      const [lo, , hi] = s.hands.get('x')!;
      expect(hi).toBeGreaterThan(50);
      expect(lo).toBeLessThan(50);
    }
  });

  it('constraints compound across rounds', () => {
    const b = new HandBelief();
    b.observePlay(1, 50, 'mid'); // kept: one < 50, one > 50, + fresh
    b.observePlay(2, 80, 'high'); // kept two are < 80, + new fresh
    const bounds = b.certainBounds();
    expect(bounds.low.hi).toBeLessThanOrEqual(49); // the sub-50 card is still there
    expect(bounds.mid.hi).toBeLessThanOrEqual(79); // second-highest can't reach 80
    expect(bounds.high.hi).toBe(100); // fresh draw could be anything

    const { joint } = sampleBeliefs(new Map([['x', b]]), [], new Rng(2), 1000);
    for (const s of joint) {
      const [lo, mid] = s.hands.get('x')!;
      expect(lo).toBeLessThan(50);
      expect(mid).toBeLessThan(80);
    }
  });

  it('joint sampling respects excluded cards and uniqueness', () => {
    const a = new HandBelief();
    const b = new HandBelief();
    const exclude = [1, 2, 3];
    const { joint } = sampleBeliefs(
      new Map([
        ['a', a],
        ['b', b],
      ]),
      exclude,
      new Rng(3),
      800,
    );
    for (const s of joint) {
      const all = [...s.hands.get('a')!, ...s.hands.get('b')!];
      expect(new Set(all).size).toBe(6);
      for (const c of exclude) expect(all).not.toContain(c);
    }
  });

  it('win chance: 100 beats everything, 1 beats nothing', () => {
    const b = new HandBelief();
    // observer holds 1, 50, 100 — those can't be in the opponent's hand
    const { joint } = sampleBeliefs(new Map([['x', b]]), [1, 50, 100], new Rng(4), 500);
    expect(winChanceIfOpponentsPlay(100, joint, 'high')).toBe(1);
    expect(winChanceIfOpponentsPlay(1, joint, 'high')).toBe(0);
  });
});

describe('ai', () => {
  it('fights big pots with its high card, dumps lows on trash pots', () => {
    const rng = new Rng(5);
    const base = {
      hand: [12, 45, 95],
      stake: 10,
      nOpponents: 3,
      bankroll: 500,
      personality: { aggression: 0.7, discipline: 0.6, chaos: 0.2 },
    };
    let highs = 0;
    let lowsOnTrash = 0;
    const trials = 300;
    for (let i = 0; i < trials; i++) {
      if (aiChooseRank({ ...base, prize: 160 }, rng) === 'high') highs++;
      const trash = aiChooseRank({ ...base, prize: 12 }, rng);
      if (trash === 'low' || trash === 'mid') lowsOnTrash++;
    }
    expect(highs / trials).toBeGreaterThan(0.6);
    expect(lowsOnTrash / trials).toBeGreaterThan(0.6);
  });
});
