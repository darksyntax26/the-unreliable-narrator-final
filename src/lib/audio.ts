/**
 * Procedural Web Audio API Engine — 100% original synthesized detective thriller audio.
 * Zero copyrighted assets or external downloads.
 * Strictly obeys browser autoplay restrictions: AudioContext starts ONLY on explicit user gesture.
 */

const AUDIO_PREFS_KEY = 'unreliable_narrator_audio_v2';

export interface AudioSettings {
  muted: boolean;
  volume: number; // 0..1
}

export type SfxKind =
  | 'click'
  | 'open'
  | 'paper'
  | 'door'
  | 'tick'
  | 'tock'
  | 'phone'
  | 'evidence'
  | 'hint'
  | 'scan'
  | 'press'
  | 'stamp'
  | 'unlock'
  | 'victory';

export type CaseSoundscape =
  | 'main'
  | 'haveli_storm'
  | 'train_midnight'
  | 'cliff_sea'
  | 'vault_tense'
  | 'hotel_fog'
  | 'ladakh_blizzard'
  | 'archive_finale';

export function loadAudioSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(AUDIO_PREFS_KEY);
    if (!raw) return { muted: false, volume: 0.45 };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: Boolean(parsed.muted),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.45,
    };
  } catch {
    return { muted: false, volume: 0.45 };
  }
}

