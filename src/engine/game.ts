import { Rng, rollPrize } from './rng';
import type {
  GameConfig,
  PlayerState,
  PlayReveal,
  Rank,
  RevealResult,
  RoundHistoryEntry,
  RoundInfo,
} from './types';
import { cardAtRank } from './types';

export type Phase = 'idle' | 'choosing' | 'revealed' | 'over';

/**
 * Synchronous rules engine. The UI drives it:
 *   startRound() -> submitPlay() per player -> reveal() -> redraw() -> startRound() ...
 * All timing/animation lives outside.
 */
export class GameEngine {
  readonly cfg: GameConfig;
  readonly rng: Rng;
  players: PlayerState[];
  /** Cards not in any hand. Played cards return here before the redraw shuffle. */
  deck: number[];
  round = 0;
  phase: Phase = 'idle';
  prize = 0;
  history: RoundHistoryEntry[] = [];

  constructor(cfg: GameConfig) {
    this.cfg = cfg;
    this.rng = new Rng(cfg.seed);
    this.players = cfg.players.map((p) => ({
      cfg: p,
      bankroll: cfg.bankroll,
      hand: [],
      pendingPlay: null,
      alive: true,
      stats: { wins: 0, biggestPot: 0, roundsPlayed: 0 },
    }));
    this.deck = Array.from({ length: 100 }, (_, i) => i + 1);
    this.rng.shuffle(this.deck);
    for (const p of this.players) {
      p.hand = this.draw(3).sort((a, b) => a - b);
    }
  }

  private draw(n: number): number[] {
    return this.deck.splice(0, n);
  }

  get alivePlayers(): PlayerState[] {
    return this.players.filter((p) => p.alive);
  }

  player(id: string): PlayerState {
    const p = this.players.find((x) => x.cfg.id === id);
    if (!p) throw new Error(`no player ${id}`);
    return p;
  }

  /**
   * Ante + prize roll. Players who can't cover the stake bust first (their cards
   * return to the deck). Returns null if fewer than 2 players remain.
   */
  startRound(): RoundInfo | null {
    const busted: string[] = [];
    for (const p of this.alivePlayers) {
      if (p.bankroll < this.cfg.stake) {
        p.alive = false;
        this.deck.push(...p.hand);
        p.hand = [];
        busted.push(p.cfg.id);
      }
    }
    if (this.alivePlayers.length < 2) {
      this.phase = 'over';
      return null;
    }

    this.round++;
    const alive = this.alivePlayers;
    for (const p of alive) {
      p.bankroll -= this.cfg.stake;
      p.pendingPlay = null;
      p.stats.roundsPlayed++;
    }
    const staked = this.cfg.stake * alive.length;
    const { prize, mult } = rollPrize(this.rng, this.cfg.stake, alive.length);
    this.prize = prize;
    this.phase = 'choosing';
    return { round: this.round, prize, staked, mult, busted };
  }

  /** Commit a face-down card by rank. The card leaves the hand immediately. */
  submitPlay(playerId: string, rank: Rank): { card: number; rank: Rank } {
    if (this.phase !== 'choosing') throw new Error('not choosing');
    const p = this.player(playerId);
    if (!p.alive) throw new Error('player is out');
    if (p.pendingPlay) throw new Error('already played');
    if (p.hand.length !== 3) throw new Error('hand must have 3 cards');
    const card = cardAtRank(p.hand, rank);
    p.hand = p.hand.filter((c) => c !== card);
    p.pendingPlay = { card, rank };
    return { card, rank };
  }

  get allPlayed(): boolean {
    return this.alivePlayers.every((p) => p.pendingPlay !== null);
  }

  /** Flip the cards, pay the winner. Played cards go back into the deck. */
  reveal(): RevealResult {
    if (this.phase !== 'choosing' || !this.allPlayed) throw new Error('not ready to reveal');
    const plays: PlayReveal[] = this.alivePlayers.map((p) => ({
      playerId: p.cfg.id,
      card: p.pendingPlay!.card,
      rank: p.pendingPlay!.rank,
    }));
    const winner = plays.reduce((a, b) => (a.card > b.card ? a : b));
    const w = this.player(winner.playerId);
    w.bankroll += this.prize;
    w.stats.wins++;
    w.stats.biggestPot = Math.max(w.stats.biggestPot, this.prize);

    this.deck.push(...plays.map((p) => p.card));
    for (const p of this.alivePlayers) p.pendingPlay = null;

    this.history.push({
      round: this.round,
      prize: this.prize,
      staked: this.cfg.stake * plays.length,
      plays,
      winnerId: winner.playerId,
    });
    this.phase = 'revealed';
    return { plays, winnerId: winner.playerId, prize: this.prize };
  }

  /** Shuffle returned cards into the deck, deal 1 to each player (seat order). */
  redraw(): Map<string, number> {
    if (this.phase !== 'revealed') throw new Error('nothing to redraw');
    this.rng.shuffle(this.deck);
    const dealt = new Map<string, number>();
    for (const p of this.alivePlayers) {
      const [c] = this.draw(1);
      p.hand = [...p.hand, c].sort((a, b) => a - b);
      dealt.set(p.cfg.id, c);
    }
    this.phase = 'idle';
    return dealt;
  }

  /** Sanity invariant: every card 1..100 exists exactly once across deck+hands+pending. */
  checkInvariant(): boolean {
    const all = [
      ...this.deck,
      ...this.players.flatMap((p) => p.hand),
      ...this.players.flatMap((p) => (p.pendingPlay ? [p.pendingPlay.card] : [])),
    ];
    if (all.length !== 100) return false;
    return new Set(all).size === 100;
  }
}
