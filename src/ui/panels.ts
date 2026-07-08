import { btn, div } from './dom';

/** Generic modal — used for the game-over standings. */

let activeModal: HTMLElement | null = null;

export function closeModal(): void {
  activeModal?.remove();
  activeModal = null;
}

export function openModal(title: string, subtitle: string, content: HTMLElement, cls = ''): void {
  closeModal();
  const overlay = div(`overlay ${cls}`);
  const modal = div('modal');
  const head = div('modal-head');
  head.appendChild(div('modal-title', title));
  if (subtitle) head.appendChild(div('modal-sub', subtitle));
  head.appendChild(btn('modal-close', '✕', () => closeModal()));
  modal.append(head, content);
  overlay.appendChild(modal);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);
  activeModal = overlay;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});
