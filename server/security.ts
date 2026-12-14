import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from '../database/database.ts';

const SERVER_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface AuthenticatedSession {
  sessionId: string;
  userId: string | null;
  role: 'guest' | 'user' | 'admin';
  username: string | null;
  csrfToken: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derived);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function hashAnswer(challengeId: string, normalizedAnswer: string): string {
  return crypto
    .createHmac('sha256', SERVER_SECRET)
    .update(`${challengeId}:${normalizedAnswer}`)
    .digest('hex');
}

export function safeCompareHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSession(userId: string | null, ttlMs = 2 * 60 * 60 * 1000): {
  sessionId: string;
  token: string;
  csrfToken: string;
  expiresAt: string;
} {
  const sessionId = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  db.prepare(`
    INSERT INTO user_sessions (id, user_id, token_hash, csrf_token, expires_at, created_at, last_active_at, is_revoked)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0)
  `).run(sessionId, userId, hashToken(token), csrfToken, expiresAt, now.toISOString(), now.toISOString());

  return { sessionId, token, csrfToken, expiresAt };
}

export function getSessionFromToken(token: string): AuthenticatedSession | null {
  if (!token || typeof token !== 'string' || token.length < 32) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(`
      SELECT s.id as session_id, s.user_id, s.csrf_token, s.expires_at, s.is_revoked,
             u.username, u.role
      FROM user_sessions s
      LEFT JOIN users u ON s.user_id = u.id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        session_id: string;
        user_id: string | null;
        csrf_token: string;
        expires_at: string;
        is_revoked: number;
        username: string | null;
        role: 'user' | 'admin' | null;
      }
    | undefined;

  if (!row || row.is_revoked === 1) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare(`UPDATE user_sessions SET is_revoked = 1 WHERE id = ?`).run(row.session_id);
    return null;
  }

  db.prepare(`UPDATE user_sessions SET last_active_at = ? WHERE id = ?`).run(
    new Date().toISOString(),
    row.session_id
  );

  return {
    sessionId: row.session_id,
    userId: row.user_id,
    role: row.user_id && row.role ? row.role : 'guest',
    username: row.username ?? null,
    csrfToken: row.csrf_token,
  };
}

export function revokeSession(sessionId: string): void {
  db.prepare(`UPDATE user_sessions SET is_revoked = 1 WHERE id = ?`).run(sessionId);
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim();
}

export function requireSession(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Active verification or user session is required.' });
    return;
  }
  const session = getSessionFromToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please reinitialize.' });
    return;
  }
  (req as Request & { authSession: AuthenticatedSession }).authSession = session;
  next();
}

export function requireCsrf(req: Request, res: Response, next: NextFunction): void {
  const session = (req as Request & { authSession?: AuthenticatedSession }).authSession;
  if (!session) {
    res.status(401).json({ error: 'Session missing for CSRF validation.' });
    return;
  }
  const csrfHeader = req.headers['x-csrf-token'];
  if (typeof csrfHeader !== 'string' || csrfHeader.length !== session.csrfToken.length) {
    res.status(400).json({ error: 'Invalid or missing CSRF token.' });
    return;
  }
  const a = Buffer.from(csrfHeader, 'utf8');
  const b = Buffer.from(session.csrfToken, 'utf8');
  if (!crypto.timingSafeEqual(a, b)) {
    res.status(400).json({ error: 'CSRF token mismatch.' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = (req as Request & { authSession?: AuthenticatedSession }).authSession;
  if (!session || session.role !== 'admin') {
    res.status(401).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

// Sliding window rate limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);

    if (timestamps.length >= maxRequests) {
      const retryAfterSec = Math.ceil((timestamps[0] + windowMs - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      res.status(429).json({
        error: `Rate limit exceeded for ${bucketName}. Try again in ${Math.max(1, retryAfterSec)}s.`,
      });
      return;
    }

    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    next();
  };
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

export function isValidUsername(username: string): boolean {
  return /^[a-zA-Z0-9_.-]{3,32}$/.test(username);
}
