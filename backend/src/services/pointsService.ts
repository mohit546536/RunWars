import crypto from 'crypto';
import mongoose from 'mongoose';
import { UserPoints, IUserPoints } from '../models/UserPoints';
import { PointsTransaction, IPointsTransaction } from '../models/PointsTransaction';
import { EventParticipant } from '../models/EventParticipant';
import { createNotificationIdempotent } from './notificationService';

export async function getOrCreateUserPoints(userId: string): Promise<IUserPoints> {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const existing = await UserPoints.findOne({ userId: userObjId });
  if (existing) {
    return existing;
  }

  try {
    return await UserPoints.create({
      userId: userObjId,
      balance: 0,
      totalEarned: 0,
      totalAdjusted: 0,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      const refetched = await UserPoints.findOne({ userId: userObjId });
      if (refetched) return refetched;
    }
    throw err;
  }
}

export async function getUserPointsBalance(userId: string): Promise<{
  balance: number;
  totalEarned: number;
  totalAdjusted: number;
}> {
  const doc = await getOrCreateUserPoints(userId);
  return {
    balance: doc.balance,
    totalEarned: doc.totalEarned,
    totalAdjusted: doc.totalAdjusted,
  };
}

export async function getUserPointsHistory(userId: string, limit = 100) {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const [summary, transactions] = await Promise.all([
    getUserPointsBalance(userId),
    PointsTransaction.find({ userId: userObjId })
      .sort({ createdAt: -1 })
      .limit(Math.min(Math.max(limit, 1), 200))
      .populate('eventId', 'title category challengeType')
      .populate('adjustedBy', 'fullName username email')
      .lean(),
  ]);

  return {
    ...summary,
    transactions: transactions.map((tx: any) => ({
      id: String(tx._id),
      points: tx.points,
      balanceAfter: tx.balanceAfter,
      transactionType: tx.transactionType,
      description: tx.description,
      adjustmentReason: tx.adjustmentReason || null,
      event: tx.eventId
        ? {
            id: String(tx.eventId._id || tx.eventId),
            title: tx.eventId.title || 'Challenge Event',
            category: tx.eventId.category || null,
          }
        : null,
      adjustedBy: tx.adjustedBy
        ? {
            id: String(tx.adjustedBy._id || tx.adjustedBy),
            fullName: tx.adjustedBy.fullName,
            username: tx.adjustedBy.username,
          }
        : null,
      createdAt: tx.createdAt,
    })),
  };
}

export interface AwardChallengePointsResult {
  awarded: boolean;
  alreadyAwarded: boolean;
  pointsAwarded: number;
  newBalance: number;
  transactionId?: string;
}

/**
 * Awards challenge reward points atomically & idempotently at most once per (eventId, userId).
 */
export async function awardChallengePointsIdempotent(params: {
  userId: string;
  eventId: string;
  participantId: string;
  points: number;
  eventTitle: string;
}): Promise<AwardChallengePointsResult> {
  const rewardAmount = Math.max(0, Math.round(params.points));
  const idempotencyKey = `challenge_reward:${params.eventId}:${params.userId}`;
  const userPoints = await getOrCreateUserPoints(params.userId);

  // Check if ledger transaction already exists for this exact event + user
  const existingTx = await PointsTransaction.findOne({ idempotencyKey });
  if (existingTx) {
    return {
      awarded: false,
      alreadyAwarded: true,
      pointsAwarded: existingTx.points,
      newBalance: userPoints.balance,
      transactionId: String(existingTx._id),
    };
  }

  // Atomically claim rewardAwarded false -> true on EventParticipant
  const claimedParticipant = await EventParticipant.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(params.participantId),
      userId: new mongoose.Types.ObjectId(params.userId),
      completionStatus: 'completed',
      rewardAwarded: false,
    },
    {
      $set: { rewardAwarded: true },
    },
    { new: true }
  );

  if (!claimedParticipant) {
    return {
      awarded: false,
      alreadyAwarded: true,
      pointsAwarded: 0,
      newBalance: userPoints.balance,
    };
  }

  if (rewardAmount === 0) {
    return {
      awarded: false,
      alreadyAwarded: false,
      pointsAwarded: 0,
      newBalance: userPoints.balance,
    };
  }

  let updatedBalanceDoc: IUserPoints | null = await UserPoints.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(params.userId) },
    {
      $inc: {
        balance: rewardAmount,
        totalEarned: rewardAmount,
      },
    },
    { new: true }
  );

  if (!updatedBalanceDoc) {
    updatedBalanceDoc = await UserPoints.create({
      userId: new mongoose.Types.ObjectId(params.userId),
      balance: rewardAmount,
      totalEarned: rewardAmount,
      totalAdjusted: 0,
    });
  }

  const resolvedBalance = updatedBalanceDoc.balance;

  try {
    const tx: IPointsTransaction = await PointsTransaction.create({
      userId: new mongoose.Types.ObjectId(params.userId),
      eventId: new mongoose.Types.ObjectId(params.eventId),
      participantId: new mongoose.Types.ObjectId(params.participantId),
      points: rewardAmount,
      balanceAfter: resolvedBalance,
      transactionType: 'CHALLENGE_REWARD',
      description: `Completed challenge: ${params.eventTitle}`,
      idempotencyKey,
    });

    claimedParticipant.rewardTransactionId = tx._id as mongoose.Types.ObjectId;
    await claimedParticipant.save();

    await createNotificationIdempotent({
      userId: params.userId,
      eventId: params.eventId,
      type: 'POINTS_AWARDED',
      title: `+${rewardAmount} Points Earned`,
      message: `You earned ${rewardAmount} RunWars points for completing "${params.eventTitle}".`,
      dedupeKey: `points_awarded:${params.eventId}:${params.userId}`,
    });

    return {
      awarded: true,
      alreadyAwarded: false,
      pointsAwarded: rewardAmount,
      newBalance: resolvedBalance,
      transactionId: String(tx._id),
    };
  } catch (error: any) {
    if (error?.code === 11000) {
      // Undo speculative increment if concurrent duplicate transaction won
      await UserPoints.updateOne(
        { userId: new mongoose.Types.ObjectId(params.userId), balance: { $gte: rewardAmount } },
        { $inc: { balance: -rewardAmount, totalEarned: -rewardAmount } }
      );
      const latest = await getOrCreateUserPoints(params.userId);
      return {
        awarded: false,
        alreadyAwarded: true,
        pointsAwarded: rewardAmount,
        newBalance: latest.balance,
      };
    }
    throw error;
  }
}

