import { Router, Response, NextFunction } from 'express';
import { z, ZodError } from 'zod';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { getAiRateLimitConfig } from '../config/env';
import {
  AiServiceError,
  buildRunnerContextSummary,
  generateCoachReply,
} from '../services/aiCoachService';

export const aiRouter = Router();

// Strict per-user in-memory sliding-window rate limiter & in-flight concurrency guard (zero DB writes)
const requestBuckets = new Map<string, number[]>();
interface InFlightLock {
  token: string;
  startedAt: number;
}

const inFlightRequests = new Map<string, InFlightLock>();
const MAX_TRACKED_USERS = 5000;
const IN_FLIGHT_STALE_MS = 90 * 1000; // Safety ceiling above max 60s Gemini timeout
let lockSeq = 0;

export function __resetAiRateLimiterForTests(): void {
  requestBuckets.clear();
  inFlightRequests.clear();
}

export function __getInFlightCountForTests(): number {
  return inFlightRequests.size;
}

function pruneStaleInFlightLocks(now: number): void {
  const staleCutoff = now - IN_FLIGHT_STALE_MS;
  for (const [key, entry] of inFlightRequests.entries()) {
    if (entry.startedAt <= staleCutoff) {
      inFlightRequests.delete(key);
    }
  }
}

function aiRateLimiter(req: AuthenticatedRequest, res: Response, next: NextFunction): any {
  const userId = req.userId;
  if (!userId) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required.',
      errorCode: 'auth_required',
    });
  }

  const { maxRequests, windowMs } = getAiRateLimitConfig();
  const now = Date.now();
  const cutoff = now - windowMs;

  const existing = requestBuckets.get(userId) || [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    requestBuckets.set(userId, active);
    return res.status(429).json({
      success: false,
      message: `Too many AI coach requests. Please wait ${retryAfterSec} seconds before trying again.`,
      errorCode: 'rate_limit',
    });
  }

  active.push(now);
  requestBuckets.set(userId, active);

  // Light periodic cleanup to prevent unbounded map growth
  if (requestBuckets.size > MAX_TRACKED_USERS) {
    for (const [key, timestamps] of requestBuckets.entries()) {
      const stillActive = timestamps.filter((ts) => ts > cutoff);
      if (stillActive.length === 0) {
        requestBuckets.delete(key);
      } else {
        requestBuckets.set(key, stillActive);
      }
    }
  }

  res.locals.aiRemainingRequests = Math.max(0, maxRequests - active.length);
  next();
}

const MAX_MESSAGE_CHARS = 1500;
const MAX_HISTORY_TURNS = 8;
// Matches aiCoachService MAX_CONTEXT_CHARS and existing installed APKs (DEFAULT_MAX_CONTEXT_CHARS = 4000)
const MAX_HISTORY_TURN_CHARS = 4000;

const aiChatBodySchema = z.object({
  message: z
    .string({ message: 'Message must be text.' })
    .trim()
    .min(1, 'Please enter a message for the AI coach.')
    .max(MAX_MESSAGE_CHARS, `Message cannot exceed ${MAX_MESSAGE_CHARS} characters.`),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant'], {
          message: 'Conversation role must be user or assistant.',
        }),
        text: z
          .string({ message: 'Conversation entry must be text.' })
          .trim()
          .min(1, 'Conversation history entries cannot be empty.')
          .max(MAX_HISTORY_TURN_CHARS, `Conversation entry cannot exceed ${MAX_HISTORY_TURN_CHARS} characters.`),
      })
    )
    .max(MAX_HISTORY_TURNS, `Conversation context is limited to the last ${MAX_HISTORY_TURNS} messages.`)
    .optional()
    .default([]),
});

function getSafeAppVersion(req: AuthenticatedRequest): string {
  const raw = req.header('x-app-version') || '';
  const trimmed = raw.trim();
  return /^[0-9a-zA-Z._-]{1,24}$/.test(trimmed) ? trimmed : 'unknown';
}

