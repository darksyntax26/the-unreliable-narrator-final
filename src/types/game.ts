export type CaseId =
  | 'case_0427'
  | 'case_0428'
  | 'case_0429'
  | 'case_0430'
  | 'case_0431'
  | 'case_0432'
  | 'case_0433'
  | (string & {});

export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard' | 'Expert' | 'Master' | 'Final';

export type DetectiveToolId =
  | 'magnifying_glass'
  | 'evidence_camera'
  | 'document_analysis'
  | 'uv_flashlight'
  | 'fingerprint_analysis'
  | 'audio_analysis';

export type ClueCategory =
  | 'visible'
  | 'hidden'
  | 'tool'
  | 'combination'
  | 'timeline'
  | 'witness';

export type ClueDiscoveryState =
  | 'undiscovered'
  | 'located'
  | 'inspected'
  | 'collected'
  | 'analysed'
  | 'connected'
  | 'used';

export type PuzzleType =
  | 'locked_container'
  | 'torn_document'
  | 'fingerprint_match'
  | 'record_diff'
  | 'timeline_order'
  | 'photo_diff'
  | 'audio_signal';

export type WitnessId = string;

export type EvidenceId = string;

export type StatementId = 'S1' | 'S2' | 'S3' | 'S4' | 'S5' | 'S6';

export type AiMode = 'gemini' | 'fallback';

export type InvestigationStage = 'opening' | 'developing' | 'closing' | 'confrontation';

export type Screen =
  | 'cinematic'
  | 'hq'
  | 'landing'
  | 'login'
  | 'register'
  | 'account'
  | 'leaderboards'
  | 'friends'
  | 'messages'
  | 'chat'
  | 'profile'
  | 'notifications'
  | 'admin'
  | 'intro'
  | 'workspace'
  | 'scene'
  | 'interrogation'
  | 'evidence'
  | 'board'
  | 'archive'
  | 'timeline'
  | 'accusation'
  | 'results';

export type EvidenceVisualType =
  | 'photo_clock'
  | 'photo_opener'
  | 'doc_call_log'
  | 'doc_kitchen_log'
  | 'doc_statements'
  | 'doc_forensic'
  | 'doc_manifest'
  | 'doc_telemetry'
  | 'doc_dossier'
  | 'doc_ledger';

export type AchievementId =
  | 'first_case_closed'
  | 'perfect_case'
  | 'evidence_specialist'
  | 'master_interrogator'
  | 'no_hint_clear'
  | 'clue_hunter'
  | 'master_puzzler'
  | 'campaign_complete';

export interface PublicStatement {
  id: StatementId;
  order: number;
  text: string;
}

export interface TimelineEvent {
  id: string;
  timeLabel: string;
  minutesFromStart: number;
  title: string;
  description: string;
  source: string;
  relatedEvidenceIds: EvidenceId[];
  relatedStatementIds: StatementId[];
}

export interface ScannerLink {
  statementId: StatementId;
  evidenceId: EvidenceId;
  clue: string;
}

export interface CrimeSceneHotspot {
  id: string;
  label: string;
  xPct: number;
  yPct: number;
  zoomScale: number;
  inspectMode: 'magnify' | 'flip' | 'examine';
  initialObservation: string;
  hiddenActionLabel: string;
  hiddenDetail?: string;
  revealed?: boolean;
  linkedEvidenceId: EvidenceId;
  linkedStatementIds: StatementId[];
  requiredTool?: DetectiveToolId;
  requiresClueId?: string;
  grantsClueId?: string;
  unlocksPuzzleId?: string;
  unlocksLocationId?: string;
  isContainer?: boolean;
  isHiddenInitially?: boolean;
}

export interface CrimeSceneConfig {
  imageKey: string;
  roomTitle: string;
  atmosphereNote: string;
  hotspots: CrimeSceneHotspot[];
}

export type AmbientProfile =
  | 'rain_study'
  | 'kitchen'
  | 'veranda'
  | 'train'
  | 'cliff'
  | 'vault'
  | 'hotel'
  | 'radio'
  | 'archive';

export interface PublicLocationNode {
  id: string;
  name: string;
  shortLabel: string;
  imageKey: string;
  ambientProfile: AmbientProfile;
  atmosphereNote: string;
  mapX: number;
  mapY: number;
  connectedLocationIds: string[];
  unlocked: boolean;
  visited: boolean;
  unlockHint?: string;
  hotspots: CrimeSceneHotspot[];
}

