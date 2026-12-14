export interface AuthUser {
  id?: string;
  username: string | null;
  email?: string;
  role: 'guest' | 'user' | 'admin';
}

export interface ClientSessionState {
  token: string;
  csrfToken: string;
  sessionId: string;
  role: 'guest' | 'user' | 'admin';
  username: string | null;
  authenticated: boolean;
}

export type AppPage = 'overview' | 'verify' | 'admin' | 'account';

export interface SimpleChallengePayload {
  kind: 'arithmetic';
  question: string;
  hint: string;
}

export interface ImageTile {
  tileId: string;
  imageUrl: string;
  cropClass: string;
  altLabel: string;
}

export interface ImageChallengePayload {
  kind: 'image_grid';
  targetLabel: string;
  requiredCount: number;
  tiles: ImageTile[];
}

export interface AlignmentPuzzlePayload {
  kind: 'alignment_puzzle';
  targetAngle: number;
  initialAngle: number;
  toleranceDeg: number;
  secondaryQuestion: string;
  secondaryOptions: string[];
}

export interface AccessibleLogicPayload {
  kind: 'accessible_logic';
  question: string;
  options: Array<{ id: string; label: string }>;
}

export type ChallengePayload =
  | SimpleChallengePayload
  | ImageChallengePayload
  | AlignmentPuzzlePayload
  | AccessibleLogicPayload;

export interface ActiveChallenge {
  challengeId: string;
  challengeType: 'Simple' | 'Image' | 'Advanced' | 'Accessible';
  riskCategory: 'Low' | 'Medium' | 'High';
  prompt: string;
  expiresAt: string;
  payload: ChallengePayload;
  accessibleAvailable: boolean;
}

export interface VerificationResult {
  verified: boolean;
  status: 'Passed' | 'Failed' | 'Expired';
  challengeType: 'None' | 'Simple' | 'Image' | 'Advanced' | 'Accessible';
  riskCategory: 'Low' | 'Medium' | 'High';
  accessGranted: boolean;
  verificationToken: string | null;
  message: string;
}

export interface AdminDashboardData {
  summary: {
    totalSessions: number;
    successfulVerifications: number;
    failedAttempts: number;
    suspiciousSessions: number;
    demoSeedCount: number;
  };
  riskDistribution: {
    Low: number;
    Medium: number;
    High: number;
  };
  challengeDistribution: Record<string, number>;
  classPredictions: {
    Human: number;
    Bot: number;
  };
  dailyActivity: Array<{
    day: string;
    passed: number;
    failed: number;
  }>;
  recentRecords: Array<{
    sessionRef: string;
    challengeType: string;
    riskScore: number;
    riskCategory: 'Low' | 'Medium' | 'High';
    predictedClass: 'Human' | 'Bot';
    status: string;
    accessGranted: number;
    isDemoSeed: number;
    createdAt: string;
  }>;
  thresholds: {
    lowMax: number;
    mediumMax: number;
    lowRiskPolicy: 'auto_pass' | 'simple_challenge';
  };
  modelInfo: {
    modelMode: string;
    datasetNote: string;
    treeCount: number;
    sampleCount: number;
    holdoutAccuracy: number | null;
    trainedAt: string;
  };
}
