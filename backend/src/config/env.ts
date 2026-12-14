export interface EnvValidationSummary {
  isProduction: boolean;
  corsOriginsCount: number;
  hasMongoUri: boolean;
  hasJwtSecret: boolean;
  mailConfigured: boolean;
}

const DEV_FALLBACK_JWT_SECRET = 'runwars_dev_jwt_secret_key_2026_xyz';

const KNOWN_PLACEHOLDER_SECRETS = new Set([
  DEV_FALLBACK_JWT_SECRET,
  'runwars_super_secret_jwt_key_replace_in_production',
  'replace_with_a_long_random_secret',
  'your_jwt_secret',
  'changeme',
  'change_me',
]);

let warnedShortProdSecret = false;

export function isHostedEnv(): boolean {
  return (
    process.env.RENDER === 'true' ||
    Boolean(process.env.RENDER_SERVICE_ID?.trim()) ||
    Boolean(process.env.RENDER_EXTERNAL_URL?.trim())
  );
}

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || (process.env.NODE_ENV !== 'test' && isHostedEnv());
}

/**
 * Local development OTP fallback is permitted ONLY when explicitly opted in on local dev
 * (`NODE_ENV === 'development' && ALLOW_DEV_OTP_FALLBACK === 'true'`) and NEVER in production/hosted runtimes.
 */
export function isDevOtpFallbackEnabled(): boolean {
  if (isProductionEnv() || isHostedEnv()) {
    return false;
  }
  return (
    process.env.NODE_ENV === 'development' &&
    process.env.ALLOW_DEV_OTP_FALLBACK?.trim().toLowerCase() === 'true'
  );
}

/**
 * Returns JWT signing/verification secret.
 * In production, refuses missing or placeholder secrets to prevent token forgery.
 */
export function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();

  if (isProductionEnv()) {
    if (!configured || KNOWN_PLACEHOLDER_SECRETS.has(configured)) {
      throw new Error(
        'JWT_SECRET environment variable must be set to a strong unique secret in production.'
      );
    }
    if (configured.length < 32 && !warnedShortProdSecret) {
      warnedShortProdSecret = true;
      console.warn('⚠️  [Security Warning] JWT_SECRET should be at least 32 characters in production.');
    }
    return configured;
  }

  return configured || DEV_FALLBACK_JWT_SECRET;
}

/**
 * Parses comma-separated allowed browser origins from CORS_ORIGINS / ALLOWED_ORIGINS.
 */
export function getAllowedCorsOrigins(): string[] {
  const raw = process.env.CORS_ORIGINS || process.env.ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Checks whether an HTTP Origin header refers to local development hosts.
 */
export function isLocalDevOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin.trim());
}

/**
 * Validates critical runtime environment configuration before starting the production server.
 */
export function validateProductionEnv(mailConfigured: boolean): EnvValidationSummary {
  const isProduction = isProductionEnv();
  const mongoUri = process.env.MONGODB_URI?.trim() || '';
  const hasValidMongoPlaceholderFree =
    Boolean(mongoUri) && !mongoUri.includes('<username>') && !mongoUri.includes('<password>');

  if (isProduction) {
    if (!hasValidMongoPlaceholderFree) {
      throw new Error(
        'MONGODB_URI environment variable is missing or contains template placeholders in production.'
      );
    }
    getJwtSecret();

    if (!mailConfigured) {
      console.warn(
        '⚠️  [Mailer Warning] APPS_SCRIPT_EMAIL_URL / APPS_SCRIPT_EMAIL_SECRET is not configured; OTP emails will fail in production until configured.'
      );
    }
  }

  return {
    isProduction,
    corsOriginsCount: getAllowedCorsOrigins().length,
    hasMongoUri: hasValidMongoPlaceholderFree,
    hasJwtSecret: Boolean(process.env.JWT_SECRET?.trim()),
    mailConfigured,
  };
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || 'gemini-3.8-flash';
}

export function getGeminiTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 3000 && raw <= 60000) {
    return Math.floor(raw);
  }
  return 20000;
}

export function getGeminiMaxOutputTokens(): number {
  const raw = Number(process.env.GEMINI_MAX_OUTPUT_TOKENS);
  if (Number.isFinite(raw) && raw >= 500 && raw <= 4096) {
    return Math.floor(raw);
  }
  return 1800;
}

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export function getGeminiThinkingLevel(): GeminiThinkingLevel {
  const raw = process.env.GEMINI_THINKING_LEVEL?.trim().toLowerCase();
  if (raw === 'minimal' || raw === 'low' || raw === 'medium' || raw === 'high') {
    return raw;
  }
  return 'low';
}

export function getAiRateLimitConfig(): { maxRequests: number; windowMs: number } {
  const rawMax = Number(process.env.AI_RATE_LIMIT_MAX);
  const rawWindow = Number(process.env.AI_RATE_LIMIT_WINDOW_MS);
  return {
    maxRequests: Number.isFinite(rawMax) && rawMax >= 1 && rawMax <= 500 ? Math.floor(rawMax) : 15,
    windowMs:
      Number.isFinite(rawWindow) && rawWindow >= 1000 && rawWindow <= 86400000
        ? Math.floor(rawWindow)
        : 10 * 60 * 1000,
  };
}
