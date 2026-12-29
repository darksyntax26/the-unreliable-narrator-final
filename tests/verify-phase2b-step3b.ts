import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ApiClientError, parseRetryAfterSeconds, requestJson } from '../src/lib/api.js';
import { authApi } from '../src/lib/authApi.js';
import {
  buildHashForScreen,
  formatHash,
  parseHash,
  resolveGuardedRoute,
} from '../src/lib/router.js';
import type { AuthStatus } from '../src/types/game.js';
import {
  CURATED_AVATAR_PRESETS,
  getDisplayInitials,
  validateDisplayNameInput,
  validateEmailInput,
  validateLoginPassword,
  validatePhotoUrlInput,
  validateRegistrationPassword,
  validateUsernameInput,
} from '../src/lib/profileValidation.js';
import { withIsolatedTestEnv } from './helpers/testEnv.js';

async function runPhase2bStep3bFoundationVerification() {
  const realRuntimeProfiles = path.resolve(
    process.cwd(),
    'server',
    'data',
    'runtime',
    'profiles.json',
  );
  const realHashBefore = fs.existsSync(realRuntimeProfiles)
    ? crypto.createHash('sha256').update(fs.readFileSync(realRuntimeProfiles)).digest('hex')
    : null;

  const origFetch = globalThis.fetch;

  try {
    // ------------------------------------------------------------------
    // 1. Router parsing, formatting, and auth route guard matrix
    // ------------------------------------------------------------------
    assert.deepEqual(parseHash('#/login'), {
      route: { screen: 'login' },
      valid: true,
      normalizedHash: '#/login',
    });
    assert.deepEqual(parseHash('#/register'), {
      route: { screen: 'register' },
      valid: true,
      normalizedHash: '#/register',
    });
    assert.deepEqual(parseHash('#/account'), {
      route: { screen: 'account' },
      valid: true,
      normalizedHash: '#/account',
    });
    assert.equal(formatHash({ screen: 'login' }), '#/login');
    assert.equal(formatHash({ screen: 'register' }), '#/register');
    assert.equal(formatHash({ screen: 'account' }), '#/account');
    assert.equal(buildHashForScreen({ screen: 'login' }), '#/login');
    assert.equal(buildHashForScreen({ screen: 'register' }), '#/register');
    assert.equal(buildHashForScreen({ screen: 'account' }), '#/account');

    for (const invalid of ['#/login/extra', '#/register/step2', '#/account/settings', '#/LOGIN']) {
      const parsed = parseHash(invalid);
      assert.equal(parsed.valid, false, `${invalid} must be rejected`);
      assert.equal(parsed.normalizedHash, '#/hq');
    }

    const baseGuard = {
      routeValid: true,
      preferences: { hasCompletedMainIntro: true, skipIntroOnReturn: true },
      hasActiveSession: false,
      activeCaseId: null,
      caseInfo: null,
      evidence: [],
      hasScore: false,
      hasReveal: false,
      activeWitnessId: '',
      activeEvidenceId: '',
    };

    const statuses: AuthStatus[] = ['loading', 'guest', 'authenticated', 'expired', 'error'];
    for (const authStatus of statuses) {
      const acc = resolveGuardedRoute({
        ...baseGuard,
        route: { screen: 'account' },
        authStatus,
      });
      if (authStatus === 'loading' || authStatus === 'authenticated') {
        assert.equal(acc.screen, 'account');
        assert.equal(acc.canonicalHash, '#/account');
        assert.equal(acc.redirected, false);
      } else {
        assert.equal(acc.screen, 'login');
        assert.equal(acc.canonicalHash, '#/login');
        assert.equal(acc.redirected, true);
        assert.equal(acc.reason, 'auth_required');
      }

      for (const entryScreen of ['login', 'register'] as const) {
        const res = resolveGuardedRoute({
          ...baseGuard,
          route: { screen: entryScreen },
          authStatus,
        });
        if (authStatus === 'authenticated') {
          assert.equal(res.screen, 'account');
          assert.equal(res.canonicalHash, '#/account');
          assert.equal(res.redirected, true);
          assert.equal(res.reason, 'already_authenticated');
        } else {
          assert.equal(res.screen, entryScreen);
          assert.equal(res.canonicalHash, `#/${entryScreen}`);
          assert.equal(res.redirected, false);
        }
      }
    }

    // Default authStatus omitted behaves as guest
    const omitted = resolveGuardedRoute({
      ...baseGuard,
      route: { screen: 'account' },
    });
    assert.equal(omitted.screen, 'login');
    assert.equal(omitted.reason, 'auth_required');

    // ------------------------------------------------------------------
    // 2. Safe Retry-After parsing & ApiClientError metadata
    // ------------------------------------------------------------------
    assert.equal(parseRetryAfterSeconds('45'), 45);
    assert.equal(parseRetryAfterSeconds('0'), undefined);
    assert.equal(parseRetryAfterSeconds('-10'), undefined);
    assert.equal(parseRetryAfterSeconds('not-a-date'), undefined);
    assert.equal(parseRetryAfterSeconds('999999999'), 86_400);
    assert.equal(parseRetryAfterSeconds('120', 30), 30);
    assert.equal(parseRetryAfterSeconds(null, Number.NaN), undefined);
    assert.equal(parseRetryAfterSeconds(null, -5), undefined);
    const futureDate = new Date(Date.now() + 25_000).toUTCString();
    const dateDelta = parseRetryAfterSeconds(futureDate);
    assert.ok(dateDelta !== undefined && dateDelta >= 1 && dateDelta <= 30);
    const pastDate = new Date(Date.now() - 25_000).toUTCString();
    assert.equal(parseRetryAfterSeconds(pastDate), undefined);

    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          error: 'ACCOUNT_LOCKED',
          message: 'Locked.',
          retryAfterSeconds: 90,
        }),
        { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '120' } },
      );
    await assert.rejects(
      () => requestJson('/api/auth/login', { method: 'POST', body: '{}' }),
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.status === 429 &&
        err.code === 'ACCOUNT_LOCKED' &&
        err.retryAfterSeconds === 90,
    );

    globalThis.fetch = async () => {
      throw new TypeError('offline');
    };
    await assert.rejects(
      () => authApi.getMe(),
      (err: unknown) =>
        err instanceof ApiClientError && err.status === 0 && err.code === 'NETWORK_ERROR',
    );

    // ------------------------------------------------------------------
    // 3. End-to-end authApi contract test against isolated backend
    // ------------------------------------------------------------------
    await withIsolatedTestEnv({ provider: 'sqlite' }, async (ctx) => {
      let cookieJar = '';
      const capturedCalls: Array<{
        url: string;
        method: string;
        credentials?: RequestCredentials;
        hasAuthHeader: boolean;
      }> = [];

      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        const rawHeaders: Record<string, string> = {};
        if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
          Object.assign(rawHeaders, init.headers);
        }
        capturedCalls.push({
          url,
          method,
          credentials: init?.credentials,
          hasAuthHeader: Boolean(rawHeaders.Authorization || rawHeaders.authorization),
        });
        if (cookieJar) {
          rawHeaders.Cookie = cookieJar;
        }
        const mockRes = await ctx.request(url, {
          method,
          headers: rawHeaders,
          body: typeof init?.body === 'string' ? init.body : undefined,
        });
        for (const setCookie of mockRes.headers.getSetCookie()) {
          const pair = setCookie.split(';')[0]?.trim() ?? '';
          if (setCookie.includes('Max-Age=0')) {
            cookieJar = '';
          } else if (pair) {
            cookieJar = pair;
          }
        }
        const bodyText = await mockRes.text();
        const headers = new Headers();
        const retryAfter = mockRes.headers.get('retry-after');
        if (retryAfter) headers.set('Retry-After', retryAfter);
        headers.set('Content-Type', 'application/json');
        return new Response(bodyText, { status: mockRes.status, headers });
      };

      // Unauthenticated GET /api/auth/me returns 401 AUTH_REQUIRED
      await assert.rejects(
        () => authApi.getMe(),
        (err: unknown) =>
          err instanceof ApiClientError && err.status === 401 && err.code === 'AUTH_REQUIRED',
      );

      // Register with optional username
      const reg = await authApi.register({
        email: 'client@example.com',
        password: 'ClientPassword1!',
        displayName: 'Client Sleuth',
        username: 'client_sleuth',
        migrateGuest: false,
      });
      assert.equal(reg.account.username, 'client_sleuth');
      assert.equal(reg.account.role, 'player');
      assert.equal(reg.migration.status, 'skipped');

      // Authenticated GET /api/auth/me
      const me = await authApi.getMe();
      assert.equal(me.authenticated, true);
      assert.equal(me.account.id, reg.account.id);

      // PATCH /api/auth/profile
      const updated = await authApi.updateProfile({
        displayName: 'Updated Sleuth',
        username: 'updated_sleuth',
        photoUrl: '/src/assets/images/portrait_rao.jpg',
      });
      assert.equal(updated.account.displayName, 'Updated Sleuth');
      assert.equal(updated.account.username, 'updated_sleuth');
      assert.equal(updated.account.photoUrl, '/src/assets/images/portrait_rao.jpg');

      // POST /api/auth/migrate-guest (no guest cookie present)
      const mig = await authApi.migrateGuest();
      assert.equal(mig.status, 'no_guest_data');
      assert.equal(mig.migrated, false);

      // POST /api/auth/logout
      const out = await authApi.logout();
      assert.equal(out.ok, true);
      await assert.rejects(
        () => authApi.getMe(),
        (err: unknown) => err instanceof ApiClientError && err.status === 401,
      );

      // POST /api/auth/login
      const loggedIn = await authApi.login({
        email: 'client@example.com',
        password: 'ClientPassword1!',
      });
      assert.equal(loggedIn.account.id, reg.account.id);

      // Every single authApi call uses credentials:'same-origin', zero Authorization header,
      // and strictly the six existing /api/auth/* endpoints.
      const allowedEndpoints = new Set([
        'GET /api/auth/me',
        'POST /api/auth/register',
        'POST /api/auth/login',
        'POST /api/auth/logout',
        'PATCH /api/auth/profile',
        'POST /api/auth/migrate-guest',
      ]);
      for (const call of capturedCalls) {
        assert.equal(call.credentials, 'same-origin', `${call.method} ${call.url} must use same-origin credentials`);
        assert.equal(call.hasAuthHeader, false, `${call.method} ${call.url} must not send Authorization header`);
        assert.ok(allowedEndpoints.has(`${call.method} ${call.url}`), `Unexpected auth endpoint: ${call.method} ${call.url}`);
      }
    });

    // ------------------------------------------------------------------
    // 4. Client profile validation parity & Step 3B-2A UI contract checks
    // ------------------------------------------------------------------
    assert.equal(validateEmailInput('  Alice@Example.COM ').valid, true);
    assert.equal(validateEmailInput('bad').valid, false);
    assert.equal(validateRegistrationPassword('short').valid, false);
    assert.equal(validateRegistrationPassword('validPass1!').valid, true);
    assert.equal(validateLoginPassword('').valid, false);
    assert.equal(validateLoginPassword('x').valid, true);
    assert.deepEqual(validateDisplayNameInput('  Maya Rao\u0000 '), {
      valid: true,
      value: 'Maya Rao',
    });
    assert.equal(validateDisplayNameInput('   ').valid, false);
    assert.deepEqual(validateUsernameInput(''), { valid: true, value: null });
    assert.deepEqual(validateUsernameInput('  Noir_01 '), { valid: true, value: 'noir_01' });
    assert.equal(validateUsernameInput('admin').valid, false);
    assert.equal(validateUsernameInput('ab').valid, false);
    assert.equal(validatePhotoUrlInput('javascript:alert(1)').valid, false);
    assert.equal(validatePhotoUrlInput('http://insecure.example/a.png').valid, false);
    assert.equal(validatePhotoUrlInput('https://example.com/a.png').valid, true);
    for (const preset of CURATED_AVATAR_PRESETS) {
      assert.equal(
        validatePhotoUrlInput(preset.src).valid,
        true,
        `Preset ${preset.id} must pass photoUrl validation`,
      );
    }
    assert.equal(getDisplayInitials('Maya Rao'), 'MR');
    assert.equal(getDisplayInitials('Sherlock'), 'SH');
    assert.equal(getDisplayInitials('', 'detective@example.com'), 'DE');

    const authApiSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'lib', 'authApi.ts'),
      'utf-8',
    );
    assert.ok(!/localStorage|sessionStorage/i.test(authApiSource.replace(/\/\*[\s\S]*?\*\//g, '')),
      'authApi.ts must never touch localStorage or sessionStorage');
    assert.ok(!/firebase/i.test(authApiSource), 'authApi.ts must not import Firebase yet');

    const authPageSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'AuthPage.tsx'),
      'utf-8',
    );
    assert.ok(!/localStorage|sessionStorage|dangerouslySetInnerHTML/i.test(authPageSource));
    assert.ok(authPageSource.includes('useState(false)'), 'migrateGuest must default unchecked');
    assert.ok(authPageSource.includes('Coming Soon'), 'Google Sign-In must show Coming Soon');
    assert.ok(authPageSource.includes('aria-disabled="true"'), 'Google Sign-In must be disabled');
    assert.ok(!/import.*firebase/i.test(authPageSource), 'AuthPage must not import Firebase');

    const accountPageSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'AccountPage.tsx'),
      'utf-8',
    );
    assert.ok(!/localStorage|sessionStorage|dangerouslySetInnerHTML/i.test(accountPageSource));
    assert.ok(accountPageSource.includes('referrerPolicy="no-referrer"'));
    assert.ok(accountPageSource.includes('Read-Only Identity'));
    assert.ok(accountPageSource.includes('authApi.updateProfile'));
    assert.ok(accountPageSource.includes('authApi.migrateGuest'));
    assert.ok(accountPageSource.includes('authApi.logout'));

    // ------------------------------------------------------------------
    // 5. Step 3B-2B App.tsx & TopBar.tsx integration contract checks
    // ------------------------------------------------------------------
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'App.tsx'),
      'utf-8',
    );
    const getMeIdx = appSource.indexOf('await authApi.getMe()');
    const getCasesIdx = appSource.indexOf('gameApi\n        .getCases()');
    const resumeIdx = appSource.indexOf('await gameApi.resumeSession(storedSessionId)');
    assert.ok(
      getMeIdx > 0 && getCasesIdx > getMeIdx && resumeIdx > getMeIdx,
      'App.tsx must resolve GET /api/auth/me before campaign and resume requests',
    );
    assert.ok(
      appSource.includes("}, [applyResumePayload]);"),
      'App.tsx boot effect must run strictly once on mount without preference deps',
    );
    assert.ok(
      appSource.includes("setAuthStatus('error')") &&
        appSource.includes('Unable to verify your account status right now'),
      'App.tsx must distinguish temporary auth errors from expired sessions',
    );
    assert.ok(
      appSource.includes("window.localStorage.setItem(WAS_SIGNED_IN_KEY, '1')"),
      'localStorage must only store the non-secret boolean UX hint',
    );
    assert.ok(
      !appSource.includes('un_auth_session'),
      'App.tsx must never read or store auth cookie token directly',
    );
    assert.ok(
      appSource.includes('<AuthPage') && appSource.includes('<AccountPage'),
      'App.tsx must mount AuthPage and AccountPage',
    );
    assert.ok(
      appSource.includes('authStatus={authStatus}') && appSource.includes('account={account}'),
      'App.tsx must pass authStatus and account to TopBar',
    );
    const authExpiredBlock = appSource.slice(
      appSource.indexOf('const handleAuthExpired ='),
      appSource.indexOf('const handleNavigate ='),
    );
    assert.ok(
      !authExpiredBlock.includes('clearActiveInvestigationState'),
      'handleAuthExpired (401) must preserve active investigation state',
    );
    const authSuccessBlock = appSource.slice(
      appSource.indexOf('const handleAuthSuccess ='),
      appSource.indexOf('const handleAccountUpdated ='),
    );
    assert.ok(
      authSuccessBlock.includes('response.migration.reboundSessionsCount > 0') &&
        authSuccessBlock.includes('clearActiveInvestigationState()') &&
        !authSuccessBlock.includes('handleStartCase'),
      'handleAuthSuccess must preserve only rebound sessions, isolate others, and never auto-start',
    );

    const topBarSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src', 'components', 'TopBar.tsx'),
      'utf-8',
    );
    assert.ok(
      (topBarSource.includes("screen !== 'login'") &&
        topBarSource.includes("screen !== 'register'") &&
        topBarSource.includes("screen !== 'account'")) ||
        (topBarSource.includes('!NON_CASE_SCREENS.has(screen)') &&
          topBarSource.includes("'login'") &&
          topBarSource.includes("'register'") &&
          topBarSource.includes("'account'")),
      'TopBar must treat auth/account routes as top-level non-case screens',
    );
    assert.ok(
      topBarSource.includes('Sign In / Create Account') &&
        topBarSource.includes('Open investigator account') &&
        topBarSource.includes('referrerPolicy="no-referrer"'),
      'TopBar must wire desktop and mobile auth navigation with safe avatar rendering',
    );
    assert.ok(!/localStorage|sessionStorage/i.test(topBarSource));

    console.log('PHASE 2B STEP 3B FULL FOUNDATION, UI & INTEGRATION VERIFICATION PASSED');
  } finally {
    globalThis.fetch = origFetch;
    const realHashAfter = fs.existsSync(realRuntimeProfiles)
      ? crypto.createHash('sha256').update(fs.readFileSync(realRuntimeProfiles)).digest('hex')
      : null;
    assert.equal(
      realHashAfter,
      realHashBefore,
      'Real server/data/runtime/profiles.json must remain completely untouched',
    );
  }
}

runPhase2bStep3bFoundationVerification().catch((err) => {
  console.error('PHASE 2B STEP 3B-1 FOUNDATION VERIFICATION FAILED:', err);
  process.exit(1);
});
