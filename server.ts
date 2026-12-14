import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import {
  generateArithmeticChallenge,
  normalizeArithmeticAnswer,
} from './captcha/arithmetic.ts';
import {
  generateImageChallenge,
  normalizeImageAnswer,
} from './captcha/imageCaptcha.ts';
import {
  generateAccessibleChallenge,
  generateAdvancedPuzzleChallenge,
  verifyAdvancedPuzzleHash,
} from './captcha/puzzle.ts';
import {
  db,
  getRiskThresholds,
  initializeDatabase,
  updateRiskThresholds,
} from './database/database.ts';
import {
  extractBehaviourFeatures,
  sanitizeRawPayload,
} from './ml/featureExtraction.ts';
import { getModel, predictRisk } from './ml/randomForest.ts';
import {
  type AuthenticatedSession,
  createSession,
  extractBearerToken,
  getSessionFromToken,
  hashAnswer,
  hashPassword,
  isValidEmail,
  isValidUsername,
  rateLimit,
  requireAdmin,
  requireCsrf,
  requireSession,
  revokeSession,
  safeCompareHex,
  verifyPassword,
} from './server/security.ts';

dotenv.config();

type AuthedRequest = Request & { authSession: AuthenticatedSession };

initializeDatabase();
const initialModel = getModel();

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(express.json({ limit: '256kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Public health & demonstration mode disclosure
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    modelMode: initialModel.modelMode,
    treeCount: initialModel.treeCount,
    sampleCount: initialModel.sampleCount,
    datasetNote: initialModel.datasetNote,
  });
});

