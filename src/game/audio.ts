type Cue =
  | 'scan'
  | 'shield'
  | 'swoopWarning'
  | 'grab'
  | 'land'
  | 'jump'
  | 'dash'
  | 'pulse'
  | 'robot'
  | 'relay'
  | 'hit'
  | 'win'
  | 'start'
  | 'launch'
  | 'recall';
const tones: Record<Cue, [number, number, number, OscillatorType]> = {
  scan: [570, 1140, 0.27, 'sine'],
  shield: [750, 340, 0.10, 'square'],
  swoopWarning: [440, 1050, 0.39, 'triangle'],
  grab: [215, 86, 0.09, 'triangle'],
  land: [125, 43, 0.13, 'triangle'],
  jump: [300, 620, 0.12, 'sine'],
  dash: [340, 100, 0.16, 'triangle'],
  pulse: [1150, 180, 0.12, 'sawtooth'],
  robot: [310, 75, 0.26, 'triangle'],
  relay: [490, 990, 0.4, 'sine'],
  hit: [150, 48, 0.22, 'sawtooth'],
  win: [500, 1200, 0.65, 'sine'],
  start: [300, 460, 0.18, 'sine'],
  launch: [385, 760, 0.19, 'triangle'],
  recall: [665, 315, 0.16, 'triangle'],
};
export class AudioFX {
  private ctx?: AudioContext;
  private jet?: { oscillator: OscillatorNode; volume: GainNode };
  enabled = true;
  unlock() {
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      /* O jogo também funciona em dispositivos sem áudio. */
    }
  }
  play(cue: Cue, strength = 1) {
    const ctx = this.ctx;
    if (!this.enabled || !ctx || ctx.state !== 'running') return;
    const [a, b, len, type] = tones[cue],
      time = ctx.currentTime;
    const osc = ctx.createOscillator(),
      volume = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(a, time);
    osc.frequency.exponentialRampToValueAtTime(b, time + len);
    volume.gain.setValueAtTime(0.001, time);
    volume.gain.exponentialRampToValueAtTime((cue === 'pulse' ? 0.045 : 0.085) * strength, time + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, time + len);
    osc.connect(volume);
    volume.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + len + 0.02);
    osc.onended = () => {
      osc.disconnect();
      volume.disconnect();
    };
  }
  thruster(on: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const running = on && this.enabled && ctx.state === 'running';
    if (running === !!this.jet) return;
    if (this.jet) {
      const { oscillator, volume } = this.jet;
      volume.gain.cancelScheduledValues(ctx.currentTime);
      volume.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.025);
      oscillator.stop(ctx.currentTime + 0.12);
      this.jet = undefined;
      return;
    }
    const oscillator = ctx.createOscillator(),
      volume = ctx.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(103, ctx.currentTime);
    oscillator.frequency.setTargetAtTime(162, ctx.currentTime, 0.13);
    volume.gain.setValueAtTime(0.0001, ctx.currentTime);
    volume.gain.setTargetAtTime(0.034, ctx.currentTime, 0.055);
    oscillator.connect(volume).connect(ctx.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      volume.disconnect();
    };
    oscillator.start();
    this.jet = { oscillator, volume };
  }
  dispose() {
    this.thruster(false);
    if (this.ctx) void this.ctx.close();
  }
}
