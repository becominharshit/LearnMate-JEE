export type AmbientSoundscapeId = 'brown_noise' | 'soft_rain' | 'alpha_focus' | 'warm_drone';

class ProceduralAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activePreset: AmbientSoundscapeId | null = null;

  public getCurrentPreset(): AmbientSoundscapeId | null {
    return this.activePreset;
  }

  public isPlaying(): boolean {
    return Boolean(this.ctx && this.activePreset);
  }

  public stop(): void {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore stopped audio nodes
      }
    }
    this.activeNodes = [];
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // ignore
      }
      this.masterGain = null;
    }
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // ignore
      }
      this.ctx = null;
    }
    this.activePreset = null;
  }

  public start(preset: AmbientSoundscapeId, volume = 0.25): boolean {
    if (typeof window === 'undefined') return false;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    this.stop();

    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = Math.max(0.02, Math.min(0.6, volume));
      master.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.activePreset = preset;

      if (preset === 'brown_noise' || preset === 'soft_rain') {
        const bufferSize = ctx.sampleRate * 2;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = preset === 'brown_noise' ? lastOut * 3.0 : (white * 0.35 + lastOut * 1.4) * 0.85;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = preset === 'brown_noise' ? 'lowpass' : 'bandpass';
        filter.frequency.value = preset === 'brown_noise' ? 320 : 1200;
        filter.Q.value = preset === 'brown_noise' ? 0.7 : 0.45;

        noise.connect(filter);
        filter.connect(master);
        noise.start();
        this.activeNodes.push(noise, filter);
      } else if (preset === 'alpha_focus') {
        // 10 Hz binaural beat around warm 180 Hz carrier
        const leftOsc = ctx.createOscillator();
        const rightOsc = ctx.createOscillator();
        leftOsc.type = 'sine';
        rightOsc.type = 'sine';
        leftOsc.frequency.value = 180;
        rightOsc.frequency.value = 190;

        const leftGain = ctx.createGain();
        const rightGain = ctx.createGain();
        leftGain.gain.value = 0.25;
        rightGain.gain.value = 0.25;

        leftOsc.connect(leftGain);
        rightOsc.connect(rightGain);

        if (typeof ctx.createStereoPanner === 'function') {
          const panL = ctx.createStereoPanner();
          const panR = ctx.createStereoPanner();
          panL.pan.value = -0.6;
          panR.pan.value = 0.6;
          leftGain.connect(panL);
          rightGain.connect(panR);
          panL.connect(master);
          panR.connect(master);
          this.activeNodes.push(panL, panR);
        } else {
          leftGain.connect(master);
          rightGain.connect(master);
        }

        leftOsc.start();
        rightOsc.start();
        this.activeNodes.push(leftOsc, rightOsc, leftGain, rightGain);
      } else {
        // Warm fifth pad drone (A2 + E3)
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'triangle';
        osc2.type = 'sine';
        osc1.frequency.value = 110;
        osc2.frequency.value = 164.81;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;

        const subGain = ctx.createGain();
        subGain.gain.value = 0.22;

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(subGain);
        subGain.connect(master);

        osc1.start();
        osc2.start();
        this.activeNodes.push(osc1, osc2, filter, subGain);
      }

      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      return true;
    } catch {
      this.stop();
      return false;
    }
  }
}

export const ambientSoundEngine = new ProceduralAmbientEngine();