// Session & admin claim bootstrap status
app.get('/api/session/status', (req, res) => {
  const adminRow = db
    .prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`)
    .get() as { cnt: number };
  const hasAdmin = adminRow.cnt > 0;
  const adminPasscodeConfigured = Boolean(
    process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0
  );

  const bearer = extractBearerToken(req);
  const active = bearer ? getSessionFromToken(bearer) : null;

  res.json({
    hasAdmin,
    adminPasscodeConfigured,
    session: active
      ? {
          sessionId: active.sessionId,
          authenticated: Boolean(active.userId),
          role: active.role,
          username: active.username,
          csrfToken: active.csrfToken,
        }
      : null,
  });
});

// Initialize guest or ephemeral verification session
app.post('/api/session/init', rateLimit('session_init', 40, 60_000), (_req, res) => {
  const session = createSession(null);
  res.status(201).json({
    sessionId: session.sessionId,
    token: session.token,
    csrfToken: session.csrfToken,
    expiresAt: session.expiresAt,
    role: 'guest',
    username: null,
  });
});

// Register standard user account
app.post('/api/auth/register', rateLimit('auth_register', 12, 60_000), (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!isValidUsername(username)) {
    res.status(400).json({
      error: 'Username must be 3-32 characters (letters, numbers, _, ., -).',
    });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid email address.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id FROM users WHERE email = ? OR username = ?`)
    .get(email, username) as { id: string } | undefined;
  if (existing) {
    res.status(409).json({ error: 'An account with that username or email already exists.' });
    return;
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, username, email, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, 'user', ?)
  `).run(userId, username, email, passwordHash, createdAt);

  const session = createSession(userId);
  res.status(201).json({
    token: session.token,
    csrfToken: session.csrfToken,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: { id: userId, username, email, role: 'user' as const },
  });
});

// Login user or admin
app.post('/api/auth/login', rateLimit('auth_login', 15, 60_000), (req, res) => {
  const identifier =
    typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!identifier || !password || password.length > 128) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  const user = db
    .prepare(`
      SELECT id, username, email, password_hash, role
      FROM users
      WHERE LOWER(email) = ? OR LOWER(username) = ?
    `)
    .get(identifier, identifier) as
    | {
        id: string;
        username: string;
        email: string;
        password_hash: string;
        role: 'user' | 'admin';
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  const session = createSession(user.id);
  res.json({
    token: session.token,
    csrfToken: session.csrfToken,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    },
  });
});

// One-time first-run admin setup or ADMIN_PASSCODE verification
app.post('/api/auth/setup-admin', rateLimit('auth_admin_setup', 10, 60_000), (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';

  const envPasscode = process.env.ADMIN_PASSCODE?.trim() || '';
  const adminCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'`).get() as { cnt: number }
  ).cnt;

  if (envPasscode) {
    const providedDigest = crypto.createHash('sha256').update(passcode).digest();
    const expectedDigest = crypto.createHash('sha256').update(envPasscode).digest();
    if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
      res.status(401).json({
        error:
          'Invalid administrator setup passcode. Enter the exact ADMIN_PASSCODE value saved in Settings -> Secrets.',
      });
      return;
    }
  } else if (adminCount > 0) {
    res.status(409).json({
      error: 'Administrator account has already been claimed. Please sign in.',
    });
    return;
  }

  if (!isValidUsername(username)) {
    res.status(400).json({
      error: 'Admin username must be 3-32 characters (letters, numbers, _, ., -).',
    });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please provide a valid administrator email.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const existingUser = db
    .prepare(`SELECT id FROM users WHERE email = ? OR username = ?`)
    .get(email, username) as { id: string } | undefined;
  if (existingUser) {
    res.status(409).json({ error: 'Username or email is already registered.' });
    return;
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const createdAt = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, username, email, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, 'admin', ?)
  `).run(userId, username, email, passwordHash, createdAt);

  const session = createSession(userId);
  res.status(201).json({
    token: session.token,
    csrfToken: session.csrfToken,
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: { id: userId, username, email, role: 'admin' as const },
  });
});

// Logout
app.post('/api/auth/logout', requireSession, requireCsrf, (req, res) => {
  const { authSession } = req as AuthedRequest;
  revokeSession(authSession.sessionId);
  res.json({ ok: true });
});

// Behavioural telemetry submission -> Feature Extraction -> ML Prediction -> Adaptive Challenge
app.post(
  '/api/behaviour/analyze',
  rateLimit('behaviour_analyze', 30, 60_000),
  requireSession,
  requireCsrf,
  (req, res) => {
    const { authSession } = req as AuthedRequest;
    const sanitized = sanitizeRawPayload(req.body);
    const features = extractBehaviourFeatures(sanitized);
    const thresholds = getRiskThresholds();
    const prediction = predictRisk(features, thresholds);

    const featureId = crypto.randomUUID();
    const predictionId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    const insertFeature = db.prepare(`
      INSERT INTO behavioural_features (
        id, session_id, mouse_point_count, avg_mouse_speed, mouse_speed_std,
        path_linearity, click_count, click_frequency, avg_inter_click_ms,
        key_event_count, avg_inter_key_ms, key_timing_std, session_duration_ms,
        interaction_frequency, accessibility_mode, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertPrediction = db.prepare(`
      INSERT INTO risk_predictions (
        id, session_id, feature_id, risk_score, risk_category, predicted_class,
        model_mode, tree_votes_bot, tree_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Policy check: Low risk with auto_pass policy
    if (prediction.riskCategory === 'Low' && thresholds.lowRiskPolicy === 'auto_pass') {
      const verificationToken = `sct_${crypto.randomBytes(24).toString('hex')}`;
      const recordId = crypto.randomUUID();

      db.transaction(() => {
        insertFeature.run(
          featureId,
          authSession.sessionId,
          features.mousePointCount,
          features.avgMouseSpeed,
          features.mouseSpeedStd,
          features.pathLinearity,
          features.clickCount,
          features.clickFrequency,
          features.avgInterClickMs,
          features.keyEventCount,
          features.avgInterKeyMs,
          features.keyTimingStd,
          features.sessionDurationMs,
          features.interactionFrequency,
          features.accessibilityMode ? 1 : 0,
          nowIso
        );
        insertPrediction.run(
          predictionId,
          authSession.sessionId,
          featureId,
          prediction.riskScore,
          prediction.riskCategory,
          prediction.predictedClass,
          prediction.modelMode,
          prediction.treeVotesBot,
          prediction.treeCount,
          nowIso
        );
        db.prepare(`
          INSERT INTO verification_records (
            id, session_id, user_id, challenge_id, challenge_type,
            risk_score, risk_category, predicted_class, status,
            access_granted, verification_token, is_demo_seed, created_at
          ) VALUES (?, ?, ?, NULL, 'None', ?, ?, ?, 'Passed', 1, ?, 0, ?)
        `).run(
          recordId,
          authSession.sessionId,
          authSession.userId,
          prediction.riskScore,
          prediction.riskCategory,
          prediction.predictedClass,
          verificationToken,
          nowIso
        );
      })();

      res.json({
        step: 'completed',
        riskCategory: prediction.riskCategory,
        challengeType: 'None',
        status: 'Passed',
        accessGranted: true,
        verificationToken,
        message: 'Low-risk behavioural profile verified automatically without additional friction.',
      });
      return;
    }

    // Generate adaptive challenge based on risk category
    const challenge =
      features.accessibilityMode && prediction.riskCategory === 'Medium'
        ? generateAccessibleChallenge()
        : prediction.riskCategory === 'Low'
          ? generateArithmeticChallenge()
          : prediction.riskCategory === 'Medium'
            ? generateImageChallenge()
            : generateAdvancedPuzzleChallenge();

    db.transaction(() => {
      insertFeature.run(
        featureId,
        authSession.sessionId,
        features.mousePointCount,
        features.avgMouseSpeed,
        features.mouseSpeedStd,
        features.pathLinearity,
        features.clickCount,
        features.clickFrequency,
        features.avgInterClickMs,
        features.keyEventCount,
        features.avgInterKeyMs,
        features.keyTimingStd,
        features.sessionDurationMs,
        features.interactionFrequency,
        features.accessibilityMode ? 1 : 0,
        nowIso
      );
      insertPrediction.run(
        predictionId,
        authSession.sessionId,
        featureId,
        prediction.riskScore,
        prediction.riskCategory,
        prediction.predictedClass,
        prediction.modelMode,
        prediction.treeVotesBot,
        prediction.treeCount,
        nowIso
      );
      db.prepare(`
        INSERT INTO captcha_challenges (
          id, session_id, prediction_id, challenge_type, prompt,
          payload_json, expected_answer_hash, expires_at, is_used, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        challenge.challengeId,
        authSession.sessionId,
        predictionId,
        challenge.challengeType,
        challenge.prompt,
        JSON.stringify(challenge.clientPayload),
        challenge.expectedAnswerHash,
        challenge.expiresAt,
        nowIso
      );
    })();

    // Do not expose raw risk scores or internal tree votes to ordinary users
    res.json({
      step: 'challenge',
      challengeId: challenge.challengeId,
      challengeType: challenge.challengeType,
      riskCategory: prediction.riskCategory,
      prompt: challenge.prompt,
      expiresAt: challenge.expiresAt,
      payload: challenge.clientPayload,
      accessibleAvailable: challenge.challengeType !== 'Accessible',
    });
  }
);

