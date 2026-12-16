import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, VALID_GENDERS } from '../models/User';
import { Otp } from '../models/Otp';
import { generateOtp, hashOtp, verifyOtpHash } from '../utils/otp';
import { EmailDeliveryError, sendOtpEmail } from '../config/mailer';
import { getJwtSecret, isDevOtpFallbackEnabled, isProductionEnv } from '../config/env';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { isValidGender, parseValidatedAge } from '../validators/authValidator';

export const authRouter = Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hasCompletedProfile(user: any): boolean {
  const ageCheck = parseValidatedAge(user?.age);
  return Boolean(ageCheck.valid && isValidGender(user?.gender));
}

function serializeUser(user: any) {
  const ageCheck = parseValidatedAge(user?.age);
  const validGender = isValidGender(user?.gender) ? user.gender : null;
  return {
    id: user._id,
    fullName: user.fullName,
    username: user.username,
    email: user.email,
    age: ageCheck.valid ? ageCheck.value! : null,
    gender: validGender,
    profileComplete: Boolean(ageCheck.valid && validGender),
    bio: user.bio || '',
    avatarUrl: user.avatarUrl || '',
    role: user.role === 'admin' ? 'admin' : 'user',
    privacySettings: user.privacySettings || { discoveryEnabled: false, showInLeaderboards: true },
    createdAt: user.createdAt,
  };
}

/**
 * Enforces the 60-second resend cooldown, dispatches the OTP email via the email mailer,
 * and persists the hashed OTP only once delivery succeeds so failed sends never
 * leave stale codes or trigger spurious cooldown lockouts.
 */
async function issueAndSendOtp(
  normalizedEmail: string,
  type: 'signup' | 'forgot-password',
  res: Response,
  successMessage: string
): Promise<Response> {
  const existingOtp = await Otp.findOne({ email: normalizedEmail, type });
  if (existingOtp && Date.now() - existingOtp.lastSentAt.getTime() < 60000) {
    const waitSeconds = Math.ceil((60000 - (Date.now() - existingOtp.lastSentAt.getTime())) / 1000);
    return res.status(429).json({
      success: false,
      message: `Please wait ${waitSeconds}s before requesting a new code.`,
    });
  }

  const plainOtp = generateOtp();
  const otpHash = await hashOtp(plainOtp);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

  const mailResult = await sendOtpEmail(normalizedEmail, plainOtp, type);

  await Otp.findOneAndUpdate(
    { email: normalizedEmail, type },
    {
      otpHash,
      expiresAt,
      attempts: 0,
      isVerified: false,
      verificationToken: null,
      lastSentAt: new Date(),
    },
    { upsert: true, new: true }
  );

  const allowDevResponse =
    !isProductionEnv() &&
    isDevOtpFallbackEnabled() &&
    mailResult.isDevMock === true &&
    mailResult.sent === false;

  return res.status(200).json({
    success: true,
    message: successMessage,
    ...(allowDevResponse ? { isDevMock: true, devOtp: plainOtp } : {}),
  });
}

/**
 * 1. POST /api/auth/send-otp
 * Generates secure 6-digit OTP, stores hash, sends email.
 */
authRouter.post('/send-otp', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email, type } = req.body;

    if (!email || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    if (!type || !['signup', 'forgot-password'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Invalid OTP request type.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check account status according to request type
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (type === 'signup' && existingUser) {
      return res.status(400).json({
        success: false,
        message: 'This email address is already registered. Please log in.',
      });
    }

    if (type === 'forgot-password' && !existingUser) {
      return res.status(404).json({
        success: false,
        message: 'No registered runner account found with this email address.',
      });
    }

    return await issueAndSendOtp(
      normalizedEmail,
      type,
      res,
      'A 6-digit verification code has been sent to your email.'
    );
  } catch (error: any) {
    if (error instanceof EmailDeliveryError) {
      console.error('[send-otp EmailDeliveryError]', error.providerErrorCode || error.statusCode);
      const clientMessage =
        error.statusCode === 429
          ? 'Too many verification email requests. Please wait a moment and try again.'
          : 'Unable to send verification email. Please try again later.';
      return res.status(error.statusCode).json({ success: false, message: clientMessage });
    }
    console.error('[send-otp Error]', error?.name || 'Error', error?.message || '');
    return res.status(500).json({ success: false, message: 'Server error while sending OTP.' });
  }
});

/**
 * 2. POST /api/auth/verify-otp
 * Verifies candidate OTP against stored hash.
 */
