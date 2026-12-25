export interface PerfBucketStats {
  label: string;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export interface PerfSnapshotMeta {
  fps: number;
  dpr: number;
  canvasW: number;
  canvasH: number;
  backend?: string;
  drawCalls?: number;
  soldiersAlive: number;
  soldiersTotal: number;
  ragdolls: number;
  vehicles: number;
  particles: number;
  blastEffects: number;
  projectiles: number;
  mapTheme: string;
  cameraX: number;
}

export interface PerfReport {
  framesSampled: number;
  meta: PerfSnapshotMeta;
  buckets: PerfBucketStats[];
}

const HISTORY_SIZE = 120;

class PerfProbe {
  public enabled = false;
  private buckets = new Map<string, Float32Array>();
  private counts = new Map<string, number>();
  private frameIndex = 0;
  private totalFrames = 0;
  private lastHudUpdate = 0;
  private lastMeta: PerfSnapshotMeta = {
    fps: 0,
    dpr: 1,
    canvasW: 0,
    canvasH: 0,
    soldiersAlive: 0,
    soldiersTotal: 0,
    ragdolls: 0,
    vehicles: 0,
    particles: 0,
    blastEffects: 0,
    projectiles: 0,
    mapTheme: 'rain',
    cameraX: 0,
  };
  private frameTimes = new Float32Array(HISTORY_SIZE);
  private frameDtCount = 0;
  private overlayEl: HTMLPreElement | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        if (new URLSearchParams(window.location.search).get('perf') === '1') {
          this.enabled = true;
        }
      } catch {
        // ignore URL parse errors
      }
    }
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (!next && this.overlayEl) {
      this.overlayEl.style.display = 'none';
    } else if (next) {
      this.reset();
      this.ensureOverlay();
      if (this.overlayEl) this.overlayEl.style.display = 'block';
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public reset(): void {
    this.buckets.clear();
    this.counts.clear();
    this.frameIndex = 0;
    this.totalFrames = 0;
    this.frameDtCount = 0;
    this.lastHudUpdate = 0;
  }

  public now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  public record(label: string, durationMs: number): void {
    if (!this.enabled || !Number.isFinite(durationMs) || durationMs < 0) return;
    let buf = this.buckets.get(label);
    if (!buf) {
      buf = new Float32Array(HISTORY_SIZE);
      this.buckets.set(label, buf);
      this.counts.set(label, 0);
    }
    buf[this.frameIndex] = durationMs;
    const prev = this.counts.get(label) ?? 0;
    if (prev < HISTORY_SIZE) this.counts.set(label, prev + 1);
  }

  public add(label: string, deltaMs: number): void {
    if (!this.enabled || !Number.isFinite(deltaMs) || deltaMs < 0) return;
    let buf = this.buckets.get(label);
    if (!buf) {
      buf = new Float32Array(HISTORY_SIZE);
      this.buckets.set(label, buf);
      this.counts.set(label, 0);
    }
    buf[this.frameIndex] += deltaMs;
    const prev = this.counts.get(label) ?? 0;
    if (prev < HISTORY_SIZE) this.counts.set(label, prev + 1);
  }

  public beginFrame(): void {
    if (!this.enabled) return;
    this.frameIndex = this.totalFrames % HISTORY_SIZE;
    for (const buf of this.buckets.values()) {
      buf[this.frameIndex] = 0;
    }
  }

  public endFrame(frameGapMs: number, meta: Omit<PerfSnapshotMeta, 'fps'>): void {
    if (!this.enabled) return;
    if (Number.isFinite(frameGapMs) && frameGapMs > 0 && frameGapMs < 1000) {
      this.frameTimes[this.frameIndex] = frameGapMs;
      if (this.frameDtCount < HISTORY_SIZE) this.frameDtCount++;
    }
    let avgGap = 16.67;
    if (this.frameDtCount > 0) {
      let sum = 0;
      for (let i = 0; i < this.frameDtCount; i++) sum += this.frameTimes[i];
      avgGap = sum / this.frameDtCount;
    }
    this.lastMeta = {
      ...meta,
      fps: avgGap > 0 ? Math.round((1000 / avgGap) * 10) / 10 : 0,
    };
    this.totalFrames++;

    const nowTs = this.now();
    if (nowTs - this.lastHudUpdate >= 250) {
      this.lastHudUpdate = nowTs;
      this.renderOverlay();
    }
  }

  public report(): PerfReport {
    const out: PerfBucketStats[] = [];
    for (const [label, buf] of this.buckets.entries()) {
      const n = this.counts.get(label) ?? 0;
      if (n <= 0) continue;
      const arr: number[] = [];
      let sum = 0;
      let max = 0;
      for (let i = 0; i < n; i++) {
        const v = buf[i];
        arr.push(v);
        sum += v;
        if (v > max) max = v;
      }
      arr.sort((a, b) => a - b);
      const p95 = arr[Math.min(n - 1, Math.floor(n * 0.95))];
      out.push({
        label,
        avgMs: Math.round((sum / n) * 100) / 100,
        p95Ms: Math.round(p95 * 100) / 100,
        maxMs: Math.round(max * 100) / 100,
      });
    }
    out.sort((a, b) => b.avgMs - a.avgMs);
    return {
      framesSampled: Math.min(this.totalFrames, HISTORY_SIZE),
      meta: { ...this.lastMeta },
      buckets: out,
    };
  }

  private ensureOverlay(): void {
    if (typeof document === 'undefined' || this.overlayEl) return;
    const pre = document.createElement('pre');
    pre.id = 'perf-probe-overlay';
    pre.style.cssText = [
      'position:fixed',
      'top:46px',
      'right:12px',
      'z-index:9999',
      'pointer-events:none',
      'margin:0',
      'padding:8px 10px',
      'font:11px/1.38 Consolas, monospace',
      'color:#e6f0f5',
      'background:rgba(10,14,18,0.82)',
      'border:1px solid rgba(255,255,255,0.18)',
      'white-space:pre',
    ].join(';');
    document.body.appendChild(pre);
    this.overlayEl = pre;
  }

  private renderOverlay(): void {
    if (!this.enabled) return;
    this.ensureOverlay();
    if (!this.overlayEl) return;
    const rep = this.report();
    const m = rep.meta;
    const lines = [
      `PERF [F9]  ${m.fps.toFixed(1)} FPS | ${m.backend ?? 'c2d'}${m.drawCalls !== undefined ? ` dc=${m.drawCalls}` : ''} | ${m.canvasW}x${m.canvasH} dpr=${m.dpr.toFixed(2)} | ${m.mapTheme} x=${Math.round(m.cameraX)}`,
      `units=${m.soldiersAlive}/${m.soldiersTotal} rag=${m.ragdolls} veh=${m.vehicles} pt=${m.particles} blast=${m.blastEffects} proj=${m.projectiles}`,
      '--- avg / p95 / max (ms) ---',
    ];
    for (const b of rep.buckets.slice(0, 14)) {
      lines.push(
        `${b.label.padEnd(16)} ${b.avgMs.toFixed(2).padStart(5)} / ${b.p95Ms.toFixed(2).padStart(5)} / ${b.maxMs.toFixed(2).padStart(5)}`
      );
    }
    this.overlayEl.textContent = lines.join('\n');
  }
}

export const perfProbe = new PerfProbe();
