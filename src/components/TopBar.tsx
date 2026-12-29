import { useEffect, useState } from 'react';
import { Menu, Settings, User, X } from 'lucide-react';
import { audioEngine } from '../lib/audio';
import { getDisplayInitials } from '../lib/profileValidation';
import type { AuthStatus, PublicAccount, Screen } from '../types/game';
import { AudioControls } from './AudioControls';
import { SlidingPillNav, type SlidingPillItem } from './ui/SlidingPillNav';

interface TopBarProps {
  screen: Screen;
  hasActiveSession: boolean;
  hasResults: boolean;
  authStatus?: AuthStatus;
  account?: PublicAccount | null;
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
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#f5b841]/55 bg-[#17233a] font-serif text-[11px] font-semibold text-[#fcd37d]"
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
      className="h-6 w-6 shrink-0 rounded-full border border-[#f5b841]/55 object-cover object-center"
    />
  );
}

export function TopBar({
  screen,
  hasActiveSession,
  hasResults,
  authStatus = 'guest',
  account = null,
  onNavigate,
  onOpenSettings,
  onStartNew,
  isStarting,
}: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [screen]);

  const inCase =
    hasActiveSession &&
    screen !== 'landing' &&
    screen !== 'hq' &&
    screen !== 'cinematic' &&
    screen !== 'login' &&
    screen !== 'register' &&
    screen !== 'account';

  const navItems: Array<{ label: string; target: Screen; active: boolean }> = inCase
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
        { label: 'Home', target: 'landing', active: screen === 'landing' },
        { label: 'Headquarters', target: 'hq', active: screen === 'hq' },
        { label: 'Watch Intro', target: 'cinematic', active: false },
      ];

  const pillItems: Array<SlidingPillItem<string>> = navItems.map((item) => ({
    id: item.label,
    label: item.label,
  }));
  const activePillId = navItems.find((i) => i.active)?.label ?? '';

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
      ? 'Opening File…'
      : 'Start Case 0427';

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--color-rule)] bg-[#0a101d]/95">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Wordmark with tiny decorative archive tick */}
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            setMobileOpen(false);
            onNavigate(inCase ? 'hq' : 'landing');
          }}
          className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-[#f5b841]/45 bg-[#10192b]"
          >
            <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 text-[#f5b841] animate-clock-slip">
              <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
              <line x1="10" y1="10" x2="10" y2="5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="10" y1="10" x2="13.5" y2="12" stroke="#e63956" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className="font-serif text-base sm:text-lg xl:text-xl font-semibold tracking-wide text-[#f1f5f9] group-hover:text-[#fcd37d]">
            The Unreliable Narrator
          </span>
        </button>

        {/* Desktop sliding pill navigation (use xl when 8 case tabs are shown to prevent crowding at 1024-1279px) */}
        <nav
          className={`${inCase ? 'hidden xl:flex' : 'hidden lg:flex'} items-center`}
          aria-label="Primary navigation"
        >
          <SlidingPillNav
            items={pillItems}
            activeId={activePillId}
            ariaLabel="Primary navigation tabs"
            size="xs"
            tone={inCase ? 'cyan' : 'amber'}
            onSelect={(label) => {
              const target = navItems.find((i) => i.label === label)?.target;
              if (!target) return;
              audioEngine.playSfx('click');
              onNavigate(target);
            }}
          />
        </nav>

        {/* Right actions: audio + settings + account + primary CTA */}
        <div className={`${inCase ? 'hidden xl:flex' : 'hidden lg:flex'} items-center gap-2 shrink-0`}>
          <AudioControls compact={inCase} />
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('click');
              onOpenSettings();
            }}
            aria-label="Open settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-[var(--color-rule)] bg-[#10192b] text-[#a3b3c9] hover:border-[#2dd4bf]/60 hover:text-[#5eead4] cursor-pointer"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
          {authStatus === 'loading' ? (
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-[84px] items-center justify-center rounded-sm border border-[var(--color-rule)] bg-[#10192b] skeleton-shimmer"
            />
          ) : authStatus === 'authenticated' && account ? (
            <button
              type="button"
              onClick={() => {
                audioEngine.playSfx('click');
                onNavigate('account');
              }}
              aria-label="Open investigator account"
              className={`inline-flex h-9 max-w-[160px] items-center gap-2 rounded-sm border px-2.5 text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                screen === 'account'
                  ? 'border-[#2dd4bf]/70 bg-[#17233a] text-[#f1f5f9]'
                  : 'border-[var(--color-rule)] bg-[#10192b] text-[#f1f5f9] hover:border-[#f5b841]/60'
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
                  ? 'border-[#f5b841]/70 bg-[#17233a] text-[#fcd37d]'
                  : 'border-[var(--color-rule)] bg-[#10192b] text-[#a3b3c9] hover:border-[#f5b841]/60 hover:text-[#f1f5f9]'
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
            className="rounded-sm bg-[#e63956] px-3.5 py-2 text-xs font-semibold tracking-wide text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {actionLabel}
          </button>
        </div>

        {/* Mobile / tablet controls */}
        <div className={`flex items-center gap-2 ${inCase ? 'xl:hidden' : 'lg:hidden'}`}>
          <AudioControls compact />
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('click');
              onOpenSettings();
            }}
            aria-label="Open settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-[var(--color-rule)] bg-[#10192b] text-[#a3b3c9] hover:text-[#5eead4] cursor-pointer"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-[var(--color-rule)] bg-[#10192b] text-[#f1f5f9] cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile / tablet slide-down nav */}
      {mobileOpen && (
        <div className={`${inCase ? 'xl:hidden' : 'lg:hidden'} border-t border-[var(--color-rule)] bg-[#0a101d] px-4 py-4`}>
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
                className={`flex items-center justify-between rounded-sm px-2.5 py-2.5 text-left text-sm cursor-pointer ${
                  item.active
                    ? 'bg-[#17233a] text-[#5eead4] font-medium border-l-2 border-[#2dd4bf]'
                    : 'text-[#a3b3c9] hover:text-[#f1f5f9]'
                }`}
              >
                <span>{item.label}</span>
              </button>
            ))}
            {authStatus === 'authenticated' && account ? (
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  setMobileOpen(false);
                  onNavigate('account');
                }}
                className={`mt-2 flex min-h-[44px] w-full items-center gap-2.5 rounded-sm border px-3 py-2 text-left text-sm cursor-pointer ${
                  screen === 'account'
                    ? 'border-[#2dd4bf]/70 bg-[#17233a] text-[#f1f5f9]'
                    : 'border-[var(--color-rule)] bg-[#10192b] text-[#f1f5f9]'
                }`}
              >
                <TopBarAvatar account={account} />
                <span className="truncate">{account.displayName}</span>
                <span className="ml-auto font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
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
                className={`mt-2 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-sm border px-3 py-2.5 text-sm cursor-pointer ${
                  screen === 'login' || screen === 'register'
                    ? 'border-[#f5b841]/70 bg-[#17233a] text-[#fcd37d]'
                    : 'border-[var(--color-rule)] bg-[#10192b] text-[#fcd37d]'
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
              className="mt-3 w-full rounded-sm bg-[#e63956] px-4 py-3 text-sm font-semibold text-[#f1f5f9] hover:bg-[#f4516c] disabled:opacity-60 cursor-pointer"
            >
              {actionLabel}
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
