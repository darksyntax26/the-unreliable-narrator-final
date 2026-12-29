import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AccusationView } from './components/AccusationView';
import { CaseIntroPage } from './components/CaseIntroPage';
import { CinematicIntro } from './components/CinematicIntro';
import { CustomCursor, SkeletonDossier } from './components/CinematicMotion';
import { EvidenceRoomView } from './components/EvidenceRoomView';
import { HeadquartersPage } from './components/HeadquartersPage';
import { InterrogationView } from './components/InterrogationView';
import { LandingPage } from './components/LandingPage';
import { NoticeBanner } from './components/NoticeBanner';
import { SettingsModal } from './components/SettingsModal';
import { TimelineView } from './components/TimelineView';
import { TopBar } from './components/TopBar';
import { WorkspacePage } from './components/WorkspacePage';

const AccountPage = lazy(() =>
  import('./components/AccountPage').then((m) => ({ default: m.AccountPage })),
);
const ArchiveForgeView = lazy(() =>
  import('./components/ArchiveForgeView').then((m) => ({ default: m.ArchiveForgeView })),
);
const AuthPage = lazy(() =>
  import('./components/AuthPage').then((m) => ({ default: m.AuthPage })),
);
const CoopRoomModal = lazy(() =>
  import('./components/CoopRoomModal').then((m) => ({ default: m.CoopRoomModal })),
);
const CrimeSceneView = lazy(() =>
  import('./components/CrimeSceneView').then((m) => ({ default: m.CrimeSceneView })),
);
const EvidenceBoardView = lazy(() =>
  import('./components/EvidenceBoardView').then((m) => ({ default: m.EvidenceBoardView })),
);
const ResultsPage = lazy(() =>
  import('./components/ResultsPage').then((m) => ({ default: m.ResultsPage })),
);
const LeaderboardsPage = lazy(() =>
  import('./components/LeaderboardsPage').then((m) => ({ default: m.LeaderboardsPage })),
);
const FriendsPage = lazy(() =>
  import('./components/FriendsPage').then((m) => ({ default: m.FriendsPage })),
);
const MessagesPage = lazy(() =>
  import('./components/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const GlobalChatPage = lazy(() =>
  import('./components/GlobalChatPage').then((m) => ({ default: m.GlobalChatPage })),
);
const PublicProfilePage = lazy(() =>
  import('./components/PublicProfilePage').then((m) => ({ default: m.PublicProfilePage })),
);
const NotificationsPage = lazy(() =>
  import('./components/NotificationsPage').then((m) => ({ default: m.NotificationsPage })),
);
const AdminModerationPanel = lazy(() =>
  import('./components/AdminModerationPanel').then((m) => ({ default: m.AdminModerationPanel })),
);
import { socialApi, type SocialStreamSummary } from './lib/socialApi';
import { ApiClientError, gameApi } from './lib/api';
import { audioEngine } from './lib/audio';
import { musicPlayer } from './lib/music';
import { authApi, type AuthSessionResponse, type MigrateGuestResponse } from './lib/authApi';
import {
  loadPreferences,
  recordCompletedCase,
  saveNotesDraft,
  saveSkipIntroPreference,
  updatePreferences,
  type StoredPreferences,
} from './lib/preferences';
import {
  applyHash,
  buildHashForScreen,
  isCaseRoute,
  parseHash,
  resolveGuardedRoute,
  shouldClearSessionOnResumeError,
} from './lib/router';
import type {
  AccusationRationale,
  AuthStatus,
  CampaignCaseSummary,
  CaseId,
  DetectiveToolId,
  EvidenceId,
  EvidenceIntelligenceSnapshot,
  EvidenceItem,
  InterrogationMessage,
  InvestigationStateSnapshot,
  PublicAccount,
  PublicCaseInfo,
  PublicPlayerProfile,
  PublicStatement,
  RevealPayload,
  RevealedHint,
  ScannerLink,
  ScoreBreakdown,
  Screen,
  StatementId,
  WitnessId,
} from './types/game';

// Strictly non-secret boolean UX hint to distinguish an expired cookie from a brand-new guest.
const WAS_SIGNED_IN_KEY = 'un_was_signed_in';

function readWasSignedInFlag(): boolean {
  try {
    return window.localStorage.getItem(WAS_SIGNED_IN_KEY) === '1';
  } catch {
    return false;
  }
}

function setWasSignedInFlag(): void {
  try {
    window.localStorage.setItem(WAS_SIGNED_IN_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

function clearWasSignedInFlag(): void {
  try {
    window.localStorage.removeItem(WAS_SIGNED_IN_KEY);
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const initialPrefs = loadPreferences();
  const initialPrefsRef = useRef(initialPrefs);
  const initialParsedRef = useRef(
    typeof window !== 'undefined' ? parseHash(window.location.hash) : parseHash(''),
  );
  const resumeCancelledRef = useRef(false);
  const userNavigatedRef = useRef(false);
  const pendingAuthRedirectRef = useRef<'account' | 'hq' | null>(null);
  const lastKnownAccountIdRef = useRef<string | null>(null);
  const [preferences, setPreferences] = useState<StoredPreferences>(initialPrefs);
  const [screen, setScreen] = useState<Screen>(() => {
    const parsed = initialParsedRef.current;
    if (parsed.route.screen === 'cinematic') {
      if (parsed.route.isRootEmpty) {
        return initialPrefs.hasCompletedMainIntro || initialPrefs.skipIntroOnReturn
          ? 'hq'
          : 'cinematic';
      }
      return 'cinematic';
    }
    if (parsed.route.screen === 'landing') return 'landing';
    if (parsed.route.screen === 'login') return 'login';
    if (parsed.route.screen === 'register') return 'register';
    if (parsed.route.screen === 'account') return 'account';
    if (parsed.route.screen === 'leaderboards') return 'leaderboards';
    if (parsed.route.screen === 'friends') return 'friends';
    if (parsed.route.screen === 'messages') return 'messages';
    if (parsed.route.screen === 'chat') return 'chat';
    if (parsed.route.screen === 'profile') return 'profile';
    if (parsed.route.screen === 'notifications') return 'notifications';
    if (parsed.route.screen === 'admin') return 'admin';
    return 'hq';
  });
  const [socialSummary, setSocialSummary] = useState<SocialStreamSummary | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | undefined>(() =>
    initialParsedRef.current.route.screen === 'messages'
      ? initialParsedRef.current.route.conversationId
      : undefined,
  );
  const [activeProfileIdentifier, setActiveProfileIdentifier] = useState<string>(() =>
    initialParsedRef.current.route.screen === 'profile'
      ? initialParsedRef.current.route.identifier
      : '',
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [authNotice, setAuthNotice] = useState<{ tone: 'error' | 'info'; message: string } | null>(
    null,
  );

  const [campaignCases, setCampaignCases] = useState<CampaignCaseSummary[]>([]);
  const [profile, setProfile] = useState<PublicPlayerProfile | null>(null);
  const [newlyUnlockedCaseIds, setNewlyUnlockedCaseIds] = useState<CaseId[]>([]);

  // Tab-scoped session token in sessionStorage enables durable refresh resume;
  // server enforces strict ownership binding against HttpOnly un_player_token cookie.
  const [sessionId, setSessionId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem('un_active_session_id');
    } catch {
      return null;
    }
  });
  const [activeCaseId, setActiveCaseId] = useState<CaseId>('case_0427');
  const [startingCaseId, setStartingCaseId] = useState<CaseId | null>(null);
  const [caseInfo, setCaseInfo] = useState<PublicCaseInfo | null>(null);
  const [statements, setStatements] = useState<PublicStatement[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [inspectedEvidenceIds, setInspectedEvidenceIds] = useState<EvidenceId[]>([]);
  const [discoveredHotspotIds, setDiscoveredHotspotIds] = useState<string[]>([]);
  const [investigationState, setInvestigationState] = useState<InvestigationStateSnapshot | null>(null);
  const [intelligence, setIntelligence] = useState<EvidenceIntelligenceSnapshot | null>(null);
  const [isLoadingIntelligence, setIsLoadingIntelligence] = useState(false);
  const [coopOpen, setCoopOpen] = useState(false);
  const [inviteRoomCode, setInviteRoomCode] = useState('');
  const [activeEvidenceId, setActiveEvidenceId] = useState<EvidenceId>('');

  const [activeWitnessId, setActiveWitnessId] = useState<WitnessId>('');
  const [interrogationHistory, setInterrogationHistory] =
    useState<Record<WitnessId, InterrogationMessage[]>>({});

  const [flaggedLieIds, setFlaggedLieIds] = useState<StatementId[]>([]);
  const [rationales, setRationales] = useState<Partial<Record<StatementId, AccusationRationale>>>({});
  const [generalNote, setGeneralNote] = useState('');
  const [notes, setNotes] = useState<string>(initialPrefs.notesDraft);

  const [revealedHints, setRevealedHints] = useState<RevealedHint[]>([]);
  const [scannerUsed, setScannerUsed] = useState(false);
  const [scannerLinks, setScannerLinks] = useState<ScannerLink[]>([]);

  const [score, setScore] = useState<ScoreBreakdown | null>(null);
  const [reveal, setReveal] = useState<RevealPayload | null>(null);

  const [isStarting, setIsStarting] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [isRequestingHint, setIsRequestingHint] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRevealing, setIsRevealing] = useState(false);

  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  const routeStateRef = useRef({
    preferences,
    authStatus,
    accountRole: account?.role ?? null,
    sessionId,
    activeCaseId,
    caseInfo,
    evidence,
    score,
    reveal,
    activeWitnessId,
    activeEvidenceId,
  });
  routeStateRef.current = {
    preferences,
    authStatus,
    accountRole: account?.role ?? null,
    sessionId,
    activeCaseId,
    caseInfo,
    evidence,
    score,
    reveal,
    activeWitnessId,
    activeEvidenceId,
  };

  const syncScreenAndHash = useCallback(
    (
      targetScreen: Screen,
      opts?: {
        caseId?: CaseId | null;
        witnessId?: WitnessId;
        evidenceId?: EvidenceId;
        conversationId?: string;
        profileIdentifier?: string;
        mode?: 'push' | 'replace';
        scrollTop?: boolean;
      },
    ) => {
      userNavigatedRef.current = true;
      const targetCaseId = opts?.caseId ?? routeStateRef.current.activeCaseId;
      const targetWitnessId = opts?.witnessId ?? routeStateRef.current.activeWitnessId;
      const targetEvidenceId = opts?.evidenceId ?? routeStateRef.current.activeEvidenceId;
      const hash = buildHashForScreen({
        screen: targetScreen,
        caseId: targetCaseId,
        witnessId: targetWitnessId,
        evidenceId: targetEvidenceId,
        conversationId: opts?.conversationId,
        profileIdentifier: opts?.profileIdentifier,
      });
      setScreen(targetScreen);
      applyHash(hash, opts?.mode ?? 'push');
      if (opts?.scrollTop !== false) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [],
  );

  const clearActiveInvestigationState = useCallback(() => {
    resumeCancelledRef.current = true;
    try {
      window.sessionStorage.removeItem('un_active_session_id');
    } catch {
      // ignore storage errors
    }
    setSessionId(null);
    setActiveCaseId('case_0427');
    setCaseInfo(null);
    setStatements([]);
    setEvidence([]);
    setInspectedEvidenceIds([]);
    setDiscoveredHotspotIds([]);
    setInvestigationState(null);
    setIntelligence(null);
    setActiveEvidenceId('');
    setActiveWitnessId('');
    setInterrogationHistory({});
    setFlaggedLieIds([]);
    setRationales({});
    setGeneralNote('');
    setRevealedHints([]);
    setScannerUsed(false);
    setScannerLinks([]);
    setScore(null);
    setReveal(null);
    setNewlyUnlockedCaseIds([]);
  }, []);

  const refreshCampaign = useCallback(async () => {
    try {
      const res = await gameApi.getCases();
      setCampaignCases(res.cases);
      setProfile(res.profile);
    } catch {
      // non-blocking
    }
  }, []);

  const applyResumePayload = useCallback(
    (
      res: Awaited<ReturnType<typeof gameApi.resumeSession>>,
      storedSessionId: string,
      opts?: { applyRoute?: boolean; routeParsed?: ReturnType<typeof parseHash>; authStatus?: AuthStatus },
    ) => {
      const fallbackWitnessId = res.caseInfo.witnesses[0]?.id ?? '';
      const fallbackEvidenceId = res.evidence[0]?.id ?? '';

      setSessionId(storedSessionId);
      setActiveCaseId(res.caseId);
      setCaseInfo(res.caseInfo);
      setStatements(res.statements);
      setEvidence(res.evidence);
      setInspectedEvidenceIds(res.inspectedEvidenceIds);
      setInterrogationHistory(res.interrogationHistory);
      setRevealedHints(res.revealedHints);
      setScannerUsed(res.scannerUsed);
      setScannerLinks(res.scannerLinks);
      setFlaggedLieIds(res.submittedLieIds);
      setRationales(res.submittedRationales);
      setGeneralNote(res.generalNote);
      setScore(res.score);
      setReveal(res.reveal);
      setInvestigationState(res.investigationState ?? null);
      setDiscoveredHotspotIds(res.investigationState?.inspectedHotspotIds ?? []);
      setProfile(res.profile);
      setAiConfigured(res.aiConfigured);
      if (res.aiNotice) {
        setInfoNotice(res.aiNotice);
      }

      if (!opts?.applyRoute || !opts.routeParsed) {
        setActiveWitnessId(fallbackWitnessId);
        setActiveEvidenceId(fallbackEvidenceId);
        return;
      }

      const initialParsed = opts.routeParsed;
      const effectiveAuthStatus = opts.authStatus ?? routeStateRef.current.authStatus;

      if (isCaseRoute(initialParsed.route)) {
        const resolved = resolveGuardedRoute({
          route: initialParsed.route,
          routeValid: initialParsed.valid,
          preferences: routeStateRef.current.preferences,
          authStatus: effectiveAuthStatus,
          hasActiveSession: true,
          activeCaseId: res.caseId,
          caseInfo: res.caseInfo,
          evidence: res.evidence,
          hasScore: Boolean(res.score),
          hasReveal: Boolean(res.reveal),
          activeWitnessId: fallbackWitnessId,
          activeEvidenceId: fallbackEvidenceId,
        });
        setActiveWitnessId(resolved.witnessId ?? fallbackWitnessId);
        setActiveEvidenceId(resolved.evidenceId ?? fallbackEvidenceId);
        setScreen(resolved.screen);
        applyHash(resolved.canonicalHash, 'replace');
      } else if (
        initialParsed.route.screen === 'cinematic' &&
        initialParsed.route.isRootEmpty
      ) {
        const landingScreen: Screen =
          res.phase === 'revealed' && res.reveal ? 'results' : 'workspace';
        setActiveWitnessId(fallbackWitnessId);
        setActiveEvidenceId(fallbackEvidenceId);
        setScreen(landingScreen);
        applyHash(
          buildHashForScreen({ screen: landingScreen, caseId: res.caseId }),
          'replace',
        );
      } else {
        const resolved = resolveGuardedRoute({
          route: initialParsed.route,
          routeValid: initialParsed.valid,
          preferences: routeStateRef.current.preferences,
          authStatus: effectiveAuthStatus,
          hasActiveSession: true,
          activeCaseId: res.caseId,
          caseInfo: res.caseInfo,
          evidence: res.evidence,
          hasScore: Boolean(res.score),
          hasReveal: Boolean(res.reveal),
          activeWitnessId: fallbackWitnessId,
          activeEvidenceId: fallbackEvidenceId,
        });
        setActiveWitnessId(fallbackWitnessId);
        setActiveEvidenceId(fallbackEvidenceId);
        setScreen(resolved.screen);
        applyHash(resolved.canonicalHash, 'replace');
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    gameApi
      .getHealth()
      .then((res) => {
        if (active) setAiConfigured(res.aiConfigured);
      })
      .catch(() => {
        if (active) setAiConfigured(false);
      });

    const initialParsed = initialParsedRef.current;

    const boot = async () => {
      // 1. Resolve authentication status BEFORE authenticated campaign/session requests.
      let resolvedAuthStatus: AuthStatus = 'guest';
      try {
        const me = await authApi.getMe();
        if (!active) return;
        resolvedAuthStatus = 'authenticated';
        lastKnownAccountIdRef.current = me.account.id;
        setAccount(me.account);
        setProfile(me.profile);
        setAuthStatus('authenticated');
        setWasSignedInFlag();
      } catch (err) {
        if (!active) return;
        const status = err instanceof ApiClientError ? err.status : 0;
        if (status === 401) {
          // 401 from GET /api/auth/me is a normal guest state (or expired prior session).
          // Do NOT erase active investigation state here; resumeSession owns that decision.
          const wasSignedIn = readWasSignedInFlag();
          clearWasSignedInFlag();
          lastKnownAccountIdRef.current = null;
          setAccount(null);
          resolvedAuthStatus = wasSignedIn ? 'expired' : 'guest';
          setAuthStatus(resolvedAuthStatus);
          if (wasSignedIn) {
            setAuthNotice({
              tone: 'info',
              message:
                'Your previous session expired. Sign in again to restore your dossier, or continue as a guest.',
            });
          }
        } else {
          // Temporary network/429/5xx failure: never treat as expired auth or clear storage.
          resolvedAuthStatus = 'error';
          setAuthStatus('error');
          setErrorNotice(
            'Unable to verify your account status right now. Your progress is safe—please refresh in a moment.',
          );
        }
      }

      if (!active) return;

      // 2. Apply auth route guards if the user has not manually navigated during boot.
      if (!userNavigatedRef.current) {
        if (initialParsed.route.screen === 'account' && resolvedAuthStatus !== 'authenticated') {
          pendingAuthRedirectRef.current = 'account';
          setScreen('login');
          applyHash('#/login', 'replace');
        } else if (
          (initialParsed.route.screen === 'login' || initialParsed.route.screen === 'register') &&
          resolvedAuthStatus === 'authenticated'
        ) {
          setScreen('account');
          applyHash('#/account', 'replace');
        }
      }

      // 3. Load campaign dossiers (non-blocking).
      gameApi
        .getCases()
        .then((res) => {
          if (!active) return;
          setCampaignCases(res.cases);
          setProfile(res.profile);
        })
        .catch(() => {
          // non-blocking
        });

      // 4. Restore active investigation session durably if a tab token is present.
      let storedSessionId: string | null = null;
      try {
        storedSessionId = window.sessionStorage.getItem('un_active_session_id');
      } catch {
        storedSessionId = null;
      }

      if (storedSessionId) {
        try {
          const res = await gameApi.resumeSession(storedSessionId);
          if (!active || resumeCancelledRef.current) return;
          applyResumePayload(res, storedSessionId, {
            applyRoute: !userNavigatedRef.current,
            routeParsed: initialParsed,
            authStatus: resolvedAuthStatus,
          });
        } catch (err) {
          if (!active || resumeCancelledRef.current) return;
          const status = err instanceof ApiClientError ? err.status : 0;
          if (shouldClearSessionOnResumeError(status)) {
            try {
              window.sessionStorage.removeItem('un_active_session_id');
            } catch {
              // ignore storage errors
            }
            setSessionId(null);
            if (!userNavigatedRef.current && (isCaseRoute(initialParsed.route) || !initialParsed.valid)) {
              setScreen('hq');
              applyHash('#/hq', 'replace');
            }
          } else {
            // Transient network or 5xx failure: preserve valid session token cleanly.
            setErrorNotice(
              'Unable to resume your active case right now. Your progress is safe—please refresh in a moment.',
            );
            if (!userNavigatedRef.current && isCaseRoute(initialParsed.route)) {
              setScreen('hq');
            }
          }
        }
      } else if (!userNavigatedRef.current) {
        if (isCaseRoute(initialParsed.route) || !initialParsed.valid) {
          // Never auto-start a case from an arbitrary deep link.
          setScreen('hq');
          applyHash('#/hq', 'replace');
        } else if (
          initialParsed.route.screen === 'cinematic' &&
          initialParsed.route.isRootEmpty
        ) {
          const initialScreen: Screen =
            initialPrefsRef.current.hasCompletedMainIntro ||
            initialPrefsRef.current.skipIntroOnReturn
              ? 'hq'
              : 'cinematic';
          applyHash(buildHashForScreen({ screen: initialScreen }), 'replace');
        }
      }
    };

    void boot();

    const initialRoomMatch = window.location.hash.match(/[?&]room=([A-Za-z2-9]{6})(?:&|$)/);
    if (initialRoomMatch) {
      setInviteRoomCode(initialRoomMatch[1].toUpperCase());
      setCoopOpen(true);
    }
    if (initialParsed.route.screen === 'hq' && initialParsed.route.roomCode) {
      setInviteRoomCode(initialParsed.route.roomCode);
      setCoopOpen(true);
    }

    return () => {
      active = false;
    };
  }, [applyResumePayload]);

  const refreshSocialSummary = useCallback(async () => {
    if (authStatus !== 'authenticated' || !account) {
      setSocialSummary(null);
      return;
    }
    try {
      const summary = await socialApi.getSummary();
      setSocialSummary(summary);
    } catch {
      // non-blocking
    }
  }, [authStatus, account]);

  // Real-time social summary stream (SSE with graceful polling fallback across instances).
  useEffect(() => {
    if (authStatus !== 'authenticated' || !account) {
      setSocialSummary(null);
      return;
    }
    void refreshSocialSummary();
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/social/stream');
      es.addEventListener('summary', (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as SocialStreamSummary;
          setSocialSummary(parsed);
        } catch {
          // ignore malformed heartbeat
        }
      });
    } catch {
      // fall through to polling
    }
    const poll = window.setInterval(() => {
      void refreshSocialSummary();
    }, 15_000);
    return () => {
      es?.close();
      window.clearInterval(poll);
    };
  }, [authStatus, account, refreshSocialSummary]);

  // Single root-level autoplay unlock for the continuous background soundtrack.
  // Plays once across all screens and multiplayer rooms without restarting or duplicating.
  useEffect(() => {
    audioEngine.setMusicSoundtrackActive(true);
    const unlockOnce = () => {
      musicPlayer.handleFirstInteraction();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  useEffect(() => {
    const onHashChange = () => {
      userNavigatedRef.current = true;
      const parsed = parseHash(window.location.hash);
      const current = routeStateRef.current;

      if (!isCaseRoute(parsed.route)) {
        resumeCancelledRef.current = true;
      }

      const resolved = resolveGuardedRoute({
        route: parsed.route,
        routeValid: parsed.valid,
        preferences: current.preferences,
        authStatus: current.authStatus,
        accountRole: current.accountRole,
        hasActiveSession: Boolean(current.sessionId && current.caseInfo),
        activeCaseId: current.caseInfo ? current.activeCaseId : null,
        caseInfo: current.caseInfo,
        evidence: current.evidence,
        hasScore: Boolean(current.score),
        hasReveal: Boolean(current.reveal),
        activeWitnessId: current.activeWitnessId,
        activeEvidenceId: current.activeEvidenceId,
      });

      if (resolved.reason === 'auth_required') {
        pendingAuthRedirectRef.current = 'account';
        if (current.authStatus === 'guest') {
          setAuthNotice(null);
        }
      }
      if (resolved.witnessId) {
        setActiveWitnessId(resolved.witnessId);
      }
      if (resolved.evidenceId) {
        setActiveEvidenceId(resolved.evidenceId);
      }
      if (resolved.screen === 'messages') {
        setActiveConversationId(resolved.conversationId);
      }
      if (resolved.screen === 'profile' && resolved.profileIdentifier) {
        setActiveProfileIdentifier(resolved.profileIdentifier);
      }
      if (resolved.roomCode) {
        setInviteRoomCode(resolved.roomCode);
        setCoopOpen(true);
      }
      const roomMatch = window.location.hash.match(/[?&]room=([A-Za-z2-9]{6})(?:&|$)/);
      if (roomMatch) {
        setInviteRoomCode(roomMatch[1].toUpperCase());
        setCoopOpen(true);
      }
      setErrorNotice(null);
      setScreen(resolved.screen);
      if (resolved.redirected) {
        applyHash(resolved.canonicalHash, 'replace');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handleToggleSkipIntro = useCallback((next: boolean) => {
    setPreferences(saveSkipIntroPreference(next));
  }, []);

  const handleToggleVoiceOver = useCallback((next: boolean) => {
    setPreferences(updatePreferences({ voiceOverEnabled: next }));
  }, []);

  const handleToggleReducedMotion = useCallback((next: boolean) => {
    setPreferences(updatePreferences({ reducedMotionOverride: next }));
  }, []);

  const handleEnterHqFromIntro = useCallback(
    (persistSkip = false) => {
      resumeCancelledRef.current = true;
      setPreferences(
        updatePreferences({
          hasCompletedMainIntro: true,
          ...(persistSkip ? { skipIntroOnReturn: true } : {}),
        }),
      );
      setErrorNotice(null);
      void refreshCampaign();
      syncScreenAndHash('hq');
    },
    [refreshCampaign, syncScreenAndHash],
  );

  const handleNotesChange = useCallback((next: string) => {
    setNotes(next);
    saveNotesDraft(next);
  }, []);

  const handleStartCase = useCallback(
    async (targetCaseId: CaseId = 'case_0427') => {
      if (isStarting) return;
      resumeCancelledRef.current = true;
      setIsStarting(true);
      setStartingCaseId(targetCaseId);
      setErrorNotice(null);
      setInfoNotice(null);

      try {
        const started = await gameApi.startCase(targetCaseId);
        const emptyHistory: Record<WitnessId, InterrogationMessage[]> = {};
        for (const w of started.caseInfo.witnesses) {
          emptyHistory[w.id] = [];
        }

        setSessionId(started.sessionId);
        try {
          window.sessionStorage.setItem('un_active_session_id', started.sessionId);
        } catch {
          // ignore storage errors
        }
        setActiveCaseId(started.caseId);
        setCaseInfo(started.caseInfo);
        setStatements(started.statements);
        setAiConfigured(started.aiConfigured);
        setProfile(started.profile);
        setFlaggedLieIds([]);
        setRationales({});
        setGeneralNote('');
        setRevealedHints([]);
        setScannerUsed(false);
        setScannerLinks([]);
        setScore(null);
        setReveal(null);
        setInterrogationHistory(emptyHistory);
        setInspectedEvidenceIds([]);
        setDiscoveredHotspotIds([]);
        setInvestigationState(started.investigationState ?? null);
        setActiveWitnessId(started.caseInfo.witnesses[0]?.id ?? '');
        setNewlyUnlockedCaseIds([]);

        if (started.aiNotice) {
          setInfoNotice(started.aiNotice);
        }

        const evRes = await gameApi.getEvidence(started.sessionId);
        setEvidence(evRes.evidence);
        setInspectedEvidenceIds(evRes.inspectedEvidenceIds);
        setActiveEvidenceId(evRes.evidence[0]?.id ?? '');

        // Sync routeStateRef before mutating window.location.hash so hashchange cannot
        // evaluate stale session/caseInfo state and bounce back to #/hq.
        routeStateRef.current = {
          ...routeStateRef.current,
          sessionId: started.sessionId,
          activeCaseId: started.caseId,
          caseInfo: started.caseInfo,
          evidence: evRes.evidence,
          score: null,
          reveal: null,
          activeWitnessId: started.caseInfo.witnesses[0]?.id ?? '',
          activeEvidenceId: evRes.evidence[0]?.id ?? '',
        };
        syncScreenAndHash('intro', { caseId: started.caseId });
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to start a new investigation. Please try again.';
        setErrorNotice(msg);
      } finally {
        setIsStarting(false);
        setStartingCaseId(null);
      }
    },
    [isStarting],
  );

  const handleToggleFlag = useCallback(
    (id: StatementId) => {
      if (score) return;
      setFlaggedLieIds((prev) => {
        if (prev.includes(id)) {
          setRationales((prevRationales) => {
            if (!(id in prevRationales)) return prevRationales;
            const next = { ...prevRationales };
            delete next[id];
            return next;
          });
          return prev.filter((item) => item !== id);
        }
        if (prev.length >= 3) {
          return prev;
        }
        return [...prev, id];
      });
    },
    [score],
  );

  const handleUpdateRationale = useCallback((id: StatementId, next: AccusationRationale) => {
    setRationales((prev) => ({ ...prev, [id]: next }));
  }, []);

  const handleBoardLink = useCallback(
    (statementId: StatementId, evidenceId: EvidenceId | '') => {
      setRationales((prev) => ({
        ...prev,
        [statementId]: {
          evidenceId,
          explanation: prev[statementId]?.explanation ?? '',
        },
      }));
    },
    [],
  );

  const handleDiscoverHotspot = useCallback(
    async (hotspotId: string, evidenceId: EvidenceId) => {
      setDiscoveredHotspotIds((prev) => (prev.includes(hotspotId) ? prev : [...prev, hotspotId]));
      if (!sessionId) return;
      try {
        const res = await gameApi.getEvidence(sessionId, evidenceId);
        setEvidence(res.evidence);
        setInspectedEvidenceIds(res.inspectedEvidenceIds);
      } catch {
        // non-blocking log sync
      }
    },
    [sessionId],
  );

  const handleVisitLocation = useCallback(
    async (locationId: string) => {
      if (!sessionId) return;
      try {
        const res = await gameApi.visitLocation(sessionId, locationId);
        setInvestigationState(res.investigationState);
        setProfile(res.profile);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorNotice(err.message);
        }
      }
    },
    [sessionId],
  );

  const handleInspectHotspot = useCallback(
    async (hotspotId: string, toolId?: DetectiveToolId) => {
      if (!sessionId) return { ok: false, message: 'No active session.' };
      try {
        const res = await gameApi.inspectHotspot(sessionId, { hotspotId, toolId });
        setInvestigationState(res.investigationState);
        setProfile(res.profile);
        setInspectedEvidenceIds(res.inspectedEvidenceIds);
        setDiscoveredHotspotIds((prev) => (prev.includes(hotspotId) ? prev : [...prev, hotspotId]));
        if (res.unlockedLocationIds.length > 0) {
          audioEngine.playSfx('unlock');
        }
        return {
          ok: true,
          message: res.message,
          hiddenDetail: res.hiddenDetail,
          linkedEvidenceId: res.linkedEvidenceId,
          xpAwarded: res.xpAwarded,
        };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : 'Could not inspect this object.';
        return { ok: false, message };
      }
    },
    [sessionId],
  );

  const handleDiscoverClue = useCallback(
    async (clueId: string, toolId?: DetectiveToolId) => {
      if (!sessionId) return { ok: false, message: 'No active session.' };
      try {
        const res = await gameApi.discoverClue(sessionId, { clueId, toolId, state: 'collected' });
        setInvestigationState(res.investigationState);
        setProfile(res.profile);
        setInspectedEvidenceIds(res.inspectedEvidenceIds);
        if (res.unlockedLocationIds.length > 0) {
          audioEngine.playSfx('unlock');
        }
        return {
          ok: true,
          message: res.message,
          revealDetail: res.revealDetail,
          xpAwarded: res.xpAwarded,
        };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : 'Could not log discovery.';
        return { ok: false, message };
      }
    },
    [sessionId],
  );

  const refreshIntelligence = useCallback(async () => {
    if (!sessionId) return;
    setIsLoadingIntelligence(true);
    try {
      const res = await gameApi.getIntelligence(sessionId);
      setIntelligence(res.intelligence);
    } catch {
      // Non-blocking: core investigation continues normally if intelligence fails temporarily.
    } finally {
      setIsLoadingIntelligence(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if ((screen === 'archive' || screen === 'board') && sessionId && caseInfo) {
      void refreshIntelligence();
    }
  }, [screen, sessionId, caseInfo, refreshIntelligence]);

  const handleCombineClues = useCallback(
    async (clueA: string, clueB: string) => {
      if (!sessionId) return { ok: false, message: 'No active session.' };
      try {
        const res = await gameApi.combineClues(sessionId, clueA, clueB);
        setInvestigationState(res.investigationState);
        setProfile(res.profile);
        return { ok: true, message: res.message, xpAwarded: res.xpAwarded };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : 'Could not combine clues.';
        return { ok: false, message };
      }
    },
    [sessionId],
  );

  const handleSolvePuzzle = useCallback(
    async (payload: { puzzleId: string; selection?: string[]; orderedIds?: string[]; choice?: string }) => {
      if (!sessionId) return { ok: false, solved: false, message: 'No active session.' };
      try {
        const res = await gameApi.solvePuzzle(sessionId, payload);
        setInvestigationState(res.investigationState);
        setProfile(res.profile);
        return { ok: true, solved: res.solved, message: res.message, xpAwarded: res.xpAwarded };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : 'That does not align yet.';
        return { ok: false, solved: false, message };
      }
    },
    [sessionId],
  );

  const handleOpenEvidence = useCallback(
    async (id?: EvidenceId) => {
      const targetId = id ?? activeEvidenceId ?? evidence[0]?.id ?? '';
      if (targetId) {
        setActiveEvidenceId(targetId);
      }
      syncScreenAndHash('evidence', {
        caseId: activeCaseId,
        evidenceId: targetId || undefined,
      });

      if (!sessionId) return;
      try {
        const res = await gameApi.getEvidence(sessionId, targetId || undefined);
        setEvidence(res.evidence);
        setInspectedEvidenceIds(res.inspectedEvidenceIds);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorNotice(err.message);
        }
      }
    },
    [activeCaseId, activeEvidenceId, evidence, sessionId, syncScreenAndHash],
  );

  const handleOpenWitness = useCallback(
    (id: WitnessId) => {
      setActiveWitnessId(id);
      syncScreenAndHash('interrogation', { caseId: activeCaseId, witnessId: id });
    },
    [activeCaseId, syncScreenAndHash],
  );

  const handleSelectWitness = useCallback(
    (id: WitnessId) => {
      setActiveWitnessId(id);
      applyHash(
        buildHashForScreen({
          screen: 'interrogation',
          caseId: activeCaseId,
          witnessId: id,
        }),
        'push',
      );
    },
    [activeCaseId],
  );

  const handleAskQuestion = useCallback(
    async (witnessId: WitnessId, question: string, evidenceId?: EvidenceId): Promise<boolean> => {
      if (!sessionId) {
        setErrorNotice('No active investigation session. Start a case first.');
        return false;
      }

      setIsAsking(true);
      setErrorNotice(null);

      try {
        const res = await gameApi.askWitness(sessionId, witnessId, question, evidenceId);
        setInterrogationHistory((prev) => ({
          ...prev,
          [witnessId]: res.history,
        }));
        if (res.aiNotice) {
          setInfoNotice(res.aiNotice);
        }
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to reach the witness right now. Please try again.';
        setErrorNotice(msg);
        return false;
      } finally {
        setIsAsking(false);
      }
    },
    [sessionId],
  );

  const handleRetryQuestion = useCallback(
    async (witnessId: WitnessId, question: string, evidenceId?: EvidenceId): Promise<boolean> => {
      if (!sessionId) return false;
      setIsAsking(true);
      setErrorNotice(null);

      try {
        const res = await gameApi.retryWitnessQuestion(sessionId, witnessId, question, evidenceId);
        setInterrogationHistory((prev) => ({
          ...prev,
          [witnessId]: res.history,
        }));
        setProfile((prev) => (prev ? { ...prev, inventory: res.inventory } : prev));
        if (res.aiNotice) {
          setInfoNotice(res.aiNotice);
        }
        return true;
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to press the witness right now.';
        setErrorNotice(msg);
        return false;
      } finally {
        setIsAsking(false);
      }
    },
    [sessionId],
  );

  const handleRequestHint = useCallback(
    async (statementId?: StatementId) => {
      if (!sessionId || isRequestingHint) return;
      setIsRequestingHint(true);
      setErrorNotice(null);

      try {
        const res = await gameApi.requestHint(sessionId, statementId);
        setRevealedHints(res.revealedHints);
        setProfile((prev) => (prev ? { ...prev, inventory: res.inventory } : prev));
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to retrieve a hint right now.';
        setErrorNotice(msg);
      } finally {
        setIsRequestingHint(false);
      }
    },
    [sessionId, isRequestingHint],
  );

  const handleRunScanner = useCallback(async () => {
    if (!sessionId || isScanning) return;
    setIsScanning(true);
    setErrorNotice(null);

    try {
      const res = await gameApi.runScanner(sessionId);
      setScannerUsed(true);
      setScannerLinks(res.links);
      setProfile((prev) => (prev ? { ...prev, inventory: res.inventory } : prev));
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to run Evidence Scanner right now.';
      setErrorNotice(msg);
    } finally {
      setIsScanning(false);
    }
  }, [sessionId, isScanning]);

  const handleSubmitAccusation = useCallback(async () => {
    if (!sessionId || isSubmitting) return;
    setIsSubmitting(true);
    setErrorNotice(null);
    audioEngine.playSfx('stamp');

    try {
      const filteredRationales: Partial<Record<StatementId, AccusationRationale>> = {};
      for (const id of flaggedLieIds) {
        if (rationales[id]) {
          filteredRationales[id] = rationales[id];
        }
      }
      const res = await gameApi.submitAccusation(sessionId, {
        selectedLieIds: flaggedLieIds,
        rationaleByStatement: filteredRationales,
        generalNote,
      });
      setScore(res.score);
      if (res.aiNotice) {
        setInfoNotice(res.aiNotice);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not evaluate your accusation. Please try again.';
      setErrorNotice(msg);
    } finally {
      setIsSubmitting(false);
    }
  }, [sessionId, isSubmitting, flaggedLieIds, rationales, generalNote]);

  const handleRevealConfession = useCallback(async () => {
    if (!sessionId || isRevealing) return;
    setIsRevealing(true);
    setErrorNotice(null);

    try {
      const payload = await gameApi.revealCase(sessionId);
      setReveal(payload);
      setScore(payload.score);
      if (payload.rewards) {
        setProfile(payload.rewards.updatedProfile);
        if (payload.rewards.newlyUnlockedCaseIds.length > 0) {
          setNewlyUnlockedCaseIds(payload.rewards.newlyUnlockedCaseIds);
          audioEngine.playSfx('unlock');
        } else if (payload.rewards.passed) {
          audioEngine.playSfx('victory');
        }
      }
      void refreshCampaign();

      const updatedPrefs = recordCompletedCase({
        caseNumber: payload.caseNumber,
        caseTitle: payload.caseTitle,
        score: payload.score.totalScore,
        maxScore: payload.score.maxPossibleScore,
        liesIdentified: payload.score.liesIdentified,
        rankTitle: payload.score.rankTitle,
        completedAt: new Date().toISOString(),
      });
      setPreferences(updatedPrefs);
      // Sync routeStateRef before mutating window.location.hash so hashchange sees
      // reveal/score immediately instead of redirecting back to #/case/:id/accusation.
      routeStateRef.current = {
        ...routeStateRef.current,
        reveal: payload,
        score: payload.score,
      };
      syncScreenAndHash('results', { caseId: activeCaseId });
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to unseal the confession right now. Please try again.';
      setErrorNotice(msg);
    } finally {
      setIsRevealing(false);
    }
  }, [activeCaseId, sessionId, isRevealing, refreshCampaign, syncScreenAndHash]);

  const handleAuthSuccess = useCallback(
    (response: AuthSessionResponse, mode: 'login' | 'register') => {
      const previousAccountId = lastKnownAccountIdRef.current;
      const switchedAccounts = Boolean(previousAccountId && previousAccountId !== response.account.id);
      const reboundActiveSession =
        !switchedAccounts &&
        Boolean(
          response.migration.migrated &&
            response.migration.reboundSessionsCount > 0 &&
            sessionId,
        );

      lastKnownAccountIdRef.current = response.account.id;
      setAccount(response.account);
      setProfile(response.profile);
      setAuthStatus('authenticated');
      setWasSignedInFlag();
      setErrorNotice(null);

      if (response.migration.status === 'migrated' && response.migration.summary) {
        const s = response.migration.summary;
        setAuthNotice({
          tone: 'info',
          message: `Guest progress merged (${s.xpBefore} → ${s.xpAfter} XP, ${s.casesMerged} case record(s), ${response.migration.reboundSessionsCount} active case(s) transferred).`,
        });
      } else if (response.migration.status === 'already_linked') {
        setAuthNotice({
          tone: 'info',
          message: 'Signed in. Your guest progress was already linked to this account.',
        });
      } else if (response.migration.status === 'no_guest_data') {
        setAuthNotice({
          tone: 'info',
          message:
            mode === 'register'
              ? 'Account created. No unlinked guest progress was found in this browser.'
              : 'Signed in. No unlinked guest progress was found in this browser.',
        });
      } else if (response.migration.status === 'failed') {
        setAuthNotice({
          tone: 'error',
          message:
            response.migration.message ??
            'Your account is signed in, but guest progress could not be linked.',
        });
      } else {
        setAuthNotice(null);
      }

      if (!reboundActiveSession) {
        clearActiveInvestigationState();
      } else if (sessionId) {
        void gameApi
          .resumeSession(sessionId)
          .then((res) => applyResumePayload(res, sessionId, { applyRoute: false }))
          .catch(() => {
            // Leave session token intact on transient error; user can resume manually.
          });
      }

      void refreshCampaign();

      // Safe internal post-login redirect only; never auto-start a case.
      const safeTarget =
        pendingAuthRedirectRef.current === 'hq' || pendingAuthRedirectRef.current === 'account'
          ? pendingAuthRedirectRef.current
          : 'account';
      pendingAuthRedirectRef.current = null;
      routeStateRef.current = {
        ...routeStateRef.current,
        authStatus: 'authenticated',
      };
      syncScreenAndHash(safeTarget, { mode: 'replace' });
    },
    [applyResumePayload, clearActiveInvestigationState, refreshCampaign, sessionId, syncScreenAndHash],
  );

  const handleAccountUpdated = useCallback((updatedAccount: PublicAccount) => {
    setAccount(updatedAccount);
  }, []);

  const handleMigrationComplete = useCallback(
    (result: MigrateGuestResponse) => {
      setProfile(result.profile);
      void refreshCampaign();
      if (result.migrated && result.reboundSessionsCount > 0 && sessionId) {
        void gameApi
          .resumeSession(sessionId)
          .then((res) => applyResumePayload(res, sessionId, { applyRoute: false }))
          .catch(() => {
            // Preserve rebound session handle on transient errors.
          });
      }
    },
    [applyResumePayload, refreshCampaign, sessionId],
  );

  const handleLoggedOut = useCallback(() => {
    clearWasSignedInFlag();
    lastKnownAccountIdRef.current = null;
    pendingAuthRedirectRef.current = null;
    setAccount(null);
    setAuthStatus('guest');
    clearActiveInvestigationState();
    setAuthNotice({
      tone: 'info',
      message: 'Signed out. You can continue playing in guest mode anytime.',
    });
    void refreshCampaign();
    syncScreenAndHash('hq', { mode: 'replace' });
  }, [clearActiveInvestigationState, refreshCampaign, syncScreenAndHash]);

  const handleAuthExpired = useCallback(() => {
    clearWasSignedInFlag();
    lastKnownAccountIdRef.current = null;
    pendingAuthRedirectRef.current = 'account';
    setAccount(null);
    setAuthStatus('expired');
    // Preserve active investigation state — a 401 from an auth endpoint must not wipe it.
    setAuthNotice({
      tone: 'info',
      message: 'Your session expired. Sign in again to restore your dossier, or continue as a guest.',
    });
    syncScreenAndHash('login', { mode: 'replace' });
  }, [syncScreenAndHash]);

  const handleNavigate = useCallback(
    (target: Screen) => {
      if (target === 'hq') {
        resumeCancelledRef.current = true;
        void refreshCampaign();
        setErrorNotice(null);
        syncScreenAndHash('hq');
        return;
      }
      if (target === 'cinematic' || target === 'landing') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        syncScreenAndHash(target);
        return;
      }
      if (target === 'account') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        if (authStatus === 'authenticated' || authStatus === 'loading') {
          syncScreenAndHash('account');
        } else {
          pendingAuthRedirectRef.current = 'account';
          if (authStatus === 'guest') {
            setAuthNotice(null);
          }
          syncScreenAndHash('login');
        }
        return;
      }
      if (target === 'login' || target === 'register') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        if (authStatus === 'authenticated') {
          syncScreenAndHash('account');
        } else {
          syncScreenAndHash(target);
        }
        return;
      }
      if (target === 'leaderboards' || target === 'chat') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        syncScreenAndHash(target);
        return;
      }
      if (target === 'friends' || target === 'messages' || target === 'notifications') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        if (authStatus === 'authenticated' || authStatus === 'loading') {
          if (target === 'messages') setActiveConversationId(undefined);
          syncScreenAndHash(target);
        } else {
          pendingAuthRedirectRef.current = 'hq';
          syncScreenAndHash('login');
        }
        return;
      }
      if (target === 'admin') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        if (authStatus === 'authenticated' && account?.role === 'admin') {
          syncScreenAndHash('admin');
        } else {
          syncScreenAndHash('hq');
        }
        return;
      }
      if (target === 'profile') {
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        if (activeProfileIdentifier) {
          syncScreenAndHash('profile', { profileIdentifier: activeProfileIdentifier });
        } else {
          syncScreenAndHash('leaderboards');
        }
        return;
      }
      if (!sessionId || !caseInfo) {
        // Never auto-start a case from route navigation without an active session.
        resumeCancelledRef.current = true;
        setErrorNotice(null);
        syncScreenAndHash('hq', { mode: 'replace' });
        return;
      }
      if (target === 'evidence') {
        void handleOpenEvidence();
        return;
      }
      if (target === 'interrogation') {
        const targetWitness = activeWitnessId || caseInfo.witnesses[0]?.id || '';
        setActiveWitnessId(targetWitness);
        setErrorNotice(null);
        syncScreenAndHash('interrogation', {
          caseId: activeCaseId,
          witnessId: targetWitness || undefined,
        });
        return;
      }
      if (target === 'results' && !reveal && score) {
        void handleRevealConfession();
        return;
      }
      setErrorNotice(null);
      syncScreenAndHash(target, { caseId: activeCaseId });
    },
    [
      activeCaseId,
      activeWitnessId,
      authStatus,
      caseInfo,
      sessionId,
      reveal,
      score,
      refreshCampaign,
      handleOpenEvidence,
      handleRevealConfession,
      syncScreenAndHash,
    ],
  );

  // Full-screen cinematic introduction (no TopBar chrome)
  if (screen === 'cinematic') {
    return (
      <CinematicIntro
        skipIntroOnReturn={preferences.skipIntroOnReturn}
        voiceOverEnabled={preferences.voiceOverEnabled}
        reducedMotionOverride={preferences.reducedMotionOverride}
        onToggleSkipOnReturn={handleToggleSkipIntro}
        onToggleVoiceOver={handleToggleVoiceOver}
        onEnterHq={() => handleEnterHqFromIntro(false)}
        onSkip={() => handleEnterHqFromIntro(true)}
        onQuickStartV1={() => {
          setPreferences(updatePreferences({ hasCompletedMainIntro: true }));
          void handleStartCase('case_0427');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0e0d0c] text-[#f0eae0] flex flex-col">
      <CustomCursor disabled={preferences.reducedMotionOverride} />
      <TopBar
        screen={screen}
        hasActiveSession={Boolean(sessionId && caseInfo)}
        hasResults={Boolean(reveal || score)}
        authStatus={authStatus}
        account={account}
        socialSummary={socialSummary}
        onNavigate={handleNavigate}
        onOpenSettings={() => setSettingsOpen(true)}
        onStartNew={() => void handleStartCase('case_0427')}
        isStarting={isStarting}
      />

      <main className="flex-1">
        <Suspense fallback={<SkeletonDossier rows={3} />}>
        {(errorNotice ||
          (screen === 'hq' && authNotice) ||
          (screen !== 'landing' &&
            screen !== 'hq' &&
            screen !== 'login' &&
            screen !== 'register' &&
            screen !== 'account' &&
            infoNotice)) && (
          <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
            {errorNotice && (
              <NoticeBanner
                tone="error"
                message={errorNotice}
                onDismiss={() => setErrorNotice(null)}
              />
            )}
            {screen === 'hq' && authNotice && (
              <NoticeBanner
                tone={authNotice.tone}
                message={authNotice.message}
                onDismiss={() => setAuthNotice(null)}
              />
            )}
            {screen !== 'landing' &&
              screen !== 'hq' &&
              screen !== 'login' &&
              screen !== 'register' &&
              screen !== 'account' &&
              infoNotice && (
                <NoticeBanner
                  tone="info"
                  message={infoNotice}
                  onDismiss={() => setInfoNotice(null)}
                />
              )}
          </div>
        )}

        {(screen === 'login' || screen === 'register') && (
          <AuthPage
            mode={screen}
            authStatus={authStatus}
            initialNotice={authNotice}
            reducedMotion={preferences.reducedMotionOverride}
            onSwitchMode={(nextMode) => {
              setAuthNotice(null);
              syncScreenAndHash(nextMode);
            }}
            onAuthSuccess={handleAuthSuccess}
            onContinueAsGuest={() => {
              pendingAuthRedirectRef.current = null;
              setAuthNotice(null);
              handleNavigate('hq');
            }}
          />
        )}

        {screen === 'account' && (
          <AccountPage
            authStatus={authStatus}
            account={account}
            profile={profile}
            hasActiveSession={Boolean(sessionId && caseInfo)}
            externalNotice={authNotice}
            reducedMotion={preferences.reducedMotionOverride}
            onAccountUpdated={handleAccountUpdated}
            onMigrationComplete={handleMigrationComplete}
            onLoggedOut={handleLoggedOut}
            onAuthExpired={handleAuthExpired}
            onReturnToHq={() => {
              setAuthNotice(null);
              handleNavigate('hq');
            }}
            onContinueSession={
              sessionId && caseInfo
                ? () => {
                    setAuthNotice(null);
                    syncScreenAndHash('workspace', { caseId: activeCaseId });
                  }
                : undefined
            }
            onOpenPublicProfile={(identifier) => {
              setActiveProfileIdentifier(identifier);
              syncScreenAndHash('profile', { profileIdentifier: identifier });
            }}
            onOpenAdmin={() => syncScreenAndHash('admin')}
          />
        )}

        {screen === 'leaderboards' && (
          <LeaderboardsPage
            onOpenProfile={(identifier) => {
              setActiveProfileIdentifier(identifier);
              syncScreenAndHash('profile', { profileIdentifier: identifier });
            }}
          />
        )}

        {screen === 'friends' && (
          <FriendsPage
            onOpenProfile={(identifier) => {
              setActiveProfileIdentifier(identifier);
              syncScreenAndHash('profile', { profileIdentifier: identifier });
            }}
            onStartChat={(friendAccountId) => {
              void socialApi
                .openConversation(friendAccountId)
                .then((res) => {
                  setActiveConversationId(res.conversation.id);
                  syncScreenAndHash('messages', { conversationId: res.conversation.id });
                })
                .catch((err) => {
                  setErrorNotice(
                    err instanceof ApiClientError ? err.message : 'Unable to open private conversation.',
                  );
                });
            }}
            onSummaryChange={() => void refreshSocialSummary()}
          />
        )}

        {screen === 'messages' && (
          <MessagesPage
            initialConversationId={activeConversationId}
            onSelectConversation={(convId) => {
              setActiveConversationId(convId);
              applyHash(buildHashForScreen({ screen: 'messages', conversationId: convId }), 'push');
            }}
            onOpenProfile={(identifier) => {
              setActiveProfileIdentifier(identifier);
              syncScreenAndHash('profile', { profileIdentifier: identifier });
            }}
            onSummaryChange={() => void refreshSocialSummary()}
          />
        )}

        {screen === 'chat' && (
          <GlobalChatPage
            account={account}
            onOpenProfile={(identifier) => {
              setActiveProfileIdentifier(identifier);
              syncScreenAndHash('profile', { profileIdentifier: identifier });
            }}
            onRequireLogin={() => syncScreenAndHash('login')}
            onSummaryChange={() => void refreshSocialSummary()}
          />
        )}

        {screen === 'profile' && (
          <PublicProfilePage
            identifier={activeProfileIdentifier}
            isAuthenticated={authStatus === 'authenticated'}
            onStartChat={(accountId) => {
              void socialApi
                .openConversation(accountId)
                .then((res) => {
                  setActiveConversationId(res.conversation.id);
                  syncScreenAndHash('messages', { conversationId: res.conversation.id });
                })
                .catch((err) => {
                  setErrorNotice(
                    err instanceof ApiClientError ? err.message : 'Unable to open conversation.',
                  );
                });
            }}
            onRequireLogin={() => syncScreenAndHash('login')}
            onBack={() => {
              if (window.history.length > 1) {
                window.history.back();
              } else {
                syncScreenAndHash('leaderboards');
              }
            }}
          />
        )}

        {screen === 'notifications' && (
          <NotificationsPage
            onOpenLinkHash={(hash) => {
              if (hash.startsWith('#/room/')) {
                setInviteRoomCode(hash.slice(7).toUpperCase().slice(0, 6));
                setCoopOpen(true);
                return;
              }
              window.location.hash = hash;
            }}
            onSummaryChange={() => void refreshSocialSummary()}
          />
        )}

        {screen === 'admin' && account?.role === 'admin' && <AdminModerationPanel />}

        {screen === 'hq' && (
          <HeadquartersPage
            cases={campaignCases}
            profile={profile}
            newlyUnlockedCaseIds={newlyUnlockedCaseIds}
            activeSessionCaseInfo={caseInfo}
            hasActiveSession={Boolean(sessionId)}
            isStarting={isStarting}
            startingCaseId={startingCaseId}
            onStartCase={(caseId) => void handleStartCase(caseId)}
            onContinueSession={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
            onReplayIntro={() => {
              resumeCancelledRef.current = true;
              syncScreenAndHash('cinematic');
            }}
            onOpenArchiveOverview={() => {
              resumeCancelledRef.current = true;
              syncScreenAndHash('landing');
            }}
            onOpenCoopRooms={() => setCoopOpen(true)}
          />
        )}

        {screen === 'landing' && (
          <LandingPage
            onStartInvestigation={() => void handleStartCase('case_0427')}
            onOpenCampaign={() => handleNavigate('hq')}
            isStarting={isStarting}
            aiConfigured={aiConfigured}
            preferences={preferences}
          />
        )}

        {screen === 'intro' && caseInfo && (
          <CaseIntroPage
            caseInfo={caseInfo}
            voiceOverEnabled={preferences.voiceOverEnabled}
            reducedMotionOverride={preferences.reducedMotionOverride}
            onToggleVoiceOver={handleToggleVoiceOver}
            onStartCase={() => {
              audioEngine.playSfx('open');
              syncScreenAndHash('workspace', { caseId: activeCaseId });
            }}
            onBackToHq={() => handleNavigate('hq')}
          />
        )}

        {screen === 'workspace' && caseInfo && (
          <WorkspacePage
            caseInfo={caseInfo}
            statements={statements}
            flaggedLieIds={flaggedLieIds}
            onToggleFlag={handleToggleFlag}
            evidence={evidence}
            inspectedEvidenceIds={inspectedEvidenceIds}
            discoveredHotspotIds={discoveredHotspotIds}
            interrogationHistory={interrogationHistory}
            notes={notes}
            onNotesChange={handleNotesChange}
            onOpenWitness={handleOpenWitness}
            onOpenEvidence={handleOpenEvidence}
            onNavigate={handleNavigate}
            score={score}
            hintTokens={profile?.inventory.hintTokens ?? 0}
            revealedHints={revealedHints}
            isRequestingHint={isRequestingHint}
            onRequestHint={(stmtId) => void handleRequestHint(stmtId)}
            onOpenCoopRooms={() => setCoopOpen(true)}
          />
        )}

        {screen === 'scene' && caseInfo?.crimeScene && (
          <CrimeSceneView
            caseNumber={caseInfo.caseNumber}
            caseTitle={caseInfo.caseTitle}
            scene={caseInfo.crimeScene}
            locations={caseInfo.locations}
            investigationState={investigationState}
            evidence={evidence}
            inspectedEvidenceIds={inspectedEvidenceIds}
            discoveredHotspotIds={discoveredHotspotIds}
            onDiscoverHotspot={(hsId, evId) => void handleDiscoverHotspot(hsId, evId)}
            onInspectHotspot={handleInspectHotspot}
            onVisitLocation={handleVisitLocation}
            onDiscoverClue={handleDiscoverClue}
            onCombineClues={handleCombineClues}
            onSolvePuzzle={handleSolvePuzzle}
            onOpenEvidence={(evId) => void handleOpenEvidence(evId)}
            onOpenInterrogation={() =>
              syncScreenAndHash('interrogation', {
                caseId: activeCaseId,
                witnessId: activeWitnessId || caseInfo.witnesses[0]?.id,
              })
            }
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'interrogation' && caseInfo && (
          <InterrogationView
            witnesses={caseInfo.witnesses}
            evidence={evidence}
            activeWitnessId={activeWitnessId}
            onSelectWitness={handleSelectWitness}
            history={interrogationHistory}
            unlockedQuestions={investigationState?.unlockedWitnessQuestions ?? []}
            isAsking={isAsking}
            retryTokens={profile?.inventory.retryTokens ?? 0}
            isLocked={Boolean(score)}
            onAskQuestion={handleAskQuestion}
            onRetryQuestion={handleRetryQuestion}
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'evidence' && caseInfo && (
          <EvidenceRoomView
            evidence={evidence}
            activeEvidenceId={activeEvidenceId}
            inspectedEvidenceIds={inspectedEvidenceIds}
            witnesses={caseInfo.witnesses}
            onSelectEvidence={handleOpenEvidence}
            onAskRelatedWitness={handleOpenWitness}
            onOpenScene={
              caseInfo.crimeScene
                ? () => syncScreenAndHash('scene', { caseId: activeCaseId })
                : undefined
            }
            onOpenBoard={() => syncScreenAndHash('board', { caseId: activeCaseId })}
            onOpenTimeline={() => syncScreenAndHash('timeline', { caseId: activeCaseId })}
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'board' && caseInfo && (
          <EvidenceBoardView
            statements={statements}
            evidence={evidence}
            witnesses={caseInfo.witnesses}
            timelineEvents={caseInfo.timelineEvents}
            flaggedLieIds={flaggedLieIds}
            rationales={rationales}
            onLinkStatementToEvidence={handleBoardLink}
            onToggleFlag={handleToggleFlag}
            scannerLinks={scannerLinks}
            scannerUsed={scannerUsed}
            scannerCharges={profile?.inventory.scannerCharges ?? 0}
            isScanning={isScanning}
            onRunScanner={() => void handleRunScanner()}
            onOpenEvidence={(id) => void handleOpenEvidence(id)}
            onOpenWitness={handleOpenWitness}
            onOpenScene={
              caseInfo.crimeScene
                ? () => syncScreenAndHash('scene', { caseId: activeCaseId })
                : undefined
            }
            onOpenArchive={() => syncScreenAndHash('archive', { caseId: activeCaseId })}
            intelligence={intelligence}
            onGoToAccusation={() => syncScreenAndHash('accusation', { caseId: activeCaseId })}
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'archive' && caseInfo && (
          <ArchiveForgeView
            caseInfo={caseInfo}
            statements={statements}
            evidence={evidence}
            inspectedEvidenceIds={inspectedEvidenceIds}
            interrogationHistory={interrogationHistory}
            revealedHints={revealedHints}
            flaggedLieIds={flaggedLieIds}
            rationales={rationales}
            investigationState={investigationState}
            intelligence={intelligence}
            isLoadingIntelligence={isLoadingIntelligence}
            onRefreshIntelligence={() => void refreshIntelligence()}
            onCombineClues={async (a, b) => {
              await handleCombineClues(a, b);
            }}
            onOpenEvidence={(id) => void handleOpenEvidence(id)}
            onOpenWitness={handleOpenWitness}
            onOpenBoard={() => syncScreenAndHash('board', { caseId: activeCaseId })}
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'timeline' && caseInfo && (
          <TimelineView
            caseTitle={caseInfo.caseTitle}
            caseNumber={caseInfo.caseNumber}
            events={caseInfo.timelineEvents}
            evidence={evidence}
            statements={statements}
            flaggedLieIds={flaggedLieIds}
            onToggleFlag={handleToggleFlag}
            onOpenEvidence={(id) => void handleOpenEvidence(id)}
            onOpenScene={
              caseInfo.crimeScene
                ? () => syncScreenAndHash('scene', { caseId: activeCaseId })
                : undefined
            }
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'accusation' && caseInfo && (
          <AccusationView
            statements={statements}
            evidence={evidence}
            selectedLieIds={flaggedLieIds}
            onToggleLie={handleToggleFlag}
            rationales={rationales}
            onUpdateRationale={handleUpdateRationale}
            generalNote={generalNote}
            onGeneralNoteChange={setGeneralNote}
            isSubmitting={isSubmitting}
            onSubmitAccusation={handleSubmitAccusation}
            score={score}
            isRevealing={isRevealing}
            onRevealConfession={handleRevealConfession}
            onBack={() => syncScreenAndHash('workspace', { caseId: activeCaseId })}
          />
        )}

        {screen === 'results' && reveal && (
          <ResultsPage
            reveal={reveal}
            witnesses={caseInfo?.witnesses}
            onPlayAgain={() => void handleStartCase(activeCaseId)}
            onReturnToHq={() => handleNavigate('hq')}
            onStartNextCase={(nextId) => void handleStartCase(nextId)}
            isRestarting={isStarting}
          />
        )}
        </Suspense>
      </main>

      {coopOpen && (
        <Suspense fallback={null}>
          <CoopRoomModal
            sessionId={sessionId}
            caseNumber={caseInfo?.caseNumber ?? null}
            witnesses={caseInfo?.witnesses ?? []}
            evidence={evidence}
            defaultDisplayName={account?.displayName}
            initialJoinCode={inviteRoomCode}
            isAuthenticated={authStatus === 'authenticated'}
            onClose={() => {
              setCoopOpen(false);
              setInviteRoomCode('');
            }}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <SettingsModal
          voiceOverEnabled={preferences.voiceOverEnabled}
          reducedMotionOverride={preferences.reducedMotionOverride}
          onToggleVoiceOver={handleToggleVoiceOver}
          onToggleReducedMotion={handleToggleReducedMotion}
          onReplayMainIntro={() => {
            resumeCancelledRef.current = true;
            syncScreenAndHash('cinematic');
          }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
