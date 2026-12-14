import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function isWritableSqliteLocation(dir: string, dbFile: string): boolean {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.accessSync(dir, fs.constants.W_OK | fs.constants.X_OK);
    for (const candidate of [dbFile, `${dbFile}-wal`, `${dbFile}-shm`]) {
      if (fs.existsSync(candidate)) {
        fs.accessSync(candidate, fs.constants.R_OK | fs.constants.W_OK);
      }
    }
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_DB_DIR = path.resolve(process.cwd(), 'database');
const DEFAULT_DB_PATH = path.join(DEFAULT_DB_DIR, 'smart_captcha.db');
const FALLBACK_DB_DIR = path.join(os.tmpdir(), 'raksha-cap-db');

const DB_DIR = isWritableSqliteLocation(DEFAULT_DB_DIR, DEFAULT_DB_PATH)
  ? DEFAULT_DB_DIR
  : FALLBACK_DB_DIR;

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, 'smart_captcha.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export interface RiskThresholds {
  lowMax: number;
  mediumMax: number;
  lowRiskPolicy: 'auto_pass' | 'simple_challenge';
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'admin')) DEFAULT 'user',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      csrf_token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      is_revoked INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS behavioural_features (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      mouse_point_count INTEGER NOT NULL,
      avg_mouse_speed REAL NOT NULL,
      mouse_speed_std REAL NOT NULL,
      path_linearity REAL NOT NULL,
      click_count INTEGER NOT NULL,
      click_frequency REAL NOT NULL,
      avg_inter_click_ms REAL NOT NULL,
      key_event_count INTEGER NOT NULL,
      avg_inter_key_ms REAL NOT NULL,
      key_timing_std REAL NOT NULL,
      session_duration_ms REAL NOT NULL,
      interaction_frequency REAL NOT NULL,
      accessibility_mode INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS risk_predictions (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      feature_id TEXT NOT NULL,
      risk_score REAL NOT NULL,
      risk_category TEXT NOT NULL CHECK (risk_category IN ('Low', 'Medium', 'High')),
      predicted_class TEXT NOT NULL CHECK (predicted_class IN ('Human', 'Bot')),
      model_mode TEXT NOT NULL,
      tree_votes_bot INTEGER NOT NULL,
      tree_count INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (feature_id) REFERENCES behavioural_features(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS captcha_challenges (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      prediction_id TEXT NOT NULL,
      challenge_type TEXT NOT NULL CHECK (challenge_type IN ('None', 'Simple', 'Image', 'Advanced', 'Accessible')),
      prompt TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      expected_answer_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      is_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (prediction_id) REFERENCES risk_predictions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_records (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      user_id TEXT NULL,
      challenge_id TEXT NULL,
      challenge_type TEXT NOT NULL,
      risk_score REAL NOT NULL,
      risk_category TEXT NOT NULL CHECK (risk_category IN ('Low', 'Medium', 'High')),
      predicted_class TEXT NOT NULL CHECK (predicted_class IN ('Human', 'Bot')),
      status TEXT NOT NULL CHECK (status IN ('Passed', 'Failed', 'Expired')),
      access_granted INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT NULL,
      is_demo_seed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES user_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (challenge_id) REFERENCES captcha_challenges(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_records_created ON verification_records(created_at);
    CREATE INDEX IF NOT EXISTS idx_records_risk ON verification_records(risk_category);
    CREATE INDEX IF NOT EXISTS idx_challenges_session ON captcha_challenges(session_id);
  `);

  const insertSetting = db.prepare(
    `INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)`
  );
  insertSetting.run('low_max', '0.30');
  insertSetting.run('medium_max', '0.70');
  insertSetting.run('low_risk_policy', 'simple_challenge');

  seedInitialDemoTelemetry();
}

export function getRiskThresholds(): RiskThresholds {
  const rows = db
    .prepare(`SELECT key, value FROM system_settings WHERE key IN ('low_max', 'medium_max', 'low_risk_policy')`)
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((r) => [r.key, r.value]));
  const lowMax = Number(map.get('low_max') ?? '0.30');
  const mediumMax = Number(map.get('medium_max') ?? '0.70');
  const policy = map.get('low_risk_policy') === 'auto_pass' ? 'auto_pass' : 'simple_challenge';

  return {
    lowMax: Number.isFinite(lowMax) ? Math.min(0.6, Math.max(0.05, lowMax)) : 0.30,
    mediumMax: Number.isFinite(mediumMax) ? Math.min(0.95, Math.max(0.35, mediumMax)) : 0.70,
    lowRiskPolicy: policy,
  };
}

export function updateRiskThresholds(next: Partial<RiskThresholds>): RiskThresholds {
  const current = getRiskThresholds();
  const lowMax = next.lowMax !== undefined ? Math.round(next.lowMax * 100) / 100 : current.lowMax;
  const mediumMax = next.mediumMax !== undefined ? Math.round(next.mediumMax * 100) / 100 : current.mediumMax;
  const lowRiskPolicy = next.lowRiskPolicy ?? current.lowRiskPolicy;

  if (lowMax < 0.05 || lowMax >= mediumMax || mediumMax > 0.95) {
    throw new Error('Thresholds must satisfy 0.05 <= lowMax < mediumMax <= 0.95.');
  }

  const upsert = db.prepare(
    `INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  const tx = db.transaction(() => {
    upsert.run('low_max', lowMax.toFixed(2));
    upsert.run('medium_max', mediumMax.toFixed(2));
    upsert.run('low_risk_policy', lowRiskPolicy);
  });
  tx();

  return getRiskThresholds();
}

function seedInitialDemoTelemetry(): void {
  const existingCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM verification_records`).get() as { cnt: number }
  ).cnt;
  if (existingCount > 0) {
    return;
  }

  const now = Date.now();
  const demoSamples: Array<{
    daysAgo: number;
    riskScore: number;
    riskCategory: 'Low' | 'Medium' | 'High';
    predictedClass: 'Human' | 'Bot';
    challengeType: 'None' | 'Simple' | 'Image' | 'Advanced' | 'Accessible';
    status: 'Passed' | 'Failed';
    accessGranted: number;
  }> = [
    { daysAgo: 6, riskScore: 0.12, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Simple', status: 'Passed', accessGranted: 1 },
    { daysAgo: 6, riskScore: 0.84, riskCategory: 'High', predictedClass: 'Bot', challengeType: 'Advanced', status: 'Failed', accessGranted: 0 },
    { daysAgo: 5, riskScore: 0.19, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Simple', status: 'Passed', accessGranted: 1 },
    { daysAgo: 5, riskScore: 0.48, riskCategory: 'Medium', predictedClass: 'Human', challengeType: 'Image', status: 'Passed', accessGranted: 1 },
    { daysAgo: 4, riskScore: 0.91, riskCategory: 'High', predictedClass: 'Bot', challengeType: 'Advanced', status: 'Failed', accessGranted: 0 },
    { daysAgo: 4, riskScore: 0.24, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Simple', status: 'Passed', accessGranted: 1 },
    { daysAgo: 3, riskScore: 0.56, riskCategory: 'Medium', predictedClass: 'Bot', challengeType: 'Image', status: 'Failed', accessGranted: 0 },
    { daysAgo: 3, riskScore: 0.15, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Accessible', status: 'Passed', accessGranted: 1 },
    { daysAgo: 2, riskScore: 0.77, riskCategory: 'High', predictedClass: 'Bot', challengeType: 'Advanced', status: 'Failed', accessGranted: 0 },
    { daysAgo: 2, riskScore: 0.42, riskCategory: 'Medium', predictedClass: 'Human', challengeType: 'Image', status: 'Passed', accessGranted: 1 },
    { daysAgo: 1, riskScore: 0.11, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Simple', status: 'Passed', accessGranted: 1 },
    { daysAgo: 1, riskScore: 0.63, riskCategory: 'Medium', predictedClass: 'Bot', challengeType: 'Image', status: 'Passed', accessGranted: 1 },
    { daysAgo: 0, riskScore: 0.88, riskCategory: 'High', predictedClass: 'Bot', challengeType: 'Advanced', status: 'Failed', accessGranted: 0 },
    { daysAgo: 0, riskScore: 0.18, riskCategory: 'Low', predictedClass: 'Human', challengeType: 'Simple', status: 'Passed', accessGranted: 1 },
  ];

  const insertSession = db.prepare(`
    INSERT INTO user_sessions (id, user_id, token_hash, csrf_token, expires_at, created_at, last_active_at, is_revoked)
    VALUES (?, NULL, ?, ?, ?, ?, ?, 1)
  `);
  const insertRecord = db.prepare(`
    INSERT INTO verification_records (id, session_id, user_id, challenge_id, challenge_type, risk_score, risk_category, predicted_class, status, access_granted, verification_token, is_demo_seed, created_at)
    VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, NULL, 1, ?)
  `);

  const tx = db.transaction(() => {
    for (const sample of demoSamples) {
      const ts = new Date(now - sample.daysAgo * 86_400_000 - Math.floor(Math.random() * 14_400_000)).toISOString();
      const sessionId = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(crypto.randomBytes(24)).digest('hex');
      const csrfToken = crypto.randomBytes(16).toString('hex');
      insertSession.run(sessionId, tokenHash, csrfToken, ts, ts, ts);
      insertRecord.run(
        crypto.randomUUID(),
        sessionId,
        sample.challengeType,
        sample.riskScore,
        sample.riskCategory,
        sample.predictedClass,
        sample.status,
        sample.accessGranted,
        ts
      );
    }
  });
  tx();
}
