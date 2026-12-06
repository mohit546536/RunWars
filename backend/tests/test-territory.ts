import dotenv from 'dotenv';
dotenv.config();
process.env.NODE_ENV = 'test';

import app from './index';
import http from 'http';
import { User } from './models/User';
import { Activity } from './models/Activity';
import { Territory } from './models/Territory';
import { connectDB } from './config/db';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

async function testTerritoryEngine() {
  console.log('\n--- TESTING TERRITORY CAPTURE & CONQUEST ENGINE ---\n');
  await connectDB();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(5002, () => resolve()));
  const port = 5002;
  const baseUrl = `http://127.0.0.1:${port}`;

  const userAEmail = 'runner_alpha@runwars.app';
  const userBEmail = 'runner_bravo@runwars.app';

  try {
    // Clean test data
    await User.deleteMany({ email: { $in: [userAEmail, userBEmail] } });
    await Territory.deleteMany({ cellId: { $in: ['rw_14306_30883', 'rw_14307_30883'] } });

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('TestPass123!', salt);

    // Create Runner Alpha
    const userA = await User.create({
      fullName: 'Alpha Runner',
      username: 'alpha_runner',
      email: userAEmail,
      passwordHash,
      isVerified: true,
      privacySettings: { discoveryEnabled: true, showInLeaderboards: true },
    });

    // Create Runner Bravo
    const userB = await User.create({
      fullName: 'Bravo Runner',
      username: 'bravo_runner',
      email: userBEmail,
      passwordHash,
      isVerified: true,
      privacySettings: { discoveryEnabled: true, showInLeaderboards: true },
    });

    const jwtSecret = process.env.JWT_SECRET || 'runwars_dev_jwt_secret_key_2026_xyz';
    const tokenA = jwt.sign({ id: userA._id }, jwtSecret, { expiresIn: '1h' });
    const tokenB = jwt.sign({ id: userB._id }, jwtSecret, { expiresIn: '1h' });

    console.log('✅ 1. Test runner accounts created: Alpha & Bravo.');

    // 2. Anti-cheat test: Too short run (< 0.2km)
    const shortActivity = await Activity.create({
      userId: userA._id,
      title: 'Short Jog',
      distanceKm: 0.1, // only 100m
      durationSeconds: 30,
      routeCoordinates: [
        { latitude: 28.6139, longitude: 77.2090 },
        { latitude: 28.6141, longitude: 77.2091 },
      ],
      completedAt: new Date(),
    });

    const shortClaimRes = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ activityId: shortActivity._id }),
    });
    const shortClaimJson = await shortClaimRes.json();
    if (shortClaimRes.status !== 400) {
      throw new Error(`Short run was not rejected! Status: ${shortClaimRes.status}, body: ${JSON.stringify(shortClaimJson)}`);
    }
    console.log(`✅ 2. Anti-Cheat: Short run (<200m) rejected with 400: "${shortClaimJson.message}"`);

    // 3. Valid run: 0.8km run traversing cell_14306_30883
    const validActivityA = await Activity.create({
      userId: userA._id,
      title: 'Morning Sector Claim',
      distanceKm: 0.85,
      durationSeconds: 300, // 5 mins (~10 km/h)
      routeCoordinates: [
        { latitude: 28.6139, longitude: 77.2090 },
        { latitude: 28.6145, longitude: 77.2092 },
        { latitude: 28.6152, longitude: 77.2095 },
        { latitude: 28.6160, longitude: 77.2098 },
        { latitude: 28.6170, longitude: 77.2100 },
      ],
      completedAt: new Date(),
    });

    const claimResA = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ activityId: validActivityA._id }),
    });
    const claimJsonA = await claimResA.json();
    if (claimResA.status !== 200 || claimJsonA.claimedCount === 0) {
      throw new Error(`Alpha claim failed: ${JSON.stringify(claimJsonA)}`);
    }
    console.log(`✅ 3. Initial Territory Claim: Alpha claimed ${claimJsonA.claimedCount} new sectors (+${claimJsonA.pointsEarned} pts).`);

    // 4. Duplicate Claim Test: Try to claim validActivityA again
    const dupClaimRes = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ activityId: validActivityA._id }),
    });
    const dupClaimJson = await dupClaimRes.json();
    if (dupClaimRes.status !== 409) {
      throw new Error('Duplicate claim was not blocked with 409 Conflict!');
    }
    console.log(`✅ 4. Duplicate Claim Blocked: Repeated request rejected with 409: "${dupClaimJson.message}"`);

    // 5. Unauthorized Claim Test: Bravo tries to claim Alpha's activity
    const unauthClaimRes = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ activityId: validActivityA._id }),
    });
    if (unauthClaimRes.status !== 404) {
      throw new Error('User B was able to access User A activity!');
    }
    console.log(`✅ 5. Unauthorized Claim Blocked: Bravo cannot claim Alpha's activity.`);

    // 6. Territory Defense Test: Alpha runs through the sector again in a NEW activity (+25 pts)
    const validActivityA2 = await Activity.create({
      userId: userA._id,
      title: 'Sector Patrol Defense',
      distanceKm: 0.85,
      durationSeconds: 320,
      routeCoordinates: [
        { latitude: 28.6139, longitude: 77.2090 },
        { latitude: 28.6145, longitude: 77.2092 },
        { latitude: 28.6152, longitude: 77.2095 },
        { latitude: 28.6160, longitude: 77.2098 },
        { latitude: 28.6170, longitude: 77.2100 },
      ],
      completedAt: new Date(),
    });

    const defenseRes = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ activityId: validActivityA2._id }),
    });
    const defenseJson = await defenseRes.json();
    if (defenseJson.reinforcedCount === 0) {
      throw new Error(`Defense failed: ${JSON.stringify(defenseJson)}`);
    }
    console.log(`✅ 6. Territory Defense: Alpha reinforced owned sector (+${defenseJson.pointsEarned} pts, defenses: ${defenseJson.reinforcedCount}).`);

    // 7. Rival Conquest Test: Bravo runs through the SAME sector (+150 pts bonus)
    const validActivityB = await Activity.create({
      userId: userB._id,
      title: 'Bravo Conquest Blitz',
      distanceKm: 0.9,
      durationSeconds: 310,
      routeCoordinates: [
        { latitude: 28.6139, longitude: 77.2090 },
        { latitude: 28.6145, longitude: 77.2092 },
        { latitude: 28.6152, longitude: 77.2095 },
        { latitude: 28.6160, longitude: 77.2098 },
        { latitude: 28.6170, longitude: 77.2100 },
      ],
      completedAt: new Date(),
    });

    const conquestRes = await fetch(`${baseUrl}/api/territories/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ activityId: validActivityB._id }),
    });
    const conquestJson = await conquestRes.json();
    if (conquestJson.conqueredCount === 0) {
      throw new Error(`Conquest failed: ${JSON.stringify(conquestJson)}`);
    }
    console.log(`✅ 7. Rival Conquest: Bravo stole Alpha's sector (+${conquestJson.pointsEarned} pts, conquered: ${conquestJson.conqueredCount}).`);

    // 8. Verify Territory Ownership in MongoDB
    const territoryRecord = await Territory.findOne({ cellId: 'rw_14306_30883' });
    if (!territoryRecord || territoryRecord.ownerId.toString() !== userB._id.toString()) {
      throw new Error('Territory ownership was not transferred to Bravo!');
    }
    console.log(`✅ 8. Verified in MongoDB: Sector rw_14306_30883 is now controlled by Bravo Runner (Score: ${territoryRecord.score}).`);

    // 9. Territory Leaderboard Check
    const leaderboardRes = await fetch(`${baseUrl}/api/territories/leaderboard`);
    const leaderboardJson = await leaderboardRes.json();
    if (leaderboardJson.data.length === 0 || leaderboardJson.data[0].userId !== userB._id.toString()) {
      throw new Error('Territory leaderboard did not rank Bravo #1!');
    }
    console.log(`✅ 9. Territory Leaderboard verified: #1 is ${leaderboardJson.data[0].name} with ${leaderboardJson.data[0].dominanceScore} Dominance Pts.`);

    // 10. Nearby Runner Broadcasting & Opt-out Check
    // Broadcast location for Bravo
    const broadcastRes = await fetch(`${baseUrl}/api/runners/location`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ latitude: 28.6139, longitude: 77.2090 }),
    });
    const broadcastJson = await broadcastRes.json();
    console.log(`✅ 10a. Location Broadcast: ${broadcastJson.message}`);

    // Alpha searches nearby runners within 5km
    const nearbyRes = await fetch(`${baseUrl}/api/runners/nearby?latitude=28.614&longitude=77.209&radiusKm=5`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const nearbyJson = await nearbyRes.json();
    if (nearbyJson.data.length === 0 || nearbyJson.data[0].username !== 'bravo_runner') {
      throw new Error('Nearby runner search did not find Bravo!');
    }
    console.log(`✅ 10b. Nearby Runners Radar: Alpha detected Bravo ${nearbyJson.data[0].distanceKm} km away (~110m coarsened: ${nearbyJson.data[0].coarseLocation.latitude}, ${nearbyJson.data[0].coarseLocation.longitude}).`);

    // Disable discovery for Bravo
    userB.privacySettings.discoveryEnabled = false;
    await userB.save();

    const nearbyResDisabled = await fetch(`${baseUrl}/api/runners/nearby?latitude=28.614&longitude=77.209&radiusKm=5`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const nearbyJsonDisabled = await nearbyResDisabled.json();
    if (nearbyJsonDisabled.data.length !== 0) {
      throw new Error('Disabled runner should NOT be returned in nearby query!');
    }
    console.log(`✅ 10c. Privacy Enforcement: Once Bravo disabled discovery, radar returned 0 runners.`);

    // Clean test data
    await Activity.deleteMany({ userId: { $in: [userA._id, userB._id] } });
    await Territory.deleteMany({ cellId: { $in: ['rw_14306_30883', 'rw_14307_30883'] } });
    await User.deleteMany({ email: { $in: [userAEmail, userBEmail] } });
    console.log('✅ 11. Test sandbox cleaned up completely.');

    console.log('\n======================================================');
    console.log('ALL TERRITORY & RUNNER AUDIT TESTS PASSED (11/11)!');
    console.log('======================================================\n');
  } finally {
    server.close();
  }
}

testTerritoryEngine().then(() => process.exit(0)).catch((err) => {
  console.error('❌ TEST FAILED:', err);
  process.exit(1);
});
