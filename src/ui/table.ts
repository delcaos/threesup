import { aiChooseRank } from '../engine/ai';
import { GameEngine } from '../engine/game';
import type { JointSample } from '../engine/knowledge';
import { HandBelief, sampleBeliefs } from '../engine/knowledge';
import { prizeTier, Rng } from '../engine/rng';
import type { GameConfig, PlayerState, Rank } from '../engine/types';
import { cardAtRank, RANK_LABEL, RANKS } from '../engine/types';
import { cardEl, setCardValue, setFaceDown } from './cards';
import { btn, clearFx, div, el, floatText, flyClone, money, pulse, sleep, tickNumber } from './dom';
import { handOdds, leakRow, seatIntel } from './intel';
import { closeModal, openModal } from './panels';
import { sound } from './sound';

interface SeatRefs {
  seat: HTMLElement;
  bank: HTMLElement;
  cards: HTMLElement;
  status: HTMLElement;
  intel: HTMLElement;
}

interface SlotRefs {
  slot: HTMLElement;
  holder: HTMLElement;
  tag: HTMLElement;
}

export interface TableCallbacks {
  onExit(): void;
  onRestart(cfg: GameConfig): void;
}

export class TableUI {
  private readonly root: HTMLElement;
  private readonly cfg: GameConfig;
  private readonly cb: TableCallbacks;
  private engine: GameEngine;
  private gen = 0;
  private speed = 1;

  /** what the human can deduce about each rival (public info + own cards) */
  private beliefs = new Map<string, HandBelief>();
  /** what the table can deduce about the human (public info only) */
  private leak = new HandBelief();

  private seats = new Map<string, SeatRefs>();
  private slots = new Map<string, SlotRefs>();
  private placeOrder: string[] = [];
  private knownAlive = new Set<string>();

  private allPlayedResolve: (() => void) | null = null;

  /** persistent inline intel overlays */
  private hintOn = false;
  private leakOn = false;
  private intelRng = new Rng();

  // dom refs
  private roundChip!: HTMLElement;
  private potAmount!: HTMLElement;
  private potTier!: HTMLElement;
  private playsRow!: HTMLElement;
  private deckPile!: HTMLElement;
  private handRow!: HTMLElement;
  private statusLine!: HTMLElement;
  private youBank!: HTMLElement;
  private logList!: HTMLElement;
  private logDrawer!: HTMLElement;
  private soundBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;
  private hintBtn!: HTMLButtonElement;
  private leakBtn!: HTMLButtonElement;
  private legendEl!: HTMLElement;

  constructor(root: HTMLElement, cfg: GameConfig, cb: TableCallbacks) {
    this.root = root;
    this.cfg = cfg;
    this.cb = cb;
    this.engine = new GameEngine(cfg);
    for (const p of this.engine.players) {
      this.knownAlive.add(p.cfg.id);
      if (!p.cfg.isHuman) this.beliefs.set(p.cfg.id, new HandBelief());
    }
    try {
      this.speed = Number(localStorage.getItem('threesup.speed')) === 2 ? 2 : 1;
      const intel = JSON.parse(localStorage.getItem('threesup.intel') ?? '{}');
      this.hintOn = !!intel.hint;
      this.leakOn = !!intel.leak;
    } catch {
      /* ignore */
    }
    this.build();
    void this.run();
  }

  destroy(): void {
    this.gen++;
    this.allPlayedResolve?.();
    clearFx();
    closeModal();
  }

  private get human(): PlayerState {
    return this.engine.players.find((p) => p.cfg.isHuman)!;
  }

  /** scale a delay by game speed */
  private T(ms: number): number {
    return ms / this.speed;
  }

  /* ------------------------------------------------------------- build -- */