// Switch active challenge to accessible keyboard/screen-reader alternative
app.post(
  '/api/captcha/accessible',
  rateLimit('captcha_accessible', 20, 60_000),
  requireSession,
  requireCsrf,
  (req, res) => {
    const { authSession } = req as AuthedRequest;
    const previousChallengeId =
      typeof req.body?.previousChallengeId === 'string' ? req.body.previousChallengeId.trim() : '';

    if (!previousChallengeId) {
      res.status(400).json({ error: 'previousChallengeId is required.' });
      return;
    }

    const prevRow = db
      .prepare(`
        SELECT c.id, c.prediction_id, c.is_used, p.risk_category
        FROM captcha_challenges c
        JOIN risk_predictions p ON c.prediction_id = p.id
        WHERE c.id = ? AND c.session_id = ?
      `)
      .get(previousChallengeId, authSession.sessionId) as
      | {
          id: string;
          prediction_id: string;
          is_used: number;
          risk_category: 'Low' | 'Medium' | 'High';
        }
      | undefined;

    if (!prevRow || prevRow.is_used === 1) {
      res.status(400).json({ error: 'Active challenge not found or already consumed.' });
      return;
    }

    const accessible = generateAccessibleChallenge();
    const nowIso = new Date().toISOString();

    db.transaction(() => {
      db.prepare(`UPDATE captcha_challenges SET is_used = 1 WHERE id = ?`).run(prevRow.id);
      db.prepare(`
        INSERT INTO captcha_challenges (
          id, session_id, prediction_id, challenge_type, prompt,
          payload_json, expected_answer_hash, expires_at, is_used, created_at
        ) VALUES (?, ?, ?, 'Accessible', ?, ?, ?, ?, 0, ?)
      `).run(
        accessible.challengeId,
        authSession.sessionId,
        prevRow.prediction_id,
        accessible.prompt,
        JSON.stringify(accessible.clientPayload),
        accessible.expectedAnswerHash,
        accessible.expiresAt,
        nowIso
      );
    })();

    res.json({
      step: 'challenge',
      challengeId: accessible.challengeId,
      challengeType: accessible.challengeType,
      riskCategory: prevRow.risk_category,
      prompt: accessible.prompt,
      expiresAt: accessible.expiresAt,
      payload: accessible.clientPayload,
      accessibleAvailable: false,
    });
  }
);

