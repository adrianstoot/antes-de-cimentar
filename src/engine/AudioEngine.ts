/**
 * Motor de audio Web Audio API procedural espacializado:
 * - Brisa mediterránea y ambiente urbano suave
 * - Pasos sincronizados sobre tierra / asfalto
 * - Squelch UHF de radio de obra
 * - Efectos de excavación, hidráulica, tierra golpeando la caja metálica, pitido de reversa y obturador de cámara
 * - Volumen independiente por canal (master, ambient, sfx, radio)
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain!: GainNode;
  private ambientGain!: GainNode;
  private sfxGain!: GainNode;
  private radioGain!: GainNode;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientStarted = false;
  private ambientFilter: BiquadFilterNode | null = null;
  private stepAccum = 0;

  public volumes = {
    master: 0.75,
    ambient: 0.45,
    sfx: 0.8,
    radio: 0.85,
  };

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.ambientGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.radioGain = this.ctx.createGain();

    this.ambientGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.radioGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
    this.applyVolumes();

    // Buffer de ruido blanco reutilizable para viento, lluvia, pasos y descarga de tierra
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.startMediterraneanAmbience();
  }

  public applyVolumes(): void {
    if (!this.ctx) return;
    this.masterGain.gain.value = this.volumes.master;
    this.ambientGain.gain.value = this.volumes.ambient * 0.25;
    this.sfxGain.gain.value = this.volumes.sfx;
    this.radioGain.gain.value = this.volumes.radio;
  }

  private startMediterraneanAmbience(): void {
    if (!this.ctx || !this.noiseBuffer || this.ambientStarted) return;
    this.ambientStarted = true;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.7;
    this.ambientFilter = filter;

    src.connect(filter);
    filter.connect(this.ambientGain);
    src.start();
  }

  public setRainAudio(active: boolean): void {
    if (!this.ctx || !this.ambientFilter) return;
    const now = this.ctx.currentTime;
    this.ambientFilter.frequency.setTargetAtTime(active ? 1180 : 340, now, 0.35);
    this.ambientFilter.Q.setTargetAtTime(active ? 0.35 : 0.7, now, 0.35);
  }

  public playFootstep(speed: number, dt: number, surface: 'asphalt' | 'gravel' | 'dirt' | 'wet' | boolean): boolean {
    if (!this.ctx || !this.noiseBuffer || speed < 0.35) return false;
    this.stepAccum += dt * (1.25 + speed * 0.42);
    if (this.stepAccum < 1) return false;
    this.stepAccum = 0;

    const kind = typeof surface === 'boolean' ? (surface ? 'asphalt' : 'dirt') : surface;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value =
      kind === 'asphalt' ? 980 : kind === 'gravel' ? 1420 : kind === 'wet' ? 1750 : 490;
    filter.Q.value = kind === 'gravel' ? 0.9 : kind === 'wet' ? 1.1 : 1.45;

    const g = this.ctx.createGain();
    const peak = kind === 'gravel' ? 0.095 : kind === 'wet' ? 0.085 : 0.075;
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(peak, now + 0.014);
    g.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'wet' ? 0.12 : 0.09));

    src.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.13);
    return true;
  }

  public playRadioSquelch(urgent = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(urgent ? 1180 : 880, now);
    osc.frequency.setValueAtTime(urgent ? 1480 : 1040, now + 0.06);
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.radioGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playCameraShutter(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.09);
  }

  public playMachineryEvent(kind: 'dig' | 'dump' | 'reverse' | 'hydraulic', distanceM: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const atten = Math.max(0.08, Math.min(1, 1 - distanceM / 45));
    const now = this.ctx.currentTime;

    if (kind === 'reverse') {
      // Pitido clásico de marcha atrás de camión volquete en patio
      for (let i = 0; i < 3; i++) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = 1280;
        const t0 = now + i * 0.42;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.065 * atten, t0 + 0.02);
        g.gain.linearRampToValueAtTime(0.0001, t0 + 0.22);
        osc.connect(g);
        g.connect(this.sfxGain);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      }
      return;
    }

    if (kind === 'hydraulic') {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.35);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.09 * atten, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.58);
      return;
    }

    // dig o dump: ruido mineral + golpe metálico grave
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = kind === 'dump' ? 680 : 380;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime((kind === 'dump' ? 0.22 : 0.16) * atten, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + (kind === 'dump' ? 0.65 : 0.45));
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.7);
  }
}