  private build(): void {
    this.root.replaceChildren();
    const screen = div('screen table-screen');

    // top bar
    const bar = div('topbar');
    bar.appendChild(div('brand', '<span class="logo-mark">3<i>↑</i></span> THREESUP'));
    const chips = div('top-chips');
    this.roundChip = div('chip', 'Round —');
    chips.append(this.roundChip, div('chip', `Ante ${money(this.cfg.stake)}`));
    bar.appendChild(chips);

    const actions = div('top-actions');
    this.hintBtn = btn(`btn btn-sm${this.hintOn ? ' on' : ''}`, '💡 Hint', () => this.toggleIntel('hint'));
    this.leakBtn = btn(`btn btn-sm${this.leakOn ? ' on' : ''}`, '🔍 Leak', () => this.toggleIntel('leak'));
    actions.append(this.hintBtn, this.leakBtn);
    actions.appendChild(
      btn('btn btn-sm btn-icon', '📜', () => {
        this.logDrawer.classList.toggle('open');
      }),
    );
    this.soundBtn = btn('btn btn-sm btn-icon', sound.enabled ? '🔊' : '🔇', () => {
      this.soundBtn.textContent = sound.toggle() ? '🔊' : '🔇';
    });
    actions.appendChild(this.soundBtn);
    this.speedBtn = btn('btn btn-sm btn-icon', this.speed === 2 ? '🐇' : '🐢', () => {
      this.speed = this.speed === 2 ? 1 : 2;
      this.speedBtn.textContent = this.speed === 2 ? '🐇' : '🐢';
      try {
        localStorage.setItem('threesup.speed', String(this.speed));
      } catch {
        /* ignore */
      }
    });
    actions.appendChild(this.speedBtn);
    actions.appendChild(
      btn('btn btn-sm', '↩ New table', () => {
        this.destroy();
        this.cb.onExit();
      }),
    );
    bar.appendChild(actions);
    screen.appendChild(bar);

    // opponents
    const opps = div('opponents');
    for (const p of this.engine.players) {
      if (p.cfg.isHuman) continue;
      const seat = div('opp-seat');
      seat.dataset.id = p.cfg.id;
      const top = div('opp-top');
      top.appendChild(div('opp-avatar', p.cfg.emoji));
      const info = div('opp-info');
      info.appendChild(div('opp-name', p.cfg.name));
      const bank = div('opp-bank', money(p.bankroll));
      info.appendChild(bank);
      top.appendChild(info);
      seat.appendChild(top);
      const cards = div('opp-cards');
      seat.appendChild(cards);
      const status = div('opp-status', '&nbsp;');
      seat.appendChild(status);
      const intel = div('seat-intel');
      seat.appendChild(intel);
      opps.appendChild(seat);
      this.seats.set(p.cfg.id, { seat, bank, cards, status, intel });
    }
    screen.appendChild(opps);

    // felt
    const felt = div('felt');
    const feltInner = div('felt-inner');
    const deckZone = div('deck-zone');
    this.deckPile = div('deck-pile');
    for (const layer of ['a', 'b', 'top']) this.deckPile.appendChild(div(`deck-card ${layer}`, layer === 'top' ? '?' : ''));
    deckZone.append(this.deckPile, div('deck-label', 'DECK'));
    feltInner.appendChild(deckZone);

    const pot = div('pot');
    pot.appendChild(div('pot-label', 'ROUND PRIZE'));
    this.potAmount = div('pot-amount', '—');
    pot.appendChild(this.potAmount);
    this.potTier = div('pot-tier');
    pot.appendChild(this.potTier);
    feltInner.appendChild(pot);

    this.playsRow = div('plays-row');
    feltInner.appendChild(this.playsRow);
    felt.appendChild(feltInner);
    screen.appendChild(felt);

    // your zone
    const you = div('you-zone');
    this.statusLine = div('status-line', 'Shuffling up…');
    you.appendChild(this.statusLine);
    this.handRow = div('hand-row');
    you.appendChild(this.handRow);
    this.legendEl = div('intel-legend');
    you.appendChild(this.legendEl);
    const youBar = div('you-bar');
    youBar.appendChild(div('you-id', `<span class="you-avatar">${this.human.cfg.emoji}</span> <b>${this.human.cfg.name}</b>`));
    this.youBank = div('you-bank', money(this.human.bankroll));
    youBar.appendChild(this.youBank);
    youBar.appendChild(div('fine-print', 'play money only'));
    you.appendChild(youBar);
    screen.appendChild(you);

    // log drawer
    this.logDrawer = div('log-drawer');
    const logHead = div('log-head');
    logHead.appendChild(el('span', '', 'Table log'));
    logHead.appendChild(btn('modal-close drawer-close', '✕', () => this.logDrawer.classList.remove('open')));
    this.logDrawer.appendChild(logHead);
    this.logList = div('log-list');
    this.logDrawer.appendChild(this.logList);
    screen.appendChild(this.logDrawer);

    this.root.appendChild(screen);
  }

