import { clamp } from '../core/math';
import type { MapTheme } from '../core/types';

export class BattlefieldAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private worldFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.65;
  private marchingMusicEnabled = true;
  private listenerX = 0;
  private tinnitusCooldown = 0;
  private activeVoices = 0;
  private marchMusicGain = 0;
  private marchBeatTimer = 0;
  private marchBeatIndex = 0;
  private rainGainNode: GainNode | null = null;
  private rainFilterNode: BiquadFilterNode | null = null;
  private mapTheme: MapTheme = 'rain';
  private windPhase = 0;
  private engineGainNode: GainNode | null = null;
  private engineOscNode: OscillatorNode | null = null;
  private ambientUnlocked = false;
  private cabinMuffled = false;
  private trenchMuffled = false;
  private stepSoundCooldown = 0;
  private heartbeatTimer = 0;
  private tinnitusOscNode: OscillatorNode | null = null;
  private tinnitusGainNode: GainNode | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.worldFilter = this.ctx.createBiquadFilter();
      this.worldFilter.type = 'lowpass';
      this.worldFilter.frequency.value = 18000;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      // Soft dynamics compressor keeps overlapping gunfights & artillery crisp without clipping!
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 18;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.008;
      limiter.release.value = 0.16;

      this.worldFilter.connect(this.masterGain);
      this.masterGain.connect(limiter);
      limiter.connect(this.ctx.destination);
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      this.startAmbientBeds();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private startAmbientBeds(): void {
    if (!this.ctx || !this.noiseBuffer || !this.worldFilter || this.ambientUnlocked) return;
    this.ambientUnlocked = true;

    // 1. Soft continuous overcast drizzle rain bed
    const rain = this.ctx.createBufferSource();
    rain.buffer = this.noiseBuffer;
    rain.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = this.mapTheme === 'winter' ? 420 : 1450;
    rainFilter.Q.value = this.mapTheme === 'winter' ? 1.45 : 0.55;
    this.rainFilterNode = rainFilter;
    this.rainGainNode = this.ctx.createGain();
    this.rainGainNode.gain.value = 0.04;
    rain.connect(rainFilter);
    rainFilter.connect(this.rainGainNode);
    this.rainGainNode.connect(this.worldFilter);
    rain.start();

    // 2. Low armored diesel engine idle/tread rumble bed
    this.engineOscNode = this.ctx.createOscillator();
    this.engineOscNode.type = 'sawtooth';
    this.engineOscNode.frequency.value = 46;
    const engFilter = this.ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 120;
    this.engineGainNode = this.ctx.createGain();
    this.engineGainNode.gain.value = 0;
    this.engineOscNode.connect(engFilter);
    engFilter.connect(this.engineGainNode);
    this.engineGainNode.connect(this.masterGain ?? this.worldFilter);
    this.engineOscNode.start();

    // 3. Faint high-pitched tinnitus ring bed (only audible when player is critically bleeding out)
    this.tinnitusOscNode = this.ctx.createOscillator();
    this.tinnitusOscNode.type = 'sine';
    this.tinnitusOscNode.frequency.value = 3420;
    this.tinnitusGainNode = this.ctx.createGain();
    this.tinnitusGainNode.gain.value = 0;
    this.tinnitusOscNode.connect(this.tinnitusGainNode);
    this.tinnitusGainNode.connect(this.masterGain ?? this.worldFilter);
    this.tinnitusOscNode.start();
  }

  public updateVitalsAudio(blood: number, collapsing: boolean, dt: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const critical = blood < 32 || collapsing;

    if (this.tinnitusGainNode) {
      const targetRing =
        collapsing
          ? 0.028
          : blood < 18
          ? clamp((18 - blood) / 18, 0, 1) * 0.022
          : 0;
      this.tinnitusGainNode.gain.setTargetAtTime(targetRing, now, 0.25);
    }

    if (!critical) {
      this.heartbeatTimer = 0.25;
      return;
    }

    this.heartbeatTimer -= dt;
    if (this.heartbeatTimer <= 0) {
      // Heartbeat speeds up as blood drops, then drags slower during final bleed-out collapse
      this.heartbeatTimer = collapsing ? 1.15 : clamp(0.46 + (blood / 32) * 0.42, 0.45, 0.92);
      const strength = collapsing ? 0.26 : clamp((34 - blood) / 34, 0.08, 0.28);
      for (const offset of [0, 0.19]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(offset === 0 ? 64 : 52, now + offset);
        osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(strength * (offset === 0 ? 1 : 0.68), now + offset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + offset);
        osc.stop(now + offset + 0.18);
      }
    }
  }

  public playArmorCabinThud(worldX: number): void {
    const sp = this.computeSpatial(worldX, 900);
    if (!sp || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public playBoltCycle(worldX: number, heavy = false): void {
    const sp = this.computeSpatial(worldX, 900);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const pitch = heavy ? 0.72 : 1.05;
    for (const [off, freq] of [[0, 1450 * pitch], [0.11, 1850 * pitch]] as const) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, now + off);
      bp.Q.value = 3.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(sp.gain * (heavy ? 0.14 : 0.1), now + off);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.055);
      n.connect(bp);
      bp.connect(g);
      this.connectSpatial(g, sp.pan, 1);
      n.start(now + off);
      n.stop(now + off + 0.065);
    }
  }

  public playMagClick(worldX: number): void {
    const sp = this.computeSpatial(worldX, 650);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1950;
    bp.Q.value = 3.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    n.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.055);
  }

  public playHeavyBreath(intensity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, now);
    bp.frequency.linearRampToValueAtTime(640, now + 0.16);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    const vol = clamp(intensity * 0.055, 0.015, 0.06);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.36);
  }

  public setMapTheme(theme: MapTheme): void {
    this.mapTheme = theme;
    if (!this.ctx || !this.rainFilterNode) return;
    const now = this.ctx.currentTime;
    if (theme === 'winter') {
      this.rainFilterNode.frequency.setTargetAtTime(420, now, 0.35);
      this.rainFilterNode.Q.setTargetAtTime(1.45, now, 0.35);
    } else {
      this.rainFilterNode.frequency.setTargetAtTime(1450, now, 0.35);
      this.rainFilterNode.Q.setTargetAtTime(0.55, now, 0.35);
    }
  }

  public updateAmbience(
    rainIntensity: number,
    nearestVehDist: number,
    nearestVehSpeed: number,
    inSealedCabin: boolean,
    dt: number,
    inCoverDepth = 0
  ): void {
    this.stepSoundCooldown = Math.max(0, this.stepSoundCooldown - dt);
    if (!this.ctx || !this.worldFilter) return;
    const now = this.ctx.currentTime;

    if (this.mapTheme === 'winter' && this.rainFilterNode) {
      this.windPhase += dt * 0.55;
      const gustFreq = 360 + Math.sin(this.windPhase) * 125 + Math.cos(this.windPhase * 2.1) * 55;
      this.rainFilterNode.frequency.setTargetAtTime(gustFreq, now, 0.25);
    }

    if (this.rainGainNode) {
      const gustBoost = this.mapTheme === 'winter' ? 0.014 + Math.max(0, Math.sin(this.windPhase)) * 0.02 : 0;
      const targetRain = this.muted ? 0 : clamp(0.025 + rainIntensity * 0.045 + gustBoost, 0.02, 0.095);
      this.rainGainNode.gain.setTargetAtTime(targetRain, now, 0.35);
    }

    if (this.engineGainNode && this.engineOscNode) {
      const prox = clamp(1 - nearestVehDist / 720, 0, 1);
      const speedNorm = clamp(nearestVehSpeed / 100, 0, 1);
      const targetEng = this.muted ? 0 : (inSealedCabin ? 0.065 : prox * (0.02 + speedNorm * 0.045));
      this.engineGainNode.gain.setTargetAtTime(targetEng, now, 0.18);
      this.engineOscNode.frequency.setTargetAtTime(42 + speedNorm * 28, now, 0.16);
    }

    // Muffle exterior world audio smoothly while sealed inside armor or hunkered deep inside a trench!
    const inTrench = !inSealedCabin && inCoverDepth >= 18;
    if ((inSealedCabin !== this.cabinMuffled || inTrench !== this.trenchMuffled) && this.tinnitusCooldown <= 0.1) {
      this.cabinMuffled = inSealedCabin;
      this.trenchMuffled = inTrench;
      const targetCutoff = inSealedCabin ? 680 : inTrench ? 4800 : 18000;
      this.worldFilter.frequency.setTargetAtTime(targetCutoff, now, 0.2);
    }
  }

  /**
   * Urgent low brass/bell klaxon when a defensive line falls in Red-Iron Defense Mode.
   */
  public playDefenseAlarm(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.42;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(i % 2 === 0 ? 310 : 246, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 920;
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.38);
    }
  }

  public playFootstep(worldX: number, surface: 'mud' | 'wood' | 'steel'): void {
    if (this.stepSoundCooldown > 0) return;
    const sp = this.computeSpatial(worldX, 550);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    this.stepSoundCooldown = 0.24;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = surface === 'steel' ? 'bandpass' : 'lowpass';
    bp.frequency.value = surface === 'steel' ? 1100 : surface === 'wood' ? 520 : 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * (surface === 'steel' ? 0.06 : 0.045), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    src.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    src.start(now);
    src.stop(now + 0.085);
  }

  public playMaterialImpact(worldX: number, material: 'dirt' | 'wood' | 'concrete' | 'metal'): void {
    const sp = this.computeSpatial(worldX, 1200);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value =
      material === 'concrete' ? 1350 : material === 'wood' ? 680 : material === 'metal' ? 2400 : 420;
    f.Q.value = material === 'metal' ? 3.5 : 1.1;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * (material === 'metal' ? 0.14 : 0.1), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(f);
    f.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    src.start(now);
    src.stop(now + 0.1);
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public setVolume(vol: number): void {
    this.volume = clamp(vol, 0, 1);
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setMarchingMusicEnabled(enabled: boolean): void {
    this.marchingMusicEnabled = enabled;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setListenerX(x: number, dt: number): void {
    this.listenerX = x;
    this.tinnitusCooldown = Math.max(0, this.tinnitusCooldown - dt);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private computeSpatial(worldX: number, maxRange = 2200): { gain: number; pan: number } | null {
    if (!this.ctx || !this.worldFilter || !this.noiseBuffer || this.muted) return null;
    if (!Number.isFinite(worldX) || !Number.isFinite(this.listenerX)) return null;
    if (this.activeVoices > 26) return null;
    const dx = worldX - this.listenerX;
    const d = Math.abs(dx);
    if (d > maxRange) return null;
    const gain = Math.pow(1 - d / maxRange, 1.75);
    if (gain < 0.025) return null;
    const pan = clamp(dx / 750, -0.92, 0.92);
    return { gain, pan };
  }

  private connectSpatial(node: AudioNode, panVal: number, gainVal: number): void {
    if (!this.ctx || !this.worldFilter) return;
    const gain = this.ctx.createGain();
    gain.gain.value = gainVal;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = panVal;
      node.connect(gain);
      gain.connect(panner);
      panner.connect(this.worldFilter);
    } else {
      node.connect(gain);
      gain.connect(this.worldFilter);
    }
  }

  public playGunshot(worldX: number, pitchScale: number, heavy = false): void {
    const sp = this.computeSpatial(worldX, heavy ? 2800 : 2100);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    this.activeVoices++;

    // Sharp transient crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600 * pitchScale, now);
    filter.frequency.exponentialRampToValueAtTime(260 * pitchScale, now + (heavy ? 0.24 : 0.12));
    filter.Q.value = 0.8;

    const env = this.ctx.createGain();
    const vol = sp.gain * (heavy ? 0.55 : 0.34);
    env.gain.setValueAtTime(vol, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.28 : 0.14));

    noise.connect(filter);
    filter.connect(env);
    this.connectSpatial(env, sp.pan, 1);

    noise.start(now);
    noise.stop(now + (heavy ? 0.3 : 0.16));
    noise.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };

    // Sub punch body
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(180 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (heavy ? 0.16 : 0.08));
    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(vol * 0.75, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.18 : 0.09));
    osc.connect(oscGain);
    this.connectSpatial(oscGain, sp.pan, 1);
    osc.start(now);
    osc.stop(now + (heavy ? 0.19 : 0.1));
  }

  public playEmptyClick(worldX: number): void {
    const sp = this.computeSpatial(worldX, 900);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1350, now);
    osc.frequency.exponentialRampToValueAtTime(500, now + 0.025);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  public playFleshImpact(worldX: number, dismembered = false): void {
    const sp = this.computeSpatial(worldX, 1500);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    this.activeVoices++;

    // Deep dull wet meaty thud (no ringing harmonics)
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(dismembered ? 128 : 102, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.11);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * (dismembered ? 0.58 : 0.36), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.13);

    // Wet tissue / bone crunch noise
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.setValueAtTime(dismembered ? 980 : 480, now);
    lp.frequency.exponentialRampToValueAtTime(190, now + 0.12);
    lp.Q.value = 0.9;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(sp.gain * (dismembered ? 0.52 : 0.28), now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (dismembered ? 0.18 : 0.08));
    n.connect(lp);
    lp.connect(ng);
    this.connectSpatial(ng, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.2);
    n.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  public playHelmetPing(worldX: number): void {
    // Realistic short damped steel clack/thwack (no arcade bell 'ding')
    const sp = this.computeSpatial(worldX, 1500);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, now);
    bp.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    n.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.06);
  }

  public playBandageWrap(worldX: number): void {
    const sp = this.computeSpatial(worldX, 750);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1350, now);
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    n.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.1);
  }

  public playOfficerWhistle(worldX: number, urgent = false): void {
    const sp = this.computeSpatial(worldX, 1750);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const dur = urgent ? 0.55 : 0.42;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2650, now);

    // Pea-whistle trill modulation (~34Hz)
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 34;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 240;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(sp.gain * 0.15, now + 0.04);
    g.gain.setValueAtTime(sp.gain * 0.14, now + dur - 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    lfo.start(now);
    osc.start(now);
    lfo.stop(now + dur + 0.02);
    osc.stop(now + dur + 0.02);
  }

  public playBulletCrack(worldX: number): void {
    // Crisp supersonic bullet snap/whiz when enemy fire passes close to player
    const sp = this.computeSpatial(worldX, 950);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.frequency.exponentialRampToValueAtTime(750, now + 0.065);
    hp.Q.value = 1.6;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    n.connect(hp);
    hp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.075);
  }

  public playMeleeWhoosh(worldX: number): void {
    const sp = this.computeSpatial(worldX, 700);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(560, now);
    bp.frequency.exponentialRampToValueAtTime(210, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    n.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.16);
  }

  public playExplosion(worldX: number, radius: number): void {
    const sp = this.computeSpatial(worldX, 4200);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    this.activeVoices++;

    const intensity = clamp(radius / 110, 0.45, 1.5);
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, now);
    lp.frequency.exponentialRampToValueAtTime(95, now + 0.9 * intensity);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.72 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.05 * intensity);

    noise.connect(lp);
    lp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    noise.start(now);
    noise.stop(now + 1.15 * intensity);
    noise.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };

    // Sub rumble
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(86, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.48);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(sp.gain * 0.68, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    sub.connect(sg);
    this.connectSpatial(sg, sp.pan, 1);
    sub.start(now);
    sub.stop(now + 0.54);

    // Close blast triggers brief shell-shock tinnitus & muffled hearing!
    if (Math.abs(worldX - this.listenerX) < radius * 2.1 && radius >= 85 && this.tinnitusCooldown <= 0) {
      this.triggerShellShockTinnitus();
    }
  }

  public playShellWhistle(worldX: number): void {
    const sp = this.computeSpatial(worldX, 2400);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.85);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(sp.gain * 0.14, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.92);
  }

  public playDigDirt(worldX: number): void {
    const sp = this.computeSpatial(worldX, 850);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(480, now);
    bp.frequency.linearRampToValueAtTime(220, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    n.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.16);
  }

  public playTankCannon(worldX: number): void {
    const sp = this.computeSpatial(worldX, 4500);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    this.activeVoices++;

    // Heavy low cannon boom
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.42);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(sp.gain * 0.85, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    osc.connect(og);
    this.connectSpatial(og, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.5);

    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1250, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.65);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(sp.gain * 0.72, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
    n.connect(lp);
    lp.connect(ng);
    this.connectSpatial(ng, sp.pan, 1);
    n.start(now);
    n.stop(now + 0.75);
    n.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
  }

  public playArmorRicochet(worldX: number): void {
    const sp = this.computeSpatial(worldX, 1800);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = 1900 + Math.random() * 800;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playDroneBuzz(worldX: number, diving: boolean): void {
    const sp = this.computeSpatial(worldX, 1150);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const f = diving ? 420 + Math.random() * 45 : 235 + Math.random() * 20;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.linearRampToValueAtTime(diving ? f * 1.18 : f * 0.96, now + 0.14);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = diving ? 950 : 620;
    bp.Q.value = 1.4;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * (diving ? 0.16 : 0.08), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(bp);
    bp.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playActionConfirm(worldX: number): void {
    const sp = this.computeSpatial(worldX, 1200);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(520, now + 0.08);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playRampHydraulics(worldX: number, opening: boolean): void {
    const sp = this.computeSpatial(worldX, 1300);
    if (!sp || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // Hydraulic piston hiss
    const hiss = this.ctx.createBufferSource();
    hiss.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(opening ? 950 : 760, now);
    bp.frequency.linearRampToValueAtTime(opening ? 480 : 1080, now + 0.34);
    bp.Q.value = 1.6;
    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(0.001, now);
    hg.gain.linearRampToValueAtTime(sp.gain * 0.11, now + 0.05);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    hiss.connect(bp);
    bp.connect(hg);
    this.connectSpatial(hg, sp.pan, 1);
    hiss.start(now);
    hiss.stop(now + 0.4);

    // Low electric/hydraulic hum + end clunk
    const hum = this.ctx.createOscillator();
    hum.type = 'sawtooth';
    hum.frequency.setValueAtTime(opening ? 92 : 118, now);
    hum.frequency.linearRampToValueAtTime(opening ? 68 : 96, now + 0.32);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    const mg = this.ctx.createGain();
    mg.gain.setValueAtTime(sp.gain * 0.06, now);
    mg.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    hum.connect(lp);
    lp.connect(mg);
    this.connectSpatial(mg, sp.pan, 1);
    hum.start(now);
    hum.stop(now + 0.35);

    const clunkAt = now + (opening ? 0.32 : 0.04);
    const clunk = this.ctx.createOscillator();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(opening ? 135 : 165, clunkAt);
    clunk.frequency.exponentialRampToValueAtTime(48, clunkAt + 0.11);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(sp.gain * 0.24, clunkAt);
    cg.gain.exponentialRampToValueAtTime(0.001, clunkAt + 0.12);
    clunk.connect(cg);
    this.connectSpatial(cg, sp.pan, 1);
    clunk.start(clunkAt);
    clunk.stop(clunkAt + 0.13);
  }

  public playHatchClank(worldX: number, opening: boolean): void {
    const sp = this.computeSpatial(worldX, 1300);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Steel latch snap
    const latch = this.ctx.createOscillator();
    latch.type = 'square';
    latch.frequency.setValueAtTime(opening ? 620 : 280, now);
    latch.frequency.exponentialRampToValueAtTime(opening ? 220 : 75, now + 0.09);
    const lg = this.ctx.createGain();
    lg.gain.setValueAtTime(sp.gain * 0.14, now);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    latch.connect(lg);
    this.connectSpatial(lg, sp.pan, 1);
    latch.start(now);
    latch.stop(now + 0.11);

    // Heavy hollow armor thud
    const thudAt = now + (opening ? 0.14 : 0.02);
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(opening ? 150 : 122, thudAt);
    thud.frequency.exponentialRampToValueAtTime(38, thudAt + 0.2);
    const tg = this.ctx.createGain();
    tg.gain.setValueAtTime(sp.gain * 0.34, thudAt);
    tg.gain.exponentialRampToValueAtTime(0.001, thudAt + 0.22);
    thud.connect(tg);
    this.connectSpatial(tg, sp.pan, 1);
    thud.start(thudAt);
    thud.stop(thudAt + 0.23);
  }

  public playDemolitionBeep(worldX: number, urgency: number): void {
    const sp = this.computeSpatial(worldX, 2200);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(860 + clamp(urgency, 0, 1) * 620, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sp.gain * 0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(g);
    this.connectSpatial(g, sp.pan, 1);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /**
   * Solemn muted bell/piano dyad for the Battlefield 1-style fallen soldier memorial.
   */
  public playMemorialToll(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (this.worldFilter) {
      this.worldFilter.frequency.cancelScheduledValues(now);
      this.worldFilter.frequency.setValueAtTime(1400, now);
      this.worldFilter.frequency.exponentialRampToValueAtTime(360, now + 0.7);
      this.worldFilter.frequency.setValueAtTime(360, now + 2.4);
      this.worldFilter.frequency.exponentialRampToValueAtTime(18000, now + 4.2);
    }

    const notes = [
      { freq: 146.83, gain: 0.16, delay: 0, dur: 4.1 }, // D3
      { freq: 220.0, gain: 0.11, delay: 0.04, dur: 3.8 }, // A3
      { freq: 261.63, gain: 0.08, delay: 0.18, dur: 3.6 }, // C4 (soft minor seventh color)
    ];
    for (const n of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(640, now + n.delay);
      lp.frequency.exponentialRampToValueAtTime(220, now + n.delay + n.dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + n.delay);
      g.gain.linearRampToValueAtTime(n.gain, now + n.delay + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0004, now + n.delay + n.dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.05);
    }
  }

  public playVictoryChord(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [
      { freq: 146.83, gain: 0.11, delay: 0.1, dur: 4.8 }, // D3
      { freq: 220.0, gain: 0.09, delay: 0.25, dur: 4.6 }, // A3
      { freq: 293.66, gain: 0.08, delay: 0.45, dur: 4.4 }, // D4
      { freq: 369.99, gain: 0.07, delay: 0.65, dur: 4.2 }, // F#4
    ];
    for (const n of chord) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(980, now + n.delay);
      lp.frequency.exponentialRampToValueAtTime(340, now + n.delay + n.dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + n.delay);
      g.gain.linearRampToValueAtTime(n.gain, now + n.delay + 0.45);
      g.gain.exponentialRampToValueAtTime(0.0005, now + n.delay + n.dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.06);
    }
  }

  public playRefuelGlug(worldX: number): void {
    const sp = this.computeSpatial(worldX, 900);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.13;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190 + i * 18, t);
      osc.frequency.exponentialRampToValueAtTime(310 + i * 22, t + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(sp.gain * 0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      osc.connect(g);
      this.connectSpatial(g, sp.pan, 1);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  public playShellLoadClank(worldX: number): void {
    const sp = this.computeSpatial(worldX, 1100);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const slide = this.ctx.createOscillator();
    slide.type = 'sawtooth';
    slide.frequency.setValueAtTime(160, now);
    slide.frequency.linearRampToValueAtTime(240, now + 0.12);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 620;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(sp.gain * 0.1, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    slide.connect(lp);
    lp.connect(sg);
    this.connectSpatial(sg, sp.pan, 1);
    slide.start(now);
    slide.stop(now + 0.15);

    const cl = this.ctx.createOscillator();
    cl.type = 'triangle';
    cl.frequency.setValueAtTime(320, now + 0.14);
    cl.frequency.exponentialRampToValueAtTime(72, now + 0.25);
    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(sp.gain * 0.26, now + 0.14);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    cl.connect(cg);
    this.connectSpatial(cg, sp.pan, 1);
    cl.start(now + 0.14);
    cl.stop(now + 0.27);
  }

  public playGearCheck(worldX: number): void {
    const sp = this.computeSpatial(worldX, 850);
    if (!sp || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = [480, 620];
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freqs[i], t);
      osc.frequency.exponentialRampToValueAtTime(190, t + 0.055);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(sp.gain * 0.075, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(g);
      this.connectSpatial(g, sp.pan, 1);
      osc.start(t);
      osc.stop(t + 0.065);
    }
  }

  /**
   * Procedural atmospheric WW1/WW2 rain-road marching piece (~86 BPM, D minor, 32-beat A/B phrase):
   * soft mud bass-drum cadence + brushed field snare + detuned warm harmonica/horn lead + low choir hum.
   */
  public updateMarchingSong(active: boolean, dt: number): void {
    const target = active && this.marchingMusicEnabled && !this.muted ? 1 : 0;
    this.marchMusicGain += (target - this.marchMusicGain) * (1 - Math.exp(-1.5 * dt));
    if (this.marchMusicGain < 0.025 || !this.ctx || !this.masterGain || !this.noiseBuffer) {
      return;
    }

    const beatSec = 0.7; // ~86 BPM weary rain-soaked marching pace
    this.marchBeatTimer -= dt;
    if (this.marchBeatTimer > 0) return;
    this.marchBeatTimer += beatSec;

    const now = this.ctx.currentTime;
    const step = this.marchBeatIndex % 32;
    this.marchBeatIndex++;
    const vol = this.marchMusicGain;

    // 1. Muffled deep field bass-drum thump matching muddy boots
    const stomp = this.ctx.createOscillator();
    stomp.type = 'sine';
    const isHeavy = step % 2 === 0;
    stomp.frequency.setValueAtTime(isHeavy ? 68 : 60, now);
    stomp.frequency.exponentialRampToValueAtTime(30, now + 0.19);
    const stFilter = this.ctx.createBiquadFilter();
    stFilter.type = 'lowpass';
    stFilter.frequency.value = 165;
    const stg = this.ctx.createGain();
    stg.gain.setValueAtTime(0.0005, now);
    stg.gain.linearRampToValueAtTime((isHeavy ? 0.115 : 0.075) * vol, now + 0.012);
    stg.gain.exponentialRampToValueAtTime(0.0005, now + 0.24);
    stomp.connect(stFilter);
    stFilter.connect(stg);
    stg.connect(this.masterGain);
    stomp.start(now);
    stomp.stop(now + 0.26);

    // 2. Soft brushed field snare (restrained cadence, zero arcade clatter)
    const playBrush = (delay: number, accent: number, dur = 0.11) => {
      if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
      const sn = this.ctx.createBufferSource();
      sn.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1280;
      bp.Q.value = 0.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0005, now + delay);
      g.gain.linearRampToValueAtTime(0.026 * accent * vol, now + delay + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0005, now + delay + dur);
      sn.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      sn.start(now + delay);
      sn.stop(now + delay + dur + 0.02);
    };
    if (step % 4 === 1 || step % 4 === 3) playBrush(0, step % 4 === 3 ? 0.72 : 0.56);
    if (step % 8 === 7) {
      playBrush(beatSec * 0.5, 0.42, 0.09);
      playBrush(beatSec * 0.75, 0.52, 0.09);
    }

    // 3. 32-beat A/B folk marching melody (D minor: weary verse -> wistful rising bridge -> quiet resolution)
    const melody: Array<number | null> = [
      // A phrase (bars 1-4)
      293.66, 293.66, 329.63, 349.23,
      392.0, 349.23, 329.63, null,
      349.23, 349.23, 392.0, 440.0,
      392.0, 349.23, 329.63, null,
      // B phrase (bars 5-8: wistful climb recalling home)
      440.0, 440.0, 466.16, 440.0,
      392.0, 349.23, 329.63, 293.66,
      349.23, 392.0, 440.0, 349.23,
      329.63, 293.66, 293.66, null,
    ];
    const freq = melody[step];
    if (freq) {
      const holdBeats = melody[(step + 1) % 32] === null ? 1.55 : 0.96;
      const dur = beatSec * holdBeats;
      // Dual slightly-detuned voices (warm worn harmonica / distant horn blend)
      for (const det of [-6, 6]) {
        const lead = this.ctx.createOscillator();
        lead.type = det < 0 ? 'triangle' : 'sawtooth';
        lead.frequency.setValueAtTime(freq * 0.5, now);
        lead.detune.setValueAtTime(det, now);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(det < 0 ? 780 : 540, now);
        lp.frequency.exponentialRampToValueAtTime(320, now + dur);
        const lg = this.ctx.createGain();
        const peak = (det < 0 ? 0.044 : 0.022) * vol;
        lg.gain.setValueAtTime(0.0005, now);
        lg.gain.linearRampToValueAtTime(peak, now + 0.085);
        lg.gain.exponentialRampToValueAtTime(0.0005, now + dur);
        lead.connect(lp);
        lp.connect(lg);
        lg.connect(this.masterGain);
        lead.start(now);
        lead.stop(now + dur + 0.04);
      }
    }

    // 4. Warm multi-formant low male-choir hum on each bar (Dm - Bb - C - Dm - Dm - Gm - Bb - Dm)
    if (step % 4 === 0) {
      const barRoots = [146.83, 116.54, 130.81, 146.83, 146.83, 98.0, 116.54, 146.83];
      const root = barRoots[Math.floor(step / 4)];
      const voices = [
        { ratio: 1, det: -5, freq: 270, gain: 0.04 },
        { ratio: 1.498, det: 5, freq: 490, gain: 0.028 },
        { ratio: 1.189, det: 3, freq: 720, gain: 0.012 }, // soft minor third shadow
      ];
      for (const v of voices) {
        const voc = this.ctx.createOscillator();
        voc.type = 'triangle';
        voc.frequency.setValueAtTime(root * v.ratio * 0.5, now);
        voc.detune.setValueAtTime(v.det, now);
        const formant = this.ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.frequency.value = v.freq;
        formant.Q.value = 1.35;
        const vg = this.ctx.createGain();
        vg.gain.setValueAtTime(0.0005, now);
        vg.gain.linearRampToValueAtTime(v.gain * vol, now + 0.36);
        vg.gain.exponentialRampToValueAtTime(0.0005, now + beatSec * 3.92);
        voc.connect(formant);
        formant.connect(vg);
        vg.connect(this.masterGain);
        voc.start(now);
        voc.stop(now + beatSec * 4.0);
      }
    }
  }

  public playCloseBlastShellshock(): void {
    if (!this.ctx || !this.worldFilter || !this.masterGain || this.muted) return;
    if (this.tinnitusCooldown > 0) return;
    this.tinnitusCooldown = 7.5;
    const now = this.ctx.currentTime;
    this.worldFilter.frequency.setValueAtTime(520, now);
    this.worldFilter.frequency.exponentialRampToValueAtTime(18000, now + 2.2);
    const ring = this.ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.value = 3280;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.055, now);
    rg.gain.exponentialRampToValueAtTime(0.0005, now + 2.25);
    ring.connect(rg);
    rg.connect(this.masterGain);
    ring.start(now);
    ring.stop(now + 2.3);
  }

  private triggerShellShockTinnitus(): void {
    if (!this.ctx || !this.worldFilter || !this.masterGain) return;
    this.tinnitusCooldown = 5.0;
    const now = this.ctx.currentTime;

    // Muffle world hearing briefly
    this.worldFilter.frequency.setValueAtTime(420, now);
    this.worldFilter.frequency.exponentialRampToValueAtTime(18000, now + 2.6);

    // High-pitched ear ring connected directly to masterGain
    const ring = this.ctx.createOscillator();
    ring.type = 'sine';
    ring.frequency.value = 3350;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.085, now);
    rg.gain.exponentialRampToValueAtTime(0.0005, now + 2.8);
    ring.connect(rg);
    rg.connect(this.masterGain);
    ring.start(now);
    ring.stop(now + 2.85);
  }

  public playWrenchClank(worldX: number): void {
    const sp = this.computeSpatial(worldX, 900);
    if (!sp || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    for (const [f, off] of [[1480, 0], [2180, 0.055]]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + off);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, now + off + 0.07);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = 5.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(sp.gain * 0.11, now + off);
      g.gain.exponentialRampToValueAtTime(0.001, now + off + 0.08);
      osc.connect(bp);
      bp.connect(g);
      this.connectSpatial(g, sp.pan, 1);
      osc.start(now + off);
      osc.stop(now + off + 0.09);
    }
  }

  public playRadioChatter(): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    bp.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.06);
    g.gain.setValueAtTime(0.032, now + 0.35);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.72);
    // Faint field-radio end beep
    const beep = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    beep.type = 'sine';
    beep.frequency.value = 1040;
    bg.gain.setValueAtTime(0.025, now + 0.62);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    beep.connect(bg);
    bg.connect(this.masterGain);
    beep.start(now + 0.62);
    beep.stop(now + 0.72);
  }

  /**
   * Rare poignant distant harmonica phrase drifting softly across quiet rainy trenches.
   */
  public playDistantHarmonica(worldX: number): void {
    const sp = this.computeSpatial(worldX, 1800);
    if (!sp || !this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [
      [293.66, 0.0, 0.75], // D4
      [329.63, 0.78, 0.62], // E4
      [392.0, 1.45, 0.95], // G4
      [329.63, 2.55, 0.65], // E4
      [293.66, 3.25, 1.35], // D4
    ];
    for (const [freq, start, dur] of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq * 1.4;
      bp.Q.value = 2.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0005, now + start);
      g.gain.linearRampToValueAtTime(Math.max(0.015, sp.gain * 0.055), now + start + 0.16);
      g.gain.exponentialRampToValueAtTime(0.0005, now + start + dur);
      osc.connect(bp);
      bp.connect(g);
      this.connectSpatial(g, sp.pan, 1);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.05);
    }
  }
}
