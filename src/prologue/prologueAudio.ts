/**
 * Lightweight procedural Web Audio soundscape for the 62s prologue animation.
 * Generates rain hiss, distant somber drone, stamp thuds, the fatal fog gunshot,
 * flare launch, artillery rumble, collapsing bridge boom, and solemn marching drum.
 */
export class PrologueAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private triggered = new Set<string>();
  private lastT = 0;
  private active = false;
  private muted = false;
  private volume = 0.65;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Shared white noise buffer for rain, gunshots & thunderous cannon fire
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      // Continuous soft cold rain bed
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.noiseBuf;
      rainSrc.loop = true;
      const rainFilter = this.ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1450;
      rainFilter.Q.value = 0.55;
      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.masterGain);
      rainSrc.start();

      // Somber low cello-like drone (D2 + A2 detuned)
      this.droneGain = this.ctx.createGain();
      this.droneGain.gain.value = 0;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 240;
      for (const freq of [73.42, 110.0, 146.83]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        g.gain.value = freq === 146.83 ? 0.08 : 0.14;
        osc.connect(g);
        g.connect(lp);
        osc.start();
      }
      lp.connect(this.droneGain);
      this.droneGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setSettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
  }

  public start(): void {
    this.unlock();
    this.active = true;
    this.triggered.clear();
    this.lastT = 0;
  }

  public stop(): void {
    this.active = false;
    this.triggered.clear();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.rainGain?.gain.setTargetAtTime(0, now, 0.08);
    this.droneGain?.gain.setTargetAtTime(0, now, 0.12);
  }

  public resetCuesForSeek(t: number): void {
    this.triggered.clear();
    this.lastT = t;
  }

  public update(t: number, paused: boolean): void {
    if (!this.active || !this.ctx || !this.rainGain || !this.droneGain) return;
    const now = this.ctx.currentTime;
    if (paused) {
      this.rainGain.gain.setTargetAtTime(0, now, 0.08);
      this.droneGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    if (t < this.lastT - 0.5) this.triggered.clear();
    this.lastT = t;

    // Rain starts softly on map, swells as fog/woodcut storm arrives
    const targetRain = t < 17.5 ? 0.025 : t < 21 ? 0.09 : t < 58 ? 0.14 : 0.08;
    const targetDrone = t < 3 ? 0.06 : t < 20 ? 0.12 : t < 34 ? 0.16 : t < 50 ? 0.19 : t < 59 ? 0.14 : 0.02;
    this.rainGain.gain.setTargetAtTime(targetRain, now, 0.25);
    this.droneGain.gain.setTargetAtTime(targetDrone, now, 0.35);

    const once = (key: string, timeSec: number, fn: () => void) => {
      if (t >= timeSec && t < timeSec + 0.35 && !this.triggered.has(key)) {
        this.triggered.add(key);
        fn();
      }
    };

    // Act I stamps
    once('stamp_freeze', 11.2, () => this.playStampThud());
    once('stamp_fail1', 13.5, () => this.playStampThud(0.85));
    once('stamp_fail2', 14.3, () => this.playStampThud(0.95));
    once('stamp_fail3', 15.1, () => this.playStampThud(1.1));

    // Act II: The fatal fog gunshot, red flare, artillery, bridge collapse
    once('first_shot', 26.0, () => this.playGunshot());
    once('flare_pop', 26.45, () => this.playFlareWhoosh());
    once('arty_1', 28.9, () => this.playCannon(0.65));
    once('arty_2', 29.8, () => this.playCannon(0.75));
    once('arty_3', 30.6, () => this.playCannon(0.55));
    once('bridge_hit', 31.2, () => this.playCannon(1.15));

    // Act III: Slow solemn marching field drum cadence (35s..49s)
    for (let beat = 0; beat < 10; beat++) {
      const bt = 35.0 + beat * 1.4;
      once(`drum_${beat}`, bt, () => this.playDrum(beat % 2 === 0 ? 0.55 : 0.35));
    }

    // Act IV: Solemn distant bell toll as memorial card appears
    once('bell', 52.0, () => this.playBellToll());
  }

  private playStampThud(strength = 1): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    g.gain.setValueAtTime(0.28 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private playGunshot(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.22);
    filter.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  private playFlareWhoosh(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(1500, now + 0.65);
    bp.Q.value = 2.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.22, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.95);
  }

  private playCannon(power = 0.8): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, now);
    lp.frequency.exponentialRampToValueAtTime(85, now + 1.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45 * power, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.45);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(86, now);
    osc.frequency.exponentialRampToValueAtTime(26, now + 0.55);
    og.gain.setValueAtTime(0.36 * power, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.75);
  }

  private playDrum(power = 0.5): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(98, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    g.gain.setValueAtTime(0.24 * power, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  private playBellToll(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const [freq, amp, dur] of [
      [196, 0.14, 4.2],
      [392, 0.06, 2.8],
      [587.3, 0.03, 1.8],
    ]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + dur + 0.1);
    }
  }
}
