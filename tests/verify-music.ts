/**
 * Focused verification suite for V4 Continuous Background Soundtrack.
 *
 * Tests:
 * 1. Original soundtrack asset exists in both public/ and dist/ with valid MP3 header and matching size.
 * 2. Music preference persistence: defaults, clamping, corrupted JSON recovery, pause/mute round-trip.
 * 3. Safe non-browser initialization (singleton musicPlayer never throws without Audio/DOM).
 * 4. Integration contract checks across App, TopBar, SettingsModal, MusicControls, and audio engine.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SOUNDTRACK_TITLE,
  SOUNDTRACK_URL,
  loadMusicPreferences,
  musicPlayer,
  saveMusicPreferences,
} from '../src/lib/music.js';

const ROOT = process.cwd();
const PUBLIC_MP3 = path.join(ROOT, 'public/audio/investigation-theme.mp3');
const DIST_MP3 = path.join(ROOT, 'dist/audio/investigation-theme.mp3');

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => map.clear(),
  };
}

function hasValidMp3Header(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  // ID3v2 tag ("ID3") or MPEG frame sync (0xFF 0xE0..0xFF)
  const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
  const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  return isId3 || isFrameSync;
}

function run() {
  // 1. Soundtrack asset integrity
  assert.equal(SOUNDTRACK_URL, '/audio/investigation-theme.mp3');
  assert.equal(typeof SOUNDTRACK_TITLE, 'string');
  assert.ok(SOUNDTRACK_TITLE.length > 0);

  assert.ok(fs.existsSync(PUBLIC_MP3), 'public/audio/investigation-theme.mp3 must exist');
  assert.ok(fs.existsSync(DIST_MP3), 'dist/audio/investigation-theme.mp3 must exist after build');

  const pubBuf = fs.readFileSync(PUBLIC_MP3);
  const distBuf = fs.readFileSync(DIST_MP3);
  assert.equal(pubBuf.length, distBuf.length, 'dist audio must match public audio byte-for-byte');
  assert.ok(pubBuf.length > 500_000, `soundtrack unexpectedly small: ${pubBuf.length} bytes`);
  assert.ok(pubBuf.length < 3_500_000, `soundtrack unexpectedly large: ${pubBuf.length} bytes`);
  assert.ok(hasValidMp3Header(pubBuf), 'public soundtrack must start with valid ID3/MPEG header');
  assert.ok(pubBuf.equals(distBuf), 'dist soundtrack bytes must equal public soundtrack bytes');
  console.log(`PASS asset integrity (${pubBuf.length} bytes, valid MP3 header, public == dist)`);

  // 2. Non-browser singleton safety
  const initial = musicPlayer.getSnapshot();
  assert.equal(initial.enabled, true);
  assert.equal(initial.muted, false);
  assert.equal(initial.volume, 0.32);
  assert.equal(initial.status, 'idle');
  assert.equal(musicPlayer.isInitialized(), false);
  assert.equal(musicPlayer.getDebugState().hasAudioEl, false);
  musicPlayer.handleFirstInteraction();
  assert.equal(musicPlayer.getSnapshot().unlocked, true);
  console.log('PASS non-browser singleton safety');

  // 3. Preference persistence, clamping, and corrupted JSON recovery
  const storage = createMemoryStorage();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { localStorage: storage };
  try {
    assert.deepEqual(loadMusicPreferences(), { enabled: true, muted: false, volume: 0.32 });

    saveMusicPreferences({ enabled: false, muted: true, volume: 0.42 });
    assert.deepEqual(loadMusicPreferences(), { enabled: false, muted: true, volume: 0.42 });

    storage.setItem(
      'unreliable_narrator_music_v1',
      JSON.stringify({ enabled: true, muted: false, volume: -1 }),
    );
    assert.equal(loadMusicPreferences().volume, 0);

    storage.setItem(
      'unreliable_narrator_music_v1',
      JSON.stringify({ enabled: true, muted: false, volume: 5 }),
    );
    assert.equal(loadMusicPreferences().volume, 1);

    storage.setItem(
      'unreliable_narrator_music_v1',
      JSON.stringify({ enabled: 'yes', muted: 1, volume: Number.NaN }),
    );
    assert.deepEqual(loadMusicPreferences(), { enabled: true, muted: false, volume: 0.32 });

    storage.setItem('unreliable_narrator_music_v1', '{not-json');
    assert.deepEqual(loadMusicPreferences(), { enabled: true, muted: false, volume: 0.32 });
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
  console.log('PASS localStorage preference persistence, clamping, and recovery');

  // 4. Wiring checks
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
  const topBarSrc = fs.readFileSync(path.join(ROOT, 'src/components/TopBar.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'src/components/SettingsModal.tsx'), 'utf8');
  const audioSrc = fs.readFileSync(path.join(ROOT, 'src/lib/audio.ts'), 'utf8');
  const musicSrc = fs.readFileSync(path.join(ROOT, 'src/lib/music.ts'), 'utf8');

  assert.ok(appSrc.includes('musicPlayer.handleFirstInteraction()'), 'App must unlock music on first interaction');
  assert.ok(appSrc.includes('audioEngine.setMusicSoundtrackActive(true)'), 'App must duck procedural pulse while soundtrack plays');
  assert.ok(topBarSrc.includes('<MusicControls'), 'TopBar must mount MusicControls');
  assert.ok(settingsSrc.includes('musicPlayer.subscribe'), 'SettingsModal must sync with musicPlayer');
  assert.ok(audioSrc.includes('musicSoundtrackActive'), 'audioEngine must support soundtrack coordination');
  assert.ok(musicSrc.includes('el.loop = true'), 'musicPlayer must loop seamlessly');
  assert.ok(!musicSrc.includes('new Audio(') || musicSrc.match(/new Audio\(/g)?.length === 1, 'musicPlayer must create at most one Audio element');
  console.log('PASS wiring & singleton integration checks');
}

run();
