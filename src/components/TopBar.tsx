import { useEffect, useState } from 'react';
import { Bell, Menu, Settings, User, X } from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { getDisplayInitials } from '../lib/profileValidation';
import type { SocialStreamSummary } from '../lib/socialApi';
import type { AuthStatus, PublicAccount, Screen } from '../types/game';
import { AudioControls } from './AudioControls';
import { MusicControls } from './MusicControls';

interface TopBarProps {
  screen: Screen;
  hasActiveSession: boolean;
  hasResults: boolean;
  authStatus?: AuthStatus;
  account?: PublicAccount | null;
  socialSummary?: SocialStreamSummary | null;
  onNavigate: (target: Screen) => void;
  onOpenSettings: () => void;
  onStartNew: () => void;
  isStarting: boolean;
}

function TopBarAvatar({ account }: { account: PublicAccount }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [account.photoUrl]);

  if (!account.photoUrl || failed) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#c6a564]/50 bg-[#241d17] font-serif text-[10px] font-semibold text-[#dbc28c]"
      >
        {getDisplayInitials(account.displayName, account.email)}
      </span>
    );
  }

  return (
    <img
      src={account.photoUrl}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-6 w-6 shrink-0 rounded-full border border-[#c6a564]/50 object-cover object-center"
    />
  );
}

const NON_CASE_SCREENS = new Set<Screen>([
  'landing',
  'hq',
  'cinematic',
  'login',
  'register',
  'account',
  'leaderboards',
  'friends',
  'messages',
  'chat',
  'profile',
  'notifications',
  'admin',
]);

