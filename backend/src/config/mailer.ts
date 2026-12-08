import { Resend } from 'resend';
import { isProductionEnv } from './env';

export interface SendOtpResult {
  sent: boolean;
  messageId?: string;
  isDevMock?: boolean;
  provider: 'resend' | 'dev-mock';
}

export class EmailDeliveryError extends Error {
  statusCode: number;
  providerErrorCode?: string;
  retryable: boolean;

  constructor(
    message: string,
    statusCode: number = 502,
    providerErrorCode?: string,
    retryable: boolean = false
  ) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.statusCode = statusCode;
    this.providerErrorCode = providerErrorCode;
    this.retryable = retryable;
  }
}

const RESEND_TESTING_SENDER = 'onboarding@resend.dev';
const SIMPLE_EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const DISPLAY_SENDER_REGEX = /^.+<\s*([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)\s*>$/;

const MAIL_PLACEHOLDER_KEYS = new Set([
  're_replace_with_your_api_key',
  'replace_with_resend_api_key',
  'your_resend_api_key',
  're_xxxxxxxxx',
  're_123456789',
]);

const MAIL_PLACEHOLDER_FROMS = new Set([
  'your_verified_sender@yourdomain.com',
  'noreply@yourdomain.com',
  'replace_with_sender_email',
  'your_email@gmail.com',
]);

interface ResendMailConfig {
  apiKey: string;
  rawFrom: string;
  fromAddress: string;
  senderEmail: string;
  hasValidFrom: boolean;
  isUsingDefaultFrom: boolean;
  isTestingSender: boolean;
}

function extractSenderEmail(sender: string): string | null {
  const trimmed = sender.trim();
  if (!trimmed) {
    return null;
  }

  const displayMatch = DISPLAY_SENDER_REGEX.exec(trimmed);
  if (displayMatch) {
    return displayMatch[1].trim().toLowerCase();
  }

  if (SIMPLE_EMAIL_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  return null;
}

function formatFromAddress(sender: string): string {
  const trimmed = sender.trim();
  if (DISPLAY_SENDER_REGEX.test(trimmed)) {
    return trimmed;
  }
  return `RunWars <${trimmed}>`;
}

function getResendConfig(): ResendMailConfig {
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const rawFrom = process.env.RESEND_FROM_EMAIL?.trim() || '';
  const isUsingDefaultFrom = !rawFrom;
  const candidateFrom = rawFrom || RESEND_TESTING_SENDER;
  const senderEmail = extractSenderEmail(candidateFrom) || '';
  const isPlaceholderFrom =
    MAIL_PLACEHOLDER_FROMS.has(candidateFrom.toLowerCase()) ||
    MAIL_PLACEHOLDER_FROMS.has(senderEmail);
  const hasValidFrom = Boolean(senderEmail) && !isPlaceholderFrom;
  const fromAddress = hasValidFrom ? formatFromAddress(candidateFrom) : '';
  const isTestingSender = senderEmail === RESEND_TESTING_SENDER;

  return {
    apiKey,
    rawFrom,
    fromAddress,
    senderEmail,
    hasValidFrom,
    isUsingDefaultFrom,
    isTestingSender,
  };
}

/**
 * Checks whether a valid Resend API key and sender configuration are provided in the environment.
 */
export function isEmailConfigured(): boolean {
  const { apiKey, hasValidFrom } = getResendConfig();
  return Boolean(
    apiKey &&
      !MAIL_PLACEHOLDER_KEYS.has(apiKey.toLowerCase()) &&
      hasValidFrom
  );
}

/**
 * Checks whether the configured sender address is Resend's onboarding@resend.dev testing sender.
 */
export function isUsingResendTestingSender(): boolean {
  const { isTestingSender } = getResendConfig();
  return isTestingSender;
}

function mapResendApiError(
  error: { name?: string; statusCode?: number | null; message?: string },
  isTestingSender: boolean
): EmailDeliveryError {
  const code = error.name || 'resend_api_error';
  const rawMessage = error.message || 'Unknown Resend API error.';
  const normalizedMsg = rawMessage.toLowerCase();

  const isTestingRestriction =
    isTestingSender &&
    (error.statusCode === 403 ||
      normalizedMsg.includes('testing emails') ||
      normalizedMsg.includes('verify a domain') ||
      normalizedMsg.includes('only send testing'));

  if (isTestingRestriction) {
    return new EmailDeliveryError(
      'Email delivery was rejected by Resend testing-sender restrictions. While using onboarding@resend.dev, emails can only be delivered to your verified Resend account email until a custom sending domain is verified in RESEND_FROM_EMAIL.',
      502,
      code,
      false
    );
  }

  if (code === 'rate_limit_exceeded' || error.statusCode === 429) {
    return new EmailDeliveryError(
      'Email service is temporarily rate-limited. Please wait a moment and try again.',
      429,
      code,
      true
    );
  }

  if (code === 'daily_quota_exceeded' || code === 'monthly_quota_exceeded') {
    return new EmailDeliveryError(
      'Email service sending quota has been exceeded. Please try again later.',
      503,
      code,
      false
    );
  }

  if (
    code === 'invalid_api_key' ||
    code === 'missing_api_key' ||
    code === 'restricted_api_key' ||
    error.statusCode === 401
  ) {
    return new EmailDeliveryError(
      'Email delivery service authentication failed on the server.',
      502,
      code,
      false
    );
  }

  if (
    code === 'invalid_from_address' ||
    code === 'validation_error' ||
    code === 'invalid_parameter' ||
    code === 'missing_required_field' ||
    error.statusCode === 400 ||
    error.statusCode === 422
  ) {
    return new EmailDeliveryError(
      `Email delivery failed: ${rawMessage}`,
      502,
      code,
      false
    );
  }

  return new EmailDeliveryError(
    `Email delivery failed: ${rawMessage}`,
    502,
    code,
    error.statusCode === null || (typeof error.statusCode === 'number' && error.statusCode >= 500)
  );
}

/**
 * Sends a 6-digit OTP email to the user via the Resend HTTP API.
 */
export async function sendOtpEmail(
  toEmail: string,
  otpCode: string,
  type: 'signup' | 'forgot-password'
): Promise<SendOtpResult> {
  const cleanToEmail = toEmail.trim();
  const config = getResendConfig();

  const isSignup = type === 'signup';
  const subject = isSignup
    ? 'RunWars - Verify Your Email Address'
    : 'RunWars - Password Reset Verification Code';

  const titleText = isSignup ? 'Verify Your Email' : 'Password Reset Code';
  const actionText = isSignup
    ? 'Thank you for registering with RunWars. Enter the 6-digit code below to activate your runner account:'
    : 'We received a request to reset your RunWars account password. Enter the 6-digit recovery code below:';

  const htmlContent = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #F5F7FA; padding: 32px 16px;">
      <div style="max-width: 480px; margin: 0 auto; background-color: #FFFFFF; border-radius: 16px; border: 1px solid #E8EDF3; padding: 32px; box-shadow: 0 4px 12px rgba(23, 33, 47, 0.05);">
        <div style="text-align: center; margin-bottom: 24px;">
          <div style="display: inline-block; width: 50px; height: 50px; line-height: 50px; background-color: #1689E8; border-radius: 12px; color: #FFFFFF; font-size: 24px; font-weight: bold;">⚡</div>
          <h1 style="color: #17212F; font-size: 24px; margin: 12px 0 4px 0; font-weight: 800;">RunWars</h1>
          <p style="color: #7B8794; font-size: 13px; margin: 0;">Gamified GPS Fitness & Training</p>
        </div>

        <h2 style="color: #17212F; font-size: 18px; font-weight: 700; margin-bottom: 8px;">${titleText}</h2>
        <p style="color: #7B8794; font-size: 14px; line-height: 20px; margin-bottom: 24px;">${actionText}</p>

        <div style="background-color: #F8FAFC; border: 1.5px solid #1689E8; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 20px;">
          <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #1689E8; font-family: monospace;">${otpCode}</span>
        </div>

        <p style="color: #F97316; font-size: 12px; font-weight: 600; text-align: center; margin: 0 0 24px 0;">
          ⏱ This code will expire in 5 minutes.
        </p>

        <div style="border-top: 1px solid #E8EDF3; padding-top: 16px;">
          <p style="color: #9AA5B1; font-size: 12px; line-height: 16px; margin: 0;">
            If you did not request this verification code, please ignore this email. Never share your verification code with anyone.
          </p>
        </div>
      </div>
    </div>
  `;

  const textContent = [
    'RunWars - Gamified GPS Fitness & Training',
    '',
    titleText,
    actionText,
    '',
    `Verification Code: ${otpCode}`,
    'This code will expire in 5 minutes.',
    '',
    'If you did not request this verification code, please ignore this email. Never share your verification code with anyone.',
  ].join('\n');

  const hasValidKey = Boolean(
    config.apiKey && !MAIL_PLACEHOLDER_KEYS.has(config.apiKey.toLowerCase())
  );

  if (!hasValidKey) {
    if (isProductionEnv()) {
      throw new EmailDeliveryError(
        'Email delivery service is not configured on the server. Set RESEND_API_KEY and RESEND_FROM_EMAIL in environment variables.',
        503,
        'email_not_configured',
        false
      );
    }

    // In local development without RESEND_API_KEY, allow OTP flow testing with logged dev code
    console.warn('\n======================================================');
    console.warn('⚠️  [RESEND_API_KEY NOT CONFIGURED IN backend/.env]');
    console.warn(`Target Email: ${cleanToEmail}`);
    console.warn(`Type: ${type}`);
    console.warn(`🔑 Generated OTP Code: >>> [ ${otpCode} ] <<<`);
    console.warn('------------------------------------------------------');
    console.warn('Set RESEND_API_KEY and RESEND_FROM_EMAIL (e.g. onboarding@resend.dev) in backend/.env');
    console.warn('======================================================\n');

    return { sent: false, isDevMock: true, provider: 'dev-mock' };
  }

  if (!config.hasValidFrom) {
    throw new EmailDeliveryError(
      'Invalid RESEND_FROM_EMAIL configuration on the server. Provide a valid sender email address or onboarding@resend.dev.',
      500,
      'invalid_from_config',
      false
    );
  }

  if (config.isUsingDefaultFrom) {
    console.warn(
      '⚠️  [Resend Config] RESEND_FROM_EMAIL is unset; defaulting to onboarding@resend.dev testing sender.'
    );
  }

  const resend = new Resend(config.apiKey);

  try {
    const { data, error } = await resend.emails.send({
      from: config.fromAddress,
      to: [cleanToEmail],
      subject,
      html: htmlContent,
      text: textContent,
    });

    if (error) {
      const mapped = mapResendApiError(error, config.isTestingSender);
      console.error('\n❌ [Resend API Error]', {
        name: error.name,
        statusCode: error.statusCode,
        message: error.message,
      });
      throw mapped;
    }

    if (!data?.id) {
      throw new EmailDeliveryError(
        'Resend email API did not return a delivery message ID.',
        502,
        'missing_message_id',
        true
      );
    }

    console.log('\n======================================================');
    console.log(`✉️  [Resend Sent] Verification email queued for ${cleanToEmail}`);
    console.log(`📡 Message ID: ${data.id}`);
    console.log('======================================================\n');

    return { sent: true, messageId: data.id, provider: 'resend' };
  } catch (err: any) {
    if (err instanceof EmailDeliveryError) {
      throw err;
    }

    console.error('\n❌ [Resend Delivery Failure]', err?.message || 'Unexpected email delivery failure.');
    throw new EmailDeliveryError(
      `Email delivery failed: ${err?.message || 'Unexpected error contacting Resend API.'}`,
      502,
      'resend_unexpected_error',
      true
    );
  }
}