export async function adjustUserPointsByAdmin(params: {
  targetUserId: string;
  adminUserId: string;
  points: number;
  reason: string;
}): Promise<
  | {
      success: true;
      balance: number;
      totalEarned: number;
      totalAdjusted: number;
      transaction: IPointsTransaction;
    }
  | {
      success: false;
      statusCode: number;
      error: string;
    }
> {
  const delta = Math.round(Number(params.points));
  const trimmedReason = (params.reason || '').trim();

  if (!Number.isFinite(delta) || delta === 0) {
    return {
      success: false,
      statusCode: 400,
      error: 'Points adjustment must be a non-zero integer.',
    };
  }

  if (trimmedReason.length < 3) {
    return {
      success: false,
      statusCode: 400,
      error: 'An audit reason (at least 3 characters) is required for points adjustments.',
    };
  }

  await getOrCreateUserPoints(params.targetUserId);

  const filter: Record<string, any> = {
    userId: new mongoose.Types.ObjectId(params.targetUserId),
  };

  if (delta < 0) {
    filter.balance = { $gte: Math.abs(delta) };
  }

  const updatedPoints = await UserPoints.findOneAndUpdate(
    filter,
    {
      $inc: {
        balance: delta,
        totalAdjusted: delta,
      },
    },
    { new: true }
  );

  if (!updatedPoints) {
    return {
      success: false,
      statusCode: 400,
      error: 'Insufficient points balance. Adjustment rejected because balance cannot become negative.',
    };
  }

  const txId = crypto.randomUUID();
  const tx = await PointsTransaction.create({
    userId: new mongoose.Types.ObjectId(params.targetUserId),
    eventId: null,
    participantId: null,
    points: delta,
    balanceAfter: updatedPoints.balance,
    transactionType: 'ADMIN_ADJUSTMENT',
    description:
      delta > 0
        ? `Admin points bonus: ${trimmedReason}`
        : `Admin points deduction: ${trimmedReason}`,
    adjustedBy: new mongoose.Types.ObjectId(params.adminUserId),
    adjustmentReason: trimmedReason,
    idempotencyKey: `admin_adj:${params.adminUserId}:${params.targetUserId}:${txId}`,
  });

  await createNotificationIdempotent({
    userId: params.targetUserId,
    type: 'POINTS_AWARDED',
    title: delta > 0 ? `+${delta} Admin Points Adjustment` : `${delta} Points Adjustment`,
    message: `Your RunWars points balance was adjusted by ${delta > 0 ? `+${delta}` : delta} points (${trimmedReason}).`,
    dedupeKey: `admin_adj_notif:${tx._id}`,
  });

  return {
    success: true,
    balance: updatedPoints.balance,
    totalEarned: updatedPoints.totalEarned,
    totalAdjusted: updatedPoints.totalAdjusted,
    transaction: tx,
  };
}
