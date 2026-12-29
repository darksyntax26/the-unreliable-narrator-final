/**
 * Singleton Continuous Background Soundtrack Player — The Unreliable Narrator (V4).
 *
 * Plays one original looping D-minor soundtrack (/audio/investigation-theme.mp3)
 * across the entire app lifecycle without restarting on screen changes or duplicating
 * during multiplayer. Strictly obeys browser autoplay policies (unlocks on first
 * pointer/key gesture) and persists preferences in localStorage.
 */

export const SOUNDTRACK_URL = '/audio/investigation-theme.mp3';
export const SOUNDTRACK_TITLE = "The Archivist's Gambit";
const MUSIC_PREFS_KEY = 'unreliable_narrator_music_v1';

export type MusicStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface MusicPreferences {
  /** Whether the user wants background music playing (Play/Pause state). */
  enabled: boolean;
  /** Mute toggle preserving the user's chosen volume level. */
  muted: boolean;
  /** Target soundtrack volume in [0, 1]. Default is calm (0.28) for reading focus. */
  volume: number;
}

export interface MusicSnapshot extends MusicPreferences {
  status: MusicStatus;
  unlocked: boolean;
  errorMessage: string | null;
}

const DEFAULT_PREFS: MusicPreferences = {
  enabled: true,
  muted: false,
  volume: 0.32,
};

export function loadMusicPreferences(): MusicPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(MUSIC_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<MusicPreferences>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFS.muted,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_PREFS.volume,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveMusicPreferences(prefs: MusicPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUSIC_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota or privacy-mode failures
  }
}

type Listener = (snapshot: MusicSnapshot) => void;