  private log(html: string, cls = ''): void {
    const entry = div(`log-entry ${cls}`, html);
    this.logList.appendChild(entry);
    this.logList.scrollTop = this.logList.scrollHeight;
  }

  private status(html: string): void {
    this.statusLine.innerHTML = html;
  }

  /* ------------------------------------------------------------- flow -- */

  private async run(): Promise<void> {
    const myGen = this.gen;
    await this.openingDeal(myGen);
    while (this.gen === myGen) {
      const keepGoing = await this.playRound(myGen);
      if (!keepGoing) break;
    }
  }

  private async openingDeal(myGen: number): Promise<void> {
    this.status('Dealing you in…');
    sound.play('shuffle');
    pulse(this.deckPile, 'shuffling');
    await sleep(this.T(450));
    if (this.gen !== myGen) return;
    // fly 3 backs to each seat
    const deckTop = this.deckPile.querySelector<HTMLElement>('.deck-card.top')!;
    for (let i = 0; i < 3; i++) {
      for (const p of this.engine.players) {
        if (this.gen !== myGen) return;
        if (p.cfg.isHuman) continue;
        const refs = this.seats.get(p.cfg.id)!;
        void flyClone(deckTop, refs.cards, { duration: this.T(320) });
      }
      sound.play('deal');
      await sleep(this.T(130));
      for (const p of this.engine.players) {
        if (p.cfg.isHuman) continue;
        this.seats.get(p.cfg.id)!.cards.appendChild(cardEl(null, 'mini', true));
      }
      void flyClone(deckTop, this.handRow, { duration: this.T(320) });
      await sleep(this.T(200));
    }
    if (this.gen !== myGen) return;
    this.renderHand({ dealAll: true });
    this.refreshIntel();
    sound.play('flip');
    await sleep(this.T(500));
  }

