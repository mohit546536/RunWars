import { Router, Request, Response } from 'express';
import { getDbStatus } from '../config/db';
import { isProductionEnv } from '../config/env';
import { isEmailConfigured } from '../config/mailer';

export const healthRouter = Router();

/**
 * 1. GET /api/health
 * Returns service availability and general system health
 */
healthRouter.get('/', (req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: 'RunWars Backend API',
    version: '1.0.0',
    environment: isProductionEnv() ? 'production' : process.env.NODE_ENV || 'development',
    uptime: Math.floor(process.uptime()),
    emailConfigured: isEmailConfigured(),
    emailConfiguredScope: 'env-present',
    emailProvider: 'apps-script',
    timestamp: new Date().toISOString(),
  });
});

/**
 * 2. GET /api/health/db
 * Returns live database connection status and cluster details
 */
healthRouter.get('/db', (req: Request, res: Response) => {
  const dbStatus = getDbStatus();
  const isHealthy = dbStatus.status === 'connected';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});
