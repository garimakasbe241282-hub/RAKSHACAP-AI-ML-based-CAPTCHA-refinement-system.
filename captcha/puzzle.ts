import crypto from 'node:crypto';
import { hashAnswer, safeCompareHex } from '../server/security.ts';

export interface PuzzleChallengeClientPayload {
  kind: 'alignment_puzzle';
  targetAngle: number;
  initialAngle: number;
  toleranceDeg: number;
  secondaryQuestion: string;
  secondaryOptions: string[];
}

export interface AccessibleChallengeClientPayload {
  kind: 'accessible_logic';
  question: string;
  options: Array<{ id: string; label: string }>;
}

export interface GeneratedAdvancedChallenge {
  challengeId: string;
  challengeType: 'Advanced';
  prompt: string;
  clientPayload: PuzzleChallengeClientPayload;
  expectedAnswerHash: string;
  expiresAt: string;
}

export interface GeneratedAccessibleChallenge {
  challengeId: string;
  challengeType: 'Accessible';
  prompt: string;
  clientPayload: AccessibleChallengeClientPayload;
  expectedAnswerHash: string;
  expiresAt: string;
}

const SECONDARY_CHECKS = [
  {
    question: 'Which number is greater than fifty?',
    options: ['14', '68', '29', '41'],
    answer: '68',
  },
  {
    question: 'Select the color of a clear daytime sky:',
    options: ['Crimson', 'Blue', 'Charcoal', 'Amber'],
    answer: 'Blue',
  },
  {
    question: 'Which shape has exactly three sides?',
    options: ['Square', 'Hexagon', 'Triangle', 'Circle'],
    answer: 'Triangle',
  },
];

const ACCESSIBLE_LOGIC_POOL = [
  {
    question: 'Complete the numeric sequence: 6, 12, 18, 24, ?',
    options: ['28', '30', '32', '36'],
    answer: '30',
  },
  {
    question: 'Which item does not belong in the group?',
    options: ['Oak Tree', 'Maple Tree', 'Pine Tree', 'Steel Wrench'],
    answer: 'Steel Wrench',
  },
  {
    question: 'If a meeting starts at 2:15 PM and lasts 45 minutes, when does it end?',
    options: ['2:45 PM', '3:00 PM', '3:15 PM', '3:30 PM'],
    answer: '3:00 PM',
  },
  {
    question: 'Which of the following is a prime number?',
    options: ['15', '21', '23', '27'],
    answer: '23',
  },
];

// Angular bucket width = 10 degrees; tolerance checks exact bucket or +/-1 adjacent bucket
export function generateAdvancedPuzzleChallenge(ttlMs = 240_000): GeneratedAdvancedChallenge {
  const challengeId = crypto.randomUUID();
  const targetAngle = crypto.randomInt(4, 32) * 10; // 40..310 deg in 10-deg steps
  const initialAngle = (targetAngle + crypto.randomInt(90, 260)) % 360;
  const check = SECONDARY_CHECKS[crypto.randomInt(0, SECONDARY_CHECKS.length)];

  const prompt = 'Align the inner geometric ring with the reference marker and answer the confirmation check.';
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  // Store canonical expected targetAngle:secondaryAnswer
  return {
    challengeId,
    challengeType: 'Advanced',
    prompt,
    clientPayload: {
      kind: 'alignment_puzzle',
      targetAngle,
      initialAngle,
      toleranceDeg: 12,
      secondaryQuestion: check.question,
      secondaryOptions: check.options,
    },
    expectedAnswerHash: hashAnswer(challengeId, `${targetAngle}:${check.answer}`),
    expiresAt,
  };
}

export function verifyAdvancedPuzzleHash(
  challengeId: string,
  expectedHash: string,
  submittedAngleRaw: unknown,
  submittedOptionRaw: unknown
): boolean {
  const angleNum = Number(submittedAngleRaw);
  const option = typeof submittedOptionRaw === 'string' ? submittedOptionRaw.trim() : '';
  if (!Number.isFinite(angleNum) || !option) return false;

  const normalizedAngle = ((Math.round(angleNum) % 360) + 360) % 360;
  // Server checks candidate target angles within +/-12 deg of submitted angle
  for (let delta = -12; delta <= 12; delta++) {
    const candidateTarget = ((normalizedAngle + delta) % 360 + 360) % 360;
    const candidateHash = hashAnswer(challengeId, `${candidateTarget}:${option}`);
    if (safeCompareHex(candidateHash, expectedHash)) {
      return true;
    }
  }
  return false;
}

export function generateAccessibleChallenge(ttlMs = 240_000): GeneratedAccessibleChallenge {
  const challengeId = crypto.randomUUID();
  const item = ACCESSIBLE_LOGIC_POOL[crypto.randomInt(0, ACCESSIBLE_LOGIC_POOL.length)];
  const optionsWithIds = item.options.map((label, idx) => ({
    id: `opt_${idx + 1}`,
    label,
  }));
  const answerOpt = optionsWithIds.find((o) => o.label === item.answer)!;

  return {
    challengeId,
    challengeType: 'Accessible',
    prompt: item.question,
    clientPayload: {
      kind: 'accessible_logic',
      question: item.question,
      options: optionsWithIds,
    },
    expectedAnswerHash: hashAnswer(challengeId, answerOpt.id),
    expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  };
}
