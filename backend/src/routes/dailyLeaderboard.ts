import { Router, Request, Response } from 'express';
import { getDailyLeaderboard } from '../services/dailyLeaderboardService';

export const dailyLeaderboardRouter = Router();

/**
 * GET /api/leaderboard/today
 * Returns verified users ranked by total completed running distance for the current IST day
 * (12:00 AM IST to next 12:00 AM IST) with competition ranking (1, 2, 2, 4).
 */
dailyLeaderboardRouter.get('/', async (_req: Request, res: Response): Promise<any> => {
  try {
    const result = await getDailyLeaderboard(new Date());
    return res.status(200).json({
      success: true,
      timeframe: 'today',
      timezone: result.timezone,
      dateKey: result.dateKey,
      windowStartUtc: result.windowStartUtc,
      windowEndUtc: result.windowEndUtc,
      data: result.data,
    });
  } catch (error: any) {
    console.error('[DailyLeaderboard Error]', error);
    return res.status(500).json({
      success: false,
      message: 'Server error retrieving daily leaderboard rankings.',
    });
  }
});
