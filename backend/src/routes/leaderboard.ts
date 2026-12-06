import { Router, Request, Response } from 'express';
import { User } from '../models/User';
import { Activity } from '../models/Activity';

export const leaderboardRouter = Router();

/**
 * GET /api/leaderboard
 * Returns real community rankings aggregated from actual MongoDB Atlas activities.
 * Never invents fake users or fictional stats.
 */
leaderboardRouter.get('/', async (req: Request, res: Response): Promise<any> => {
  try {
    const timeframe = (req.query.timeframe as string) || 'allTime';

    let dateFilter: any = {};
    if (timeframe === 'weekly') {
      const now = new Date();
      const day = now.getDay();
      const diffToMonday = now.getDate() - day + (day === 0 ? -6 : 1);
      const startOfWeek = new Date(now.getFullYear(), now.getMonth(), diffToMonday);
      startOfWeek.setHours(0, 0, 0, 0);
      dateFilter = { completedAt: { $gte: startOfWeek } };
    }

    // Aggregate real distances by userId from Activity collection
    const aggregated = await Activity.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$userId',
          totalDistanceKm: { $sum: '$distanceKm' },
          totalRuns: { $sum: 1 },
        },
      },
      { $sort: { totalDistanceKm: -1 } },
      { $limit: 25 },
    ]);

    // Populate real verified user profiles respecting leaderboard privacy preference
    if (aggregated.length > 0) {
      const userIds = aggregated.map((a) => a._id);
      const users = await User.find({ _id: { $in: userIds }, isVerified: true })
        .select('fullName username privacySettings')
        .lean();
      const userMap = new Map(users.map((u) => [u._id.toString(), u]));

      const rankings = aggregated
        .filter((item) => {
          const user = userMap.get(item._id.toString());
          return user && user.privacySettings?.showInLeaderboards !== false;
        })
        .map((item, index) => {
          const user = userMap.get(item._id.toString())!;
          return {
            rank: index + 1,
            userId: user._id,
            name: user.fullName,
            username: user.username,
            totalDistanceKm: Number(item.totalDistanceKm.toFixed(2)),
            runsCount: item.totalRuns,
          };
        });

      return res.status(200).json({
        success: true,
        timeframe,
        data: rankings,
      });
    }

    return res.status(200).json({
      success: true,
      timeframe,
      data: [],
    });
  } catch (error: any) {
    console.error('[Leaderboard Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving leaderboard rankings.' });
  }
});