export interface PublicClueState {
  id: string;
  title: string;
  category: ClueCategory;
  locationId?: string;
  linkedEvidenceId?: EvidenceId;
  linkedStatementIds: StatementId[];
  requiredTool?: DetectiveToolId;
  requiresClueId?: string;
  requiresPuzzleId?: string;
  state: ClueDiscoveryState;
  summary: string;
  revealDetail?: string;
  unlocksQuestionForWitness?: {
    witnessId: WitnessId;
    question: string;
  };
}

export interface PuzzleOptionItem {
  id: string;
  label: string;
  detail?: string;
  meta?: string;
  xPct?: number;
  yPct?: number;
  bars?: number[];
  startSec?: number;
  endSec?: number;
  anomalyNote?: string;
}

export interface PublicPuzzleInfo {
  id: string;
  title: string;
  type: PuzzleType;
  locationId?: string;
  objective: string;
  hint: string;
  requiredTool?: DetectiveToolId;
  requiresClueIds?: string[];
  imageKey?: string;
  promptItems: PuzzleOptionItem[];
  passcodeLabel?: string;
  passcodeLength?: number;
  solved: boolean;
  unlocked: boolean;
  rewardMessage?: string;
}

export interface PublicCombinationState {
  id: string;
  clueIds: [string, string];
  resultClueId?: string;
  resultTitle: string;
  resultDetail: string;
  linkedStatementIds: StatementId[];
}

export interface InvestigationStateSnapshot {
  caseId: CaseId;
  unlockedTools: DetectiveToolId[];
  availableTools: DetectiveToolId[];
  visitedLocationIds: string[];
  unlockedLocationIds: string[];
  inspectedHotspotIds?: string[];
  clues: PublicClueState[];
  puzzles: PublicPuzzleInfo[];
  solvedPuzzleIds: string[];
  completedCombinations: PublicCombinationState[];
  unlockedWitnessQuestions: Array<{
    witnessId: WitnessId;
    question: string;
    sourceClueTitle: string;
  }>;
}

export type StatementReadiness = 'unexplored' | 'partial' | 'strong';

export interface ReadyCombinationOpportunity {
  id: string;
  clueIds: [string, string];
  clueTitles: [string, string];
  linkedStatementIds: StatementId[];
}

export interface StatementIntelligence {
  statementId: StatementId;
  readiness: StatementReadiness;
  discoveredExhibitIds: EvidenceId[];
  discoveredExhibitCodes: string[];
  totalLinkedExhibits: number;
  revealedClueIds: string[];
  revealedClueTitles: string[];
  questionedWitnessIds: WitnessId[];
  questionedWitnessNames: string[];
  timelineEventTitles: string[];
  completedDeductionTitles: string[];
  feedback: string;
}

export interface ContradictionSignal {
  id: string;
  severity: 'info' | 'lead' | 'caution';
  title: string;
  detail: string;
  statementIds: StatementId[];
  evidenceIds: EvidenceId[];
  witnessIds: WitnessId[];
}

export interface EvidenceIntelligenceSnapshot {
  caseId: string;
  caseNumber: string;
  difficulty: string;
  coveragePercent: number;
  exhibitsInspected: number;
  exhibitsTotal: number;
  cluesRevealed: number;
  cluesTotal: number;
  puzzlesSolved: number;
  puzzlesTotal: number;
  combinationsCompleted: number;
  combinationsTotal: number;
  witnessesQuestioned: number;
  witnessesTotal: number;
  readyCombinations: ReadyCombinationOpportunity[];
  statementLinks: StatementIntelligence[];
  contradictionSignals: ContradictionSignal[];
  recommendedNextAction: string;
}

export interface CoopRoomMember {
  displayName: string;
  role: 'host' | 'investigator';
  connected: boolean;
  isYou: boolean;
  lastSeenAt: string;
}

export interface CoopSharedDiscovery {
  kind: 'exhibit' | 'clue' | 'note';
  id: string;
  label: string;
  sharedBy: string;
  sharedAt: string;
}

export type CoopRoomEventType =
  | 'room_created'
  | 'member_joined'
  | 'member_presence'
  | 'state_synced'
  | 'witness_asked'
  | 'phase_changed'
  | 'room_closed';