function validateAiChatRequest(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): any {
  const parsed = aiChatBodySchema.safeParse(req.body);
  if (parsed.success) {
    req.body = parsed.data;
    return next();
  }

  const error: ZodError = parsed.error;
  const errors = (error.issues || []).map((issue: any) => ({
    field: Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path || ''),
    message: typeof issue.message === 'string' ? issue.message : 'Invalid value.',
  }));

  const rawBody = req.body && typeof req.body === 'object' ? (req.body as any) : {};
  const msgLen = typeof rawBody.message === 'string' ? rawBody.message.length : -1;
  const historyArr = Array.isArray(rawBody.history) ? rawBody.history : null;
  const historyCount = historyArr ? historyArr.length : -1;
  const maxHistoryItemLen = historyArr
    ? historyArr.reduce((max: number, item: any) => {
        const len = typeof item?.text === 'string' ? item.text.length : -1;
        return len > max ? len : max;
      }, 0)
    : -1;
  const failedFields = errors.map((e) => e.field || 'body').join(',');
  const appVersion = getSafeAppVersion(req);

  // Safe diagnostics only: never log message content, tokens, or user identifiers
  console.warn(
    `[AICoach] Request validation failed: status=400 errorCode=validation_error stage=request_validation fields=${failedFields} msgLen=${msgLen} historyCount=${historyCount} maxHistoryItemLen=${maxHistoryItemLen} appVersion=${appVersion}`
  );

  const friendlyMessage = errors[0]?.field.startsWith('history')
    ? 'Part of the conversation history could not be validated. Please retry or start a new chat.'
    : errors[0]?.message || 'Please check your message and try again.';

  return res.status(400).json({
    success: false,
    message: friendlyMessage,
    errorCode: 'validation_error',
    stage: 'request_validation',
    errors,
  });
}

aiRouter.use(requireAuth);

/**
 * POST /api/ai/chat
 * Stateless Gemini-powered RunWars AI Fitness Coach endpoint.
 * - Derives identity strictly from Bearer JWT (ignores any client-supplied userId).
 * - Reads minimal read-only Activity & UserStreak summary for req.userId only.
 * - Never persists chat messages or AI responses to MongoDB.
 */
aiRouter.post(
  '/chat',
  aiRateLimiter,
  validateAiChatRequest,
  async (req: AuthenticatedRequest, res: Response): Promise<any> => {
    const userId = req.userId!;
    const now = Date.now();
    pruneStaleInFlightLocks(now);

    if (inFlightRequests.size >= MAX_TRACKED_USERS && !inFlightRequests.has(userId)) {
      return res.status(429).json({
        success: false,
        message: 'AI Fitness Coach is temporarily at capacity. Please try again shortly.',
        errorCode: 'capacity_limit',
      });
    }

    const existingLock = inFlightRequests.get(userId);
    if (existingLock && now - existingLock.startedAt < IN_FLIGHT_STALE_MS) {
      return res.status(409).json({
        success: false,
        message: 'Your previous AI coach message is still being processed. Please wait a moment.',
        errorCode: 'in_flight',
      });
    }

    lockSeq += 1;
    const lockToken = `${now}_${lockSeq}`;
    inFlightRequests.set(userId, { token: lockToken, startedAt: now });

    try {
      const { message, history } = req.body as {
        message: string;
        history: Array<{ role: 'user' | 'assistant'; text: string }>;
      };

      const runnerContext = await buildRunnerContextSummary(userId);
      const { reply, model } = await generateCoachReply({
        message,
        history,
        runnerContext,
      });

      return res.status(200).json({
        success: true,
        reply,
        model,
        contextUsed: runnerContext.hasData,
        remainingRequests:
          typeof res.locals.aiRemainingRequests === 'number'
            ? res.locals.aiRemainingRequests
            : undefined,
      });
    } catch (error: any) {
      if (error instanceof AiServiceError) {
        return res.status(error.status).json({
          success: false,
          message: error.message,
          errorCode: error.category,
        });
      }

      console.warn('[AICoach] Unexpected route error');
      return res.status(500).json({
        success: false,
        message: 'Unable to process AI coach request right now.',
        errorCode: 'internal_error',
      });
    } finally {
      if (inFlightRequests.get(userId)?.token === lockToken) {
        inFlightRequests.delete(userId);
      }
    }
  }
);