  private async playRound(myGen: number): Promise<boolean> {
    // the engine busts players inside startRound; catch the human first for a clean end
    if (this.human.alive && this.human.bankroll < this.cfg.stake) {
      this.human.alive = false;
      await this.gameOver(myGen, 'bust');
      return false;
    }

    const info = this.engine.startRound();
    if (this.gen !== myGen) return false;

    // announce anyone who just busted
    for (const p of this.engine.players) {
      if (!p.alive && this.knownAlive.has(p.cfg.id)) {
        this.knownAlive.delete(p.cfg.id);
        this.beliefs.delete(p.cfg.id);
        const refs = this.seats.get(p.cfg.id);
        if (refs) {
          refs.seat.classList.add('busted');
          refs.cards.replaceChildren();
          refs.status.innerHTML = 'BUSTED 💀';
        }
        sound.play('bust');
        this.log(`💀 <b>${p.cfg.name}</b> can't cover the ante — busted.`);
      }
    }

    if (!info) {
      await this.gameOver(myGen, this.human.alive ? 'won' : 'bust');
      return false;
    }

    // --- ante ---
    this.roundChip.textContent = `Round ${info.round}`;
    this.log(`<span class="log-round">— Round ${info.round} —</span>`);
    sound.play('ante');
    for (const p of this.engine.alivePlayers) {
      const bankEl = p.cfg.isHuman ? this.youBank : this.seats.get(p.cfg.id)!.bank;
      floatText(`−${money(this.cfg.stake)}`, bankEl, 'neg');
      void tickNumber(bankEl, p.bankroll + this.cfg.stake, p.bankroll, this.T(500));
    }

    // --- prize announcement ---
    const tier = prizeTier(info.mult);
    this.potTier.classList.remove('show');
    await tickNumber(this.potAmount, 0, info.prize, this.T(750));
    if (this.gen !== myGen) return false;
    this.potTier.textContent = tier.label;
    this.potTier.className = `pot-tier tone-${tier.tone} show`;
    if (tier.tone === 'hot') {
      sound.play('jackpot');
      pulse(this.potAmount, 'pot-hot');
    }
    this.log(`Table stakes ${money(info.staked)} · prize <b>${money(info.prize)}</b> — ${tier.label}`);

    // --- build play slots ---
    this.playsRow.replaceChildren();
    this.slots.clear();
    this.placeOrder = [];
    for (const p of this.engine.alivePlayers) {
      const slot = div('play-slot');
      const holder = div('play-holder');
      slot.appendChild(holder);
      const tag = div('play-tag', `<span class="play-name">${p.cfg.isHuman ? 'you' : p.cfg.name}</span><span class="play-wait">…</span>`);
      slot.appendChild(tag);
      this.playsRow.appendChild(slot);
      this.slots.set(p.cfg.id, { slot, holder, tag });
    }

    for (const refs of this.seats.values()) refs.status.innerHTML = 'thinking…';
    this.status(`Prize <b>${money(info.prize)}</b> — click a card to play it face-down.`);
    this.setHandEnabled(true);
    this.refreshIntel();

    // --- schedule AI plays ---
    for (const p of this.engine.alivePlayers) {
      if (p.cfg.isHuman) continue;
      const delay = this.T(900 + Math.random() * 2700);
      setTimeout(() => {
        if (this.gen !== myGen || this.engine.phase !== 'choosing' || p.pendingPlay || !p.alive) return;
        const rank = aiChooseRank(
          {
            hand: p.hand,
            prize: info.prize,
            stake: this.cfg.stake,
            nOpponents: this.engine.alivePlayers.length - 1,
            bankroll: p.bankroll,
            personality: p.cfg.personality ?? { aggression: 0.5, discipline: 0.5, chaos: 0.5 },
          },
          this.engine.rng,
        );
        this.engine.submitPlay(p.cfg.id, rank);
        void this.animateOpponentPlay(p);
        this.checkAllPlayed();
      }, delay);
    }

    await this.waitAllPlayed(myGen);
    if (this.gen !== myGen) return false;
    this.setHandEnabled(false);
    this.status('All cards down. Flipping…');
    await sleep(this.T(500));
    if (this.gen !== myGen) return false;

    // --- reveal: card AND its announced slot go public together ---
    const res = this.engine.reveal();
    for (const id of this.placeOrder) {
      const play = res.plays.find((p) => p.playerId === id)!;
      const refs = this.slots.get(id)!;
      const card = refs.holder.querySelector<HTMLElement>('.card');
      if (card) {
        setCardValue(card, play.card);
        setFaceDown(card, false);
      }
      const pl = this.engine.player(id);
      refs.tag.innerHTML = `<span class="play-name">${pl.cfg.isHuman ? 'you' : pl.cfg.name}</span><span class="rank-pill pill-${play.rank}">${RANK_LABEL[play.rank]}</span>`;
      if (!pl.cfg.isHuman) {
        this.seats.get(id)!.status.innerHTML = `played <span class="rank-pill pill-${play.rank}">${RANK_LABEL[play.rank]}</span>`;
      }
      sound.play('flip');
      await sleep(this.T(300));
      if (this.gen !== myGen) return false;
    }
    await sleep(this.T(400));
    if (this.gen !== myGen) return false;

    // --- winner ---
    const winner = this.engine.player(res.winnerId);
    const winPlay = res.plays.find((p) => p.playerId === res.winnerId)!;
    for (const [id, refs] of this.slots) {
      refs.slot.classList.add(id === res.winnerId ? 'winner' : 'lost');
    }
    const winnerBankEl = winner.cfg.isHuman ? this.youBank : this.seats.get(res.winnerId)!.bank;
    floatText(`+${money(res.prize)}`, winnerBankEl, 'pos');
    void tickNumber(winnerBankEl, winner.bankroll - res.prize, winner.bankroll, this.T(700));
    if (!winner.cfg.isHuman) {
      this.seats.get(res.winnerId)!.status.innerHTML = `wins ${money(res.prize)} 🏆`;
    }
    sound.play(winner.cfg.isHuman ? 'win' : 'lose');
    const winnerName = winner.cfg.isHuman ? 'You' : winner.cfg.name;
    this.status(
      `<b>${winnerName}</b> ${winner.cfg.isHuman ? 'take' : 'takes'} ${money(res.prize)} with <b>${winPlay.card}</b> (${RANK_LABEL[winPlay.rank]}).`,
    );
    this.log(
      `🏆 <b>${winnerName}</b> ${winner.cfg.isHuman ? 'win' : 'wins'} ${money(res.prize)} with <b>${winPlay.card}</b> — plays: ${res.plays
        .map((p) => `${this.engine.player(p.playerId).cfg.name} ${p.card} (${RANK_LABEL[p.rank]})`)
        .join(', ')}`,
    );

    // --- update public knowledge ---
    for (const play of res.plays) {
      if (play.playerId === this.human.cfg.id) {
        this.leak.observePlay(info.round, play.card, play.rank);
      } else {
        this.beliefs.get(play.playerId)?.observePlay(info.round, play.card, play.rank);
      }
    }
    this.refreshIntel();

    await sleep(this.T(1300));
    if (this.gen !== myGen) return false;

    // --- sweep cards back to deck ---
    for (const [, refs] of this.slots) {
      const card = refs.holder.querySelector<HTMLElement>('.card');
      if (card) {
        void flyClone(card, this.deckPile, { duration: this.T(360), flipDownAt: 0.25, fadeOut: true });
        card.remove();
      }
      refs.slot.classList.remove('winner', 'lost');
      refs.slot.classList.add('spent');
    }
    sound.play('shuffle');
    pulse(this.deckPile, 'shuffling');
    await sleep(this.T(520));
    if (this.gen !== myGen) return false;

    // --- redraw to 3 ---
    const dealt = this.engine.redraw();
    const deckTop = this.deckPile.querySelector<HTMLElement>('.deck-card.top')!;
    for (const p of this.engine.alivePlayers) {
      if (this.gen !== myGen) return false;
      if (p.cfg.isHuman) {
        void flyClone(deckTop, this.handRow, { duration: this.T(340) });
        sound.play('deal');
        await sleep(this.T(340));
        this.renderHand({ newCard: dealt.get(p.cfg.id) });
        sound.play('flip');
      } else {
        const refs = this.seats.get(p.cfg.id)!;
        void flyClone(deckTop, refs.cards, { duration: this.T(300) });
        sound.play('deal');
        await sleep(this.T(140));
        refs.cards.appendChild(cardEl(null, 'mini', true));
        refs.status.innerHTML = '&nbsp;';
      }
    }
    this.refreshIntel();
    this.playsRow.classList.add('fading');
    await sleep(this.T(650));
    this.playsRow.classList.remove('fading');
    return this.gen === myGen;
  }

