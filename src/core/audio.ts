import type { WeatherType } from './types';

/**
 * Pure Web Audio API synthesizer for Midnight Setu.
 * Idempotent unlock & update loop — never creates duplicate continuous nodes
 * across restarts.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;

  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  private boostGain: GainNode | null = null;
  private boostOsc: OscillatorNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;

  private volume = 0.75;
  private muted = false;
  private initialized = false;
  private hornActive = false;
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Autoplay blocked until next gesture
      });
    }
    if (!this.initialized && this.ctx) {
      this.buildGraph(this.ctx);
      this.initialized = true;
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Shared 2-second noise buffer for wind, rain, whoosh, crash
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly warm pink-ish blend
      data[i] = (lastOut + 0.08 * white) / 1.08;
      lastOut = data[i];
      data[i] *= 2.2;
    }
    this.noiseBuffer = buffer;

    // --- Engine Synth (3 oscillators -> lowpass -> gain -> master) ---
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 340;
    engineFilter.Q.value = 2.6;

    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.0001;

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 65;

    const oscB = ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = 130.5;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 32.5;

    const oscAGain = ctx.createGain();
    oscAGain.gain.value = 0.34;
    const oscBGain = ctx.createGain();
    oscBGain.gain.value = 0.25;
    const oscSubGain = ctx.createGain();
    oscSubGain.gain.value = 0.42;

    oscA.connect(oscAGain).connect(engineFilter);
    oscB.connect(oscBGain).connect(engineFilter);
    oscSub.connect(oscSubGain).connect(engineFilter);
    engineFilter.connect(engineGain).connect(master);

    oscA.start();
    oscB.start();
    oscSub.start();

    this.oscA = oscA;
    this.oscB = oscB;
    this.oscSub = oscSub;
    this.engineFilter = engineFilter;
    this.engineGain = engineGain;

    // --- Boost Turbo Whine ---
    const boostOsc = ctx.createOscillator();
    boostOsc.type = 'sine';
    boostOsc.frequency.value = 420;
    const boostGain = ctx.createGain();
    boostGain.gain.value = 0.0001;
    boostOsc.connect(boostGain).connect(master);
    boostOsc.start();
    this.boostOsc = boostOsc;
    this.boostGain = boostGain;

    // --- Wind Layer ---
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();
    this.windFilter = windFilter;
    this.windGain = windGain;

    // --- Rain Layer ---
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = buffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1850;
    rainFilter.Q.value = 0.45;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.0001;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();
    this.rainFilter = rainFilter;
    this.rainGain = rainGain;
  }

  public setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    this.applyMasterGain();
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMasterGain();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  /**
   * Called each frame from the game loop — zero allocations.
   */
  public update(
    speedKmh: number,
    isPlaying: boolean,
    engineOn: boolean,
    isBoosting: boolean,
    weather: WeatherType,
  ): void {
    if (!this.ctx || !this.initialized) return;
    const t = this.ctx.currentTime;

    if (!isPlaying) {
      this.engineGain?.gain.setTargetAtTime(0.0001, t, 0.12);
      this.boostGain?.gain.setTargetAtTime(0.0001, t, 0.08);
      this.windGain?.gain.setTargetAtTime(0.025, t, 0.25);
      const rainMenu = weather === 'rain' ? 0.11 : 0.0001;
      this.rainGain?.gain.setTargetAtTime(rainMenu, t, 0.25);
      return;
    }

    const normSpeed = Math.min(1, Math.max(0, speedKmh / 260));
    // Simulated 6-gear RPM cadence for satisfying shifts
    const gearPos = (normSpeed * 4.8) % 1;
    const baseFreq = 54 + normSpeed * 115 + gearPos * 38 + (isBoosting ? 28 : 0);

    if (engineOn) {
      this.oscA?.frequency.setTargetAtTime(baseFreq, t, 0.04);
      this.oscB?.frequency.setTargetAtTime(baseFreq * 1.995, t, 0.04);
      this.oscSub?.frequency.setTargetAtTime(baseFreq * 0.5, t, 0.04);
      const cutoff = 260 + normSpeed * 1450 + (isBoosting ? 650 : 0);
      this.engineFilter?.frequency.setTargetAtTime(cutoff, t, 0.06);
      const engVol = 0.085 + normSpeed * 0.11 + (isBoosting ? 0.045 : 0);
      this.engineGain?.gain.setTargetAtTime(engVol, t, 0.07);
    } else {
      this.oscA?.frequency.setTargetAtTime(32, t, 0.2);
      this.engineGain?.gain.setTargetAtTime(0.0001, t, 0.18);
    }

    // Turbo boost whine
    if (isBoosting && engineOn) {
      this.boostOsc?.frequency.setTargetAtTime(480 + normSpeed * 520, t, 0.06);
      this.boostGain?.gain.setTargetAtTime(0.048, t, 0.05);
    } else {
      this.boostGain?.gain.setTargetAtTime(0.0001, t, 0.09);
    }

    // Wind rushes up smoothly with speed
    this.windFilter?.frequency.setTargetAtTime(280 + normSpeed * 980, t, 0.1);
    this.windGain?.gain.setTargetAtTime(0.02 + normSpeed * 0.16, t, 0.1);

    // Rain ambience
    const rainTarget = weather === 'rain' ? 0.18 + normSpeed * 0.06 : 0.0001;
    this.rainFilter?.frequency.setTargetAtTime(weather === 'rain' ? 1600 + normSpeed * 500 : 1200, t, 0.2);
    this.rainGain?.gain.setTargetAtTime(rainTarget, t, 0.22);
  }

  public playIgnition(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(48, t);
    osc.frequency.linearRampToValueAtTime(84, t + 0.18);
    osc.frequency.exponentialRampToValueAtTime(190, t + 0.42);
    osc.frequency.exponentialRampToValueAtTime(88, t + 0.72);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, t);
    filter.frequency.linearRampToValueAtTime(1500, t + 0.38);
    filter.frequency.exponentialRampToValueAtTime(420, t + 0.75);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.78);

    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.8);
  }

  public playNearMiss(combo: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;

    // Airy doppler whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(280, t + 0.28);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, t);
    nGain.gain.linearRampToValueAtTime(0.24, t + 0.05);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    src.connect(filter).connect(nGain).connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.32);

    // Ascending combo chime
    const chimeNotes = [523.25, 587.33, 659.25, 783.99, 987.77];
    const freq = chimeNotes[Math.min(chimeNotes.length - 1, Math.max(0, combo - 1))];
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.25, t + 0.16);
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.001, t);
    cGain.gain.linearRampToValueAtTime(0.16, t + 0.02);
    cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(cGain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  public playCrash(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;

    // Heavy low impact thud
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, t);
    sub.frequency.exponentialRampToValueAtTime(34, t + 0.38);
    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.55, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    sub.connect(subGain).connect(this.masterGain);
    sub.start(t);
    sub.stop(t + 0.45);

    // Metal/glass crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, t);
    filter.frequency.exponentialRampToValueAtTime(280, t + 0.45);
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.45, t);
    nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    src.connect(filter).connect(nGain).connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.5);
  }

  public setHorn(active: boolean): void {
    if (active === this.hornActive) return;
    this.hornActive = active;
    if (!this.ctx || !this.masterGain) {
      if (active) this.unlock();
      return;
    }
    const t = this.ctx.currentTime;
    if (active) {
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.025);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1550;

      const osc1 = this.ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 370;

      const osc2 = this.ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 466.16;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain).connect(this.masterGain);
      osc1.start(t);
      osc2.start(t);

      this.hornOsc1 = osc1;
      this.hornOsc2 = osc2;
      this.hornGain = gain;
    } else if (this.hornGain && this.hornOsc1 && this.hornOsc2) {
      const g = this.hornGain;
      const o1 = this.hornOsc1;
      const o2 = this.hornOsc2;
      g.gain.setTargetAtTime(0.0001, t, 0.03);
      o1.stop(t + 0.14);
      o2.stop(t + 0.14);
      this.hornGain = null;
      this.hornOsc1 = null;
      this.hornOsc2 = null;
    }
  }

  public playUiClick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.045);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.06, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(gain).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  public dispose(): void {
    this.setHorn(false);
    try {
      this.oscA?.stop();
      this.oscB?.stop();
      this.oscSub?.stop();
      this.boostOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore already-closed audio contexts
    }
    this.ctx = null;
    this.initialized = false;
  }
}
