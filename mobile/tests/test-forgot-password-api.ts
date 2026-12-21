declare const require: any;
declare const __dirname: string;
declare const process: any;

const assert = require('assert');
const fs = require('fs');
const path = require('path');

// Mirror pure helpers from mobile/src/services/api.ts (react-native import prevents direct Node import)
function isHtmlPayload(raw: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = (raw || '').trimStart();
  return (
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    /^<(head|body|title|div|center|pre|script|style)[\s>]/i.test(trimmed)
  );
}

function buildSafeHttpErrorMessage(
  status: number,
  rawText: string,
  contentType?: string | null
): string {
  const isHtml = isHtmlPayload(rawText, contentType);
  if (isHtml || rawText.length > 300 || /<\s*\/?\s*[a-z][\s\S]*>/i.test(rawText)) {
    if (status === 429) {
      return 'Too many requests. Please wait a moment and try again.';
    }
    if (status === 404) {
      return 'The requested service endpoint is temporarily unavailable. Please try again.';
    }
    if (status === 502 || status === 503 || status === 504) {
      return 'The server is waking up or temporarily unavailable. Please try again in a few seconds.';
    }
    return 'Unable to complete your request right now. Please try again.';
  }
  const clean = rawText.trim();
  return clean || `Request failed with status ${status}.`;
}

async function runTests() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  await check('1. Detects HTML responses by Content-Type and body markup without flagging plain text', () => {
    assert.strictEqual(isHtmlPayload('<!DOCTYPE html><html><body>502 Bad Gateway</body></html>', 'text/html'), true);
    assert.strictEqual(isHtmlPayload('<html><head><title>Error</title></head></html>', 'text/plain'), true);
    assert.strictEqual(isHtmlPayload('  <div>Render proxy error</div>', null), true);
    assert.strictEqual(isHtmlPayload('plain error', 'text/html; charset=utf-8'), true);
    assert.strictEqual(isHtmlPayload('Please wait 42s before requesting a new code.', 'application/json'), false);
    assert.strictEqual(isHtmlPayload('No registered runner account found with this email address.', null), false);
  });

  await check('2. Sanitizes Render HTML 502/503/504/404/429/oversized errors into short user-friendly messages', () => {
    const bigHtml = '<!DOCTYPE html><html><body>' + 'x'.repeat(2000) + '</body></html>';
    for (const status of [502, 503, 504]) {
      const msg = buildSafeHttpErrorMessage(status, bigHtml, 'text/html; charset=utf-8');
      assert(!msg.includes('<') && !msg.includes('html'), `Status ${status} must never expose HTML`);
      assert(msg.toLowerCase().includes('waking up') || msg.toLowerCase().includes('temporarily unavailable'));
    }

    const msg429 = buildSafeHttpErrorMessage(429, bigHtml, 'text/html');
    assert(msg429.includes('Too many requests'));
    const msg404 = buildSafeHttpErrorMessage(404, bigHtml, 'text/html');
    assert(msg404.includes('temporarily unavailable'));
    const msg500 = buildSafeHttpErrorMessage(500, bigHtml, 'text/html');
    assert(!msg500.includes('<') && msg500.length < 100);

    // Normal short plain-text messages pass through
    assert.strictEqual(
      buildSafeHttpErrorMessage(400, 'Invalid email address.', 'text/plain'),
      'Invalid email address.'
    );
  });

  await check('3. api.ts exports HTML sanitization, rejects 200 text/html, and keeps forgot-password & signup OTP intact', () => {
    const root = path.resolve(__dirname, '..');
    const apiSrc = fs.readFileSync(path.join(root, 'src/services/api.ts'), 'utf8');

    assert(apiSrc.includes('export function isHtmlPayload('));
    assert(apiSrc.includes('export function buildSafeHttpErrorMessage('));
    assert(apiSrc.includes('buildSafeHttpErrorMessage(res.status, text, contentType)'));
    assert(
      apiSrc.includes('if (isHtmlPayload(text, contentType) || text.trim().length > 0)'),
      '200 HTML/non-JSON responses must throw instead of faking { success: true }'
    );
    assert(
      !apiSrc.includes('throw new Error(text || `Request failed with status ${res.status}`);'),
      'handleResponse must never throw raw un-sanitized response text'
    );
    assert(apiSrc.includes("apiFetch('/api/auth/forgot-password'"));
    assert(apiSrc.includes("apiFetch('/api/auth/send-otp'"));
    assert(apiSrc.includes("DEFAULT_PRODUCTION_API_URL = 'https://runwars-backend-eyco.onrender.com'"));
  });

  await check('4. ForgotPasswordScreen only navigates on confirmed backend success and never alters signup OTP flow', () => {
    const root = path.resolve(__dirname, '..');
    const forgotSrc = fs.readFileSync(path.join(root, 'src/screens/auth/ForgotPasswordScreen.tsx'), 'utf8');
    const verifySrc = fs.readFileSync(path.join(root, 'src/screens/auth/VerifyEmailOtpScreen.tsx'), 'utf8');

    assert(forgotSrc.includes('const res = await authApi.forgotPassword('));
    assert(forgotSrc.includes('if (!res.success)'));
    assert(forgotSrc.indexOf('if (!res.success)') < forgotSrc.indexOf("navigation.navigate('ResetPasswordOtp'"));
    assert(verifySrc.includes("authApi.sendOtp(email, 'signup')"), 'Signup OTP resend flow must remain intact');
    assert(verifySrc.includes("authApi.verifyOtp(email, submittedOtp, 'signup')"), 'Signup OTP verify flow must remain intact');
  });

  console.log(`\nALL FORGOT PASSWORD API TESTS PASSED (${passed}/${passed})!`);
}

runTests().catch((err) => {
  console.error('❌ Forgot password API test failure:', err);
  process.exit(1);
});
