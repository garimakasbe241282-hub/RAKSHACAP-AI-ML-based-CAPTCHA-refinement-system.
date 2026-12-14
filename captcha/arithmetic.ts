import crypto from 'node:crypto';
import { hashAnswer } from '../server/security.ts';

export interface SimpleChallengeClientPayload {
  kind: 'arithmetic';
  question: string;
  hint: string;
}

export interface GeneratedChallenge {
  challengeId: string;
  challengeType: 'Simple';
  prompt: string;
  clientPayload: SimpleChallengeClientPayload;
  expectedAnswerHash: string;
  expiresAt: string;
}

export function generateArithmeticChallenge(ttlMs = 180_000): GeneratedChallenge {
  const challengeId = crypto.randomUUID();
  const opIndex = crypto.randomInt(0, 3);
  let a = 0;
  let b = 0;
  let answer = 0;
  let expr = '';

  if (opIndex === 0) {
    a = crypto.randomInt(7, 36);
    b = crypto.randomInt(4, 29);
    answer = a + b;
    expr = `${a} + ${b}`;
  } else if (opIndex === 1) {
    a = crypto.randomInt(18, 54);
    b = crypto.randomInt(3, a - 2);
    answer = a - b;
    expr = `${a} - ${b}`;
  } else {
    a = crypto.randomInt(3, 12);
    b = crypto.randomInt(3, 12);
    answer = a * b;
    expr = `${a} × ${b}`;
  }

  const prompt = `Solve the arithmetic expression to complete verification: ${expr} = ?`;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  return {
    challengeId,
    challengeType: 'Simple',
    prompt,
    clientPayload: {
      kind: 'arithmetic',
      question: `${expr} = ?`,
      hint: 'Enter the integer result.',
    },
    expectedAnswerHash: hashAnswer(challengeId, String(answer)),
    expiresAt,
  };
}

export function normalizeArithmeticAnswer(rawAnswer: unknown): string {
  if (typeof rawAnswer === 'number' && Number.isFinite(rawAnswer)) {
    return String(Math.trunc(rawAnswer));
  }
  if (typeof rawAnswer === 'string') {
    return rawAnswer.trim();
  }
  return '';
}