authRouter.post('/verify-otp', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email, otp, type } = req.body;

    if (!email || !otp || !type) {
      return res.status(400).json({ success: false, message: 'Email, OTP, and type are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cleanOtp = String(otp).trim();

    const otpRecord = await Otp.findOne({ email: normalizedEmail, type });
    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'No active verification code found for this email. Please request a new code.',
      });
    }

    // Check expiry
    if (otpRecord.expiresAt < new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Verification code has expired. Please request a new code.',
      });
    }

    // Check max attempts
    if (otpRecord.attempts >= 5) {
      return res.status(429).json({
        success: false,
        message: 'Maximum verification attempts (5) exceeded. Please request a new code.',
      });
    }

    // Verify OTP using bcrypt
    const isMatch = await verifyOtpHash(cleanOtp, otpRecord.otpHash);
    if (!isMatch) {
      otpRecord.attempts += 1;
      await otpRecord.save();
      const attemptsLeft = 5 - otpRecord.attempts;
      return res.status(400).json({
        success: false,
        message: `Invalid verification code. ${attemptsLeft} attempts remaining.`,
      });
    }

    // Generate cryptographic verification token
    const verificationToken = crypto.randomBytes(32).toString('hex');
    otpRecord.isVerified = true;
    otpRecord.verificationToken = verificationToken;
    await otpRecord.save();

    return res.status(200).json({
      success: true,
      message: 'Email verified successfully.',
      verificationToken,
    });
  } catch (error: any) {
    console.error('[verify-otp Error]', error);
    return res.status(500).json({ success: false, message: 'Server error while verifying OTP.' });
  }
});

/**
 * 3. POST /api/auth/register
 * Creates user account ONLY after successful email verification.
 */
authRouter.post('/register', async (req: Request, res: Response): Promise<any> => {
  try {
    const { fullName, username, email, password, age, gender, verificationToken } = req.body;

    if (!fullName || !username || !email || !password) {
      return res.status(400).json({ success: false, message: 'All registration fields are required.' });
    }

    if (String(fullName).trim().length < 2) {
      return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters long.' });
    }

    if (String(username).trim().length < 3 || /\s/.test(String(username).trim())) {
      return res.status(400).json({ success: false, message: 'Username must be at least 3 characters with no spaces.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    const ageValidation = parseValidatedAge(age);
    if (!ageValidation.valid) {
      return res.status(400).json({ success: false, message: ageValidation.error });
    }

    if (!isValidGender(gender)) {
      return res.status(400).json({
        success: false,
        message: `Please select a valid gender option (${VALID_GENDERS.join(', ')}).`,
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedUsername = username.trim().toLowerCase();

    // Verify that OTP verification took place
    const otpRecord = await Otp.findOne({
      email: normalizedEmail,
      type: 'signup',
      isVerified: true,
    });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'Email address has not been verified. Please complete OTP verification first.',
      });
    }

    if (verificationToken && otpRecord.verificationToken !== verificationToken) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification session. Please verify your email again.',
      });
    }

    // Check duplicate email
    const duplicateEmail = await User.findOne({ email: normalizedEmail });
    if (duplicateEmail) {
      return res.status(400).json({ success: false, message: 'This email address is already registered.' });
    }

    // Check duplicate username
    const duplicateUsername = await User.findOne({ username: normalizedUsername });
    if (duplicateUsername) {
      return res.status(400).json({ success: false, message: 'Username is already taken. Please choose another.' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Create user (always force 'user' role on public registration; never trust request role)
    const newUser = await User.create({
      fullName: fullName.trim(),
      username: normalizedUsername,
      email: normalizedEmail,
      passwordHash,
      age: ageValidation.value,
      gender,
      role: 'user',
      isVerified: true,
    });

    // Invalidate / cleanup used OTP
    await Otp.deleteOne({ _id: otpRecord._id });

    const jwtSecret = getJwtSecret();
    const token = jwt.sign(
      { id: newUser._id, email: newUser.email, username: newUser.username },
      jwtSecret,
      { expiresIn: '7d' }
    );

    return res.status(201).json({
      success: true,
      message: 'Runner account successfully registered.',
      token,
      user: serializeUser(newUser),
    });
  } catch (error: any) {
    console.error('[register Error]', error);
    return res.status(500).json({ success: false, message: 'Server error while creating user account.' });
  }
});

/**
 * 4. POST /api/auth/login
 * Validates credentials; only verified users can log in.
 */
authRouter.post('/login', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).lean();

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid email or password.' });
    }

    if (!user.isVerified) {
      return res.status(403).json({
        success: false,
        message: 'Your account is not verified. Please verify your email address to log in.',
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid email or password.' });
    }

    const jwtSecret = getJwtSecret();
    const token = jwt.sign(
      { id: user._id, email: user.email, username: user.username },
      jwtSecret,
      { expiresIn: '7d' }
    );

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      token,
      user: serializeUser(user),
    });
  } catch (error: any) {
    console.error('[login Error]', error);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
});

