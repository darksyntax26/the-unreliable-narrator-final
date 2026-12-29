import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { ASSETS } from '../lib/assets';
import { ApiClientError } from '../lib/api';
import { audioEngine } from '../lib/audio';
import { authApi, type AuthSessionResponse } from '../lib/authApi';
import { loadGoogleIdentityScript } from '../lib/googleGis';
import {
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_USERNAME_LENGTH,
  validateDisplayNameInput,
  validateEmailInput,
  validateLoginPassword,
  validateRegistrationPassword,
  validateUsernameInput,
} from '../lib/profileValidation';
import type { AuthStatus } from '../types/game';
import { NoticeBanner } from './NoticeBanner';
import { SafeImage } from './SafeImage';
import { SlidingPillNav } from './ui';

export interface AuthPageProps {
  mode: 'login' | 'register';
  authStatus?: AuthStatus;
  initialNotice?: { tone: 'error' | 'info'; message: string } | null;
  reducedMotion?: boolean;
  onSwitchMode: (mode: 'login' | 'register') => void;
  onAuthSuccess: (response: AuthSessionResponse, mode: 'login' | 'register') => void;
  onContinueAsGuest: () => void;
}

interface FieldErrors {
  displayName?: string;
  username?: string;
  email?: string;
  password?: string;
}

