process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_runwars_prod_otp_secret_value_at_least_32_characters_long';

import assert from 'assert';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from './index';
import { User } from './models/User';
import { Otp } from './models/Otp';
import { isEmailConfigured } from './config/mailer';
import { isDevOtpFallbackEnabled, isHostedEnv, isProductionEnv } from './config/env';

async function apiReq(baseUrl: string, method: string, path: string, body?: any) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { rawText: text };
  }
  return { status: res.status, data, rawText: text };
}

async function runTests() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  let server: http.Server | null = null;
  let passed = 0;

  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  const realFetch = global.fetch;

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server!.once('listening', resolve));
    const addr: any = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    await check('1. Environment guards reject dev OTP fallback in production and Render hosted runtimes', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.RENDER;
      delete process.env.ALLOW_DEV_OTP_FALLBACK;
      assert.strictEqual(isProductionEnv(), true);
      assert.strictEqual(isDevOtpFallbackEnabled(), false);

      // Even if NODE_ENV were left as 'development' and ALLOW_DEV_OTP_FALLBACK=true, RENDER=true MUST block dev OTP
      process.env.NODE_ENV = 'development';
      process.env.ALLOW_DEV_OTP_FALLBACK = 'true';
      process.env.RENDER = 'true';
      assert.strictEqual(isHostedEnv(), true);
      assert.strictEqual(isProductionEnv(), true);
      assert.strictEqual(isDevOtpFallbackEnabled(), false);

      // Even locally without ALLOW_DEV_OTP_FALLBACK=true, fallback stays off
      delete process.env.RENDER;
      delete process.env.ALLOW_DEV_OTP_FALLBACK;
      assert.strictEqual(isDevOtpFallbackEnabled(), false);

      // Explicit local-only opt-in works only on non-hosted development
      process.env.ALLOW_DEV_OTP_FALLBACK = 'true';
      assert.strictEqual(isDevOtpFallbackEnabled(), true);

      delete process.env.ALLOW_DEV_OTP_FALLBACK;
      process.env.NODE_ENV = 'production';
    });

    await check('2. Production send-otp refuses missing Apps Script env cleanly and NEVER returns devOtp', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.APPS_SCRIPT_EMAIL_URL;
      delete process.env.APPS_SCRIPT_EMAIL_SECRET;
      assert.strictEqual(isEmailConfigured(), false);

      const res = await apiReq(baseUrl, 'POST', '/api/auth/send-otp', {
        email: 'missing-config@example.com',
        type: 'signup',
      });
      assert.strictEqual(res.status, 503);
      assert.strictEqual(res.data.success, false);
      assert.strictEqual(res.data.message, 'Unable to send verification email. Please try again later.');
      assert(!('devOtp' in res.data), 'Production response must NEVER include devOtp');
      assert(!('isDevMock' in res.data), 'Production response must NEVER include isDevMock');
      assert(!/\b\d{6}\b/.test(res.rawText), 'Response must not expose a 6-digit OTP');

      const savedOtp = await Otp.findOne({ email: 'missing-config@example.com' });
      assert.strictEqual(savedOtp, null, 'Failed send must not persist an OTP record');
    });

    await check('3. Production send-otp via Apps Script delivers OTP, omits OTP from response, enforces cooldown, expiry, lockout, and account gate', async () => {
      process.env.NODE_ENV = 'production';
      process.env.APPS_SCRIPT_EMAIL_URL = 'https://script.google.com/macros/s/AKfycbTestDeployment123/exec';
      process.env.APPS_SCRIPT_EMAIL_SECRET = 'test_runwars_apps_script_secret_987';
      assert.strictEqual(isEmailConfigured(), true);

      let capturedOtp = '';
      let capturedPayload: any = null;

      global.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url === process.env.APPS_SCRIPT_EMAIL_URL) {
          assert.strictEqual(init?.method, 'POST');
          assert.strictEqual(init?.redirect, 'follow');
          capturedPayload = JSON.parse(String(init?.body || '{}'));
          capturedOtp = String(capturedPayload.otp || '');
          return new Response(JSON.stringify({ success: true, message: 'OTP email sent' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return realFetch(input, init);
      }) as any;

      try {
        const signupEmail = 'verified-signup@example.com';
        const sendRes = await apiReq(baseUrl, 'POST', '/api/auth/send-otp', {
          email: signupEmail,
          type: 'signup',
        });

        assert.strictEqual(sendRes.status, 200);
        assert.strictEqual(sendRes.data.success, true);
        assert.strictEqual(capturedPayload.secret, process.env.APPS_SCRIPT_EMAIL_SECRET);
        assert.strictEqual(capturedPayload.email, signupEmail);
        assert(/^\d{6}$/.test(capturedOtp), 'Apps Script payload must receive a 6-digit OTP');
        assert(!('devOtp' in sendRes.data), 'Production send-otp must NEVER contain devOtp');
        assert(!('isDevMock' in sendRes.data), 'Production send-otp must NEVER contain isDevMock');
        assert(!sendRes.rawText.includes(capturedOtp), 'Production HTTP response must NEVER contain generated OTP');
        assert(!sendRes.rawText.includes(process.env.APPS_SCRIPT_EMAIL_SECRET!), 'Response must NEVER expose Apps Script secret');

        // User must NOT exist yet before verification + register
        assert.strictEqual(await User.findOne({ email: signupEmail }), null);

        // Cooldown enforced (60s)
        const resendEarly = await apiReq(baseUrl, 'POST', '/api/auth/send-otp', {
          email: signupEmail,
          type: 'signup',
        });
        assert.strictEqual(resendEarly.status, 429);

        // Wrong OTP rejected
        const badOtp = capturedOtp === '000000' ? '111111' : '000000';
        const wrongVerify = await apiReq(baseUrl, 'POST', '/api/auth/verify-otp', {
          email: signupEmail,
          otp: badOtp,
          type: 'signup',
        });
        assert.strictEqual(wrongVerify.status, 400);

        // Expired OTP rejected
        await Otp.updateOne({ email: signupEmail, type: 'signup' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
        const expiredVerify = await apiReq(baseUrl, 'POST', '/api/auth/verify-otp', {
          email: signupEmail,
          otp: capturedOtp,
          type: 'signup',
        });
        assert.strictEqual(expiredVerify.status, 400);

        // Restore valid expiry & verify 5-attempt lockout check before valid pass
        await Otp.updateOne(
          { email: signupEmail, type: 'signup' },
          { $set: { expiresAt: new Date(Date.now() + 300000), attempts: 5 } }
        );
        const lockedVerify = await apiReq(baseUrl, 'POST', '/api/auth/verify-otp', {
          email: signupEmail,
          otp: capturedOtp,
          type: 'signup',
        });
        assert.strictEqual(lockedVerify.status, 429);

        // Reset attempts -> valid OTP verifies cleanly & allows account registration
        await Otp.updateOne({ email: signupEmail, type: 'signup' }, { $set: { attempts: 0 } });
        const validVerify = await apiReq(baseUrl, 'POST', '/api/auth/verify-otp', {
          email: signupEmail,
          otp: capturedOtp,
          type: 'signup',
        });
        assert.strictEqual(validVerify.status, 200);
        assert.strictEqual(validVerify.data.success, true);
        assert(typeof validVerify.data.verificationToken === 'string' && validVerify.data.verificationToken.length >= 32);

        const regRes = await apiReq(baseUrl, 'POST', '/api/auth/register', {
          fullName: 'OTP Test Runner',
          username: 'otp_test_runner',
          email: signupEmail,
          password: 'SecurePassword123!',
          age: 25,
          gender: 'Male',
          verificationToken: validVerify.data.verificationToken,
        });
        assert.strictEqual(regRes.status, 201);
        assert.strictEqual(regRes.data.success, true);
      } finally {
        global.fetch = realFetch;
      }
    });

    await check('4. Failed Apps Script deliveries (HTML response, HTTP 500, rejected JSON, network failure) return safe errors and NEVER expose OTP', async () => {
      process.env.NODE_ENV = 'production';
      process.env.APPS_SCRIPT_EMAIL_URL = 'https://script.google.com/macros/s/AKfycbTestDeployment123/exec';
      process.env.APPS_SCRIPT_EMAIL_SECRET = 'test_runwars_apps_script_secret_987';

      const failureModes: Array<() => Promise<Response>> = [
        async () => new Response('<html><body>Sign in</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
        async () => new Response(JSON.stringify({ success: false, message: 'Unauthorized secret test_runwars_apps_script_secret_987' }), { status: 200, headers: { 'content-type': 'application/json' } }),
        async () => new Response('Internal Server Error', { status: 500, headers: { 'content-type': 'text/plain' } }),
        async () => {
          throw new Error('ECONNRESET connecting to https://script.google.com/macros/s/AKfycbTestDeployment123/exec');
        },
      ];

      for (let i = 0; i < failureModes.length; i++) {
        const testEmail = `fail-mode-${i}@example.com`;
        global.fetch = (async (input: any, init?: any) => {
          const url = typeof input === 'string' ? input : input?.url || '';
          if (url === process.env.APPS_SCRIPT_EMAIL_URL) {
            return failureModes[i]();
          }
          return realFetch(input, init);
        }) as any;

        try {
          const res = await apiReq(baseUrl, 'POST', '/api/auth/send-otp', {
            email: testEmail,
            type: 'signup',
          });
          assert(res.status >= 500 && res.status < 600, `Expected 5xx on failure mode ${i}, got ${res.status}`);
          assert.strictEqual(res.data.success, false);
          assert.strictEqual(res.data.message, 'Unable to send verification email. Please try again later.');
          assert(!('devOtp' in res.data), 'Failed email delivery must NEVER expose devOtp');
          assert(!('isDevMock' in res.data), 'Failed email delivery must NEVER enable isDevMock');
          assert(!/\b\d{6}\b/.test(res.rawText), 'Failed delivery response must not expose 6-digit OTP');
          assert(!res.rawText.includes(process.env.APPS_SCRIPT_EMAIL_SECRET!), 'Response must not leak secret');
          assert.strictEqual(await Otp.findOne({ email: testEmail }), null, 'Failed send must not store OTP');
        } finally {
          global.fetch = realFetch;
        }
      }

      // Also verify forgot-password hides upstream failure safely for an existing verified account
      const pwHash = await bcrypt.hash('Password@123', 6);
      await User.create({
        fullName: 'Forgot Tester',
        username: 'forgot_tester_otp',
        email: 'forgot-safe@example.com',
        passwordHash: pwHash,
        isVerified: true,
      });

      global.fetch = (async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url === process.env.APPS_SCRIPT_EMAIL_URL) {
          return new Response(JSON.stringify({ success: false, message: 'Quota exceeded' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return realFetch(input, init);
      }) as any;

      try {
        const fpRes = await apiReq(baseUrl, 'POST', '/api/auth/forgot-password', {
          email: 'forgot-safe@example.com',
        });
        assert.strictEqual(fpRes.status, 502);
        assert.strictEqual(fpRes.data.success, false);
        assert.strictEqual(fpRes.data.message, 'Unable to send verification email. Please try again later.');
        assert(!('devOtp' in fpRes.data));
      } finally {
        global.fetch = realFetch;
      }
    });

    console.log(`\n====================================`);
    console.log(`ALL PRODUCTION OTP SECURITY TESTS PASSED (${passed}/${passed})!`);
  } finally {
    global.fetch = realFetch;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runTests().catch((err) => {
  console.error('❌ OTP test failure:', err);
  process.exit(1);
});