export function TopBar({
  screen,
  hasActiveSession,
  hasResults,
  authStatus = 'guest',
  account = null,
  socialSummary = null,
  onNavigate,
  onOpenSettings,
  onStartNew,
  isStarting,
}: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const inCase = hasActiveSession && !NON_CASE_SCREENS.has(screen);
  const unreadTotal =
    (socialSummary?.unreadNotifications ?? 0) + (socialSummary?.pendingFriendRequests ?? 0);

  const navItems: Array<{ label: string; target: Screen; active: boolean; badge?: number }> = inCase
    ? [
        { label: 'HQ', target: 'hq', active: false },
        { label: 'Workspace', target: 'workspace', active: screen === 'workspace' || screen === 'intro' },
        { label: 'Scene', target: 'scene', active: screen === 'scene' },
        { label: 'Witnesses', target: 'interrogation', active: screen === 'interrogation' },
        { label: 'Evidence', target: 'evidence', active: screen === 'evidence' },
        { label: 'Board', target: 'board', active: screen === 'board' || screen === 'timeline' },
        { label: 'Archive', target: 'archive', active: screen === 'archive' },
        {
          label: 'Accusation',
          target: hasResults ? 'results' : 'accusation',
          active: screen === 'accusation' || screen === 'results',
        },
      ]
    : [
        { label: 'HQ', target: 'hq', active: screen === 'hq' },
        { label: 'Ranks', target: 'leaderboards', active: screen === 'leaderboards' },
        {
          label: 'Friends',
          target: 'friends',
          active: screen === 'friends',
          badge: socialSummary?.pendingFriendRequests ?? 0,
        },
        {
          label: 'Messages',
          target: 'messages',
          active: screen === 'messages',
          badge: socialSummary?.unreadMessages ?? 0,
        },
        {
          label: 'Chat',
          target: 'chat',
          active: screen === 'chat',
          badge: socialSummary?.unreadGlobalChat ?? 0,
        },
        { label: 'Cases', target: 'landing', active: screen === 'landing' },
      ];

  const handleAction = () => {
    audioEngine.unlockAndStartAmbience();
    audioEngine.playSfx('click');
    setMobileOpen(false);
    if (inCase && hasResults && screen !== 'results') {
      onNavigate('results');
    } else if (inCase) {
      onNavigate('hq');
    } else {
      onStartNew();
    }
  };

  const actionLabel = inCase
    ? hasResults && screen !== 'results'
      ? 'View Results'
      : 'Switch Case'
    : isStarting
      ? 'Opening…'
      : 'Play 0427';

  return (
    <header className="sticky top-0 z-40 border-b archival-rule bg-[#0e0d0c]/92 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Wordmark */}
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            setMobileOpen(false);
            onNavigate('hq');
          }}
          className="font-serif text-base xl:text-xl font-semibold tracking-wide text-[#f0eae0] hover:text-[#dbc28c] whitespace-nowrap shrink-0 cursor-pointer"
        >
          The Unreliable Narrator
        </button>

        {/* Primary nav */}
        <nav
          className="hidden lg:flex items-center gap-3 xl:gap-5 text-xs xl:text-sm text-[#bdb2a0]"
          aria-label="Primary navigation"
        >
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onNavigate(item.target);
              }}
              className={`relative inline-flex items-center gap-1 py-1 whitespace-nowrap shrink-0 cursor-pointer hover:text-[#f0eae0] ${
                item.active
                  ? 'text-[#dbc28c] after:absolute after:inset-x-0 after:-bottom-[19px] after:h-[1px] after:bg-[#c6a564]'
                  : ''
              }`}
            >
              <span>{item.label}</span>
              {Boolean(item.badge && item.badge > 0) && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#6e1d27] px-1 font-mono text-[9px] font-semibold text-[#f5efe6]">
                  {item.badge! > 9 ? '9+' : item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Right actions: music + audio + notifications + settings + account + primary CTA */}
        <div className="hidden lg:flex items-center gap-1.5 shrink-0">
          <MusicControls compact={inCase} />
          <AudioControls compact={inCase} />
          {authStatus === 'authenticated' && account && (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onNavigate('notifications');
              }}
              aria-label="Notifications"
              title="Notifications"
              className={`relative inline-flex h-9 w-9 items-center justify-center rounded-sm border cursor-pointer ${
                screen === 'notifications'
                  ? 'border-[#c6a564] bg-[#221c16] text-[#dbc28c]'
                  : 'archival-rule bg-[#151311]/90 text-[#dbc28c] hover:border-[#c6a564]/60'
              }`}
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadTotal > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#8a2835] px-1 font-mono text-[9px] font-bold text-[#f5efe6]">
                  {unreadTotal > 9 ? '9+' : unreadTotal}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('click');
              onOpenSettings();
            }}
            aria-label="Open settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule bg-[#151311]/90 text-[#dbc28c] hover:border-[#c6a564]/60 cursor-pointer"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
          {authStatus === 'loading' ? (
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-[72px] items-center justify-center rounded-sm border archival-rule bg-[#151311]/70 animate-pulse"
            />
          ) : authStatus === 'authenticated' && account ? (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onNavigate('account');
              }}
              aria-label="Open investigator account"
              className={`inline-flex h-9 max-w-[138px] items-center gap-2 rounded-sm border px-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                screen === 'account'
                  ? 'border-[#c6a564] bg-[#221c16] text-[#f5efe6]'
                  : 'archival-rule bg-[#151311]/90 text-[#dfd5c5] hover:border-[#c6a564]/60 hover:text-[#f5efe6]'
              }`}
            >
              <TopBarAvatar account={account} />
              <span className="truncate">{account.displayName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onNavigate('login');
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-sm border px-3 text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                screen === 'login' || screen === 'register'
                  ? 'border-[#c6a564] bg-[#221c16] text-[#dbc28c]'
                  : 'archival-rule bg-[#151311]/90 text-[#dbc28c] hover:border-[#c6a564]/60 hover:text-[#f5efe6]'
              }`}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleAction}
            disabled={isStarting}
            className="rounded-sm bg-[#6e1d27] px-3.5 py-2 text-xs font-medium text-[#f5efe6] hover:bg-[#8a2835] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {actionLabel}
          </button>
        </div>

        {/* Mobile / tablet controls */}
        <div className="flex items-center gap-1.5 lg:hidden">
          <MusicControls compact />
          <AudioControls compact />
          {authStatus === 'authenticated' && account && (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                setMobileOpen(false);
                onNavigate('notifications');
              }}
              aria-label="Notifications"
              className="relative inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule text-[#dbc28c] cursor-pointer"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadTotal > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#8a2835] px-1 font-mono text-[9px] font-bold text-[#f5efe6]">
                  {unreadTotal > 9 ? '9+' : unreadTotal}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('click');
              onOpenSettings();
            }}
            aria-label="Open settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule text-[#dbc28c] cursor-pointer"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border archival-rule text-[#f0eae0] cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile / tablet slide-down nav */}
      {mobileOpen && (
        <div className="lg:hidden border-t archival-rule bg-[#151311] px-4 py-4">
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            {navItems.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  setMobileOpen(false);
                  onNavigate(item.target);
                }}
                className={`flex items-center justify-between py-2.5 text-left text-sm cursor-pointer ${
                  item.active ? 'text-[#dbc28c] font-medium' : 'text-[#bdb2a0]'
                }`}
              >
                <span>{item.label}</span>
                {Boolean(item.badge && item.badge > 0) && (
                  <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#6e1d27] px-1.5 font-mono text-[10px] text-[#f5efe6]">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
            {inCase && (
              <div className="mt-2 grid grid-cols-2 gap-1.5 border-t archival-rule pt-2 text-xs">
                {(
                  [
                    ['Leaderboards', 'leaderboards'],
                    ['Friends', 'friends'],
                    ['Messages', 'messages'],
                    ['Global Chat', 'chat'],
                  ] as const
                ).map(([label, target]) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => {
                      audioEngine.playSfx('click');
                      setMobileOpen(false);
                      onNavigate(target);
                    }}
                    className="border archival-rule bg-[#100e0c] px-2.5 py-2 text-left text-[#cfc6b8] cursor-pointer"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {authStatus === 'authenticated' && account ? (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  setMobileOpen(false);
                  onNavigate('account');
                }}
                className={`mt-2 flex min-h-[44px] w-full items-center gap-2.5 border px-3 py-2 text-left text-sm cursor-pointer ${
                  screen === 'account'
                    ? 'border-[#c6a564] bg-[#221c16] text-[#dbc28c]'
                    : 'archival-rule bg-[#100e0c] text-[#dfd5c5]'
                }`}
              >
                <TopBarAvatar account={account} />
                <span className="truncate">{account.displayName}</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.14em] text-[#8c8273]">
                  Dossier
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  setMobileOpen(false);
                  onNavigate('login');
                }}
                className={`mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 border px-3 py-2.5 text-sm cursor-pointer ${
                  screen === 'login' || screen === 'register'
                    ? 'border-[#c6a564] bg-[#221c16] text-[#dbc28c]'
                    : 'archival-rule bg-[#100e0c] text-[#dbc28c]'
                }`}
              >
                <User className="h-4 w-4" aria-hidden="true" />
                <span>Sign In / Create Account</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAction}
              disabled={isStarting}
              className="mt-3 w-full rounded-sm bg-[#6e1d27] px-4 py-3 text-sm font-medium text-[#f5efe6] hover:bg-[#8a2835] disabled:opacity-60 cursor-pointer"
            >
              {actionLabel}
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
