import { z } from 'zod';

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