  private async animateOpponentPlay(p: PlayerState): Promise<void> {
    const refs = this.seats.get(p.cfg.id)!;
    const slotRefs = this.slots.get(p.cfg.id)!;
    // Which slot they played stays secret until the flip — fly a random mini so
    // even the animation leaks nothing about the card's rank.
    const minis = refs.cards.querySelectorAll<HTMLElement>('.card');
    const mini = minis.length > 0 ? minis[this.intelRng.int(0, minis.length - 1)] : null;
    this.placeOrder.push(p.cfg.id);
    refs.status.innerHTML = 'card down';
    slotRefs.tag.innerHTML = `<span class="play-name">${p.cfg.name}</span>`;
    sound.play('play');
    this.log(`<b>${p.cfg.name}</b> places a card face-down.`);
    if (mini) {
      const flight = flyClone(mini, slotRefs.holder, { duration: this.T(420) });
      mini.remove();
      await flight;
    }
    slotRefs.holder.appendChild(cardEl(null, 'play', true));
    slotRefs.slot.classList.add('filled');
  }

  /* ------------------------------------------------------------- hand -- */

  private renderHand(opts: { newCard?: number; dealAll?: boolean } = {}): void {
    const hand = this.human.hand;
    // FLIP: capture where the kept cards currently sit
    const oldRects = new Map<number, DOMRect>();
    for (const c of this.handRow.querySelectorAll<HTMLElement>('.card[data-value]')) {
      oldRects.set(Number(c.dataset.value), c.getBoundingClientRect());
    }

    this.handRow.replaceChildren();
    hand.forEach((value, i) => {
      const rank = RANKS[i];
      const slot = div('hand-slot');
      slot.dataset.rank = rank;
      const isNew = opts.newCard === value || opts.dealAll;
      const card = cardEl(value, 'hand', isNew);
      slot.appendChild(card);
      slot.appendChild(div(`rank-badge pill-${rank}`, RANK_LABEL[rank]));
      slot.addEventListener('click', () => this.onHandClick(rank));
      this.handRow.appendChild(slot);

      if (isNew) {
        // flip the fresh card face-up a beat after it lands
        setTimeout(() => setFaceDown(card, false), this.T(opts.dealAll ? 220 + i * 160 : 180));
        card.classList.add('dealt-in');
      } else {
        const old = oldRects.get(value);
        if (old) {
          const now = card.getBoundingClientRect();
          const dx = old.left - now.left;
          const dy = old.top - now.top;
          if (Math.abs(dx) + Math.abs(dy) > 2) {
            card.style.transform = `translate(${dx}px, ${dy}px)`;
            card.getBoundingClientRect();
            card.classList.add('resorting');
            card.style.transform = '';
            setTimeout(() => card.classList.remove('resorting'), 450);
          }
        }
      }
    });
  }

