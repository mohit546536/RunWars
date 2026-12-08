import { z } from 'zod';
import { VALID_GENDERS } from '../models/User';

export const MIN_USER_AGE = 1;
export const MAX_USER_AGE = 120;

export function parseValidatedAge(raw: unknown): { valid: boolean; value?: number; error?: string } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { valid: false, error: 'Age is required.' };
  }
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    return { valid: false, error: 'Age must be a valid whole number.' };
  }
  const num = Number(str);
  if (!Number.isInteger(num) || num < MIN_USER_AGE || num > MAX_USER_AGE) {
    return {
      valid: false,
      error: `Please enter a valid age between ${MIN_USER_AGE} and ${MAX_USER_AGE}.`,
    };
  }
  return { valid: true, value: num };
}

export function isValidGender(raw: unknown): raw is (typeof VALID_GENDERS)[number] {
  return typeof raw === 'string' && VALID_GENDERS.includes(raw as any);
}

export const sendOtpSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  type: z.enum(['signup', 'forgot-password']),
});

export const verifyOtpSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  otp: z.string().trim().length(6, 'Verification code must be exactly 6 digits.'),
  type: z.enum(['signup', 'forgot-password']),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
  username: z.string().trim().min(3, 'Username must be at least 3 characters.'),
  email: z.string().trim().email('Please provide a valid email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
  age: z
    .number()
    .int('Age must be a whole number.')
    .min(MIN_USER_AGE, `Age must be between ${MIN_USER_AGE} and ${MAX_USER_AGE}.`)
    .max(MAX_USER_AGE, `Age must be between ${MIN_USER_AGE} and ${MAX_USER_AGE}.`),
  gender: z.enum(VALID_GENDERS),
  verificationToken: z.string().optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters.'),
  verificationToken: z.string().optional(),
});