export function saveAudioSettings(settings: AudioSettings): void {
  try {
    window.localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

class DetectiveAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientStarted = false;
  private ambientPulseTimer: number | null = null;
  private scapeTimer: number | null = null;
  private activeSoundscape: CaseSoundscape | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: AudioSettings = { muted: false, volume: 0.45 };
  private musicSoundtrackActive = false;

  setMusicSoundtrackActive(active: boolean): void {
    this.musicSoundtrackActive = active;
  }

  constructor() {
    if (typeof window !== 'undefined') {
      this.settings = loadAudioSettings();
    }
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.settings.muted ? 0 : this.settings.volume;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // user gesture may still be required
      });
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * 3;
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    // Soft pink-weighted noise for realistic gentle monsoon rain
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.12) * 0.28;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  unlockAndStartAmbience(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.ambientStarted) return;

    this.ambientStarted = true;
    const ambient = ctx.createGain();
    ambient.gain.setValueAtTime(0.0001, ctx.currentTime);
    ambient.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 2.6);
    ambient.connect(this.masterGain);
    this.ambientGain = ambient;

    // Gentle distant rain bed (only plays when the main cinematic soundtrack is NOT active,
    // so players never hear wind/static hiss competing with the detective score).
    if (!this.musicSoundtrackActive) {
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = this.getNoiseBuffer(ctx);
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 680;
      rainFilter.Q.value = 0.55;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.14;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambient);
      rainSrc.start();

      // Warm dark detective drone (only active without the real musical score)
      const freqs = [73.42, 110.0, 146.83];
      for (let i = 0; i < freqs.length; i += 1) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freqs[i];
        osc.detune.value = (i - 1) * 4;
        filter.type = 'lowpass';
        filter.frequency.value = i === 0 ? 175 : 290;
        g.gain.value = i === 0 ? 0.16 : 0.04;
        osc.connect(filter);
        filter.connect(g);
        g.connect(ambient);
        osc.start();
      }
    }

    // Sparse muted chime / felt-piano resonance every ~8s (yields when the main soundtrack plays)
    const notes = [293.66, 329.63, 349.23, 220.0, 261.63];
    let noteIdx = 0;
    this.ambientPulseTimer = window.setInterval(() => {
      if (
        this.musicSoundtrackActive ||
        !this.ctx ||
        !this.ambientGain ||
        this.settings.muted ||
        this.ctx.state !== 'running'
      ) {
        return;
      }
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = notes[noteIdx % notes.length];
      noteIdx += 1;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.04, now + 0.5);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 5.2);
      osc.connect(gain);
      gain.connect(this.ambientGain);
      osc.start(now);
      osc.stop(now + 5.4);
    }, 8000);
  }

  setMuted(muted: boolean): AudioSettings {
    this.settings = { ...this.settings, muted };
    saveAudioSettings(this.settings);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.settings.volume,
        this.ctx.currentTime,
        0.04,
      );
    }
    return this.getSettings();
  }

  setVolume(volume: number): AudioSettings {
    const clamped = Math.max(0, Math.min(1, volume));
    this.settings = { ...this.settings, volume: clamped, muted: clamped === 0 ? true : this.settings.muted };
    saveAudioSettings(this.settings);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.settings.muted ? 0 : clamped,
        this.ctx.currentTime,
        0.04,
      );
    }
    return this.getSettings();
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    peak = 0.14,
    startOffset = 0,
    endFreq?: number,
  ): void {
    if (this.settings.muted || this.settings.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.02, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  private playNoiseBurst(duration: number, filterFreq: number, q: number, peak: number): void {
    if (this.settings.muted || this.settings.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.02, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, duration + 0.02);
  }

  playSfx(kind: SfxKind): void {
    if (this.settings.muted || this.settings.volume <= 0) return;
    switch (kind) {
      case 'click':
        this.playTone(360, 0.05, 'triangle', 0.05, 0, 240);
        break;
      case 'open':
        this.playNoiseBurst(0.18, 1200, 1.4, 0.14);
        this.playTone(210, 0.14, 'sine', 0.06, 0.02, 275);
        break;
      case 'paper':
        this.playNoiseBurst(0.22, 1800, 1.1, 0.18);
        break;
      case 'door':
        this.playTone(108, 0.28, 'triangle', 0.08, 0, 82);
        this.playNoiseBurst(0.16, 480, 2.0, 0.09);
        break;
      case 'tick':
        this.playTone(980, 0.032, 'triangle', 0.055, 0, 420);
        break;
      case 'tock':
        this.playTone(790, 0.036, 'triangle', 0.05, 0, 340);
        break;
      case 'phone': {
        // Distant vintage brass twin-bell rotary telephone ring
        for (let burst = 0; burst < 2; burst += 1) {
          const offset = burst * 0.95;
          for (let pulse = 0; pulse < 8; pulse += 1) {
            const t = offset + pulse * 0.065;
            this.playTone(440, 0.048, 'sine', 0.045, t);
            this.playTone(480, 0.048, 'sine', 0.035, t);
          }
        }
        break;
      }
      case 'evidence':
        this.playNoiseBurst(0.14, 1500, 1.3, 0.1);
        this.playTone(440, 0.18, 'sine', 0.09, 0.02);
        this.playTone(659.25, 0.36, 'sine', 0.07, 0.09);
        break;
      case 'hint':
        this.playTone(587.33, 0.22, 'triangle', 0.08, 0);
        this.playTone(880, 0.4, 'sine', 0.06, 0.1);
        break;
      case 'scan':
        this.playTone(230, 0.45, 'sine', 0.08, 0, 620);
        this.playTone(520, 0.26, 'triangle', 0.055, 0.28, 760);
        break;
      case 'press':
        this.playTone(125, 0.22, 'triangle', 0.13, 0, 68);
        break;
      case 'stamp':
        this.playTone(112, 0.18, 'sine', 0.2, 0, 56);
        this.playNoiseBurst(0.08, 600, 1.5, 0.14);
        break;
      case 'unlock':
        this.playTone(329.63, 0.24, 'triangle', 0.09, 0);
        this.playTone(440, 0.28, 'triangle', 0.09, 0.11);
        this.playTone(659.25, 0.5, 'sine', 0.1, 0.22);
        break;
      case 'victory':
        this.playTone(293.66, 0.35, 'triangle', 0.09, 0);
        this.playTone(440, 0.38, 'triangle', 0.09, 0.12);
        this.playTone(587.33, 0.56, 'sine', 0.1, 0.24);
        this.playTone(739.99, 0.74, 'sine', 0.08, 0.38);
        break;
    }
  }

  /**
   * Starts a distinct subtle procedural soundscape pulse tailored to each case's setting.
   * Safe to call repeatedly; cleanly clears the prior case pulse timer.
   */
  startCaseSoundscape(scape: CaseSoundscape): void {
    if (this.activeSoundscape === scape) return;
    this.stopCaseSoundscape();
    this.activeSoundscape = scape;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (!this.ambientStarted) {
      this.unlockAndStartAmbience();
    }

    let step = 0;
    const tick = () => {
      if (!this.ctx || this.settings.muted || this.ctx.state !== 'running') return;
      // Avoid competing wind/noise bursts while the composed soundtrack is playing.
      if (this.musicSoundtrackActive) return;
      step += 1;
      switch (scape) {
        case 'haveli_storm':
          // Slow heavy brass pendulum tick/tock + distant rain burst
          this.playTone(step % 2 === 0 ? 920 : 740, 0.032, 'triangle', 0.035, 0, 380);
          if (step % 7 === 0) this.playNoiseBurst(0.9, 260, 0.8, 0.05);
          break;
        case 'train_midnight':
          // Hypnotic muffled steel rail-track double-clack
          this.playTone(95, 0.06, 'triangle', 0.065, 0, 62);
          this.playTone(88, 0.06, 'triangle', 0.055, 0.14, 58);
          if (step % 10 === 0) {
            this.playTone(392, 0.85, 'sine', 0.025, 0, 370);
            this.playTone(493.88, 0.85, 'sine', 0.018, 0, 466);
          }
          break;
        case 'cliff_sea':
          // Rolling coastal surf wash + rare low lighthouse foghorn
          if (step % 4 === 1) this.playNoiseBurst(1.6, 420, 0.6, 0.075);
          if (step % 9 === 0) this.playTone(82.4, 1.4, 'sawtooth', 0.02, 0, 79);
          break;
        case 'vault_tense':
          // Sparse echoing relay relay-click & low taut pulse
          this.playTone(61.7, 0.5, 'sine', 0.045, 0, 58);
          if (step % 3 === 0) this.playTone(1320, 0.025, 'square', 0.015, 0.05, 880);
          break;
        case 'hotel_fog':
          // Hollow corridor breeze + lonely minor third felt chime
          if (step % 4 === 0) this.playNoiseBurst(1.2, 620, 1.2, 0.035);
          if (step % 5 === 0) {
            this.playTone(step % 10 === 0 ? 261.63 : 311.13, 2.2, 'sine', 0.03);
          }
          break;
        case 'ladakh_blizzard':
          // Howling ridge wind + intermittent shortwave carrier blip
          if (step % 3 === 1) this.playNoiseBurst(1.4, 980, 1.8, 0.06);
          if (step % 4 === 0) this.playTone(1180, 0.09, 'sine', 0.022, 0, 1140);
          break;
        case 'archive_finale':
          // Deep vaulted chord breath + soft quill/paper rustle
          if (step % 6 === 1) {
            this.playTone(110, 2.8, 'sine', 0.045);
            this.playTone(164.81, 2.8, 'triangle', 0.022);
          }
          if (step % 5 === 0) this.playNoiseBurst(0.24, 1700, 1.2, 0.05);
          break;
        default:
          break;
      }
    };

    const intervalMs =
      scape === 'train_midnight' ? 780 : scape === 'haveli_storm' ? 1150 : 1400;
    tick();
    this.scapeTimer = window.setInterval(tick, intervalMs);
  }

  stopCaseSoundscape(): void {
    if (this.scapeTimer !== null) {
      window.clearInterval(this.scapeTimer);
      this.scapeTimer = null;
    }
    this.activeSoundscape = null;
  }

  speakNarration(text: string, enabled: boolean): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    this.stopNarration();
    if (!enabled || this.settings.muted || this.settings.volume <= 0 || !text.trim()) return;
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 0.88;
      utter.pitch = 0.86;
      utter.volume = Math.min(1, Math.max(0.15, this.settings.volume));
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en-(GB|IN|US)/i.test(v.lang) && /(daniel|oliver|george|rishi|david|arthur|natural|enhanced)/i.test(v.name)) ||
        voices.find((v) => /en-(GB|IN)/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (preferred) {
        utter.voice = preferred;
      }
      window.speechSynthesis.speak(utter);
    } catch {
      // gracefully ignore speech synthesis restrictions
    }
  }

  stopNarration(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.stopCaseSoundscape();
    this.stopNarration();
    if (this.ambientPulseTimer !== null) {
      window.clearInterval(this.ambientPulseTimer);
      this.ambientPulseTimer = null;
    }
  }
}

export const audioEngine = new DetectiveAudioEngine();
