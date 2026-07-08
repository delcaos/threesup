/** Small seedable RNG (mulberry32) so the engine is testable; UI seeds from Date.now(). */
export class Rng {
  private s: number;

  constructor(seed?: number) {
    this.s = (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0;
    if (this.s === 0) this.s = 0x9e3779b9;
  }

  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** integer in [lo, hi] inclusive */
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  pick<T>(arr: T[]): T {
    return arr[this.int(0, arr.length - 1)];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** standard normal via Box–Muller */
  gaussian(): number {
    let u = 0;
    while (u === 0) u = this.next();
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * House prize roll. Lognormal-shaped: median = stake * nPlayers (the amount staked),
 * minimum > stake. Some rounds are juicy, some are trash.
 *
 * Prizes carry two digits of precision relative to the stake: bet $1 and the
 * quantum is $0.01 (min prize $1.01); bet $10 and it's $0.10 (min $10.10).
 */
export function rollPrize(rng: Rng, stake: number, nPlayers: number): { prize: number; mult: number } {
  const staked = stake * nPlayers;
  const x = clamp(Math.exp(0.9 * rng.gaussian()), 0.05, 7); // median 1
  const q = stake / 100;
  const raw = Math.max(stake + q, Math.round((stake + (staked - stake) * x) / q) * q);
  const prize = Math.round(raw * 100) / 100; // settle to cents
  return { prize, mult: prize / staked };
}

/** Grade label for a prize (relative to the amount staked) — shown under the pot. */
export function prizeTier(mult: number): { label: string; tone: 'bad' | 'meh' | 'fair' | 'good' | 'hot' } {
  if (mult < 0.5) return { label: 'Scraps', tone: 'bad' };
  if (mult < 0.9) return { label: 'Slim pickings', tone: 'meh' };
  if (mult < 1.2) return { label: 'Fair game', tone: 'fair' };
  if (mult < 2) return { label: 'Sweet pot', tone: 'good' };
  if (mult < 4) return { label: 'Juicy pot', tone: 'hot' };
  return { label: 'JACKPOT', tone: 'hot' };
}