export interface CoopAccusationSummary {
  totalScore: number;
  maxPossibleScore: number;
  liesIdentified: number;
  totalLies: number;
  passed: boolean;
  rankTitle: string;
}

export interface CoopRoomSnapshot {
  roomCode: string;
  caseId: CaseId;
  caseNumber: string;
  phase: 'investigating' | 'accused' | 'revealed';
  status: 'active' | 'closed';
  version: number;
  latestEventId: number;
  isHost: boolean;
  members: CoopRoomMember[];
  sharedFlags: StatementId[];
  sharedNotes: string;
  sharedRationales: Partial<Record<StatementId, EvidenceId | ''>>;
  sharedDiscoveries: CoopSharedDiscovery[];
  inspectedEvidenceIds: EvidenceId[];
  recentTranscript: InterrogationMessage[];
  accusationSummary: CoopAccusationSummary | null;
  updatedAt: string;
  expiresAt: string;
}

export interface AuthProvidersResponse {
  local: {
    enabled: boolean;
  };
  google: {
    enabled: boolean;
    configured: boolean;
    clientId?: string | null;
    provider?: 'google_oauth_gis';
    reason: string | null;
  };
}

export interface RevealedHint {
  statementId: StatementId | null;
  hint: string;
  mode: AiMode;
  stage?: InvestigationStage;
  createdAt: string;
}

export interface EvidenceDetailRow {
  label: string;
  value: string;
}

export interface EvidenceItem {
  id: EvidenceId;
  catalogCode: string;
  name: string;
  category: string;
  locationFound: string;
  collectedAt: string;
  visualType: EvidenceVisualType;
  summary: string;
  description: string;
  forensicObservation: string;
  details: EvidenceDetailRow[];
  relatedWitnessIds: WitnessId[];
  keyInsight: string;
  documentHeader?: string;
  documentSubheader?: string;
  documentBadge?: string;
}

export interface WitnessProfile {
  id: WitnessId;
  name: string;
  role: string;
  locationDuringCrime: string;
  shortBio: string;
  demeanor: string;
  suggestedQuestions: string[];
  portraitStyle?: 'photo' | 'dossier';
  initials?: string;
  accentHue?: string;
}

export interface PublicCaseInfo {
  caseId: CaseId;
  levelNumber: number;
  difficulty: DifficultyLevel;
  coverAssetKey: string;
  caseNumber: string;
  caseTitle: string;
  subtitle: string;
  location: string;
  date: string;
  victim: {
    name: string;
    age: number;
    occupation: string;
    timeOfDeathLabel: string;
    causeSummary: string;
  };
  briefDescription: string;
  objectives: string[];
  introNote: string;
  witnesses: WitnessProfile[];
  timelineEvents: TimelineEvent[];
  crimeScene?: CrimeSceneConfig;
  locations?: PublicLocationNode[];
  availableTools?: DetectiveToolId[];
  puzzles?: PublicPuzzleInfo[];
  clueCount?: number;
}

export interface CampaignCaseSummary {
  caseId: CaseId;
  levelNumber: number;
  difficulty: DifficultyLevel;
  caseNumber: string;
  caseTitle: string;
  subtitle: string;
  location: string;
  date: string;
  briefDescription: string;
  objectives: string[];
  coverAssetKey: string;
  unlockRequiresCaseId: CaseId | null;
  exhibitCount: number;
  witnessCount: number;
  unlocked: boolean;
  completed: boolean;
  perfectCleared: boolean;
  bestScore: number;
  bestLiesIdentified: number;
  attempts: number;
}

export interface InterrogationMessage {
  id: string;
  witnessId: WitnessId;
  sender: 'detective' | 'witness';
  text: string;
  timestamp: string;
  mode?: AiMode;
  pressured?: boolean;
  confrontedEvidenceId?: EvidenceId | null;
  confrontedEvidenceLabel?: string | null;
}

export interface AccusationRationale {
  evidenceId: EvidenceId | '';
  explanation: string;
}

export interface AchievementDefinition {
  id: AchievementId;
  title: string;
  description: string;
}

export interface RewardInventory {
  hintTokens: number;
  scannerCharges: number;
  retryTokens: number;
}

export interface CareerRankInfo {
  title: string;
  level: number;
  currentXp: number;
  nextRankXp: number | null;
  progressPercent: number;
}

