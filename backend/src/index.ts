import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from './config/db';
import {
  getAllowedCorsOrigins,
  isLocalDevOrigin,
  isProductionEnv,
  validateProductionEnv,
} from './config/env';
import { authRouter } from './routes/auth';
import { healthRouter } from './routes/health';
import { activitiesRouter } from './routes/activities';
import { dailyLeaderboardRouter } from './routes/dailyLeaderboard';
import { leaderboardRouter } from './routes/leaderboard';
import {
  territoryRouter,
  ensureLegacyTerritoriesConsolidatedOnStartup,
} from './routes/territory';
import { runnersRouter } from './routes/runners';
import { eventsRouter } from './routes/events';
import { pointsRouter } from './routes/points';
import { streakRouter } from './routes/streak';
import { notificationsRouter } from './routes/notifications';
import { adminRouter } from './routes/admin';
import { aiRouter } from './routes/ai';
import { ensurePrimaryAdminRole } from './config/adminSetup';
import {
  syncEventLifecycles,
  startEventScheduler,
  stopEventScheduler,
} from './services/eventLifecycleService';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { isEmailConfigured } from './config/mailer';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const HOST = '0.0.0.0'; // Bind to all interfaces for Render, Android device & emulator access

app.set('trust proxy', 1);

const allowedOrigins = new Set(getAllowedCorsOrigins());

// CORS policy:
// - Native mobile apps, health checks, and non-browser clients send no Origin header (always allowed).
// - Local dev accepts localhost/127.0.0.1 origins automatically alongside CORS_ORIGINS.
// - Production restricts browser origins strictly to CORS_ORIGINS when set.
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.trim().replace(/\/+$/, '');
    if (allowedOrigins.has(normalizedOrigin)) {
      return callback(null, true);
    }
    if (!isProductionEnv() && isLocalDevOrigin(normalizedOrigin)) {
      return callback(null, true);
    }
    const corsError: any = new Error(`Origin ${origin} is not permitted by CORS policy.`);
    corsError.status = 403;
    return callback(corsError);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '2mb' }));

// Root service probe
app.get('/', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'RunWars Backend API',
    health: '/api/health',
    dbHealth: '/api/health/db',
  });
});

// API Routes
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/activities', activitiesRouter);
app.use('/api/leaderboard/today', dailyLeaderboardRouter);
app.use('/api/leaderboard', leaderboardRouter);
app.use('/api/territories', territoryRouter);
app.use('/api/runners', runnersRouter);
app.use('/api/events', eventsRouter);
app.use('/api/points', pointsRouter);
app.use('/api/streak', streakRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/ai', aiRouter);

// 404 & Centralized Error Handlers
app.use(notFoundHandler);
app.use(errorHandler);

// Server Lifecycle
async function startServer(port: number = PORT): Promise<any> {
  try {
    const mailConfigured = isEmailConfigured();
    validateProductionEnv(mailConfigured);
    await connectDB();

    try {
      const adminStatus = await ensurePrimaryAdminRole();
      console.log(
        `🛡️  Primary Admin Check: ${adminStatus.email} -> ${
          adminStatus.found
            ? adminStatus.updated
              ? 'PROMOTED TO ADMIN'
              : 'ADMIN ACTIVE'
            : 'NOT REGISTERED YET'
        }`
      );
    } catch (adminErr: any) {
      console.error('[PrimaryAdminSetup Warning]', adminErr?.message || adminErr);
    }

    try {
      const startupTerritoryStatus = await ensureLegacyTerritoriesConsolidatedOnStartup();
      if (startupTerritoryStatus.status === 'clean' && startupTerritoryStatus.needsActivitySync) {
        console.log('🗺️  Territory Startup Check: canonical data clean; routine pending activity sync left to normal sync flow.');
      } else if (startupTerritoryStatus.status === 'consolidated') {
        console.log(
          `🗺️  Territory Startup Check: consolidated legacy data (duplicateOwners=${startupTerritoryStatus.duplicateOwnersCount ?? 0}, nonCanonicalDocs=${startupTerritoryStatus.nonCanonicalDocsCount ?? 0}).`
        );
      }
    } catch (territoryErr: any) {
      console.error('[TerritoryStartupConsolidation Warning]', territoryErr?.message || territoryErr);
    }

    await syncEventLifecycles();
    startEventScheduler();

    const server = app.listen(port, HOST, () => {
      console.log(`\n======================================================`);
      console.log(`🚀 RunWars API Server running (${isProductionEnv() ? 'PRODUCTION' : 'DEVELOPMENT'}) on ${HOST}:${port}`);
      console.log(`🩺 Health Check:       /api/health & /api/health/db`);
      console.log(`🔒 CORS Origins:       ${allowedOrigins.size > 0 ? Array.from(allowedOrigins).join(', ') : (isProductionEnv() ? 'Native mobile / non-browser clients only' : 'Localhost dev origins + Native mobile')}`);
      console.log(`📧 Email Delivery:     ${mailConfigured ? 'GOOGLE APPS SCRIPT ACTIVE' : 'NOT CONFIGURED'}`);
      console.log(`======================================================\n`);
    });

    server.on('error', (err: any) => {
      if (err.code === 'EADDRINUSE' && !isProductionEnv() && !process.env.PORT) {
        console.warn(`⚠️  Port ${port} is occupied. Attempting alternative port ${port + 1}...`);
        startServer(port + 1);
      } else {
        console.error('❌ Fatal Server Listen Error:', err);
        process.exit(1);
      }
    });

    const shutdown = (signal: string) => {
      console.log(`[Shutdown] Received ${signal}, closing RunWars server...`);
      stopEventScheduler();
      server.close(async () => {
        try {
          await mongoose.connection.close();
        } catch {
          // ignore close errors during exit
        }
        process.exit(0);
      });
    };

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));

    return server;
  } catch (err: any) {
    console.error('❌ Failed to start RunWars API Server:', err?.message || err);
    process.exit(1);
  }
}

if (process.env.NODE_ENV !== 'test') {
  startServer();
}

export default app;
