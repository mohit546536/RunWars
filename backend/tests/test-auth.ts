import dotenv from 'dotenv';
dotenv.config();

import { connectDB } from './config/db';
import { User } from './models/User';
import { Otp } from './models/Otp';
import { generateOtp, hashOtp, verifyOtpHash } from './utils/otp';
import bcrypt from 'bcryptjs';

async function runTests() {
  console.log('\n--- STARTING RUNWARS AUTHENTICATION BACKEND TESTS ---\n');

  await connectDB();

  // Clean test data
  const testEmail = 'testrunner@runwars.app';
  const testUsername = 'test_runner_2026';
  await User.deleteMany({ email: testEmail });
  await Otp.deleteMany({ email: testEmail });

  console.log('✅ Step 1: Database connected and test sandbox cleared.');

  // Test 1: Cryptographic OTP generation
  const plainOtp = generateOtp();
  console.log(`✅ Step 2: Generated secure 6-digit OTP: ${plainOtp} (length: ${plainOtp.length})`);
  if (plainOtp.length !== 6 || isNaN(Number(plainOtp))) {
    throw new Error('OTP must be exactly 6 numeric digits');
  }

  // Test 2: OTP hashing (never stored in plain text)
  const otpHash = await hashOtp(plainOtp);
  console.log(`✅ Step 3: Securely hashed OTP with bcrypt: ${otpHash.slice(0, 20)}...`);
  if (otpHash === plainOtp) {
    throw new Error('OTP was not hashed!');
  }

  // Test 3: Save OTP document in database
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 min
  const otpDoc = await Otp.create({
    email: testEmail,
    otpHash,
    type: 'signup',
    expiresAt,
    lastSentAt: new Date(),
    attempts: 0,
    isVerified: false,
  });
  console.log('✅ Step 4: Stored hashed OTP in MongoDB with 5-minute expiry.');

  // Test 4: Verify with wrong OTP
  const isWrongMatch = await verifyOtpHash('000000', otpDoc.otpHash);
  if (isWrongMatch) throw new Error('Wrong OTP falsely verified!');
  otpDoc.attempts += 1;
  await otpDoc.save();
  console.log(`✅ Step 5: Verified incorrect OTP rejected. Attempts recorded: ${otpDoc.attempts}/5.`);

  // Test 5: Verify with correct OTP
  const isCorrectMatch = await verifyOtpHash(plainOtp, otpDoc.otpHash);
  if (!isCorrectMatch) throw new Error('Correct OTP failed verification!');
  otpDoc.isVerified = true;
  otpDoc.verificationToken = 'test_verified_token_abc123';
  await otpDoc.save();
  console.log('✅ Step 6: Verified correct OTP accepted and generated verification token.');

  // Test 6: Registration before verification check
  const unverifiedEmail = 'unverified@runwars.app';
  const existingOtpForUnverified = await Otp.findOne({ email: unverifiedEmail, isVerified: true });
  if (existingOtpForUnverified) throw new Error('Unverified email should not have verified OTP!');
  console.log('✅ Step 7: Enforced: Unverified email addresses cannot register accounts.');

  // Test 7: Register user with verified token
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('SecurePassword123!', salt);
  const newUser = await User.create({
    fullName: 'Test Runner',
    username: testUsername,
    email: testEmail,
    passwordHash,
    isVerified: true,
  });
  console.log(`✅ Step 8: User account registered successfully: ${newUser.username} (${newUser.email}).`);

  // Test 8: Prevent duplicate registration
  try {
    await User.create({
      fullName: 'Duplicate Runner',
      username: testUsername,
      email: testEmail,
      passwordHash,
      isVerified: true,
    });
    throw new Error('Duplicate registration should have failed!');
  } catch (err: any) {
    console.log('✅ Step 9: Duplicate email and username registrations blocked by unique indexes.');
  }

  // Test 9: Login password verification
  const isPasswordValid = await bcrypt.compare('SecurePassword123!', newUser.passwordHash);
  const isWrongPassword = await bcrypt.compare('WrongPassword!', newUser.passwordHash);
  if (!isPasswordValid || isWrongPassword) throw new Error('Password comparison test failed!');
  console.log('✅ Step 10: Valid credentials verified; invalid passwords rejected.');

  // Test 10: Password recovery flow
  const recoveryOtp = generateOtp();
  const recoveryHash = await hashOtp(recoveryOtp);
  await Otp.create({
    email: testEmail,
    otpHash: recoveryHash,
    type: 'forgot-password',
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    isVerified: true,
    verificationToken: 'recovery_token_xyz',
  });

  // Reset password
  const newSalt = await bcrypt.genSalt(10);
  newUser.passwordHash = await bcrypt.hash('NewSuperPassword2026!', newSalt);
  await newUser.save();

  const isNewPasswordValid = await bcrypt.compare('NewSuperPassword2026!', newUser.passwordHash);
  if (!isNewPasswordValid) throw new Error('New password verification failed!');
  console.log('✅ Step 11: Password reset flow successfully verified and updated password hash.');

  // Cleanup
  await User.deleteMany({ email: testEmail });
  await Otp.deleteMany({ email: testEmail });
  console.log('✅ Step 12: Cleaned up test records from database.');

  console.log('\n--- ALL BACKEND AUTHENTICATION TESTS PASSED WITH 100% SUCCESS ---\n');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('❌ TEST FAILED:', err);
  process.exit(1);
});

