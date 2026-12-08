import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { getUserPointsBalance, getUserPointsHistory } from '../services/pointsService';

export const pointsRouter = Router();

pointsRouter.use(requireAuth);

/**
 * GET /api/points
 * Returns current authenticated user's points balance summary.
 */
pointsRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const summary = await getUserPointsBalance(String(req.userId));
    return res.status(200).json({
      success: true,
      ...summary,
    });
  } catch (error: any) {
    console.error('[getPointsBalance Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve points balance.' });
  }
});

/**
 * GET /api/points/history
 * Returns permanent points transaction ledger and current balance.
 */
pointsRouter.get('/history', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? limitParam : 100;
    const history = await getUserPointsHistory(String(req.userId), limit);
    return res.status(200).json({
      success: true,
      ...history,
    });
  } catch (error: any) {
    console.error('[getPointsHistory Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve points history.' });
  }
});
