import { Router, Response } from 'express';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { User } from '../models/User';

export const runnersRouter = Router();

// Haversine distance in km
function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * 1. POST /api/runners/location
 * Updates runner's live active location (coarse precision ~110m for privacy).
 * Strictly gated behind opt-in privacySettings.discoveryEnabled!
 */
runnersRouter.post('/location', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { latitude, longitude } = req.body;

    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ success: false, message: 'Valid coordinates are required.' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    // Only broadcast location if discovery is explicitly enabled by the user
    if (!user.privacySettings?.discoveryEnabled) {
      return res.status(200).json({
        success: true,
        message: 'Location received but discovery is disabled in your privacy settings.',
        discoveryEnabled: false,
      });
    }

    // Fuzzy rounding to 3 decimal places (~110 meters) to protect user's exact home or street location
    const coarseLat = Number(latitude.toFixed(3));
    const coarseLng = Number(longitude.toFixed(3));

    user.lastActiveLocation = {
      latitude: coarseLat,
      longitude: coarseLng,
      updatedAt: new Date(),
    };

    await user.save();

    return res.status(200).json({
      success: true,
      message: 'Coarse location broadcast successfully.',
      discoveryEnabled: true,
    });
  } catch (error: any) {
    console.error('[updateRunnerLocation Error]', error);
    return res.status(500).json({ success: false, message: 'Server error updating location.' });
  }
});

/**
 * 2. GET /api/runners/nearby
 * Returns active runners within radius (default 5km) who have opted into discovery.
 * Only returns runners active in the past 15 minutes.
 */
runnersRouter.get('/nearby', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { latitude, longitude, radiusKm } = req.query;

    const lat = parseFloat(latitude as string);
    const lng = parseFloat(longitude as string);
    const maxRadius = Math.min(20, parseFloat(radiusKm as string) || 5.0);

    if (isNaN(lat) || isNaN(lng)) {
      return res.status(400).json({ success: false, message: 'Valid query latitude and longitude required.' });
    }

    // Runners active in the last 15 minutes with discoveryEnabled = true
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);

    const activeRunners = await User.find({
      _id: { $ne: req.userId },
      'privacySettings.discoveryEnabled': true,
      'lastActiveLocation.updatedAt': { $gte: fifteenMinutesAgo },
    })
      .select('fullName username avatarUrl bio lastActiveLocation')
      .lean();

    const nearby = activeRunners
      .filter((r) => r.lastActiveLocation?.latitude && r.lastActiveLocation?.longitude)
      .map((r) => {
        const dist = calculateDistance(
          lat,
          lng,
          r.lastActiveLocation!.latitude,
          r.lastActiveLocation!.longitude
        );

        const minutesAgo = Math.round(
          (Date.now() - new Date(r.lastActiveLocation!.updatedAt).getTime()) / 60000
        );

        return {
          userId: r._id,
          name: r.fullName,
          username: r.username,
          avatarUrl: r.avatarUrl,
          bio: r.bio,
          coarseLocation: {
            latitude: r.lastActiveLocation!.latitude,
            longitude: r.lastActiveLocation!.longitude,
          },
          distanceKm: Number(dist.toFixed(2)),
          lastActiveMinutesAgo: minutesAgo,
        };
      })
      .filter((r) => r.distanceKm <= maxRadius)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    return res.status(200).json({
      success: true,
      count: nearby.length,
      radiusKm: maxRadius,
      data: nearby,
    });
  } catch (error: any) {
    console.error('[getNearbyRunners Error]', error);
    return res.status(500).json({ success: false, message: 'Server error finding nearby runners.' });
  }
});
