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

export type GamePhase = 'investigating' | 'accused' | 'revealed';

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

export type AgentRole = 'narrator' | 'witness' | 'judge' | 'case_designer';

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

export interface LocationNode {
  id: string;
  name: string;
  shortLabel: string;
  imageKey: string;
  ambientProfile: AmbientProfile;
  atmosphereNote: string;
  mapX: number;
  mapY: number;
  connectedLocationIds: string[];
  startsUnlocked: boolean;
  unlockRequiresClueId?: string;
  unlockRequiresPuzzleId?: string;
  hotspots: CrimeSceneHotspot[];
}

export interface ClueDefinition {
  id: string;
  title: string;
  category: ClueCategory;
  locationId?: string;
  linkedEvidenceId?: EvidenceId;
  linkedStatementIds: StatementId[];
  requiredTool?: DetectiveToolId;
  requiresClueId?: string;
  requiresPuzzleId?: string;
  summary: string;
  revealDetail: string;
  unlocksQuestionForWitness?: {
    witnessId: WitnessId;
    question: string;
  };
  xpValue?: number;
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
  revealDetail?: string; // populated ONLY when state >= 'inspected'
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

export interface PuzzleDefinition {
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
  expectedSelection?: string[]; // server-only for record_diff / photo_diff / audio_signal
  expectedOrder?: string[]; // server-only for torn_document / timeline_order
  expectedChoice?: string; // server-only for locked_container / fingerprint_match
  passcodeLabel?: string; // label for mechanical tumbler dials if locked_container uses digits
  passcodeLength?: number;
  rewardClueId?: string;
  unlocksLocationId?: string;
  rewardMessage: string;
  xpValue?: number;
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
  rewardMessage?: string; // populated ONLY after solved
}

export interface ClueCombinationRecipe {
  id: string;
  clueIds: [string, string];
  resultClueId?: string;
  resultTitle: string;
  resultDetail: string;
  linkedStatementIds: StatementId[];
  xpValue?: number;
}

export interface PublicCombinationState {
  id: string;
  clueIds: [string, string];
  resultClueId?: string;
  resultTitle: string;
  resultDetail: string;
  linkedStatementIds: StatementId[];
}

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

export interface SecretLieEntry {
  lieOrder: 1 | 2 | 3;
  statementId: StatementId;
  falseStatement: string;
  correctFact: string;
  explanation: string;
  supportingEvidenceIds: EvidenceId[];
  supportingEvidenceLabels: string[];
  relevantWitnessIds: WitnessId[];
  relevantWitnessSummary: string;
  anchorKeywords: string[];
}

export interface InternalStatement {
  id: StatementId;
  order: number;
  slotKey: string;
  text: string;
  isLie: boolean;
  truthFact: string;
  explanation: string;
  supportingEvidenceIds: EvidenceId[];
  relevantWitnessIds: WitnessId[];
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

export interface WitnessProfilePublic {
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

export interface WitnessDefinition extends WitnessProfilePublic {
  isCulprit: boolean;
  systemPersona: string;
  knownFacts: string[];
  boundaries: string[];
  fallbackReplies: Array<{
    keywords: string[];
    reply: string;
  }>;
  defaultFallback: string;
  pressureFallbackReplies?: Array<{
    keywords: string[];
    reply: string;
  }>;
  defaultPressureFallback?: string;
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
  witnesses: WitnessProfilePublic[];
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

export interface CulpritInfo {
  witnessId: WitnessId;
  name: string;
  role: string;
  motive: string;
}

export interface StatementTemplate {
  id: StatementId;
  order: number;
  slotKey: string;
  lieOrder?: 1 | 2 | 3;
  isLie: boolean;
  defaultText: string;
  requiredAnchors: string[];
  forbiddenTerms?: string[];
  truthFact: string;
  explanation: string;
  supportingEvidenceIds: EvidenceId[];
  relevantWitnessIds: WitnessId[];
  relevantWitnessSummary: string;
  contradictionKeywords: string[];
  writtenContradictionAnchors?: string[];
  writtenRejectTerms?: string[];
}

export interface CaseDefinition {
  caseId?: CaseId;
  levelNumber?: number;
  difficulty?: DifficultyLevel;
  unlockRequiresCaseId?: CaseId | null;
  coverAssetKey?: string;
  caseNumber: string;
  caseTitle: string;
  subtitle: string;
  location: string;
  date: string;
  victim: PublicCaseInfo['victim'];
  culprit?: CulpritInfo;
  briefDescription: string;
  objectives: string[];
  introNote: string;
  establishedTruth: string[];
  timelineEvents?: TimelineEvent[];
  crimeScene?: CrimeSceneConfig;
  locations?: LocationNode[];
  availableTools?: DetectiveToolId[];
  clues?: ClueDefinition[];
  puzzles?: PuzzleDefinition[];
  combinations?: ClueCombinationRecipe[];
  hintTemplates?: Partial<Record<StatementId, string>>;
  scannerLinks?: ScannerLink[];
  statementTemplates: StatementTemplate[];
  evidence: EvidenceItem[];
  witnesses: WitnessDefinition[];
  defaultConfession: string;
  caseResolutionSummary: string;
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

export interface PlayerAccusationInput {
  selectedLieIds: StatementId[];
  rationaleByStatement?: Partial<Record<StatementId, {
    evidenceId?: EvidenceId | '';
    explanation?: string;
  }>>;
  generalNote?: string;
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

export interface CaseProgressRecord {
  caseId: CaseId;
  attempts: number;
  completed: boolean;
  perfectCleared: boolean;
  bestScore: number;
  bestLiesIdentified: number;
  lastPlayedAt: string;
  firstClearedAt?: string;
}

export interface PlayerProfile {
  tokenHash: string;
  createdAt: string;
  updatedAt: string;
  xp: number;
  inventory: RewardInventory;
  unlockedCaseIds: CaseId[];
  caseProgress: Record<string, CaseProgressRecord>;
  firstClearCaseIds: CaseId[];
  firstPerfectCaseIds: CaseId[];
  claimedSessionIds: string[];
  achievements: AchievementId[];
  unlockedTools?: DetectiveToolId[];
  discoveredCluesByCase?: Record<string, Record<string, ClueDiscoveryState>>;
  inspectedHotspotsByCase?: Record<string, string[]>;
  visitedLocationsByCase?: Record<string, string[]>;
  unlockedLocationsByCase?: Record<string, string[]>;
  solvedPuzzlesByCase?: Record<string, string[]>;
  completedCombinationsByCase?: Record<string, string[]>;
  rewardedClueIdsByCase?: Record<string, string[]>;
  rewardedPuzzleIdsByCase?: Record<string, string[]>;
}

export interface PublicPlayerProfile {
  xp: number;
  careerRank: CareerRankInfo;
  inventory: RewardInventory;
  unlockedCaseIds: CaseId[];
  completedCaseIds: CaseId[];
  perfectCaseIds: CaseId[];
  unlockedTools: DetectiveToolId[];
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

export interface RevealedHint {
  statementId: StatementId | null;
  hint: string;
  mode: AiMode;
  stage?: InvestigationStage;
  createdAt: string;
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
  | 'chat_message'
  | 'room_closed';

export type ProfileVisibility = 'public' | 'friends' | 'private';

export type NotificationKind =
  | 'friend_request'
  | 'friend_accepted'
  | 'private_message'
  | 'global_mention'
  | 'room_invite'
  | 'room_activity'
  | 'leaderboard_achievement'
  | 'weekly_win'
  | 'moderation';

export type ReportSurface = 'private' | 'global' | 'room' | 'profile';
export type ReportStatus = 'open' | 'reviewed' | 'dismissed' | 'actioned';
export type XpEventSource = 'case_clear' | 'case_retry' | 'clue' | 'hotspot' | 'combo' | 'puzzle';

export interface UserPrivacySettings {
  profileVisibility: ProfileVisibility;
  showOnlineStatus: boolean;
  showStats: boolean;
  showAchievements: boolean;
  showActivity: boolean;
  showLeaderboard: boolean;
  allowFriendRequests: boolean;
  notifyFriendRequests: boolean;
  notifyPrivateMessages: boolean;
  notifyGlobalMentions: boolean;
  notifyRoomInvites: boolean;
  notifyLeaderboards: boolean;
}

export interface PublicPlayerCard {
  accountId: string;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  level: number;
  careerTitle: string;
  online: boolean | null;
  isFriend?: boolean;
  requestState?: 'none' | 'outgoing' | 'incoming' | 'blocked';
  pendingRequestId?: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  accountId: string | null;
  username: string | null;
  displayName: string;
  photoUrl: string | null;
  xpEarned: number;
  totalXp: number;
  level: number;
  careerTitle: string;
  bestScore: number;
  casesCompleted: number;
  achievementCount: number;
  topBadges: AchievementId[];
  isYou: boolean;
}

export interface CoopRoomChatMessage {
  messageId: number;
  roomCode: string;
  senderAccountId: string | null;
  senderDisplayName: string;
  senderUsername: string | null;
  senderPhotoUrl: string | null;
  isYou: boolean;
  body: string;
  createdAt: string;
}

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
  phase: GamePhase;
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

export interface ScannerResult {
  links: ScannerLink[];
  createdAt: string;
}

export interface AgentExecutionTelemetry {
  agent: AgentRole;
  action: string;
  mode: AiMode;
  durationMs: number;
  fallbackUsed: boolean;
}

export interface GameSession {
  sessionId: string;
  caseId: CaseId;
  caseNumber: string;
  playerTokenHash?: string;
  createdAt: string;
  phase: GamePhase;
  aiModeUsed: AiMode;
  aiNotice?: string;
  statements: InternalStatement[];
  lieLedger: SecretLieEntry[];
  interrogationHistory: Record<WitnessId, InterrogationMessage[]>;
  inspectedEvidenceIds: EvidenceId[];
  hintsUsed: number;
  revealedHints: RevealedHint[];
  scannerUsed: boolean;
  scannerResult?: ScannerResult;
  retryUsedCount: number;
  pressuredWitnessIds: WitnessId[];
  submittedAccusation?: PlayerAccusationInput;
  score?: ScoreBreakdown;
  revealedPayload?: RevealPayload;
  rewardGrant?: RewardGrantSummary;
  telemetry: AgentExecutionTelemetry[];
  lastAskAt?: number;
}
