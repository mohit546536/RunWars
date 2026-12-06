import nodemailer from 'nodemailer';
import { isProductionEnv } from './env';

export interface SendOtpResult {
  sent: boolean;
  messageId?: string;
  isDevMock?: boolean;
}

const MAIL_PLACEHOLDERS = new Set([
  'your_email@gmail.com',
  'your_16_char_gmail_app_password',
  'your_smtp_user',
  'your_smtp_password',
  'replace_with_gmail_address',
  'replace_with_app_password',
]);

function getMailConfig() {
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT) || 465;
  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureEnv ? secureEnv === 'true' : port === 465;
  const user = process.env.SMTP_USER?.trim() || process.env.GMAIL_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || process.env.GMAIL_APP_PASSWORD?.trim() || '';
  const fromAddress = process.env.SMTP_FROM?.trim() || user;

  return { host, port, secure, user, pass, fromAddress };
}

/**
 * Checks whether valid SMTP / Gmail credentials are provided in the environment.
 */
export function isGmailConfigured(): boolean {
  const { user, pass } = getMailConfig();
  return Boolean(
    user &&
      pass &&
      !MAIL_PLACEHOLDERS.has(user) &&
      !MAIL_PLACEHOLDERS.has(pass)
  );
}

/**
 * Creates Nodemailer SMTP transporter if credentials exist.
 */
function getTransporter() {
  if (!isGmailConfigured()) {
    return null;
  }

  const { host, port, secure, user, pass } = getMailConfig();

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    ...(!isProductionEnv() && {
      tls: {
        rejectUnauthorized: false,
      },
    }),
  });
}

/**
 * Sends a 6-digit OTP email to the user.
 */
export async function sendOtpEmail(
  toEmail: string,
  otpCode: string,
  type: 'signup' | 'forgot-password'
): Promise<SendOtpResult> {
  const transporter = getTransporter();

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

  if (!transporter) {
    if (isProductionEnv()) {
      throw new Error(
        'Email delivery service is not configured on the server. Configure SMTP/Gmail credentials in environment variables.'
      );
    }

    // In local development without SMTP credentials, allow OTP flow testing with logged dev code
    console.warn('\n======================================================');
    console.warn('⚠️  [SMTP / GMAIL CREDENTIALS NOT CONFIGURED IN backend/.env]');
    console.warn(`Target Email: ${toEmail}`);
    console.warn(`Type: ${type}`);
    console.warn(`🔑 Generated OTP Code: >>> [ ${otpCode} ] <<<`);
    console.warn('------------------------------------------------------');
    console.warn('Set GMAIL_USER + GMAIL_APP_PASSWORD or SMTP_HOST/PORT/USER/PASS in backend/.env');
    console.warn('======================================================\n');

    return { sent: false, isDevMock: true };
  }

  const { fromAddress } = getMailConfig();

  try {
    const info = await transporter.sendMail({
      from: `"RunWars Fitness" <${fromAddress}>`,
      to: toEmail,
      subject,
      html: htmlContent,
    });

    console.log(`\n======================================================`);
    console.log(`✉️  [Gmail Sent] Verification email delivered to ${toEmail}`);
    console.log(`📡 Message ID: ${info.messageId}`);
    console.log(`======================================================\n`);

    return { sent: true, messageId: info.messageId };
  } catch (error: any) {
    console.error('\n❌ [Gmail SMTP Error]', error.message);
    throw new Error(`Gmail SMTP delivery failed: ${error.message}`);
  }
}

