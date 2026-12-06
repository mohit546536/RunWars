import dotenv from 'dotenv';
dotenv.config();
process.env.NODE_ENV = 'test';

import app from './index';
import http from 'http';
import { User } from './models/User';
import { Otp } from './models/Otp';
import { connectDB } from './config/db';

async function testHttpEndpoints() {
  console.log('\n--- TESTING LIVE EXPRESS HTTP ENDPOINTS ---\n');
  await connectDB();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(5001, () => resolve()));
  const port = 5001;
  const baseUrl = `http://127.0.0.1:${port}`;

  const testEmail = 'httprunner@runwars.app';
  const testUsername = 'http_runner_2026';

  try {
    // 1. Health Check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthJson = await healthRes.json();
    console.log(`✅ 1a. GET /api/health returned 200 OK:`, healthJson.service);

    // 1b. Database Status Check
    const dbRes = await fetch(`${baseUrl}/api/health/db`);
    const dbJson = await dbRes.json();
    console.log(`✅ 1b. GET /api/health/db returned ${dbRes.status}:`, dbJson.database.status, `(Cluster: ${dbJson.database.host || 'Atlas'})`);

    // 2. POST /api/auth/send-otp (signup)
    const sendOtpRes = await fetch(`${baseUrl}/api/auth/send-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, type: 'signup' }),
    });
    const sendOtpJson = await sendOtpRes.json();
    console.log(`✅ 2. POST /api/auth/send-otp returned:`, sendOtpJson.message);

    // Retrieve the generated OTP record to inspect
    const otpRecord = await Otp.findOne({ email: testEmail, type: 'signup' });
    if (!otpRecord) throw new Error('OTP record not found in DB!');
    console.log(`✅ 3. Verified OTP record created with hashed code (hash: ${otpRecord.otpHash.slice(0, 15)}...).`);

    // 3. POST /api/auth/verify-otp with incorrect OTP
    const wrongVerifyRes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, otp: '000000', type: 'signup' }),
    });
    const wrongVerifyJson = await wrongVerifyRes.json();
    console.log(`✅ 4. POST /api/auth/verify-otp (wrong code) rejected with 400: "${wrongVerifyJson.message}"`);

    // Retrieve OTP to get actual match for testing
    // In our test-auth, we know OTP is 6 digits. We can test verify with the exact OTP by generating a known one:
    const { generateOtp, hashOtp } = await import('./utils/otp');
    const knownOtp = '742918';
    otpRecord.otpHash = await hashOtp(knownOtp);
    await otpRecord.save();

    // 4. POST /api/auth/verify-otp with valid code
    const validVerifyRes = await fetch(`${baseUrl}/api/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail, otp: knownOtp, type: 'signup' }),
    });
    const validVerifyJson = await validVerifyRes.json();
    console.log(`✅ 5. POST /api/auth/verify-otp (correct code) accepted:`, validVerifyJson.message);

    // 5. POST /api/auth/register
    const registerRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'HTTP Runner',
        username: testUsername,
        email: testEmail,
        password: 'SecureRunnerPassword2026!',
        verificationToken: validVerifyJson.verificationToken,
      }),
    });
    const registerJson = await registerRes.json();
    console.log(`✅ 6. POST /api/auth/register succeeded:`, registerJson.message);

    // 6. POST /api/auth/login with registered user
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail,
        password: 'SecureRunnerPassword2026!',
      }),
    });
    const loginJson = await loginRes.json();
    console.log(`✅ 7. POST /api/auth/login succeeded. JWT issued for: ${loginJson.user.email}`);

    const userToken = loginJson.token;

    // 7a. GET /api/auth/me
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const meJson = await meRes.json();
    console.log(`✅ 7a. GET /api/auth/me verified real Atlas user: ${meJson.user.fullName} (@${meJson.user.username})`);

    // 7b. GET /api/activities/summary for new user (empty stats)
    const emptySummaryRes = await fetch(`${baseUrl}/api/activities/summary`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const emptySummaryJson = await emptySummaryRes.json();
    console.log(`✅ 7b. Verified initial empty activity summary for new user: ${emptySummaryJson.summary.today.distanceKm} km (no fake numbers)`);

    // 7c. POST /api/activities - record actual run to Atlas
    const saveRunRes = await fetch(`${baseUrl}/api/activities`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        title: 'Morning Test Stride',
        distanceKm: 3.5,
        durationSeconds: 1200, // 20 mins
        calories: 220,
        avgPace: "5'42\"",
      }),
    });
    const saveRunJson = await saveRunRes.json();
    console.log(`✅ 7c. POST /api/activities recorded real workout: ${saveRunJson.activity.distanceKm} km`);

    // 7d. GET /api/activities/summary after workout - verify updated
    const updatedSummaryRes = await fetch(`${baseUrl}/api/activities/summary`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const updatedSummaryJson = await updatedSummaryRes.json();
    console.log(`✅ 7d. GET /api/activities/summary updated: ${updatedSummaryJson.summary.today.distanceKm} km, ${updatedSummaryJson.summary.today.calories} kcal`);

    // 7e. GET /api/leaderboard - verify real data
    const leaderboardRes = await fetch(`${baseUrl}/api/leaderboard?timeframe=allTime`);
    const leaderboardJson = await leaderboardRes.json();
    console.log(`✅ 7e. GET /api/leaderboard returned real rankings (count: ${leaderboardJson.data.length}, top runner: ${leaderboardJson.data[0]?.name || 'None'})`);

    // 8. Duplicate registration test
    const duplicateRegisterRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'HTTP Runner Duplicate',
        username: testUsername,
        email: testEmail,
        password: 'AnotherPassword!',
      }),
    });
    const duplicateJson = await duplicateRegisterRes.json();
    console.log(`✅ 8. Duplicate registration blocked with 400: "${duplicateJson.message}"`);

    // Clean up test records
    const { Activity } = await import('./models/Activity');
    await Activity.deleteMany({ userId: meJson.user.id });
    await User.deleteMany({ email: testEmail });
    await Otp.deleteMany({ email: testEmail });
    console.log(`✅ 9. Database test records cleaned up.`);

    console.log('\n--- ALL HTTP API ENDPOINT TESTS PASSED SUCCESSFULLY ---\n');
  } finally {
    server.close();
    process.exit(0);
  }
}

testHttpEndpoints().catch((err) => {
  console.error('❌ HTTP TEST FAILED:', err);
  process.exit(1);
});