  private setHandEnabled(on: boolean): void {
    this.handRow.classList.toggle('enabled', on);
  }

  private onHandClick(rank: Rank): void {
    if (!this.handRow.classList.contains('enabled')) return;
    if (this.engine.phase !== 'choosing' || this.human.pendingPlay || this.human.hand.length !== 3) return;
    void this.confirmPlay(rank);
  }

  private async confirmPlay(rank: Rank): Promise<void> {
    const { card } = this.engine.submitPlay(this.human.cfg.id, rank);
    this.placeOrder.push(this.human.cfg.id);
    sound.play('play');

    const slotRefs = this.slots.get(this.human.cfg.id)!;
    slotRefs.tag.innerHTML = `<span class="play-name">you</span>`;
    this.log(`<b>You</b> place <b>${card}</b> face-down (your ${RANK_LABEL[rank]}).`);
    this.status('Your card is down. Waiting for the table…');

    const handSlot = [...this.handRow.querySelectorAll<HTMLElement>('.hand-slot')].find((s) => s.dataset.rank === rank);
    const cardNode = handSlot?.querySelector<HTMLElement>('.card');
    if (handSlot && cardNode) {
      const flight = flyClone(cardNode, slotRefs.holder, { duration: this.T(460), flipDownAt: 0.35 });
      handSlot.classList.add('played');
      cardNode.remove();
      handSlot.appendChild(div('played-ghost', 'IN PLAY'));
      await flight;
    }
    slotRefs.holder.appendChild(cardEl(null, 'play', true));
    slotRefs.slot.classList.add('filled');
    this.refreshIntel();
    this.checkAllPlayed();
  }

  /* --------------------------------------------------------- plumbing -- */

  private waitAllPlayed(myGen: number): Promise<void> {
    if (this.engine.allPlayed) return Promise.resolve();
    return new Promise((resolve) => {
      this.allPlayedResolve = () => {
        if (this.gen === myGen) resolve();
      };
    });
  }

  private checkAllPlayed(): void {
    if (this.engine.phase === 'choosing' && this.engine.allPlayed) {
      this.allPlayedResolve?.();
      this.allPlayedResolve = null;
    }
  }

  private toggleIntel(which: 'hint' | 'leak'): void {
    sound.play('click');
    if (which === 'hint') {
      this.hintOn = !this.hintOn;
      this.hintBtn.classList.toggle('on', this.hintOn);
    } else {
      this.leakOn = !this.leakOn;
      this.leakBtn.classList.toggle('on', this.leakOn);
    }
    try {
      localStorage.setItem('threesup.intel', JSON.stringify({ hint: this.hintOn, leak: this.leakOn }));
    } catch {
      /* ignore */
    }
    this.refreshIntel();
  }