export function AuthPage({
  mode,
  authStatus = 'guest',
  initialNotice = null,
  reducedMotion = false,
  onSwitchMode,
  onAuthSuccess,
  onContinueAsGuest,
}: AuthPageProps) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [migrateGuest, setMigrateGuest] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [googleProvider, setGoogleProvider] = useState<{
    loaded: boolean;
    enabled: boolean;
    clientId: string | null;
    reason: string | null;
  }>({ loaded: false, enabled: false, clientId: null, reason: null });
  const [googleBusy, setGoogleBusy] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const migrateGuestRef = useRef(migrateGuest);
  migrateGuestRef.current = migrateGuest;

  const isRegister = mode === 'register';

  useEffect(() => {
    let active = true;
    authApi
      .getProviders()
      .then((res) => {
        if (!active) return;
        setGoogleProvider({
          loaded: true,
          enabled: Boolean(res.google.enabled && res.google.clientId),
          clientId: res.google.clientId ?? null,
          reason: res.google.reason,
        });
      })
      .catch(() => {
        if (!active) return;
        setGoogleProvider({
          loaded: true,
          enabled: false,
          clientId: null,
          reason: 'provider_check_failed',
        });
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!googleProvider.enabled || !googleProvider.clientId || !googleBtnRef.current) return;
    let active = true;
    loadGoogleIdentityScript()
      .then(() => {
        if (!active || !googleBtnRef.current || !window.google?.accounts?.id) return;
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.initialize({
          client_id: googleProvider.clientId!,
          cancel_on_tap_outside: true,
          callback: (resp) => {
            if (!resp?.credential) {
              setFormError('Google sign-in was cancelled before completing verification.');
              return;
            }
            setFormError(null);
            setGoogleBusy(true);
            void authApi
              .googleSignIn({
                credential: resp.credential,
                migrateGuest: migrateGuestRef.current,
              })
              .then((res) => {
                audioEngine.playSfx('open');
                onAuthSuccess(res, res.isNewAccount ? 'register' : 'login');
              })
              .catch((err) => {
                setFormError(
                  err instanceof ApiClientError
                    ? err.message
                    : 'Unable to complete Google sign-in right now.',
                );
              })
              .finally(() => {
                setGoogleBusy(false);
              });
          },
        });
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: isRegister ? 'signup_with' : 'continue_with',
          width: Math.min(360, Math.max(240, googleBtnRef.current.clientWidth || 320)),
        });
      })
      .catch(() => {
        if (!active) return;
        setGoogleProvider((prev) => ({
          ...prev,
          enabled: false,
          reason: 'script_load_failed',
        }));
      });
    return () => {
      active = false;
    };
  }, [googleProvider.enabled, googleProvider.clientId, isRegister, onAuthSuccess]);

  useEffect(() => {
    setFieldErrors({});
    setFormError(null);
    setPassword('');
    setShowPassword(false);
  }, [mode]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  const handleTabSwitch = (nextMode: 'login' | 'register') => {
    if (nextMode === mode || isSubmitting) return;
    audioEngine.playSfx('click');
    onSwitchMode(nextMode);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || cooldownSeconds > 0) return;

    const nextErrors: FieldErrors = {};
    const emailCheck = validateEmailInput(email);
    if (!emailCheck.valid) nextErrors.email = emailCheck.reason;

    if (isRegister) {
      const displayCheck = validateDisplayNameInput(displayName);
      if (!displayCheck.valid) nextErrors.displayName = displayCheck.reason;

      const userCheck = validateUsernameInput(username);
      if (!userCheck.valid) nextErrors.username = userCheck.reason;

      const passCheck = validateRegistrationPassword(password);
      if (!passCheck.valid) nextErrors.password = passCheck.reason;

      setFieldErrors(nextErrors);
      if (Object.keys(nextErrors).length > 0 || !emailCheck.valid || !displayCheck.valid || !userCheck.valid || !passCheck.valid) {
        return;
      }

      setFormError(null);
      setIsSubmitting(true);
      try {
        const response = await authApi.register({
          email: emailCheck.value,
          password: passCheck.value,
          displayName: displayCheck.value,
          ...(userCheck.value !== null ? { username: userCheck.value } : {}),
          migrateGuest,
        });
        setPassword('');
        audioEngine.playSfx('open');
        onAuthSuccess(response, 'register');
      } catch (err) {
        if (err instanceof ApiClientError) {
          if (err.retryAfterSeconds && err.status === 429) {
            setCooldownSeconds(err.retryAfterSeconds);
          }
          if (err.code === 'EMAIL_EXISTS') {
            setFieldErrors({ email: 'An account with this email already exists.' });
          } else if (err.code === 'USERNAME_EXISTS') {
            setFieldErrors({ username: 'That username is already taken.' });
          }
          setFormError(err.message);
        } else {
          setFormError('Unable to create your account right now. Please try again.');
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const passCheck = validateLoginPassword(password);
    if (!passCheck.valid) nextErrors.password = passCheck.reason;

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !emailCheck.valid || !passCheck.valid) {
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      const response = await authApi.login({
        email: emailCheck.value,
        password: passCheck.value,
        migrateGuest,
      });
      setPassword('');
      audioEngine.playSfx('open');
      onAuthSuccess(response, 'login');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.retryAfterSeconds && err.status === 429) {
          setCooldownSeconds(err.retryAfterSeconds);
        }
        setFormError(err.message);
      } else {
        setFormError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const backdropSrc = isRegister ? ASSETS.introDeskDetail : ASSETS.introRainWindow;
  const effectiveNotice =
    initialNotice ??
    (authStatus === 'expired'
      ? {
          tone: 'info' as const,
          message: 'Your session expired. Sign in again to restore your dossier, or continue as a guest.',
        }
      : null);

  return (
    <div
      className={`mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8 ${
        reducedMotion ? '' : 'animate-fade-in'
      }`}
    >
      <div className="mb-6">
        <button
          type="button"
          onClick={() => {
            audioEngine.playSfx('click');
            onContinueAsGuest();
          }}
          className="inline-flex min-h-[44px] items-center gap-2 text-xs font-mono uppercase tracking-[0.16em] text-[#a3b3c9] hover:text-[#fcd37d] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Return to Headquarters</span>
        </button>
      </div>

      <section className="grid overflow-hidden border archival-rule bg-[#0a101d] shadow-2xl lg:grid-cols-12">
        {/* Atmospheric editorial panel */}
        <div className="relative flex min-h-[220px] flex-col justify-between overflow-hidden border-b archival-rule p-7 sm:p-9 lg:col-span-5 lg:min-h-[600px] lg:border-b-0 lg:border-r">
          <div className="absolute inset-0">
            <SafeImage
              src={backdropSrc}
              alt={isRegister ? 'Archival detective desk' : 'Rain-streaked study window'}
              fallbackLabel="Archival Division"
              className="h-full w-full object-cover object-center opacity-40"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#060a12] via-[#0d0c0b]/78 to-[#060a12]/60" />
            <div className="film-grain pointer-events-none absolute inset-0 opacity-[0.06]" />
          </div>

          <div className="relative z-10">
            <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]">
              Archival Division · Investigator Credentials
            </p>
            <h1 className="mt-3 font-serif text-4xl font-semibold tracking-tight text-[#f1f5f9] sm:text-[2.65rem] sm:leading-[1.05]">
              {isRegister ? 'Open Your Dossier' : 'Access the Archive'}
            </h1>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-[#a3b3c9]">
              {isRegister
                ? 'Create an investigator account to preserve campaign unlocks, career XP, forensic tools, and solved case records.'
                : 'Sign in to restore your verified dossier, case progress, and active investigation across sessions.'}
            </p>
          </div>

          <div className="relative z-10 mt-8 hidden border-t archival-rule pt-5 lg:block">
            <blockquote className="font-serif text-lg italic leading-snug text-[#e6dccb]">
              “Every record remembers what the witness tried to forget.”
            </blockquote>
            <div className="mt-4 flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#94a3b8]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#f5b841]" aria-hidden="true" />
              <span>HttpOnly Session Cookies · Server-Verified Identity</span>
            </div>
          </div>
        </div>

        {/* Form card */}
        <div className="bg-[#10192b] p-6 sm:p-9 lg:col-span-7 lg:p-11">
          {/* Liquid-mercury sliding pill tabs */}
          <SlidingPillNav
            items={[
              {
                id: 'login',
                label: 'Sign In',
                buttonId: 'auth-tab-login',
                icon: <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
              },
              {
                id: 'register',
                label: 'Create Account',
                buttonId: 'auth-tab-register',
                icon: <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
              },
            ]}
            activeId={isRegister ? 'register' : 'login'}
            onSelect={(next) => handleTabSwitch(next)}
            ariaLabel="Authentication mode"
            size="md"
            tone="amber"
            fullWidth
          />

          <div
            id="auth-panel"
            role="tabpanel"
            aria-labelledby={isRegister ? 'auth-tab-register' : 'auth-tab-login'}
            className="mt-6"
          >
            {effectiveNotice && (
              <NoticeBanner tone={effectiveNotice.tone} message={effectiveNotice.message} />
            )}
            {formError && (
              <NoticeBanner
                tone="error"
                message={
                  cooldownSeconds > 0
                    ? `${formError} (Retry available in ${cooldownSeconds}s.)`
                    : formError
                }
                onDismiss={() => setFormError(null)}
              />
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
              {isRegister && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="auth-display-name"
                      className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                    >
                      Display Name
                    </label>
                    <input
                      id="auth-display-name"
                      name="displayName"
                      type="text"
                      autoComplete="name"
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
                        fieldErrors.displayName ? 'auth-display-name-error' : undefined
                      }
                      placeholder="Inspector Maya Rao"
                      className="mt-1.5 min-h-[44px] w-full border archival-rule bg-[#060a12] px-3.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                    />
                    {fieldErrors.displayName && (
                      <p
                        id="auth-display-name-error"
                        role="alert"
                        className="mt-1 text-xs text-[#fda4af]"
                      >
                        {fieldErrors.displayName}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="auth-username"
                      className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                    >
                      Username <span className="text-[#64748b]">(Optional)</span>
                    </label>
                    <div className="relative mt-1.5">
                      <span
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[#64748b]"
                        aria-hidden="true"
                      >
                        @
                      </span>
                      <input
                        id="auth-username"
                        name="username"
                        type="text"
                        autoComplete="username"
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
                          fieldErrors.username ? 'auth-username-error' : 'auth-username-hint'
                        }
                        placeholder="noir_sleuth"
                        className="min-h-[44px] w-full border archival-rule bg-[#060a12] pl-7 pr-3.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                      />
                    </div>
                    {fieldErrors.username ? (
                      <p
                        id="auth-username-error"
                        role="alert"
                        className="mt-1 text-xs text-[#fda4af]"
                      >
                        {fieldErrors.username}
                      </p>
                    ) : (
                      <p id="auth-username-hint" className="mt-1 text-[11px] text-[#64748b]">
                        3–24 lowercase letters, numbers, or underscores.
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                >
                  Email Address
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                  placeholder="investigator@example.com"
                  className="mt-1.5 min-h-[44px] w-full border archival-rule bg-[#060a12] px-3.5 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                />
                {fieldErrors.email && (
                  <p id="auth-email-error" role="alert" className="mt-1 text-xs text-[#fda4af]">
                    {fieldErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block font-mono text-[11px] uppercase tracking-[0.15em] text-[#f5b841]"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    maxLength={MAX_PASSWORD_LENGTH}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) {
                        setFieldErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={
                      fieldErrors.password
                        ? 'auth-password-error'
                        : isRegister
                          ? 'auth-password-hint'
                          : undefined
                    }
                    placeholder={isRegister ? 'Minimum 8 characters' : 'Enter your password'}
                    className="min-h-[44px] w-full border archival-rule bg-[#060a12] pl-3.5 pr-12 text-sm text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#f5b841]/75 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-[#94a3b8] hover:text-[#fcd37d] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {fieldErrors.password ? (
                  <p id="auth-password-error" role="alert" className="mt-1 text-xs text-[#fda4af]">
                    {fieldErrors.password}
                  </p>
                ) : (
                  isRegister && (
                    <p id="auth-password-hint" className="mt-1 text-[11px] text-[#64748b]">
                      At least 8 characters. Protected with salted scrypt hashing server-side.
                    </p>
                  )
                )}
              </div>

              {/* Opt-in guest progress migration — strictly unchecked by default */}
              <label
                htmlFor="auth-migrate-guest"
                className="flex min-h-[44px] cursor-pointer items-start gap-3 border archival-rule bg-[#0a101d] px-3.5 py-3 text-xs leading-relaxed text-[#a3b3c9]"
              >
                <input
                  id="auth-migrate-guest"
                  name="migrateGuest"
                  type="checkbox"
                  checked={migrateGuest}
                  onChange={(e) => setMigrateGuest(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#f5b841] cursor-pointer"
                />
                <span>
                  <span className="block font-medium text-[#f1f5f9]">
                    Link my current guest progress
                  </span>
                  <span className="text-[#64748b]">
                    Optional. Leave unchecked on shared devices. Progress merges safely without overwriting higher scores or XP.
                  </span>
                </span>
              </label>

              <button
                type="submit"
                disabled={isSubmitting || cooldownSeconds > 0}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 bg-[#e63956] px-5 py-3 text-xs font-mono uppercase tracking-[0.14em] text-[#f1f5f9] hover:bg-[#f4516c] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{isRegister ? 'Creating Dossier…' : 'Verifying…'}</span>
                  </>
                ) : cooldownSeconds > 0 ? (
                  <span>Locked · Wait {cooldownSeconds}s</span>
                ) : (
                  <>
                    <span>{isRegister ? 'Create Investigator Account' : 'Sign In to Archive'}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="my-6 flex items-center gap-3">
              <div className="h-px flex-1 bg-[#cbd5e1]/12" />
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#64748b]">
                Or continue with
              </span>
              <div className="h-px flex-1 bg-[#cbd5e1]/12" />
            </div>

            {/* Google Sign-In slot (live GIS when GOOGLE_CLIENT_ID configured; honest disabled state otherwise) */}
            <div>
              {googleProvider.enabled && googleProvider.clientId ? (
                <div className="space-y-2">
                  <div
                    className={`flex min-h-[44px] items-center justify-center ${
                      googleBusy ? 'pointer-events-none opacity-60' : ''
                    }`}
                    ref={googleBtnRef}
                  />
                  {googleBusy && (
                    <p className="flex items-center justify-center gap-2 text-xs text-[#fcd37d]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Verifying Google credentials…</span>
                    </p>
                  )}
                  <p id="google-signin-note" className="text-center text-[11px] text-[#64748b]">
                    Uses Google Identity Services with strict server-side RS256 verification.
                  </p>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    aria-describedby="google-signin-note"
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 border archival-rule bg-[#0a101d]/70 px-4 py-2.5 text-sm text-[#64748b] opacity-75 cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#64748b]/40 font-serif text-xs font-semibold text-[#a3b3c9]"
                        aria-hidden="true"
                      >
                        G
                      </span>
                      <span>Continue with Google</span>
                    </span>
                    <span className="border border-[#f5b841]/35 bg-[#17233a] px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#f5b841]">
                      Coming Soon
                    </span>
                  </button>
                  <p id="google-signin-note" className="mt-1.5 text-center text-[11px] text-[#7a7164]">
                    {googleProvider.reason === 'script_load_failed' ? (
                      'Google Sign-In could not load right now. Check your network or content blocker and refresh.'
                    ) : (
                      <>
                        Google Sign-In activates automatically once{' '}
                        <code className="font-mono text-[#94a3b8]">GOOGLE_CLIENT_ID</code> is configured server-side.
                      </>
                    )}
                  </p>
                </>
              )}
            </div>

            <div className="mt-6 border-t archival-rule pt-5 text-center">
              <button
                type="button"
                onClick={() => {
                  audioEngine.playSfx('click');
                  onContinueAsGuest();
                }}
                className="min-h-[44px] px-4 text-xs font-mono uppercase tracking-[0.16em] text-[#a3b3c9] underline decoration-[#f5b841]/45 underline-offset-4 hover:text-[#fcd37d] cursor-pointer"
              >
                Continue Playing as Guest
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
