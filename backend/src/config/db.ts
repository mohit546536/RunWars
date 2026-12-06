import mongoose from 'mongoose';
import dns from 'dns';
import { isProductionEnv } from './env';

// Fix for Windows Node.js querySrv ECONNREFUSED on MongoDB Atlas SRV records
if (process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  } catch {
    // fallback if environment restricts dns.setServers
  }
}

let listenersAttached = false;

function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB Runtime Error]', err?.message || err);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Connection disconnected.');
  });
}

export interface DbStatus {
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  readyState: number;
  databaseName?: string;
  host?: string;
  isAtlas: boolean;
}

export function getDbStatus(): DbStatus {
  const readyState = mongoose.connection.readyState;
  const stateMap: Record<number, 'disconnected' | 'connected' | 'connecting' | 'error'> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnected',
  };
  const uri = process.env.MONGODB_URI || '';
  return {
    status: stateMap[readyState] || 'disconnected',
    readyState,
    databaseName: mongoose.connection.name || undefined,
    host: mongoose.connection.host || undefined,
    isAtlas: uri.includes('mongodb.net') || uri.startsWith('mongodb+srv://'),
  };
}

export async function connectDB(): Promise<void> {
  const configuredUri = process.env.MONGODB_URI?.trim();
  const isProd = isProductionEnv();

  if (isProd && !configuredUri) {
    throw new Error('[MongoDB Configuration Error] MONGODB_URI environment variable is required in production.');
  }

  const uri = configuredUri || 'mongodb://127.0.0.1:27017/runwars';
  const isAtlas = uri.includes('mongodb.net') || uri.startsWith('mongodb+srv://');
  const safeUri = uri.replace(/:([^:@]+)@/, ':****@');

  try {
    attachConnectionListeners();
    mongoose.set('strictQuery', true);
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
    });
    console.log(`\n======================================================`);
    console.log(`✅ [MongoDB] Connected successfully to ${isAtlas ? 'MongoDB Atlas Cloud' : 'database'}!`);
    console.log(`📡 Cluster: ${safeUri}`);
    console.log(`======================================================\n`);
  } catch (error: any) {
    console.error(`\n[MongoDB Connection Failed]`);
    console.error(`Target: ${safeUri}`);
    console.error(`Error: ${error.message}`);

    if (isAtlas) {
      console.error(`\n⚠️  MONGODB ATLAS NETWORK CHECKLIST:`);
      console.error(`1. In MongoDB Atlas, go to "Network Access" in the left sidebar.`);
      console.error(`2. Ensure Render outbound IP access or "0.0.0.0/0" is allowed for testing/hosted access.`);
      console.error(`3. In "Database Access", verify the Atlas database user has readWrite permissions.`);
      console.error(`4. Verify URL encoding of special characters in your database password inside MONGODB_URI.`);
    }

    if (isProd) {
      throw new Error(`MongoDB connection failed in production: ${error.message}`);
    }

    console.warn(`\n[MongoDB] Falling back to embedded in-memory database for development...`);

    try {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      const mongod = await MongoMemoryServer.create();
      const memoryUri = mongod.getUri();
      await mongoose.connect(memoryUri);
      console.log(`[MongoDB Memory Server] Connected & ready at: ${memoryUri}\n`);
    } catch (memErr: any) {
      console.error(`[MongoDB Error] Failed to initialize in-memory database:`, memErr);
      throw memErr;
    }
  }
}