  /**
   * (Re)render the persistent intel overlays: rival hand distributions in each
   * seat (hint), win-odds chips + rivals'-eye-view strips under your own cards.
   * Cheap enough (~few ms of Monte-Carlo) to rerun on every public event.
   */
  private refreshIntel(): void {
    const human = this.human;
    const myKnown = [...human.hand, ...(human.pendingPlay ? [human.pendingPlay.card] : [])];

    // rival seats
    let joint: JointSample[] = [];
    if (this.hintOn && this.beliefs.size > 0) {
      const res = sampleBeliefs(this.beliefs, myKnown, this.intelRng, 2000);
      joint = res.joint;
      for (const [id, refs] of this.seats) {
        refs.intel.replaceChildren();
        const st = res.stats.get(id);
        if (st && this.engine.player(id).alive) refs.intel.appendChild(seatIntel(st));
      }
    } else {
      for (const refs of this.seats.values()) refs.intel.replaceChildren();
    }

    // your hand
    const leakStats = this.leakOn
      ? sampleBeliefs(new Map([['you', this.leak]]), [], this.intelRng, 2000).stats.get('you')
      : null;
    const showOdds =
      this.hintOn &&
      this.beliefs.size > 0 &&
      this.engine.phase === 'choosing' &&
      !human.pendingPlay &&
      human.hand.length === 3;
    const sortedKnown = [...myKnown].sort((a, b) => a - b);
    for (const slot of this.handRow.querySelectorAll<HTMLElement>('.hand-slot')) {
      slot.querySelector('.hand-intel')?.remove();
      if (slot.classList.contains('played')) continue;
      const rank = slot.dataset.rank as Rank;
      const box = div('hand-intel');
      if (showOdds) box.appendChild(handOdds(cardAtRank(human.hand, rank), joint));
      if (leakStats && sortedKnown.length === 3) {
        const actual = sortedKnown[rank === 'low' ? 0 : rank === 'mid' ? 1 : 2];
        box.appendChild(leakRow(leakStats.perRank[rank], actual));
      }
      if (box.childElementCount > 0) slot.appendChild(box);
    }

    // legend
    const parts: string[] = [];
    if (this.hintOn) parts.push('💡 gold strips = likely rival cards · H/M% = chance your card beats everyone playing their HIGH/MID');
    if (this.leakOn) parts.push('🔍 blue strips = the table’s read on your cards (white line = truth)');
    this.legendEl.innerHTML = parts.join('<span class="legend-sep">·</span>');
    this.legendEl.classList.toggle('show', parts.length > 0);
  }

  private async gameOver(myGen: number, outcome: 'won' | 'bust'): Promise<void> {
    if (this.gen !== myGen) return;
    await sleep(this.T(400));
    sound.play(outcome === 'won' ? 'win' : 'bust');
    const standings = [...this.engine.players].sort((a, b) => b.bankroll - a.bankroll);
    const rows = standings
      .map((p, i) => {
        const you = p.cfg.isHuman ? ' you' : '';
        return `<tr class="${you}${p.alive ? '' : ' out'}">
          <td>${i + 1}</td>
          <td>${p.cfg.emoji} ${p.cfg.name}${p.cfg.isHuman ? ' (you)' : ''}</td>
          <td class="num">${money(p.bankroll)}</td>
          <td class="num">${p.stats.wins}</td>
          <td class="num">${p.stats.biggestPot ? money(p.stats.biggestPot) : '—'}</td>
        </tr>`;
      })
      .join('');
    const content = div('gameover');
    content.innerHTML = `
      <div class="gameover-emoji">${outcome === 'won' ? '🏆' : '💀'}</div>
      <table class="standings">
        <thead><tr><th></th><th>Player</th><th class="num">Bankroll</th><th class="num">Pots won</th><th class="num">Biggest pot</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
    const buttons = div('gameover-btns');
    buttons.appendChild(
      btn('btn btn-gold', 'Run it back', () => {
        closeModal();
        this.destroy();
        this.cb.onRestart(this.cfg);
      }),
    );
    buttons.appendChild(
      btn('btn', 'Change table', () => {
        closeModal();
        this.destroy();
        this.cb.onExit();
      }),
    );
    content.appendChild(buttons);
    openModal(
      outcome === 'won' ? 'You cleaned out the table!' : 'Busted.',
      `${this.engine.round} rounds played`,
      content,
      'gameover-overlay',
    );
    this.status(outcome === 'won' ? 'The table is yours. 🏆' : 'The table got you. 💀');
  }
}
