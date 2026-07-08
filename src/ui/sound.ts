/** Tiny synthesized sound kit — no assets, WebAudio only. */

export type SfxName =
  | 'stage'
  | 'play'
  | 'flip'
  | 'ante'
  | 'deal'
  | 'shuffle'
  | 'win'
  | 'lose'
  | 'jackpot'
  | 'bust'
  | 'click';

class SoundKit {
  private ctx: AudioContext | null = null;
  enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem('threesup.sound') !== 'off';
    } catch {
      /* private mode etc. */
    }
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem('threesup.sound', this.enabled ? 'on' : 'off');
    } catch {
      /* ignore */
    }
    return this.enabled;
  }

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private tone(
    freq: number,
    dur: number,
    opts: { type?: OscillatorType; gain?: number; at?: number; slideTo?: number } = {},
  ): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + (opts.at ?? 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur);
    const peak = (opts.gain ?? 0.12) * 0.9;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  play(name: SfxName): void {
    if (!this.enabled) return;
    switch (name) {
      case 'click':
      case 'stage':
        this.tone(950, 0.05, { type: 'triangle', gain: 0.06 });
        break;
      case 'play':
        this.tone(420, 0.09, { type: 'triangle', gain: 0.1, slideTo: 240 });
        break;
      case 'flip':
        this.tone(1250, 0.04, { type: 'square', gain: 0.045 });
        this.tone(620, 0.06, { type: 'triangle', gain: 0.05, at: 0.02 });
        break;
      case 'ante':
        this.tone(660, 0.05, { type: 'sine', gain: 0.05 });
        break;
      case 'deal':
        this.tone(300, 0.07, { type: 'triangle', gain: 0.07, slideTo: 190 });
        break;
      case 'shuffle':
        for (let i = 0; i < 5; i++) this.tone(200 + i * 55, 0.04, { type: 'triangle', gain: 0.04, at: i * 0.055 });
        break;
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, { gain: 0.11, at: i * 0.09 }));
        break;
      case 'lose':
        this.tone(180, 0.22, { type: 'sine', gain: 0.09, slideTo: 120 });
        break;
      case 'jackpot':
        [392, 494, 587, 784, 988].forEach((f, i) => this.tone(f, 0.14, { type: 'triangle', gain: 0.1, at: i * 0.07 }));
        break;
      case 'bust':
        this.tone(140, 0.4, { type: 'sawtooth', gain: 0.07, slideTo: 60 });
        break;
    }
  }
}

export const sound = new SoundKit();
