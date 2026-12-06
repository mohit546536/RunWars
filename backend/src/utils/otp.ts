import crypto from 'crypto';
import bcrypt from 'bcryptjs';

/**
 * Generates a cryptographically secure 6-digit numeric OTP.
 */
export function generateOtp(): string {
  const min = 100000;
  const max = 999999;
  return crypto.randomInt(min, max + 1).toString();
}

/**
 * Securely hashes an OTP before storing in database.
 */
export async function hashOtp(otp: string): Promise<string> {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(otp, salt);
}

/**
 * Compares candidate OTP with stored hash.
 */
export async function verifyOtpHash(candidateOtp: string, storedHash: string): Promise<boolean> {
  return bcrypt.compare(candidateOtp, storedHash);
}