class BackgroundMusicPlayer {
  private audio: HTMLAudioElement | null = null;
  private prefs: MusicPreferences = { ...DEFAULT_PREFS };
  private status: MusicStatus = 'idle';
  private unlocked = false;
  private errorMessage: string | null = null;
  private currentGain = 0;
  private fadeRafId: number | null = null;
  private fadeCancelToken = 0;
  private listeners = new Set<Listener>();
  private initialized = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.prefs = loadMusicPreferences();
    }
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (this.audio) return this.audio;

    const el = new Audio();
    el.src = SOUNDTRACK_URL;
    el.loop = true;
    el.preload = 'metadata';
    el.volume = 0;
    el.setAttribute('playsinline', '');

    el.addEventListener('playing', () => {
      this.status = 'playing';
      this.errorMessage = null;
      this.emit();
    });
    el.addEventListener('pause', () => {
      if (this.status !== 'error') {
        this.status = 'paused';
      }
      this.emit();
    });
    el.addEventListener('waiting', () => {
      if (this.prefs.enabled && this.unlocked && this.status !== 'error') {
        this.status = 'loading';
        this.emit();
      }
    });
    el.addEventListener('error', () => {
      this.cancelFade();
      this.status = 'error';
      this.errorMessage = 'Background soundtrack could not be loaded right now.';
      this.emit();
    });

    this.audio = el;
    this.initialized = true;
    return el;
  }

  getSnapshot(): MusicSnapshot {
    return {
      ...this.prefs,
      status: this.status,
      unlocked: this.unlocked,
      errorMessage: this.errorMessage,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const listener of Array.from(this.listeners)) {
      listener(snap);
    }
  }

  private targetVolume(): number {
    if (!this.prefs.enabled || this.prefs.muted) return 0;
    return this.prefs.volume;
  }

  private cancelFade(): void {
    this.fadeCancelToken += 1;
    if (this.fadeRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
  }

  private rampVolume(to: number, durationMs: number, onComplete?: () => void): void {
    const el = this.audio;
    if (!el || typeof window === 'undefined') {
      onComplete?.();
      return;
    }
    this.cancelFade();
    const token = this.fadeCancelToken;
    const from = Math.max(0, Math.min(1, this.currentGain));
    const clampedTo = Math.max(0, Math.min(1, to));

    if (durationMs <= 16 || Math.abs(clampedTo - from) < 0.002) {
      this.currentGain = clampedTo;
      el.volume = clampedTo;
      onComplete?.();
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      if (token !== this.fadeCancelToken || !this.audio) return;
      const progress = Math.min(1, (now - startTime) / durationMs);
      // Smooth cubic ease-out for natural cinematic fade
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = from + (clampedTo - from) * eased;
      this.currentGain = Math.max(0, Math.min(1, val));
      this.audio.volume = this.currentGain;
      if (progress < 1) {
        this.fadeRafId = window.requestAnimationFrame(step);
      } else {
        this.fadeRafId = null;
        onComplete?.();
      }
    };
    this.fadeRafId = window.requestAnimationFrame(step);
  }

  private async startPlayback(fadeInMs: number): Promise<void> {
    const el = this.ensureAudio();
    if (!el) return;
    if (this.status === 'error') {
      // Allow retry if user explicitly presses Play again after a transient failure
      el.load();
      this.errorMessage = null;
    }

    if (!el.paused) {
      this.status = 'playing';
      this.rampVolume(this.targetVolume(), fadeInMs);
      this.emit();
      return;
    }

    this.status = 'loading';
    this.currentGain = 0;
    el.volume = 0;
    this.emit();

    try {
      await el.play();
      this.status = 'playing';
      this.errorMessage = null;
      this.rampVolume(this.targetVolume(), fadeInMs);
      this.emit();
    } catch {
      // Autoplay blocked or file unreadable — fail quietly without breaking gameplay
      if (el.error) {
        this.status = 'error';
        this.errorMessage = 'Background soundtrack could not be loaded right now.';
      } else {
        this.status = 'paused';
      }
      this.emit();
    }
  }

  /**
   * Called ONCE on the user's first pointer/key interaction.
   * Respects persisted Pause/Mute preferences: if paused previously, stays quiet.
   */
  handleFirstInteraction(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    if (this.prefs.enabled && !this.prefs.muted && this.prefs.volume > 0) {
      void this.startPlayback(2400);
    } else {
      this.status = 'paused';
      this.emit();
    }
  }

  play(): void {
    this.unlocked = true;
    this.prefs = { ...this.prefs, enabled: true };
    if (this.prefs.muted && this.prefs.volume > 0) {
      this.prefs.muted = false;
    }
    if (this.prefs.volume === 0) {
      this.prefs.volume = DEFAULT_PREFS.volume;
    }
    saveMusicPreferences(this.prefs);
    void this.startPlayback(850);
  }

  pause(): void {
    this.prefs = { ...this.prefs, enabled: false };
    saveMusicPreferences(this.prefs);
    const el = this.audio;
    if (!el || el.paused) {
      this.status = 'paused';
      this.emit();
      return;
    }
    this.rampVolume(0, 320, () => {
      this.audio?.pause();
      this.status = 'paused';
      this.emit();
    });
  }

  togglePlay(): void {
    if (this.prefs.enabled && this.status === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  setMuted(muted: boolean): void {
    this.prefs = { ...this.prefs, muted };
    saveMusicPreferences(this.prefs);
    if (muted) {
      if (this.audio) this.rampVolume(0, 180);
    } else if (this.prefs.enabled && this.unlocked && this.prefs.volume > 0) {
      if (!this.audio || this.audio.paused) {
        void this.startPlayback(600);
      } else {
        this.rampVolume(this.prefs.volume, 240);
      }
    }
    this.emit();
  }

  toggleMute(): void {
    this.unlocked = true;
    this.setMuted(!this.prefs.muted);
  }

  setVolume(volume: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : DEFAULT_PREFS.volume));
    this.prefs = {
      ...this.prefs,
      volume: clamped,
      muted: clamped === 0 ? true : false,
    };
    saveMusicPreferences(this.prefs);
    if (this.prefs.enabled && this.unlocked) {
      if (clamped > 0 && (!this.audio || this.audio.paused)) {
        void this.startPlayback(500);
      } else if (this.audio) {
        this.rampVolume(this.targetVolume(), 90);
      }
    }
    this.emit();
  }

  /** Whether the singleton HTMLAudioElement has been created (for diagnostics/tests). */
  isInitialized(): boolean {
    return this.initialized;
  }

  /** Returns active playback state strictly for non-invasive QA diagnostics. */
  getDebugState(): { hasAudioEl: boolean; paused: boolean; currentTime: number; loop: boolean; volume: number } {
    return {
      hasAudioEl: Boolean(this.audio),
      paused: this.audio ? this.audio.paused : true,
      currentTime: this.audio ? this.audio.currentTime : 0,
      loop: this.audio ? this.audio.loop : false,
      volume: this.audio ? this.audio.volume : 0,
    };
  }
}

export const musicPlayer = new BackgroundMusicPlayer();
