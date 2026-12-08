import dns from 'dns';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { ensurePrimaryAdminRole } from '../config/adminSetup';

dotenv.config();

if (process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
  } catch {
    // ignore DNS override failure
  }
}

async function run() {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error('MONGODB_URI is required to run primary admin promotion against the database.');
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 12000,
    socketTimeoutMS: 45000,
  });

  const result = await ensurePrimaryAdminRole();
  console.log('[Admin Setup Result]', JSON.stringify(result));
  await mongoose.connection.close();
}

run().catch((err) => {
  console.error('[Admin Setup Failed]', err?.message || err);
  process.exit(1);
});
