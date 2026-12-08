import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { getEffectiveStreakSnapshot } from '../services/streakService';

export const streakRouter = Router();

streakRouter.use(requireAuth);

/**
 * GET /api/streak
 * Returns authenticated user's live streak status, longest streak,
 * and qualifying run dates (re-evaluating missed-day reset against server timezone).
 */
streakRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const streak = await getEffectiveStreakSnapshot(String(req.userId));
    return res.status(200).json({
      success: true,
      streak,
    });
  } catch (error: any) {
    console.error('[getStreak Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve daily streak.' });
  }
});
