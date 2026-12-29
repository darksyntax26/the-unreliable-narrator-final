# The Unreliable Narrator — Final Edition

An AI-powered detective mystery game wrapped in the **Midnight Rain** UI redesign, combining a 7-case single-player campaign, Gemini-powered witness interrogation, cooperative 4-player rooms, social gaming (leaderboards, friends, direct messages, global chat), continuous atmospheric soundtrack, Google OAuth, and Neon PostgreSQL persistence.

---

## Core Features

### 1. Seven-Case Detective Campaign (`case_0427` – `case_0433`)
- **Six sworn narrator statements per case — exactly three deliberate lies**, scored deterministically server-side (`60`-point rubric: `+10` lie caught, `+5` truth kept, `+5` matching exhibit proof bonus).
- **Zero-leak backend authority:** secret lie ledgers, unrevealed clue details, puzzle solutions, and confessions remain strictly server-side until unlocked.
- **Full investigation suite:** multi-location Crime Scene (hotspots, UV/magnifier tools, puzzles, clue drawer), Evidence Room with magnification, Evidence Board with animated SVG connection threads & Scanner, Timeline comparison, and Archive Forge synthesis matrix.
- **AI Witness Interrogation:** powered by `@google/genai` with deterministic archival fallback, evidence confrontation, Retry/Press scrutiny tokens, and optional Web Speech mic input / voice output.

### 2. Midnight Rain UI & GSAP Motion System
- **5-Chapter Welcome Home Page (`/`):** full-bleed courtyard with lightweight 2D canvas rain streaks, pointer parallax, pinned desktop demonstration dossier, SVG 3-pass protocol table, real 7-case film-strip reel, and 60-pt accounting ledger.
- **Asymmetric Desk of Dossiers HQ (`#/hq`):** featured dossier paired with 7 stacked file tabs, wax-seal crack animation on newly unsealed cases, smart post-clear hero CTAs, and Honors modal.
- **Signature Physics (`src/components/ui/`):**
  - `SquashToggle` (3-stage launch/squash/settle switch)
  - Dual-layer `MagneticButton` (GSAP `quickTo` parallax + radial sheen)
  - `SlidingPillNav` (GPU `transform` liquid-mercury leading/trailing glide)
  - `SkeletonHandoff` (beam-locked `clip-path` loading reveal)
  - `VelocityVolumeSlider` (signed-velocity inertia tilt bubble)
- **Full accessibility:** honors OS `prefers-reduced-motion` and in-app Reduced Motion override with fail-open reveals and `11px` minimum monospace floor.

### 3. V4 Social Gaming Platform & Audio
- **Daily & Weekly Leaderboards** (`#/leaderboards`) with competition reset timers.
- **Friends & Public Investigator Profiles** (`#/friends`, `#/player/:id`).
- **Global Chat** (`#/chat`), **Direct Messages** (`#/messages`), and **Co-op Room Team Chat + Friend Invites** (`CoopRoomModal`).
- **Multiplayer Co-op Rooms:** 4-player cap with cross-instance SSE outbox event sync, shared case notes, and collaborative witness inquiries.
- **Notifications, Player Reports & Admin Moderation** (`#/notifications`, `#/admin`) with server-side RBAC.
- **Continuous Background Soundtrack:** *The Archivist's Gambit* (`public/audio/investigation-theme.mp3`) with play/pause, mute, volume controls, and `localStorage` persistence.

### 4. Accounts, Persistence & Deployment Readiness
- Local email/password authentication (`node:crypto` `scrypt`) + HttpOnly session cookies + optional **Google OAuth Sign-In** (RS256 JWKS verification, explicit linking).
- Opt-in atomic guest-to-account progress migration.
- Dual durable persistence layer: **SQLite** (`node:sqlite`, local dev default) and **PostgreSQL / Neon** (migrations v1–v7).
- Production `Dockerfile` pinned to `node:24-alpine`, `/api/ready` database & case-cache readiness check, and 8-second graceful shutdown.

---

## Tech Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, GSAP (`gsap`, `@gsap/react`), Lucide Icons
- **Backend:** Node.js (`>=22.13.0`), Express, `@google/genai`, `pg`, `node:sqlite`

---

## Local Development

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment variables** in `.env` (never commit `.env`):
   ```env
   DB_PROVIDER=sqlite
   GEMINI_API_KEY=your_gemini_api_key
   GOOGLE_CLIENT_ID=your_google_oauth_web_client_id   # optional for Google Sign-In
   ```
   For PostgreSQL / Neon:
   ```env
   DB_PROVIDER=postgres
   DATABASE_URL=postgresql://...
   DIRECT_DATABASE_URL=postgresql://...
   ```
   Run PostgreSQL migrations:
   ```bash
   npx tsx server/scripts/migrate-postgres.ts
   ```
3. **Build & run:**
   ```bash
   npm run build
   npm start
   ```
   Or start in dev mode:
   ```bash
   npm run dev
   ```

---

## Verification Scripts

```bash
npm run lint
npm run validate:cases
npm run build
npm run test:game
npm run test:v2
npm run test:v2-1
npm run test:phase1
npm run test:phase2a-step1
npm run test:phase2a-step2
npm run test:phase2b-step1
npm run test:phase2b-step2
npm run test:phase2b-step3
npm run test:phase2b-step3b
npm run test:gemini
npm run test:google-auth
npm run test:multiplayer-v6
npm run test:cloudrun-step1
npm run test:v4-social
npm run test:music
```

---

## Deploying to Google Cloud Run (or Render)
1. Connect this repository in **Google Cloud Console → Cloud Run** (*Continuously deploy from source repository*) or **Render → New Web Service**, selecting **Docker** (`/`).
2. Configure environment variables (`NODE_ENV=production`, `DB_PROVIDER=postgres`, `DATABASE_URL`, `DIRECT_DATABASE_URL`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`).
3. Add the resulting public `https://...` origin to **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Web Client → Authorized JavaScript origins** to enable public Google Sign-In.

---

## Security Notes
- Never commit `.env`, API keys, database URLs, or local SQLite/JSON runtime data.
- Secret lie ledgers, puzzle solutions, and confessions are strictly gated server-side.
- Admin accounts are provisioned offline via `npm run build` → `node dist/provision-admin.js`.
