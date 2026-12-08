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

export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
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
export function validateProductionEnv(
  mailConfigured: boolean,
  usingTestingSender: boolean = false
): EnvValidationSummary {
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
        '⚠️  [Mailer Warning] RESEND_API_KEY / RESEND_FROM_EMAIL is not configured; OTP emails will fail in production until configured.'
      );
    } else if (usingTestingSender) {
      console.warn(
        '⚠️  [Mailer Warning] Using Resend testing sender (onboarding@resend.dev). Emails can only be delivered to your verified Resend account email until a custom sending domain is verified in RESEND_FROM_EMAIL.'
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
