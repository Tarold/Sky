/**
 * Lightweight procedural Web Audio synthesizer for propeller drone & wind rush.
 * Unlocks cleanly on first user interaction.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private propOsc: OscillatorNode | null = null;
  private propGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  public muted = false;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.25;
      master.connect(ctx.destination);

      // Soft propeller hum oscillator
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      const oscFilter = ctx.createBiquadFilter();
      oscFilter.type = 'lowpass';
      oscFilter.frequency.value = 210;
      const propGain = ctx.createGain();
      propGain.gain.value = 0.08;
      osc.connect(oscFilter).connect(propGain).connect(master);
      osc.start();

      // Filtered white noise for airflow / wind rush
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 420;
      windFilter.Q.value = 0.8;

      const windGain = ctx.createGain();
      windGain.gain.value = 0.0;
      noise.connect(windFilter).connect(windGain).connect(master);
      noise.start();

      this.ctx = ctx;
      this.masterGain = master;
      this.propOsc = osc;
      this.propGain = propGain;
      this.windFilter = windFilter;
      this.windGain = windGain;
    } catch {
      // Ignore audio init errors in headless environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.25, this.ctx.currentTime, 0.05);
    }
  }

  public update(throttle: number, airspeedMs: number, isCrashed: boolean): void {
    if (!this.ctx || !this.propOsc || !this.propGain || !this.windFilter || !this.windGain) return;
    const now = this.ctx.currentTime;

    if (isCrashed) {
      this.propGain.gain.setTargetAtTime(0, now, 0.1);
      this.windGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }

    const propFreq = 46 + throttle * 68 + Math.min(airspeedMs, 100) * 0.22;
    this.propOsc.frequency.setTargetAtTime(propFreq, now, 0.06);
    this.propGain.gain.setTargetAtTime(0.06 + throttle * 0.14, now, 0.08);

    const speedRatio = Math.min(1, airspeedMs / 95);
    this.windFilter.frequency.setTargetAtTime(280 + speedRatio * 900, now, 0.08);
    this.windGain.gain.setTargetAtTime(speedRatio * 0.18, now, 0.08);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
