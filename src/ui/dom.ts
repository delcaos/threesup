/** Tiny DOM + animation helpers. All movement is transform-based for smoothness. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  html?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

export const div = (cls?: string, html?: string) => el('div', cls, html);

export function btn(cls: string, html: string, onClick: (ev: MouseEvent) => void): HTMLButtonElement {
  const b = el('button', cls, html);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** "$1,240", "$1.01", "$10.1" — cents shown only when present, trailing zeros trimmed */
export const money = (n: number) => {
  const r = Math.round(n * 100) / 100;
  const sign = r < 0 ? '−' : '';
  const abs = Math.abs(r);
  if (Number.isInteger(abs)) return `${sign}$${abs.toLocaleString('en-US')}`;
  let s = abs.toFixed(2);
  if (s.endsWith('0')) s = s.slice(0, -1);
  const [int, dec] = s.split('.');
  return `${sign}$${Number(int).toLocaleString('en-US')}.${dec}`;
};

let fx: HTMLElement | null = null;
export function fxLayer(): HTMLElement {
  if (!fx || !fx.isConnected) {
    fx = div('fx-layer');
    document.body.appendChild(fx);
  }
  return fx;
}

export function clearFx(): void {
  fx?.replaceChildren();
}

export interface FlyOpts {
  duration?: number;
  /** 0..1 — flip the flown .card to face-down at this fraction of the flight */
  flipDownAt?: number;
  /** fade the clone out at the end */
  fadeOut?: boolean;
  /** extra class on the clone wrapper */
  cls?: string;
}

/**
 * Clone `source`, fly it to `target`'s rect, resolve when done. The caller is
 * responsible for hiding/showing the real elements around the flight.
 */
export function flyClone(source: HTMLElement, target: HTMLElement | DOMRect, opts: FlyOpts = {}): Promise<void> {
  const duration = opts.duration ?? 480;
  const from = source.getBoundingClientRect();
  const to = target instanceof DOMRect ? target : target.getBoundingClientRect();
  const clone = source.cloneNode(true) as HTMLElement;
  clone.classList.add('fx-clone');
  if (opts.cls) clone.classList.add(opts.cls);
  Object.assign(clone.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: '0',
    zIndex: '900',
    transition: `transform ${duration}ms cubic-bezier(.3,.75,.3,1), opacity ${duration}ms ease`,
    willChange: 'transform',
  });
  fxLayer().appendChild(clone);
  // force layout so the transition actually runs
  clone.getBoundingClientRect();
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  clone.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
  if (opts.fadeOut) clone.style.opacity = '0';
  if (opts.flipDownAt !== undefined) {
    const card = clone.classList.contains('card') ? clone : clone.querySelector<HTMLElement>('.card');
    setTimeout(() => card?.classList.add('face-down'), duration * opts.flipDownAt);
  }
  return sleep(duration + 40).then(() => clone.remove());
}

/** Floating "+$120" style text above an element. */
export function floatText(text: string, at: HTMLElement, cls = ''): void {
  const r = at.getBoundingClientRect();
  const f = div(`float-text ${cls}`, text);
  Object.assign(f.style, {
    left: `${r.left + r.width / 2}px`,
    top: `${r.top}px`,
  });
  fxLayer().appendChild(f);
  setTimeout(() => f.remove(), 1200);
}

/** Animate a number rolling from -> to inside an element. */
export function tickNumber(
  target: HTMLElement,
  from: number,
  to: number,
  ms: number,
  fmt: (n: number) => string = money,
): Promise<void> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      target.textContent = fmt(to);
      resolve();
    };
    const step = (t: number) => {
      if (done) return;
      const p = Math.min(1, (t - t0) / ms);
      const eased = 1 - (1 - p) ** 3;
      target.textContent = fmt(from + (to - from) * eased);
      if (p < 1) requestAnimationFrame(step);
      else finish();
    };
    requestAnimationFrame(step);
    // rAF starves in background tabs — never let a display animation hang the game
    setTimeout(finish, ms + 150);
  });
}

/** One-shot CSS class pulse (class must define an animation). */
export function pulse(target: HTMLElement, cls: string, ms = 900): void {
  target.classList.remove(cls);
  target.getBoundingClientRect();
  target.classList.add(cls);
  setTimeout(() => target.classList.remove(cls), ms);
}
