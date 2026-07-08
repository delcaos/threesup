import { AI_ROSTER } from '../engine/ai';
import type { GameConfig } from '../engine/types';
import { btn, div, el, money } from './dom';
import { sound } from './sound';

interface SetupPrefs {
  name: string;
  players: number;
  stake: number;
  bankroll: number;
}

const DEFAULTS: SetupPrefs = { name: 'You', players: 2, stake: 1, bankroll: 500 };
// v3: defaults changed (2 players, $1 stake) — versioned so new defaults actually land
const PREFS_KEY = 'threesup.prefs.v3';

function loadPrefs(): SetupPrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

function savePrefs(p: SetupPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

function segmented<T extends number>(options: T[], value: T, fmt: (v: T) => string, onPick: (v: T) => void): HTMLElement {
  const wrap = div('seg');
  const render = (current: T) => {
    wrap.replaceChildren(
      ...options.map((opt) =>
        btn(`seg-btn${opt === current ? ' on' : ''}`, fmt(opt), () => {
          sound.play('click');
          render(opt);
          onPick(opt);
        }),
      ),
    );
  };
  render(value);
  return wrap;
}

export function renderSetup(root: HTMLElement, onStart: (cfg: GameConfig) => void): void {
  const prefs = loadPrefs();
  // Fresh lineup preview per visit; this exact lineup is used when the game starts.
  const roster = [...AI_ROSTER].sort(() => Math.random() - 0.5);

  root.replaceChildren();
  const screen = div('screen setup-screen');
  const panel = div('setup-panel');

  panel.appendChild(div('logo', '<span class="logo-mark">3<i>↑</i></span><span class="logo-word">THREESUP</span>'));
  panel.appendChild(div('tagline', 'Three cards. One goes down. Highest takes the pot.'));

  const form = div('setup-form');

  const nameRow = div('field');
  nameRow.appendChild(el('label', 'field-label', 'Your name'));
  const nameInput = el('input', 'text-input') as HTMLInputElement;
  nameInput.type = 'text';
  nameInput.maxLength = 14;
  nameInput.value = prefs.name;
  nameInput.placeholder = 'You';
  nameRow.appendChild(nameInput);
  form.appendChild(nameRow);

  const rivals = div('rivals-preview');
  const updateRivals = () => {
    const lineup = roster.slice(0, prefs.players - 1);
    rivals.innerHTML =
      `<span class="field-label">Your rivals</span>` +
      lineup.map((a) => `<span class="rival"><b>${a.emoji} ${a.name}</b><i>${a.blurb}</i></span>`).join('');
  };

  const playersRow = div('field');
  playersRow.appendChild(el('label', 'field-label', 'Players at the table'));
  playersRow.appendChild(
    segmented([2, 3, 4, 5], prefs.players, (v) => `${v}`, (v) => {
      prefs.players = v;
      updateRivals();
    }),
  );
  form.appendChild(playersRow);

  const stakeRow = div('field');
  stakeRow.appendChild(el('label', 'field-label', 'Stake per round'));
  stakeRow.appendChild(segmented([1, 5, 10, 25, 50], prefs.stake, money, (v) => (prefs.stake = v)));
  form.appendChild(stakeRow);

  const bankRow = div('field');
  bankRow.appendChild(el('label', 'field-label', 'Starting bankroll'));
  bankRow.appendChild(segmented([200, 500, 1000], prefs.bankroll, money, (v) => (prefs.bankroll = v)));
  form.appendChild(bankRow);

  updateRivals();
  form.appendChild(rivals);
  panel.appendChild(form);

  panel.appendChild(
    btn('btn btn-gold btn-big', 'Deal me in', () => {
      prefs.name = nameInput.value.trim() || 'You';
      savePrefs(prefs);
      sound.play('deal');
      const lineup = roster.slice(0, prefs.players - 1);
      onStart({
        stake: prefs.stake,
        bankroll: prefs.bankroll,
        players: [
          { id: 'you', name: prefs.name, emoji: '🧑‍🚀', isHuman: true },
          ...lineup.map((a, i) => ({
            id: `ai${i}`,
            name: a.name,
            emoji: a.emoji,
            isHuman: false,
            personality: a.personality,
          })),
        ],
      });
    }),
  );

  const rules = el('details', 'rules');
  rules.innerHTML = `
    <summary>How to play</summary>
    <ol>
      <li>The deck is cards <b>1–100</b>, one of each. Everyone holds 3, sorted into <b>LOW / MID / HIGH</b>.</li>
      <li>Each round everyone antes the stake. The house rolls a <b>prize</b> — its median is the total staked, but some pots are trash and some are jackpots.</li>
      <li>Pick one card to play <b>face-down</b>. Which slot it came from stays secret until the flip, so playing first costs you nothing.</li>
      <li>Cards flip, revealing each card <i>and</i> whether it was that player's LOW, MID or HIGH — that's the leak you play around. <b>Highest card takes the whole prize.</b></li>
      <li>Played cards shuffle back into the deck and everyone draws back up to 3. Go again until someone's felted.</li>
    </ol>
    <p class="rules-tip">💡 <b>Hint</b> shows what you can deduce about rivals' hands. 🔍 <b>Leak</b> shows what they can deduce about yours.</p>`;
  panel.appendChild(rules);

  panel.appendChild(div('fine-print', 'Prototype · play money only · no real gambling'));

  screen.appendChild(panel);
  root.appendChild(screen);
  nameInput.focus();
}
