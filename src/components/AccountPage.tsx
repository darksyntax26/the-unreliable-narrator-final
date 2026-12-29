import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  GitMerge,
  Lightbulb,
  Loader2,
  LogOut,
  Mail,
  Radar,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { ApiClientError } from '../lib/api';
import { audioEngine } from '../lib/audio';
import {
  authApi,
  type MigrateGuestResponse,
  type UpdateProfilePayload,
} from '../lib/authApi';
import { loadGoogleIdentityScript } from '../lib/googleGis';
import {
  CURATED_AVATAR_PRESETS,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PHOTO_URL_LENGTH,
  MAX_USERNAME_LENGTH,
  getDisplayInitials,
  validateDisplayNameInput,
  validatePhotoUrlInput,
  validateUsernameInput,
} from '../lib/profileValidation';
import type {
  AuthStatus,
  GuestMigrationState,
  PublicAccount,
  PublicPlayerProfile,
} from '../types/game';
import { NoticeBanner } from './NoticeBanner';
import { SafeImage } from './SafeImage';
import { socialApi, type UserPrivacySettings } from '../lib/socialApi';

export interface AccountPageProps {
  authStatus: AuthStatus;
  account: PublicAccount | null;
  profile: PublicPlayerProfile | null;
  hasActiveSession?: boolean;
  externalNotice?: { tone: 'error' | 'info'; message: string } | null;
  reducedMotion?: boolean;
  onAccountUpdated: (account: PublicAccount) => void;
  onMigrationComplete: (result: MigrateGuestResponse) => void;
  onLoggedOut: () => void;
  onAuthExpired?: () => void;
  onReturnToHq: () => void;
  onContinueSession?: () => void;
  onOpenPublicProfile?: (identifier: string) => void;
  onOpenAdmin?: () => void;
}

interface ProfileFieldErrors {
  displayName?: string;
  username?: string;
  photoUrl?: string;
}

function AvatarFrame({
  src,
  displayName,
  email,
  sizeClass = 'h-20 w-20',
}: {
  src: string | null;
  displayName: string;
  email: string;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const initials = getDisplayInitials(displayName, email);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={`${displayName} initials avatar`}
        className={`flex shrink-0 items-center justify-center rounded-sm border border-[#f5b841]/50 bg-[#1f2f4c] font-serif text-2xl font-semibold tracking-wider text-[#fcd37d] ${sizeClass}`}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${displayName} profile picture`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 rounded-sm border border-[#f5b841]/50 bg-[#17233a] object-cover object-center ${sizeClass}`}
    />
  );
}

function formatProviderLabel(provider: string): string {
  if (provider === 'google' || provider === 'firebase_google') return 'Google';
  return 'Email & Password';
}

function formatMemberDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Unknown';
  return new Date(parsed).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function PrivacyPreferencesSection({
  account,
  onOpenPublicProfile,
  onOpenAdmin,
}: {
  account: PublicAccount;
  onOpenPublicProfile?: (identifier: string) => void;
  onOpenAdmin?: () => void;
}) {
  const [settings, setSettings] = useState<UserPrivacySettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void socialApi
      .getPrivacy()
      .then((res) => setSettings(res.settings))
      .catch(() => {});
  }, [account.id]);

  const patch = async (next: Partial<UserPrivacySettings>) => {
    if (!settings) return;
    setSettings({ ...settings, ...next });
    setSaving(true);
    setMsg(null);
    try {
      const res = await socialApi.updatePrivacy(next);
      setSettings(res.settings);
      setMsg('Privacy settings saved.');
    } catch {
      setMsg('Could not save privacy setting.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-6 border archival-rule bg-[#10192b] p-6" aria-labelledby="privacy-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b archival-rule pb-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Social &amp; Privacy
          </p>
          <h2 id="privacy-heading" className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
            Public Profile &amp; Visibility
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenPublicProfile && (
            <button
              type="button"
              onClick={() => onOpenPublicProfile(account.username || account.id)}
              className="border border-[#f5b841]/50 bg-[#1f1912] px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider text-[#fcd37d] hover:bg-[#f5b841]/15 cursor-pointer"
            >
              View Public Profile
            </button>
          )}
          {account.role === 'admin' && onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="border border-[#f4516c]/70 bg-[#211320] px-3.5 py-2 font-mono text-[11px] uppercase tracking-wider text-[#fecdd3] hover:bg-[#3a171d] cursor-pointer"
            >
              Moderation Console
            </button>
          )}
        </div>
      </div>

      {msg && <p className="mt-3 text-xs text-[#5eead4]">{msg}</p>}

      {settings && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 text-xs">
          <label className="flex items-center justify-between gap-3 border archival-rule bg-[#0a101d] px-4 py-3">
            <span className="text-[#e2e8f0]">Profile Visibility</span>
            <select
              disabled={saving}
              value={settings.profileVisibility}
              onChange={(e) =>
                void patch({ profileVisibility: e.target.value as UserPrivacySettings['profileVisibility'] })
              }
              className="border archival-rule bg-[#10192b] px-2.5 py-1 text-[#f1f5f9]"
            >
              <option value="public">Public</option>
              <option value="friends">Friends Only</option>
              <option value="private">Private</option>
            </select>
          </label>
          {(
            [
              ['showOnlineStatus', 'Show online status'],
              ['showStats', 'Show gameplay stats'],
              ['showAchievements', 'Show achievements'],
              ['showActivity', 'Show recent activity'],
              ['showLeaderboard', 'Appear on leaderboards'],
              ['allowFriendRequests', 'Allow friend requests'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-3 border archival-rule bg-[#0a101d] px-4 py-3 text-[#e2e8f0] cursor-pointer"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                disabled={saving}
                checked={Boolean(settings[key])}
                onChange={() => void patch({ [key]: !settings[key] })}
                className="accent-[#f5b841]"
              />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

export function AccountPage({
  authStatus,
  account,
  profile,
  hasActiveSession = false,
  externalNotice = null,
  reducedMotion = false,
  onAccountUpdated,
  onMigrationComplete,
  onLoggedOut,
  onAuthExpired,
  onReturnToHq,
  onContinueSession,
  onOpenPublicProfile,
  onOpenAdmin,
}: AccountPageProps) {
  const [displayName, setDisplayName] = useState(account?.displayName ?? '');
  const [username, setUsername] = useState(account?.username ?? '');
  const [photoUrl, setPhotoUrl] = useState(account?.photoUrl ?? '');

  const [fieldErrors, setFieldErrors] = useState<ProfileFieldErrors>({});
  const [saveNotice, setSaveNotice] = useState<{ tone: 'error' | 'info'; message: string } | null>(
    null,
  );
  const [isSaving, setIsSaving] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationState, setMigrationState] = useState<GuestMigrationState | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [googleLinkInfo, setGoogleLinkInfo] = useState<{
    enabled: boolean;
    clientId: string | null;
  }>({ enabled: false, clientId: null });
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [googleLinkNotice, setGoogleLinkNotice] = useState<{
    tone: 'error' | 'info';
    message: string;
  } | null>(null);
  const googleLinkBtnRef = useRef<HTMLDivElement | null>(null);

  const isGoogleLinked = Boolean(
    account?.providers.includes('google') || account?.providers.includes('firebase_google'),
  );

  useEffect(() => {
    let active = true;
    authApi
      .getProviders()
      .then((res) => {
        if (!active) return;
        setGoogleLinkInfo({
          enabled: Boolean(res.google.enabled && res.google.clientId),
          clientId: res.google.clientId ?? null,
        });
      })
      .catch(() => {
        // leave disabled
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!googleLinkInfo.enabled || !googleLinkInfo.clientId || isGoogleLinked || !googleLinkBtnRef.current) {
      return;
    }
    let active = true;
    loadGoogleIdentityScript()
      .then(() => {
        if (!active || !googleLinkBtnRef.current || !window.google?.accounts?.id) return;
        googleLinkBtnRef.current.innerHTML = '';
        window.google.accounts.id.initialize({
          client_id: googleLinkInfo.clientId!,
          cancel_on_tap_outside: true,
          callback: (resp) => {
            if (!resp?.credential) {
              setGoogleLinkNotice({ tone: 'info', message: 'Google account linking cancelled.' });
              return;
            }
            setGoogleLinkNotice(null);
            setIsLinkingGoogle(true);
            void authApi
              .linkGoogle(resp.credential)
              .then((res) => {
                audioEngine.playSfx('open');
                onAccountUpdated(res.account);
                setGoogleLinkNotice({
                  tone: 'info',
                  message: 'Google account linked to your investigator dossier.',
                });
              })
              .catch((err) => {
                if (err instanceof ApiClientError && err.status === 401) {
                  onAuthExpired?.();
                  return;
                }
                setGoogleLinkNotice({
                  tone: 'error',
                  message:
                    err instanceof ApiClientError
                      ? err.message
                      : 'Unable to link Google account right now.',
                });
              })
              .finally(() => {
                setIsLinkingGoogle(false);
              });
          },
        });
        window.google.accounts.id.renderButton(googleLinkBtnRef.current, {
          theme: 'filled_black',
          size: 'medium',
          shape: 'rectangular',
          text: 'continue_with',
          width: 240,
        });
      })
      .catch(() => {
        // keep unavailable state silent
      });
    return () => {
      active = false;
    };
  }, [googleLinkInfo.enabled, googleLinkInfo.clientId, isGoogleLinked, onAccountUpdated, onAuthExpired]);

  useEffect(() => {
    if (!account) return;
    setDisplayName(account.displayName);
    setUsername(account.username ?? '');
    setPhotoUrl(account.photoUrl ?? '');
    setFieldErrors({});
  }, [account?.id, account?.displayName, account?.username, account?.photoUrl]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  // Archival loading skeleton while GET /api/auth/me resolves (never flashes login prematurely)
  if (authStatus === 'loading' || !account) {
    return (
      <div
        className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8"
        aria-busy="true"
        aria-label="Loading investigator dossier"
      >
        <div className="border archival-rule bg-[#0a101d] p-8 sm:p-10">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="h-20 w-20 rounded-sm bg-[#1f1b17] animate-pulse" />
            <div className="flex-1 space-y-3">
              <div className="h-3 w-40 bg-[#1f1b17] animate-pulse" />
              <div className="h-8 w-64 bg-[#1f2f4c] animate-pulse" />
              <div className="h-3 w-48 bg-[#1f1b17] animate-pulse" />
            </div>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-20 border archival-rule bg-[#181512] animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const normalizedDraftName = displayName.trim();
  const normalizedDraftUsername = username.trim().toLowerCase() || null;
  const normalizedDraftPhoto = photoUrl.trim() || null;

  const isDirty =
    normalizedDraftName !== account.displayName ||
    normalizedDraftUsername !== (account.username ?? null) ||
    normalizedDraftPhoto !== (account.photoUrl ?? null);

  const previewPhotoCheck = validatePhotoUrlInput(photoUrl);
  const previewSrc = previewPhotoCheck.valid ? previewPhotoCheck.value : null;

  const handleSaveProfile = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isDirty || isSaving || cooldownSeconds > 0) return;

    const payload: UpdateProfilePayload = {};
    const errors: ProfileFieldErrors = {};

    if (normalizedDraftName !== account.displayName) {
      const check = validateDisplayNameInput(displayName);
      if (!check.valid) errors.displayName = check.reason;
      else payload.displayName = check.value;
    }
    if (normalizedDraftUsername !== (account.username ?? null)) {
      const check = validateUsernameInput(username);
      if (!check.valid) errors.username = check.reason;
      else payload.username = check.value;
    }
    if (normalizedDraftPhoto !== (account.photoUrl ?? null)) {
      const check = validatePhotoUrlInput(photoUrl);
      if (!check.valid) errors.photoUrl = check.reason;
      else payload.photoUrl = check.value;
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || Object.keys(payload).length === 0) {
      return;
    }

    setSaveNotice(null);
    setIsSaving(true);
    try {
      const res = await authApi.updateProfile(payload);
      audioEngine.playSfx('click');
      onAccountUpdated(res.account);
      setSaveNotice({ tone: 'info', message: 'Investigator dossier updated.' });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          onAuthExpired?.();
          return;
        }
        if (err.retryAfterSeconds && err.status === 429) {
          setCooldownSeconds(err.retryAfterSeconds);
        }
        if (err.code === 'USERNAME_EXISTS') {
          setFieldErrors({ username: 'That username is already taken.' });
        }
        setSaveNotice({ tone: 'error', message: err.message });
      } else {
        setSaveNotice({ tone: 'error', message: 'Unable to save profile changes right now.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleMigrateGuest = async () => {
    if (isMigrating) return;
    setIsMigrating(true);
    setMigrationError(null);
    setMigrationState(null);
    try {
      const res = await authApi.migrateGuest();
      audioEngine.playSfx('open');
      setMigrationState(res);
      onMigrationComplete(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          onAuthExpired?.();
          return;
        }
        setMigrationError(err.message);
      } else {
        setMigrationError('Unable to migrate guest progress right now. Please try again.');
      }
    } finally {
      setIsMigrating(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    setLogoutError(null);
    try {
      await authApi.logout();
      audioEngine.playSfx('click');
      onLoggedOut();
    } catch (err) {
      setLogoutError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to sign out right now. Please try again.',
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const unlockedAchievements = profile?.achievements.filter((a) => a.unlocked).length ?? 0;
  const totalAchievements = profile?.achievements.length ?? 0;
  const unlockedTools = profile?.unlockedTools?.length ?? 0;

  return (
    <div
      className={`mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8 ${
        reducedMotion ? '' : 'animate-fade-in'
      }`}
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            onReturnToHq();
          }}
          className="inline-flex min-h-[44px] items-center gap-2 font-mono text-xs uppercase tracking-[0.16em] text-[#a3b3c9] hover:text-[#fcd37d] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Headquarters</span>
        </button>

        {hasActiveSession && onContinueSession && (
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('open');
              onContinueSession();
            }}
            className="min-h-[44px] border border-[#f5b841]/45 bg-[#17233a] px-4 text-xs font-mono uppercase tracking-[0.14em] text-[#fcd37d] hover:border-[#f5b841] cursor-pointer"
          >
            Resume Active Case
          </button>
        )}
      </div>

      {externalNotice && (
        <NoticeBanner tone={externalNotice.tone} message={externalNotice.message} />
      )}
      {logoutError && (
        <NoticeBanner tone="error" message={logoutError} onDismiss={() => setLogoutError(null)} />
      )}

      {/* Hero Dossier Header */}
      <section className="relative overflow-hidden border archival-rule bg-[#0a101d]">
        <div className="absolute inset-0">
          <SafeImage
            src={ASSETS.hqArchiveHero}
            alt="Archival division hall"
            fallbackLabel="Investigator Dossier"
            className="h-full w-full object-cover object-center opacity-28"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0d0c0b]/96 via-[#0a101d]/88 to-[#0a101d]/82" />
        </div>

        <div className="relative z-10 flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <AvatarFrame
              src={account.photoUrl}
              displayName={account.displayName}
              email={account.email}
              sizeClass="h-20 w-20 sm:h-24 sm:w-24"
            />
            <div className="min-w-0">
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                Investigator Dossier · Read-Only Identity
              </p>
              <h1 className="mt-1 truncate font-serif text-3xl font-semibold text-[#f1f5f9] sm:text-4xl">
                {account.displayName}
              </h1>
              <p className="mt-0.5 font-mono text-xs text-[#a3b3c9]">
                {account.username ? `@${account.username}` : 'No username set'}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="inline-flex items-center gap-1.5 border archival-rule bg-[#181512]/90 px-2.5 py-1 text-[#e2e8f0]">
                  <Mail className="h-3 w-3 text-[#f5b841]" aria-hidden="true" />
                  <span className="truncate max-w-[240px]">{account.email}</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 border px-2.5 py-1 ${
                    account.emailVerified
                      ? 'border-[#2dd4bf]/65 bg-[#131f1a]/80 text-[#5eead4]'
                      : 'border-[#f5b841]/35 bg-[#17233a]/80 text-[#cdb992]'
                  }`}
                >
                  {account.emailVerified ? (
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{account.emailVerified ? 'Verified' : 'Unverified'}</span>
                </span>
                <span className="inline-flex items-center gap-1 border border-[#f5b841]/45 bg-[#201914]/90 px-2.5 py-1 text-[#fcd37d]">
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  <span>{account.role === 'admin' ? 'Administrator' : 'Investigator'}</span>
                </span>
              </div>

              <p className="mt-2.5 text-xs text-[#64748b]">
                Signed in via{' '}
                <span className="text-[#a3b3c9]">
                  {account.providers.map(formatProviderLabel).join(', ')}
                </span>{' '}
                · Member since {formatMemberDate(account.createdAt)}
              </p>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={isLoggingOut}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-[#f4516c]/65 bg-[#211320]/90 px-5 py-2.5 font-mono text-xs uppercase tracking-[0.16em] text-[#fecdd3] hover:bg-[#3a171d] disabled:opacity-60 sm:w-auto cursor-pointer"
            >
              {isLoggingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isLoggingOut ? 'Signing Out…' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Campaign Statistics (read-only, server-authoritative) */}
      <section className="mt-6 border archival-rule bg-[#10192b] p-6" aria-labelledby="career-stats-heading">
        <div className="flex flex-col gap-3 border-b archival-rule pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
              Server-Verified Record · Read-Only
            </p>
            <h2 id="career-stats-heading" className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
              {profile?.careerRank.title ?? 'Rookie Detective'}
            </h2>
          </div>
          <p className="font-mono text-xs text-[#fcd37d] tabular-nums">
            Level {profile?.careerRank.level ?? 1} · {profile?.xp ?? 0} XP
            {profile?.careerRank.nextRankXp !== null && profile?.careerRank.nextRankXp !== undefined
              ? ` / ${profile.careerRank.nextRankXp} XP`
              : ' (Max Rank)'}
          </p>
        </div>

        <div className="mt-4 h-1.5 w-full overflow-hidden bg-[#060a12]">
          <div
            className="h-full bg-[#f5b841] transition-all duration-300"
            style={{ width: `${profile?.careerRank.progressPercent ?? 0}%` }}
            role="progressbar"
            aria-valuenow={profile?.careerRank.progressPercent ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Career rank XP progress"
          />
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="border archival-rule bg-[#0a101d] p-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Cases Solved
            </p>
            <p className="mt-1 font-serif text-2xl text-[#f1f5f9] tabular-nums">
              {profile?.totalCasesCompleted ?? 0}
              <span className="ml-1.5 font-mono text-xs text-[#64748b]">/ 7</span>
            </p>
          </div>
          <div className="border archival-rule bg-[#0a101d] p-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Perfect Clears
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-serif text-2xl text-[#fcd37d] tabular-nums">
              <Sparkles className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
              <span>{profile?.perfectCaseIds.length ?? 0}</span>
            </p>
          </div>
          <div className="border archival-rule bg-[#0a101d] p-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Achievements
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-serif text-2xl text-[#f1f5f9] tabular-nums">
              <Award className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
              <span>
                {unlockedAchievements}
                <span className="ml-1 font-mono text-xs text-[#64748b]">/ {totalAchievements}</span>
              </span>
            </p>
          </div>
          <div className="border archival-rule bg-[#0a101d] p-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#64748b]">
              Forensic Tools
            </p>
            <p className="mt-1 flex items-center gap-1.5 font-serif text-2xl text-[#f1f5f9] tabular-nums">
              <Wrench className="h-4 w-4 text-[#f5b841]" aria-hidden="true" />
              <span>{unlockedTools}</span>
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-3 text-xs font-mono text-[#a3b3c9]">
          <span className="inline-flex items-center gap-1.5 border archival-rule bg-[#060a12] px-3 py-1.5 tabular-nums">
            <Lightbulb className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
            <span>Hints: {profile?.inventory.hintTokens ?? 0}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 border archival-rule bg-[#060a12] px-3 py-1.5 tabular-nums">
            <Radar className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
            <span>Scanners: {profile?.inventory.scannerCharges ?? 0}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 border archival-rule bg-[#060a12] px-3 py-1.5 tabular-nums">
            <RotateCcw className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
            <span>Retries: {profile?.inventory.retryTokens ?? 0}</span>
          </span>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        {/* Editable Profile Form */}
        <section
          className="border archival-rule bg-[#10192b] p-6 lg:col-span-7"
          aria-labelledby="edit-profile-heading"
        >
          <div className="border-b archival-rule pb-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
              Identity Preferences
            </p>
            <h2 id="edit-profile-heading" className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
              Edit Profile
            </h2>
            <p className="mt-1 text-xs text-[#64748b]">
              Email, role, XP, and verification status are read-only and managed by the server.
            </p>
          </div>

          {saveNotice && (
            <div className="mt-4">
              <NoticeBanner
                tone={saveNotice.tone}
                message={
                  cooldownSeconds > 0 && saveNotice.tone === 'error'
                    ? `${saveNotice.message} (Retry available in ${cooldownSeconds}s.)`
                    : saveNotice.message
                }
                onDismiss={() => setSaveNotice(null)}
              />
            </div>
          )}

          <form onSubmit={(e) => void handleSaveProfile(e)} noValidate className="mt-5 space-y-5">
            <div>
              <label
                htmlFor="profile-display-name"
                className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
              >
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                maxLength={MAX_DISPLAY_NAME_LENGTH}
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (fieldErrors.displayName) {
                    setFieldErrors((prev) => ({ ...prev, displayName: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.displayName)}
                aria-describedby={
                  fieldErrors.displayName ? 'profile-display-name-error' : undefined
                }
                className="mt-1.5 min-h-[44px] w-full border archival-rule bg-[#060a12] px-3.5 text-sm text-[#f1f5f9] focus:border-[#f5b841]/75 focus:outline-none"
              />
              {fieldErrors.displayName && (
                <p id="profile-display-name-error" role="alert" className="mt-1 text-xs text-[#fda4af]">
                  {fieldErrors.displayName}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-username"
                  className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                >
                  Username
                </label>
                {username && (
                  <button
                    type="button"
                    onClick={() => {
                      setUsername('');
                      setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    }}
                    className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b] hover:text-[#fcd37d] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
              <div className="relative mt-1.5">
                <span
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[#64748b]"
                  aria-hidden="true"
                >
                  @
                </span>
                <input
                  id="profile-username"
                  type="text"
                  maxLength={MAX_USERNAME_LENGTH}
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (fieldErrors.username) {
                      setFieldErrors((prev) => ({ ...prev, username: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.username)}
                  aria-describedby={
                    fieldErrors.username ? 'profile-username-error' : 'profile-username-hint'
                  }
                  placeholder="noir_sleuth"
                  className="min-h-[44px] w-full border archival-rule bg-[#060a12] pl-7 pr-3.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                />
              </div>
              {fieldErrors.username ? (
                <p id="profile-username-error" role="alert" className="mt-1 text-xs text-[#fda4af]">
                  {fieldErrors.username}
                </p>
              ) : (
                <p id="profile-username-hint" className="mt-1 text-[11px] text-[#64748b]">
                  Optional unique handle (3–24 lowercase letters, numbers, or underscores).
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-photo-url"
                  className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                >
                  Profile Picture
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl('');
                      setFieldErrors((prev) => ({ ...prev, photoUrl: undefined }));
                    }}
                    className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b] hover:text-[#fcd37d] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              <div className="mt-2 flex items-center gap-4">
                <AvatarFrame
                  src={previewSrc}
                  displayName={displayName || account.displayName}
                  email={account.email}
                  sizeClass="h-14 w-14"
                />
                <input
                  id="profile-photo-url"
                  type="url"
                  maxLength={MAX_PHOTO_URL_LENGTH}
                  value={photoUrl}
                  onChange={(e) => {
                    setPhotoUrl(e.target.value);
                    if (fieldErrors.photoUrl) {
                      setFieldErrors((prev) => ({ ...prev, photoUrl: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.photoUrl)}
                  aria-describedby={
                    fieldErrors.photoUrl ? 'profile-photo-error' : 'profile-photo-hint'
                  }
                  placeholder="https://example.com/portrait.jpg"
                  className="min-h-[44px] min-w-0 flex-1 border archival-rule bg-[#060a12] px-3.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                />
              </div>
              {fieldErrors.photoUrl ? (
                <p id="profile-photo-error" role="alert" className="mt-1 text-xs text-[#fda4af]">
                  {fieldErrors.photoUrl}
                </p>
              ) : (
                <p id="profile-photo-hint" className="mt-1 text-[11px] text-[#64748b]">
                  Use an HTTPS image URL or select a built-in archival portrait below.
                </p>
              )}

              {/* Built-in archival avatar presets */}
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6" role="group" aria-label="Archival portrait presets">
                {CURATED_AVATAR_PRESETS.map((preset) => {
                  const selected = photoUrl.trim() === preset.src;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setPhotoUrl(preset.src);
                        setFieldErrors((prev) => ({ ...prev, photoUrl: undefined }));
                      }}
                      aria-label={`Use ${preset.label}`}
                      aria-pressed={selected}
                      className={`relative aspect-square overflow-hidden border p-0.5 cursor-pointer ${
                        selected
                          ? 'border-[#f5b841] ring-1 ring-[#f5b841]/70'
                          : 'archival-rule opacity-80 hover:opacity-100 hover:border-[#f5b841]/50'
                      }`}
                    >
                      <img
                        src={preset.src}
                        alt={preset.label}
                        className="h-full w-full object-cover object-top"
                      />
                      {selected && (
                        <span
                          className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#f5b841] text-[#060a12]"
                          aria-hidden="true"
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={!isDirty || isSaving || cooldownSeconds > 0}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-[#e63956] px-5 py-2.5 font-mono text-xs uppercase tracking-[0.16em] text-[#f1f5f9] hover:bg-[#f4516c] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Saving…</span>
                </>
              ) : cooldownSeconds > 0 ? (
                <span>Wait {cooldownSeconds}s</span>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Guest Progress Migration Card */}
        <section
          className="flex flex-col justify-between border archival-rule bg-[#10192b] p-6 lg:col-span-5"
          aria-labelledby="guest-migration-heading"
        >
          <div>
            <div className="border-b archival-rule pb-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
                Progress Consolidation
              </p>
              <h2
                id="guest-migration-heading"
                className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]"
              >
                Guest Progress Migration
              </h2>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#a3b3c9]">
              Played earlier in this browser before signing in? Link your current guest dossier to merge unlocked cases, clues, achievements, and career XP into this account.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#64748b]">
              Merges use conservative maximum values so higher scores and tokens are always preserved. Each guest record can only be linked to one account.
            </p>

            {migrationError && (
              <div className="mt-4">
                <NoticeBanner
                  tone="error"
                  message={migrationError}
                  onDismiss={() => setMigrationError(null)}
                />
              </div>
            )}

            {migrationState && (
              <div
                role="status"
                className="mt-4 border border-[#f5b841]/35 bg-[#17233a] p-4 text-xs leading-relaxed text-[#dfd1b5]"
              >
                {migrationState.status === 'migrated' && (
                  <>
                    <p className="font-mono uppercase tracking-[0.14em] text-[#f5b841]">
                      Migration Complete
                    </p>
                    <p className="mt-1.5">
                      Guest progress merged cleanly into your investigator dossier.
                    </p>
                    {migrationState.summary && (
                      <ul className="mt-2.5 space-y-1 font-mono text-[11px] text-[#a3b3c9] tabular-nums">
                        <li>
                          XP: {migrationState.summary.xpBefore} → {migrationState.summary.xpAfter}
                        </li>
                        <li>Cases merged: {migrationState.summary.casesMerged}</li>
                        <li>Achievements added: {migrationState.summary.achievementsAdded}</li>
                        <li>
                          Active cases transferred: {migrationState.reboundSessionsCount}
                        </li>
                      </ul>
                    )}
                  </>
                )}
                {migrationState.status === 'already_linked' && (
                  <p>This browser’s guest progress is already linked to your account.</p>
                )}
                {migrationState.status === 'no_guest_data' && (
                  <p>No unlinked guest progress was found in this browser.</p>
                )}
                {migrationState.status === 'failed' && (
                  <p className="text-[#fecdd3]">
                    {migrationState.message ?? 'Guest progress could not be linked.'}
                  </p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleMigrateGuest()}
            disabled={isMigrating}
            className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center gap-2 border border-[#f5b841]/50 bg-[#1e1913] px-4 py-2.5 font-mono text-xs uppercase tracking-[0.16em] text-[#fcd37d] hover:border-[#f5b841] hover:bg-[#272017] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {isMigrating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Linking Progress…</span>
              </>
            ) : (
              <>
                <GitMerge className="h-4 w-4" aria-hidden="true" />
                <span>Link Guest Progress</span>
              </>
            )}
          </button>
        </section>
      </div>

      {/* Linked Sign-In Methods */}
      <section
        className="mt-6 border archival-rule bg-[#10192b] p-6"
        aria-labelledby="linked-methods-heading"
      >
        <div className="border-b archival-rule pb-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
            Account Security
          </p>
          <h2 id="linked-methods-heading" className="mt-1 font-serif text-2xl font-semibold text-[#f1f5f9]">
            Linked Sign-In Methods
          </h2>
        </div>

        {googleLinkNotice && (
          <div className="mt-4">
            <NoticeBanner
              tone={googleLinkNotice.tone}
              message={googleLinkNotice.message}
              onDismiss={() => setGoogleLinkNotice(null)}
            />
          </div>
        )}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 border archival-rule bg-[#0a101d] px-4 py-3.5 text-xs">
            <div>
              <p className="font-medium text-[#f1f5f9]">Email &amp; Password</p>
              <p className="mt-0.5 text-[#64748b]">
                {account.providers.includes('local') ? 'Active (scrypt protected)' : 'Not configured'}
              </p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-wider text-[#fcd37d]">
              {account.providers.includes('local') ? 'Linked' : 'Optional'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border archival-rule bg-[#0a101d] px-4 py-3.5 text-xs">
            <div>
              <p className="font-medium text-[#f1f5f9]">Google Sign-In</p>
              <p className="mt-0.5 text-[#64748b]">
                {isGoogleLinked
                  ? 'Linked to your verified Google identity'
                  : googleLinkInfo.enabled
                    ? 'Link explicitly to sign in faster'
                    : 'Awaiting server GOOGLE_CLIENT_ID setup'}
              </p>
            </div>
            {isGoogleLinked ? (
              <span className="font-mono text-[11px] uppercase tracking-wider text-[#5eead4]">
                Linked
              </span>
            ) : googleLinkInfo.enabled ? (
              <div
                className={isLinkingGoogle ? 'pointer-events-none opacity-60' : ''}
                ref={googleLinkBtnRef}
              />
            ) : (
              <span className="border border-[#f5b841]/35 bg-[#17233a] px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-[#f5b841]">
                Pending
              </span>
            )}
          </div>
        </div>
      </section>

      <PrivacyPreferencesSection
        account={account}
        onOpenPublicProfile={onOpenPublicProfile}
        onOpenAdmin={onOpenAdmin}
      />
    </div>
  );
}
