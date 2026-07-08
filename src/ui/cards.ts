import { div, el } from './dom';

export type CardSize = 'hand' | 'play' | 'mini';

/** Playing card element with a 3D flip (toggle .face-down). value=null renders "?" */
export function cardEl(value: number | null, size: CardSize, faceDown = false): HTMLElement {
  const card = div(`card sz-${size}${faceDown ? ' face-down' : ''}`);
  const inner = div('card-inner');
  const front = div('card-front');
  const back = div('card-back');
  back.appendChild(el('span', 'card-logo', '?'));
  inner.append(front, back);
  card.appendChild(inner);
  setCardValue(card, value);
  return card;
}

export function setCardValue(card: HTMLElement, value: number | null): void {
  const front = card.querySelector<HTMLElement>('.card-front')!;
  front.replaceChildren();
  for (let i = 0; i < 10; i++) card.classList.remove(`tier-${i}`);
  if (value === null) {
    front.appendChild(el('span', 'card-num unknown', '?'));
    return;
  }
  card.dataset.value = String(value);
  card.classList.add(`tier-${Math.min(9, Math.floor((value - 1) / 10))}`);
  const corner = el('span', 'card-corner', String(value));
  const corner2 = el('span', 'card-corner flip', String(value));
  const num = el('span', 'card-num', String(value));
  front.append(corner, num, corner2);
}

export function setFaceDown(card: HTMLElement, down: boolean): void {
  card.classList.toggle('face-down', down);
}
