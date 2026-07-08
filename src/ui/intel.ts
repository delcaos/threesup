import type { BeliefStats, JointSample, RankStats } from '../engine/knowledge';
import { winChanceIfOpponentsPlay } from '../engine/knowledge';
import type { Rank } from '../engine/types';
import { RANKS } from '../engine/types';
import { div, el } from './dom';

/** Inline intel widgets — persistent hint/leak rendering on the table itself. */

/** Compact 25-bucket heat strip of a card-value distribution (1..100). */
export function microStrip(st: RankStats, opts: { leak?: boolean; marker?: number } = {}): HTMLElement {
  const wrap = div(`mstrip${opts.leak ? ' leak' : ''}`);
  const buckets: number[] = [];
  for (let b = 0; b < 25; b++) {
    buckets.push(st.hist[b * 4] + st.hist[b * 4 + 1] + st.hist[b * 4 + 2] + st.hist[b * 4 + 3]);
  }
  const max = Math.max(...buckets, 1e-9);
  for (const v of buckets) {
    const cell = el('i');
    const a = v / max;
    if (a > 0.005) cell.style.opacity = (0.16 + 0.84 * a).toFixed(3);
    wrap.appendChild(cell);
  }
  if (opts.marker !== undefined) {
    const m = div('mstrip-marker');
    m.style.left = `${((opts.marker - 0.5) / 100) * 100}%`;
    wrap.appendChild(m);
  }
  return wrap;
}

const rangeText = (st: RankStats) => (st.hi >= st.lo ? `${st.lo}–${st.hi}` : '—');

/** Three L/M/H distribution rows for a rival's seat. */
export function seatIntel(stats: BeliefStats): HTMLElement {
  const box = div('si-rows');
  for (const r of RANKS) {
    const st = stats.perRank[r];
    const row = div('si-row');
    row.title = `their ${r.toUpperCase()} card, likely around ${Math.round(st.mean)}`;
    row.appendChild(div(`si-pill pill-${r}`, r[0].toUpperCase()));
    row.appendChild(microStrip(st));
    row.appendChild(div('si-range', rangeText(st)));
    box.appendChild(row);
  }
  return box;
}

/** Win-odds chips for one of your cards: beats-all if rivals play HIGH / MID. */
export function handOdds(card: number, joint: JointSample[]): HTMLElement {
  const row = div('odds-row');
  for (const [rank, label, word] of [
    ['high', 'H', 'HIGH'],
    ['mid', 'M', 'MID'],
  ] as [Rank, string, string][]) {
    const p = Math.round(winChanceIfOpponentsPlay(card, joint, rank) * 100);
    const chip = div(`odds-mini pill-${rank}${p >= 50 ? ' good' : ''}`, `${label}&hairsp;${p}%`);
    chip.title = `chance your ${card} beats every rival if they all play their ${word} card`;
    row.appendChild(chip);
  }
  return row;
}

/** Leak row under one of your cards: what the table believes this slot is. */
export function leakRow(st: RankStats, actual: number): HTMLElement {
  const row = div('hand-leak');
  row.title = `rivals' read on this card: ${rangeText(st)} (likely ~${Math.round(st.mean)}) — white line = the truth (${actual})`;
  row.appendChild(microStrip(st, { leak: true, marker: actual }));
  row.appendChild(div('si-range', rangeText(st)));
  return row;
}
