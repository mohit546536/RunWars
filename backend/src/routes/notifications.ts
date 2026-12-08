import { Router, Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { Notification } from '../models/Notification';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

/**
 * GET /api/notifications
 * Returns authenticated user's in-app notifications ordered newest first + unreadCount.
 */
notificationsRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const userObjId = new mongoose.Types.ObjectId(String(req.userId));
    const [items, unreadCount] = await Promise.all([
      Notification.find({ userId: userObjId })
        .sort({ createdAt: -1 })
        .limit(100)
        .populate('eventId', 'title status category')
        .lean(),
      Notification.countDocuments({ userId: userObjId, isRead: false }),
    ]);

    return res.status(200).json({
      success: true,
      unreadCount,
      notifications: items.map((n: any) => ({
        id: String(n._id),
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: Boolean(n.isRead),
        eventId: n.eventId ? String(n.eventId._id || n.eventId) : null,
        eventTitle: n.eventId?.title || null,
        createdAt: n.createdAt,
      })),
    });
  } catch (error: any) {
    console.error('[getNotifications Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load notifications.' });
  }
});

/**
 * POST /api/notifications/read-all
 * Marks all unread notifications for the authenticated user as read.
 */
notificationsRouter.post('/read-all', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const userObjId = new mongoose.Types.ObjectId(String(req.userId));
    const result = await Notification.updateMany(
      { userId: userObjId, isRead: false },
      { $set: { isRead: true } }
    );
    return res.status(200).json({
      success: true,
      modifiedCount: result.modifiedCount || 0,
      unreadCount: 0,
    });
  } catch (error: any) {
    console.error('[markAllNotificationsRead Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to update notifications.' });
  }
});

/**
 * POST /api/notifications/:id/read
 * Marks a specific notification as read.
 */
notificationsRouter.post('/:id/read', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
    }

    const updated = await Notification.findOneAndUpdate(
      { _id: id, userId: req.userId },
      { $set: { isRead: true } },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }

    const unreadCount = await Notification.countDocuments({
      userId: req.userId,
      isRead: false,
    });

    return res.status(200).json({
      success: true,
      notificationId: String(updated._id),
      isRead: true,
      unreadCount,
    });
  } catch (error: any) {
    console.error('[markNotificationRead Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to mark notification read.' });
  }
});