/**
 * 4b. GET /api/auth/me
 * Retrieves the currently authenticated runner's profile from MongoDB Atlas
 */
authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  return res.status(200).json({
    success: true,
    user: serializeUser(req.user!),
  });
});

/**
 * 4c. PUT /api/auth/profile
 * Updates authenticated runner's profile details, age/gender completion, and privacy settings
 */
authRouter.put('/profile', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { fullName, bio, avatarUrl, age, gender, discoveryEnabled, showInLeaderboards } = req.body;

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (fullName !== undefined) {
      const trimmedName = String(fullName).trim();
      if (trimmedName.length < 2) {
        return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters.' });
      }
      user.fullName = trimmedName;
    }

    if (age !== undefined) {
      const ageCheck = parseValidatedAge(age);
      if (!ageCheck.valid) {
        return res.status(400).json({ success: false, message: ageCheck.error });
      }
      user.age = ageCheck.value;
    }

    if (gender !== undefined) {
      if (!isValidGender(gender)) {
        return res.status(400).json({
          success: false,
          message: `Please select a valid gender option (${VALID_GENDERS.join(', ')}).`,
        });
      }
      user.gender = gender;
    }

    if (bio !== undefined) {
      user.bio = String(bio).trim().slice(0, 200);
    }

    if (avatarUrl !== undefined) {
      user.avatarUrl = String(avatarUrl).trim();
    }

    if (discoveryEnabled !== undefined) {
      user.privacySettings.discoveryEnabled = Boolean(discoveryEnabled);
    }

    if (showInLeaderboards !== undefined) {
      user.privacySettings.showInLeaderboards = Boolean(showInLeaderboards);
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      profileComplete: hasCompletedProfile(user),
      user: serializeUser(user),
    });
  } catch (error: any) {
    console.error('[updateProfile Error]', error);
    return res.status(500).json({ success: false, message: 'Server error while updating profile.' });
  }
});

/**
 * 5. POST /api/auth/forgot-password
 * Initiates password recovery for an existing account.
 */
authRouter.post('/forgot-password', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email } = req.body;

    if (!email || !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'No registered runner account found with this email address.',
      });
    }

    return await issueAndSendOtp(
      normalizedEmail,
      'forgot-password',
      res,
      'A 6-digit recovery code has been sent to your registered email.'
    );
  } catch (error: any) {
    if (error instanceof EmailDeliveryError) {
      console.error('[forgot-password EmailDeliveryError]', error.providerErrorCode || error.statusCode);
      const clientMessage =
        error.statusCode === 429
          ? 'Too many recovery email requests. Please wait a moment and try again.'
          : 'Unable to send verification email. Please try again later.';
      return res.status(error.statusCode).json({ success: false, message: clientMessage });
    }
    console.error('[forgot-password Error]', error?.name || 'Error', error?.message || '');
    return res.status(500).json({ success: false, message: 'Server error while processing recovery request.' });
  }
});

/**
 * 6. POST /api/auth/reset-password
 * Resets password ONLY after OTP has been verified.
 */
authRouter.post('/reset-password', async (req: Request, res: Response): Promise<any> => {
  try {
    const { email, newPassword, verificationToken } = req.body;

    if (!email || !newPassword) {
      return res.status(400).json({ success: false, message: 'Email and new password are required.' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Verify OTP record exists with isVerified = true
    const otpRecord = await Otp.findOne({
      email: normalizedEmail,
      type: 'forgot-password',
      isVerified: true,
    });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'Password reset is not authorized. Please verify the 6-digit recovery code first.',
      });
    }

    if (verificationToken && otpRecord.verificationToken !== verificationToken) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired recovery session. Please verify your recovery code again.',
      });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    // Update password hash
    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await user.save();

    // Clean up OTP record
    await Otp.deleteOne({ _id: otpRecord._id });

    return res.status(200).json({
      success: true,
      message: 'Password has been reset successfully. You can now log in with your new credentials.',
    });
  } catch (error: any) {
    console.error('[reset-password Error]', error);
    return res.status(500).json({ success: false, message: 'Server error while resetting password.' });
  }
});