// Verify CAPTCHA challenge (atomic single-use consumption prevents replay attacks)
app.post(
  '/api/captcha/verify',
  rateLimit('captcha_verify', 25, 60_000),
  requireSession,
  requireCsrf,
  (req, res) => {
    const { authSession } = req as AuthedRequest;
    const challengeId =
      typeof req.body?.challengeId === 'string' ? req.body.challengeId.trim() : '';

    if (!challengeId) {
      res.status(400).json({ error: 'challengeId is required.' });
      return;
    }

    const result = db.transaction(() => {
      const row = db
        .prepare(`
          SELECT c.id, c.session_id, c.challenge_type, c.expected_answer_hash,
                 c.expires_at, c.is_used, p.risk_score, p.risk_category, p.predicted_class
          FROM captcha_challenges c
          JOIN risk_predictions p ON c.prediction_id = p.id
          WHERE c.id = ? AND c.session_id = ?
        `)
        .get(challengeId, authSession.sessionId) as
        | {
            id: string;
            session_id: string;
            challenge_type: 'Simple' | 'Image' | 'Advanced' | 'Accessible';
            expected_answer_hash: string;
            expires_at: string;
            is_used: number;
            risk_score: number;
            risk_category: 'Low' | 'Medium' | 'High';
            predicted_class: 'Human' | 'Bot';
          }
        | undefined;

      if (!row) {
        return { httpStatus: 404, error: 'Challenge not found for this session.' };
      }

      if (row.is_used === 1) {
        return {
          httpStatus: 409,
          error: 'This challenge has already been used. Replay attempts are blocked.',
        };
      }

      // Atomically mark used to block concurrent replay attacks
      const updateRes = db
        .prepare(`UPDATE captcha_challenges SET is_used = 1 WHERE id = ? AND is_used = 0`)
        .run(row.id);
      if (updateRes.changes === 0) {
        return { httpStatus: 409, error: 'Challenge already consumed.' };
      }

      const nowIso = new Date().toISOString();
      const expired = new Date(row.expires_at).getTime() <= Date.now();
      if (expired) {
        db.prepare(`
          INSERT INTO verification_records (
            id, session_id, user_id, challenge_id, challenge_type,
            risk_score, risk_category, predicted_class, status,
            access_granted, verification_token, is_demo_seed, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Expired', 0, NULL, 0, ?)
        `).run(
          crypto.randomUUID(),
          authSession.sessionId,
          authSession.userId,
          row.id,
          row.challenge_type,
          row.risk_score,
          row.risk_category,
          row.predicted_class,
          nowIso
        );
        return {
          httpStatus: 200,
          payload: {
            verified: false,
            status: 'Expired',
            challengeType: row.challenge_type,
            riskCategory: row.risk_category,
            accessGranted: false,
            verificationToken: null,
            message: 'Challenge expired. Please run a fresh verification check.',
          },
        };
      }

      let isCorrect = false;
      if (row.challenge_type === 'Simple') {
        const normalized = normalizeArithmeticAnswer(req.body?.answer);
        if (normalized) {
          isCorrect = safeCompareHex(hashAnswer(row.id, normalized), row.expected_answer_hash);
        }
      } else if (row.challenge_type === 'Image') {
        const normalized = normalizeImageAnswer(req.body?.selectedTileIds);
        if (normalized) {
          isCorrect = safeCompareHex(hashAnswer(row.id, normalized), row.expected_answer_hash);
        }
      } else if (row.challenge_type === 'Advanced') {
        isCorrect = verifyAdvancedPuzzleHash(
          row.id,
          row.expected_answer_hash,
          req.body?.angle,
          req.body?.secondaryOption
        );
      } else if (row.challenge_type === 'Accessible') {
        const optId = typeof req.body?.selectedOptionId === 'string' ? req.body.selectedOptionId.trim() : '';
        if (optId) {
          isCorrect = safeCompareHex(hashAnswer(row.id, optId), row.expected_answer_hash);
        }
      }

      const status = isCorrect ? 'Passed' : 'Failed';
      const accessGranted = isCorrect ? 1 : 0;
      const verificationToken = isCorrect ? `sct_${crypto.randomBytes(24).toString('hex')}` : null;

      db.prepare(`
        INSERT INTO verification_records (
          id, session_id, user_id, challenge_id, challenge_type,
          risk_score, risk_category, predicted_class, status,
          access_granted, verification_token, is_demo_seed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        crypto.randomUUID(),
        authSession.sessionId,
        authSession.userId,
        row.id,
        row.challenge_type,
        row.risk_score,
        row.risk_category,
        row.predicted_class,
        status,
        accessGranted,
        verificationToken,
        nowIso
      );

      return {
        httpStatus: 200,
        payload: {
          verified: isCorrect,
          status,
          challengeType: row.challenge_type,
          riskCategory: row.risk_category,
          accessGranted: isCorrect,
          verificationToken,
          message: isCorrect
            ? 'Human verification passed. Single-use access token issued.'
            : 'Verification failed. Additional verification is required before access can be granted.',
        },
      };
    })();

    if ('error' in result) {
      res.status(result.httpStatus).json({ error: result.error });
      return;
    }

    res.status(result.httpStatus).json(result.payload);
  }
);

// Admin Dashboard Aggregated Analytics (strictly protected, zero passwords or PII exposed)
app.get(
  '/api/admin/dashboard',
  requireSession,
  requireAdmin,
  (_req, res) => {
    const totals = db
      .prepare(`
        SELECT
          COUNT(*) as totalSessions,
          SUM(CASE WHEN status = 'Passed' THEN 1 ELSE 0 END) as successfulVerifications,
          SUM(CASE WHEN status != 'Passed' THEN 1 ELSE 0 END) as failedAttempts,
          SUM(CASE WHEN risk_category = 'High' OR predicted_class = 'Bot' THEN 1 ELSE 0 END) as suspiciousSessions,
          SUM(CASE WHEN is_demo_seed = 1 THEN 1 ELSE 0 END) as demoSeedCount
        FROM verification_records
      `)
      .get() as {
      totalSessions: number;
      successfulVerifications: number | null;
      failedAttempts: number | null;
      suspiciousSessions: number | null;
      demoSeedCount: number | null;
    };

    const riskRows = db
      .prepare(`SELECT risk_category as cat, COUNT(*) as cnt FROM verification_records GROUP BY risk_category`)
      .all() as Array<{ cat: 'Low' | 'Medium' | 'High'; cnt: number }>;
    const riskDistribution = { Low: 0, Medium: 0, High: 0 };
    for (const r of riskRows) riskDistribution[r.cat] = r.cnt;

    const challengeRows = db
      .prepare(`SELECT challenge_type as ctype, COUNT(*) as cnt FROM verification_records GROUP BY challenge_type`)
      .all() as Array<{ ctype: string; cnt: number }>;
    const challengeDistribution: Record<string, number> = {
      None: 0,
      Simple: 0,
      Image: 0,
      Advanced: 0,
      Accessible: 0,
    };
    for (const r of challengeRows) {
      challengeDistribution[r.ctype] = r.cnt;
    }

    const classRows = db
      .prepare(`SELECT predicted_class as pclass, COUNT(*) as cnt FROM verification_records GROUP BY predicted_class`)
      .all() as Array<{ pclass: 'Human' | 'Bot'; cnt: number }>;
    const classPredictions = { Human: 0, Bot: 0 };
    for (const r of classRows) classPredictions[r.pclass] = r.cnt;

    const dailyRows = db
      .prepare(`
        SELECT
          SUBSTR(created_at, 1, 10) as day,
          SUM(CASE WHEN status = 'Passed' THEN 1 ELSE 0 END) as passed,
          SUM(CASE WHEN status != 'Passed' THEN 1 ELSE 0 END) as failed
        FROM verification_records
        GROUP BY SUBSTR(created_at, 1, 10)
        ORDER BY day ASC
        LIMIT 14
      `)
      .all() as Array<{ day: string; passed: number; failed: number }>;

    const recentRecords = db
      .prepare(`
        SELECT
          SUBSTR(session_id, 1, 8) as sessionRef,
          challenge_type as challengeType,
          risk_score as riskScore,
          risk_category as riskCategory,
          predicted_class as predictedClass,
          status,
          access_granted as accessGranted,
          is_demo_seed as isDemoSeed,
          created_at as createdAt
        FROM verification_records
        ORDER BY created_at DESC
        LIMIT 25
      `)
      .all() as Array<{
      sessionRef: string;
      challengeType: string;
      riskScore: number;
      riskCategory: string;
      predictedClass: string;
      status: string;
      accessGranted: number;
      isDemoSeed: number;
      createdAt: string;
    }>;

    const model = getModel();

    res.json({
      summary: {
        totalSessions: totals.totalSessions || 0,
        successfulVerifications: totals.successfulVerifications || 0,
        failedAttempts: totals.failedAttempts || 0,
        suspiciousSessions: totals.suspiciousSessions || 0,
        demoSeedCount: totals.demoSeedCount || 0,
      },
      riskDistribution,
      challengeDistribution,
      classPredictions,
      dailyActivity: dailyRows,
      recentRecords,
      thresholds: getRiskThresholds(),
      modelInfo: {
        modelMode: model.modelMode,
        datasetNote: model.datasetNote,
        treeCount: model.treeCount,
        sampleCount: model.sampleCount,
        holdoutAccuracy: model.holdoutAccuracy,
        trainedAt: model.trainedAt,
      },
    });
  }
);

// Update configurable ML risk thresholds (Admin only)
app.put(
  '/api/admin/thresholds',
  requireSession,
  requireAdmin,
  requireCsrf,
  (req, res) => {
    const lowMax = Number(req.body?.lowMax);
    const mediumMax = Number(req.body?.mediumMax);
    const lowRiskPolicy =
      req.body?.lowRiskPolicy === 'auto_pass' ? 'auto_pass' : 'simple_challenge';

    if (!Number.isFinite(lowMax) || !Number.isFinite(mediumMax)) {
      res.status(400).json({ error: 'Valid numeric thresholds are required.' });
      return;
    }

    try {
      const updated = updateRiskThresholds({ lowMax, mediumMax, lowRiskPolicy });
      res.json({ thresholds: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid threshold configuration.',
      });
    }
  }
);

async function startServer() {
  app.use((err: unknown, req: Request, res: Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status =
        err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
          ? err.status
          : 500;
      const message =
        err instanceof SyntaxError
          ? 'Invalid JSON request payload.'
          : err instanceof Error
            ? err.message
            : 'Internal server error.';
      res.status(status).json({ error: message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Raksha Cap server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
