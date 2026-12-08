import { isProductionEnv } from './env';

export interface SendOtpResult {
  sent: boolean;
  messageId?: string;
  message?: string;
  isDevMock?: boolean;
  provider: 'apps-script' | 'dev-mock';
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

const APPS_SCRIPT_TIMEOUT_MS = 15000;

const APPS_SCRIPT_PLACEHOLDER_URLS = new Set([
  'https://script.google.com/macros/s/replace_with_deployment_id/exec',
  'https://script.google.com/macros/s/your_deployment_id/exec',
  'replace_with_apps_script_url',
]);

const APPS_SCRIPT_PLACEHOLDER_SECRETS = new Set([
  'replace_with_apps_script_secret',
  'your_apps_script_secret',
  'changeme',
  'change_me',
]);

interface AppsScriptMailConfig {
  webhookUrl: string;
  secret: string;
  hasValidUrl: boolean;
  hasUrlValue: boolean;
  hasValidSecret: boolean;
}

function isValidHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getAppsScriptConfig(): AppsScriptMailConfig {
  const webhookUrl = process.env.APPS_SCRIPT_EMAIL_URL?.trim() || '';
  const secret = process.env.APPS_SCRIPT_EMAIL_SECRET?.trim() || '';

  const isPlaceholderUrl = APPS_SCRIPT_PLACEHOLDER_URLS.has(webhookUrl.toLowerCase());
  const isPlaceholderSecret = APPS_SCRIPT_PLACEHOLDER_SECRETS.has(secret.toLowerCase());

  const hasUrlValue = Boolean(webhookUrl) && !isPlaceholderUrl;
  const hasValidUrl = hasUrlValue && isValidHttpsUrl(webhookUrl);
  const hasValidSecret = Boolean(secret) && !isPlaceholderSecret;

  return {
    webhookUrl,
    secret,
    hasValidUrl,
    hasUrlValue,
    hasValidSecret,
  };
}

function sanitizeErrorText(text: string, secret: string, webhookUrl: string): string {
  let clean = text || '';
  if (secret) {
    clean = clean.split(secret).join('[REDACTED]');
  }
  if (webhookUrl) {
    clean = clean.split(webhookUrl).join('[REDACTED_URL]');
  }
  return clean;
}

/**
 * Checks whether valid Google Apps Script Web App delivery credentials exist in the environment.
 */
export function isEmailConfigured(): boolean {
  const { hasValidUrl, hasValidSecret } = getAppsScriptConfig();
  return hasValidUrl && hasValidSecret;
}

/**
 * Sends a 6-digit OTP email to the user via the deployed Google Apps Script Web App HTTP endpoint.
 */
export async function sendOtpEmail(
  toEmail: string,
  otpCode: string,
  type: 'signup' | 'forgot-password'
): Promise<SendOtpResult> {
  const cleanToEmail = toEmail.trim();
  const config = getAppsScriptConfig();

  if (!config.hasUrlValue || !config.hasValidSecret) {
    if (isProductionEnv()) {
      throw new EmailDeliveryError(
        'Email delivery service is not configured on the server. Set APPS_SCRIPT_EMAIL_URL and APPS_SCRIPT_EMAIL_SECRET in environment variables.',
        503,
        'email_not_configured',
        false
      );
    }

    // In local development without Apps Script configuration, allow OTP flow testing with logged dev code
    console.warn('\n======================================================');
    console.warn('⚠️  [APPS_SCRIPT_EMAIL_URL / APPS_SCRIPT_EMAIL_SECRET NOT CONFIGURED IN backend/.env]');
    console.warn(`Target Email: ${cleanToEmail}`);
    console.warn(`Type: ${type}`);
    console.warn(`🔑 Generated OTP Code: >>> [ ${otpCode} ] <<<`);
    console.warn('------------------------------------------------------');
    console.warn('Set APPS_SCRIPT_EMAIL_URL and APPS_SCRIPT_EMAIL_SECRET in backend/.env');
    console.warn('======================================================\n');

    return { sent: false, isDevMock: true, provider: 'dev-mock' };
  }

  if (!config.hasValidUrl) {
    throw new EmailDeliveryError(
      'Invalid APPS_SCRIPT_EMAIL_URL configuration on the server. Provide a valid HTTPS Google Apps Script Web App URL.',
      500,
      'invalid_webhook_url',
      false
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), APPS_SCRIPT_TIMEOUT_MS);

  try {
    // Google Apps Script Web Apps process doPost(e) on POST and return a 302 redirect
    // to script.googleusercontent.com for the JSON response body; redirect:'follow'
    // converts the 302 redirect to GET per Fetch spec cleanly.
    const response = await fetch(config.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        secret: config.secret,
        email: cleanToEmail,
        otp: otpCode,
      }),
      redirect: 'follow',
      signal: controller.signal,
    });

    const rawBody = await response.text();
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const isHtmlResponse = contentType.includes('text/html') || /^\s*</.test(rawBody);

    if (isHtmlResponse) {
      console.error('\n❌ [Apps Script Error] Unexpected HTML response received.', {
        status: response.status,
      });
      throw new EmailDeliveryError(
        'Email delivery endpoint returned an unexpected HTML response instead of JSON. Verify APPS_SCRIPT_EMAIL_URL and ensure Web App access is set to Anyone.',
        502,
        'invalid_apps_script_response',
        false
      );
    }

    let parsed: any = null;
    if (rawBody.trim()) {
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        console.error('\n❌ [Apps Script Error] Malformed non-JSON response.', {
          status: response.status,
        });
        throw new EmailDeliveryError(
          'Email delivery service returned malformed non-JSON response.',
          502,
          'malformed_apps_script_json',
          true
        );
      }
    }

    if (!response.ok) {
      const upstreamMsg = sanitizeErrorText(
        String(parsed?.message || parsed?.error || response.statusText || 'Request failed'),
        config.secret,
        config.webhookUrl
      );
      const statusCode = response.status === 429 ? 429 : 502;
      const retryable = response.status === 429 || response.status >= 500;
      console.error('\n❌ [Apps Script HTTP Error]', {
        status: response.status,
        message: upstreamMsg,
      });
      throw new EmailDeliveryError(
        `Email delivery failed: ${upstreamMsg}`,
        statusCode,
        `apps_script_http_${response.status}`,
        retryable
      );
    }

    if (!parsed || typeof parsed !== 'object' || parsed.success !== true) {
      const safeErrorMsg = sanitizeErrorText(
        String(parsed?.message || parsed?.error || 'Google Apps Script did not confirm email delivery.'),
        config.secret,
        config.webhookUrl
      );
      console.error('\n❌ [Apps Script Delivery Rejected]', {
        message: safeErrorMsg,
      });
      throw new EmailDeliveryError(
        `Email delivery failed: ${safeErrorMsg}`,
        502,
        'apps_script_rejected',
        false
      );
    }

    const deliveryMessage =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message.trim()
        : 'OTP email sent';

    console.log('\n======================================================');
    console.log(`✉️  [Apps Script Sent] OTP email delivered to ${cleanToEmail}`);
    console.log(`📨 Status: ${deliveryMessage}`);
    console.log('======================================================\n');

    return {
      sent: true,
      message: deliveryMessage,
      provider: 'apps-script',
    };
  } catch (err: any) {
    if (err instanceof EmailDeliveryError) {
      throw err;
    }

    if (err?.name === 'AbortError') {
      console.error('\n❌ [Apps Script Timeout] Request exceeded timeout window.');
      throw new EmailDeliveryError(
        'Email delivery timed out while contacting Google Apps Script. Please try again.',
        504,
        'apps_script_timeout',
        true
      );
    }

    const safeMessage = sanitizeErrorText(
      err?.message || 'Unexpected error contacting Google Apps Script.',
      config.secret,
      config.webhookUrl
    );
    console.error('\n❌ [Apps Script Delivery Failure]', safeMessage);
    throw new EmailDeliveryError(
      `Email delivery failed: ${safeMessage}`,
      502,
      'apps_script_network_error',
      true
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