export interface PublicPlayerProfile {
  xp: number;
  careerRank: CareerRankInfo;
  inventory: RewardInventory;
  unlockedCaseIds: CaseId[];
  completedCaseIds: CaseId[];
  perfectCaseIds: CaseId[];
  unlockedTools?: DetectiveToolId[];
  achievements: Array<AchievementDefinition & { unlocked: boolean }>;
  totalCasesCompleted: number;
}

export interface RewardGrantSummary {
  alreadyClaimed: boolean;
  passed: boolean;
  firstClear: boolean;
  firstPerfect: boolean;
  xpEarned: number;
  difficultyBonusXp: number;
  firstClearBonusXp: number;
  noHintBonusXp: number;
  perfectBonusXp: number;
  tokensEarned: RewardInventory;
  newlyUnlockedCaseIds: CaseId[];
  newlyUnlockedTools?: DetectiveToolId[];
  newlyUnlockedAchievements: AchievementDefinition[];
  updatedProfile: PublicPlayerProfile;
}

export interface ScoreBreakdown {
  totalScore: number;
  maxPossibleScore: number;
  liesIdentified: number;
  totalLies: number;
  truthsIdentified: number;
  totalTruths: number;
  evidenceBonusesEarned: number;
  pointsFromLies: number;
  pointsFromTruths: number;
  pointsFromEvidence: number;
  passed: boolean;
  rankTitle: string;
  summaryFeedback: string;
  duplicatePrevented?: boolean;
  evaluatedAt: string;
  aiMode: AiMode;
  statementEvaluations: Array<{
    statementId: StatementId;
    statementText: string;
    playerVerdict: 'lie' | 'true';
    verdictCorrect: boolean;
    pointsAwarded: number;
    evidenceBonusAwarded: boolean;
    evidenceBonusPoints: number;
    judgeFeedback: string;
    submittedEvidenceId?: EvidenceId | null;
    submittedEvidenceLabel?: string | null;
    submittedExplanation?: string;
  }>;
}

export interface RevealPayload {
  caseId: CaseId;
  caseNumber: string;
  caseTitle: string;
  levelNumber: number;
  difficulty: DifficultyLevel;
  score: ScoreBreakdown;
  culprit: {
    name: string;
    role: string;
    motive: string;
  };
  establishedTruth: string[];
  lieLedger: Array<{
    lieOrder: 1 | 2 | 3;
    statementId: StatementId;
    falseStatement: string;
    correctFact: string;
    explanation: string;
    supportingEvidenceIds: EvidenceId[];
    supportingEvidenceLabels: string[];
    relevantWitnessIds: WitnessId[];
    relevantWitnessSummary: string;
    playerCaughtLie: boolean;
    evidenceBonusEarned: boolean;
  }>;
  trueStatements: Array<{
    statementId: StatementId;
    text: string;
    verificationNote: string;
    playerMarkedTrue: boolean;
  }>;
  confession: string;
  caseResolutionSummary: string;
  aiMode: AiMode;
  rewards?: RewardGrantSummary;
}

export interface CompletedCaseSummary {
  caseNumber: string;
  caseTitle: string;
  score: number;
  maxScore: number;
  liesIdentified: number;
  rankTitle: string;
  completedAt: string;
}

export type AuthIdentityProvider = 'local' | 'google' | 'firebase_google';
export type AccountRole = 'player' | 'admin';
export type AccountStatus = 'active' | 'disabled';
export type AuthStatus = 'loading' | 'guest' | 'authenticated' | 'expired' | 'error';

export interface PublicAccount {
  id: string;
  email: string;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  role: AccountRole;
  status: AccountStatus;
  emailVerified: boolean;
  providers: AuthIdentityProvider[];
  lastLoginAt: string | null;
  createdAt: string;
}

export interface GuestMigrationSummary {
  xpBefore: number;
  xpAfter: number;
  casesMerged: number;
  achievementsAdded: number;
  cluesAdvanced: number;
  puzzlesMerged: number;
  reboundSessionsCount: number;
}

export type GuestMigrationStatus =
  | 'skipped'
  | 'migrated'
  | 'already_linked'
  | 'no_guest_data'
  | 'failed';

export interface GuestMigrationState {
  attempted: boolean;
  status: GuestMigrationStatus;
  migrated: boolean;
  alreadyLinked: boolean;
  reboundSessionsCount: number;
  summary: GuestMigrationSummary | null;
  errorCode?: 'GUEST_ALREADY_LINKED' | 'MIGRATION_FAILED' | null;
  message?: string | null;
}
