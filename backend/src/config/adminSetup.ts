import { User } from '../models/User';

export const DEFAULT_PRIMARY_ADMIN_EMAIL = 'deveshpawar172@gmail.com';

export function getPrimaryAdminEmail(): string {
  const configured = process.env.PRIMARY_ADMIN_EMAIL?.trim().toLowerCase();
  return configured || DEFAULT_PRIMARY_ADMIN_EMAIL;
}

export interface AdminPromotionResult {
  email: string;
  found: boolean;
  updated: boolean;
  role?: 'admin' | 'user';
  userId?: string;
}

/**
 * Finds the existing registered user matching the configured primary admin email
 * (normalized lowercase) and promotes its role to 'admin' without ever creating
 * duplicate accounts or modifying any other account.
 */
export async function ensurePrimaryAdminRole(): Promise<AdminPromotionResult> {
  const adminEmail = getPrimaryAdminEmail();
  const existing = await User.findOne({ email: adminEmail }).select('_id email role');

  if (!existing) {
    return {
      email: adminEmail,
      found: false,
      updated: false,
    };
  }

  if (existing.role === 'admin') {
    return {
      email: adminEmail,
      found: true,
      updated: false,
      role: 'admin',
      userId: String(existing._id),
    };
  }

  existing.role = 'admin';
  await existing.save();

  return {
    email: adminEmail,
    found: true,
    updated: true,
    role: 'admin',
    userId: String(existing._id),
  };
}
