import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Event } from '../models/Event';
import { User } from '../models/User';
import { Activity } from '../models/Activity';
import { getJwtSecret } from '../config/env';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';

export const eventsRouter = Router();

/**
 * 1. GET /api/events
 * Returns genuine active and upcoming RunWars community events from MongoDB.
 * Never seeds dummy records or returns seeded demo records.
 */
eventsRouter.get('/', async (_req: Request, res: Response): Promise<any> => {
  try {
    const events = await Event.find({ isSeededDemo: { $ne: true } })
      .sort({ startDate: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: events,
    });
  } catch (error: any) {
    console.error('[getEvents Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve events.' });
  }
});

/**
 * 2. GET /api/events/surprise-gifts-standing
 * Returns only genuine top runners aggregated from verified Activity records
 * and the authenticated runner's actual standing if ranked.
 */
eventsRouter.get('/surprise-gifts-standing', async (req: Request, res: Response): Promise<any> => {
  try {
    const distanceAgg = await Activity.aggregate([
      {
        $group: {
          _id: '$userId',
          totalKm: { $sum: '$distanceKm' },
          runsCount: { $sum: 1 },
        },
      },
      { $sort: { totalKm: -1 } },
    ]);

    const userIds = distanceAgg.map((a) => a._id).filter(Boolean);
    const users = await User.find({ _id: { $in: userIds }, isVerified: true })
      .select('fullName username privacySettings')
      .lean();
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const rankedRunners = distanceAgg
      .filter((item) => {
        const u = userMap.get(item._id.toString());
        return u && u.privacySettings?.showInLeaderboards !== false;
      })
      .map((item, index) => {
        const u = userMap.get(item._id.toString())!;
        return {
          rank: index + 1,
          userId: u._id.toString(),
          name: u.fullName || u.username,
          username: u.username,
          totalKm: Number(item.totalKm.toFixed(2)),
        };
      });

    // Only real runners who have genuine recorded runs — no dummy/fallback entries
    const podiumEntries: { rank: number; name: string; label: string }[] = [];
    if (rankedRunners[1]) {
      podiumEntries.push({ rank: 2, name: rankedRunners[1].name, label: '#2' });
    }
    if (rankedRunners[0]) {
      podiumEntries.push({ rank: 1, name: rankedRunners[0].name, label: '#1' });
    }
    if (rankedRunners[2]) {
      podiumEntries.push({ rank: 3, name: rankedRunners[2].name, label: '#3' });
    }

    let userStanding: { rank: number; gapKm: number; gapText: string } | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ') && rankedRunners.length > 0) {
      try {
        const token = authHeader.split(' ')[1];
        const jwtSecret = getJwtSecret();
        const decoded: any = jwt.verify(token, jwtSecret);
        const reqId = (decoded?.id || decoded?.userId)?.toString();
        if (reqId) {
          const foundIdx = rankedRunners.findIndex((r) => r.userId === reqId);
          if (foundIdx !== -1) {
            const rank = foundIdx + 1;
            const thirdPlace = rankedRunners[2];
            const myScore = rankedRunners[foundIdx].totalKm;
            const gapKm = thirdPlace ? Math.max(0, Number((thirdPlace.totalKm - myScore).toFixed(2))) : 0;
            const gapText =
              rank <= 3
                ? `You are #${rank} • Currently in top 3`
                : `You are #${rank} • ${gapKm.toFixed(2)} km behind #3`;
            userStanding = { rank, gapKm, gapText };
          }
        }
      } catch {
        // Ignore invalid/expired optional token; omit userStanding
      }
    }

    return res.status(200).json({
      success: true,
      topThree: podiumEntries,
      userStanding,
    });
  } catch (error: any) {
    console.error('[getSurpriseGiftsStanding Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to compute event standing.' });
  }
});

/**
 * 3. POST /api/events/:id/register
 * Allows authenticated runner to register for a genuine non-demo event
 */
eventsRouter.post('/:id/register', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = req.params.id as string;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findOne({ _id: id, isSeededDemo: { $ne: true } });
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    if (!req.userId) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }

    const userObjId = new mongoose.Types.ObjectId(String(req.userId));
    const isAlreadyRegistered = event.registeredUserIds.some((uId) => uId.equals(userObjId));

    if (!isAlreadyRegistered) {
      event.registeredUserIds.push(userObjId);
      await event.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Successfully registered for event.',
      registered: true,
      participantCount: event.registeredUserIds.length,
    });
  } catch (error: any) {
    console.error('[registerEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to register for event.' });
  }
});
