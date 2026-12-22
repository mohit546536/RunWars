import { GoogleGenAI } from '@google/genai';
import { Activity } from '../models/Activity';
import { UserStreak } from '../models/UserStreak';
import {
  GeminiThinkingLevel,
  getGeminiMaxOutputTokens,
  getGeminiModel,
  getGeminiThinkingLevel,
  getGeminiTimeoutMs,
} from '../config/env';

export interface AiHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface RunnerContextSummary {
  hasData: boolean;
  recentRunsCount: number;
  weeklyRunsCount: number;
  weeklyDistanceKm: number;
  averagePace: string | null;
  currentStreak: number;
  longestStreak: number;
  recentRuns: Array<{
    date: string;
    distanceKm: number;
    durationMinutes: number;
    avgPace: string;
  }>;
}

export interface GeminiInvokeRequest {
  apiKey: string;
  model: string;
  store: false;
  systemInstruction: string;
  steps: Array<
    | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
    | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
  >;
  maxOutputTokens: number;
  thinkingLevel: GeminiThinkingLevel;
  omitThinkingLevel?: boolean;
  timeoutMs: number;
}

export type GeminiInvoker = (req: GeminiInvokeRequest) => Promise<string>;

export class AiServiceError extends Error {
  status: number;
  category: string;

  constructor(status: number, message: string, category: string) {
    super(message);
    this.name = 'AiServiceError';
    this.status = status;
    this.category = category;
  }
}

const MAX_CONTEXT_TURNS = 8;
const MAX_CONTEXT_CHARS = 4000;

export const RUNWARS_COACH_SYSTEM_INSTRUCTION = `You are the RunWars AI Fitness Coach — a supportive, practical running and fitness coach inside the RunWars app.

Guidelines:
- Answer running, jogging, endurance, pacing, warm-up, cool-down, recovery, and general fitness questions clearly and concisely.
- Suggest safe, progressive beginner and intermediate running plans.
- Explain pace, stamina, cadence, and endurance concepts in plain language.
- Offer general hydration and everyday nutrition guidance (pre-run, post-run, balanced fueling).
- Emphasize rest days, sleep, gradual mileage progression, and injury prevention.
- Format replies with clean Markdown (short headings, bullet points, bold key takeaways) that reads comfortably on a mobile screen.
- Safety first: NEVER diagnose medical conditions, prescribe medication, or recommend extreme/dangerous workouts or diets.
- If a user mentions chest pain, dizziness, fainting, severe shortness of breath, sharp/persistent pain, or suspected injury, advise stopping exercise and consulting a qualified healthcare professional promptly.
- Stay honest about data: only reference the user's running stats if provided in the Runner Context below. Never invent runs, paces, or distances.`;

function formatPaceFromTotals(totalDistanceKm: number, totalDurationSeconds: number): string | null {
  if (totalDistanceKm <= 0.05 || totalDurationSeconds <= 0) return null;
  const paceDecimal = totalDurationSeconds / 60 / totalDistanceKm;
  if (!Number.isFinite(paceDecimal) || paceDecimal <= 0 || paceDecimal >= 60) return null;
  let paceMin = Math.floor(paceDecimal);
  let paceSec = Math.round((paceDecimal - paceMin) * 60);
  if (paceSec >= 60) {
    paceMin += 1;
    paceSec = 0;
  }
  return `${paceMin}'${paceSec.toString().padStart(2, '0')}"/km`;
}

/**
 * Fetches minimal, read-only activity & streak context strictly for the authenticated userId.
 * Never loads route GPS coordinates, email addresses, passwords, or other users' records.
 */
export async function buildRunnerContextSummary(userId: string): Promise<RunnerContextSummary> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [recentActivities, streakDoc] = await Promise.all([
    Activity.find({ userId })
      .sort({ completedAt: -1 })
      .limit(20)
      .select('distanceKm durationSeconds avgPace source completedAt')
      .lean(),
    UserStreak.findOne({ userId })
      .select('currentStreak longestStreak')
      .lean(),
  ]);

  let weeklyDistanceKm = 0;
  let weeklyRunsCount = 0;
  let paceDistanceKm = 0;
  let paceDurationSeconds = 0;

  for (const run of recentActivities) {
    const dist = typeof run.distanceKm === 'number' && Number.isFinite(run.distanceKm) ? run.distanceKm : 0;
    const dur =
      typeof run.durationSeconds === 'number' && Number.isFinite(run.durationSeconds)
        ? run.durationSeconds
        : 0;
    const completedAt = run.completedAt ? new Date(run.completedAt) : null;

    if (completedAt && completedAt >= sevenDaysAgo) {
      weeklyDistanceKm += dist;
      weeklyRunsCount += 1;
    }
    if (dist > 0 && dur > 0) {
      paceDistanceKm += dist;
      paceDurationSeconds += dur;
    }
  }

  const recentRuns = recentActivities.slice(0, 5).map((run) => {
    const completedAt = run.completedAt ? new Date(run.completedAt) : new Date();
    const dist = typeof run.distanceKm === 'number' ? Number(run.distanceKm.toFixed(2)) : 0;
    const mins =
      typeof run.durationSeconds === 'number' ? Math.max(0, Math.round(run.durationSeconds / 60)) : 0;
    return {
      date: completedAt.toISOString().slice(0, 10),
      distanceKm: dist,
      durationMinutes: mins,
      avgPace: typeof run.avgPace === 'string' && run.avgPace ? run.avgPace : '0\'00"',
    };
  });

  const currentStreak =
    typeof streakDoc?.currentStreak === 'number' ? streakDoc.currentStreak : 0;
  const longestStreak =
    typeof streakDoc?.longestStreak === 'number' ? streakDoc.longestStreak : 0;

  return {
    hasData: recentActivities.length > 0 || currentStreak > 0 || longestStreak > 0,
    recentRunsCount: recentActivities.length,
    weeklyRunsCount,
    weeklyDistanceKm: Number(weeklyDistanceKm.toFixed(2)),
    averagePace: formatPaceFromTotals(paceDistanceKm, paceDurationSeconds),
    currentStreak,
    longestStreak,
    recentRuns,
  };
}

export function formatRunnerContextForPrompt(ctx: RunnerContextSummary): string {
  if (!ctx.hasData) {
    return '\n\nRunner Context (authenticated RunWars stats): No recorded runs yet. Treat the runner as starting fresh and avoid claiming prior workout data.';
  }

  const lines = [
    '\n\nRunner Context (authenticated RunWars stats — use only if relevant):',
    `- Last 7 days: ${ctx.weeklyRunsCount} run(s), ${ctx.weeklyDistanceKm} km total`,
    `- Recent recorded runs fetched: ${ctx.recentRunsCount}`,
    `- Overall recent pace: ${ctx.averagePace || 'unavailable'}`,
    `- Running streak: ${ctx.currentStreak} day(s) current, ${ctx.longestStreak} day(s) longest`,
  ];

  if (ctx.recentRuns.length > 0) {
    lines.push('- Most recent runs:');
    for (const r of ctx.recentRuns) {
      lines.push(`  • ${r.date}: ${r.distanceKm} km in ${r.durationMinutes} min (pace ${r.avgPace})`);
    }
  }

  return lines.join('\n');
}

function buildConversationSteps(
  history: AiHistoryTurn[],
  currentMessage: string
): GeminiInvokeRequest['steps'] {
  const recent = history.slice(-MAX_CONTEXT_TURNS);
  const selected: AiHistoryTurn[] = [];
  let charCount = 0;

  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const turn = recent[i];
    const text = turn.text.trim();
    if (!text) continue;
    if (selected.length > 0 && charCount + text.length > MAX_CONTEXT_CHARS) break;
    selected.unshift({
      role: turn.role,
      text: text.length > MAX_CONTEXT_CHARS ? text.slice(0, MAX_CONTEXT_CHARS) : text,
    });
    charCount += Math.min(text.length, MAX_CONTEXT_CHARS);
  }

  // Ensure conversation history sent to Gemini Interactions API starts on user_input
  // and merges consecutive turns of the same role (e.g., after a failed message in local history).
  while (selected.length > 0 && selected[0].role === 'assistant') {
    selected.shift();
  }

  const normalizedTurns: AiHistoryTurn[] = [];
  for (const turn of selected) {
    const prev = normalizedTurns[normalizedTurns.length - 1];
    if (prev && prev.role === turn.role) {
      prev.text = `${prev.text}\n\n${turn.text}`.slice(0, MAX_CONTEXT_CHARS);
    } else {
      normalizedTurns.push({ ...turn });
    }
  }

  const trimmedMessage = currentMessage.trim();
  const lastTurn = normalizedTurns[normalizedTurns.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.text = `${lastTurn.text}\n\n${trimmedMessage}`.slice(0, MAX_CONTEXT_CHARS);
  } else {
    normalizedTurns.push({ role: 'user', text: trimmedMessage });
  }

  return normalizedTurns.map((turn) =>
    turn.role === 'assistant'
      ? {
          type: 'model_output',
          content: [{ type: 'text', text: turn.text }],
        }
      : {
          type: 'user_input',
          content: [{ type: 'text', text: turn.text }],
        }
  );
}

function extractInteractionText(interaction: any): string {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const chunks: string[] = [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type !== 'model_output') {
      if (chunks.length > 0) break;
      continue;
    }
    const content = Array.isArray(step.content) ? step.content : [];
    const stepText = content
      .filter((part: any) => part?.type === 'text' && typeof part.text === 'string')
      .map((part: any) => part.text)
      .join('');
    if (stepText) {
      chunks.unshift(stepText);
    }
  }

  return chunks.join('\n').trim();
}

const defaultGeminiInvoker: GeminiInvoker = async (req: GeminiInvokeRequest) => {
  const ai = new GoogleGenAI({ apiKey: req.apiKey });

  const generationConfig: {
    max_output_tokens: number;
    thinking_level?: GeminiThinkingLevel;
  } = {
    max_output_tokens: req.maxOutputTokens,
  };
  if (!req.omitThinkingLevel) {
    generationConfig.thinking_level = req.thinkingLevel;
  }

  const interaction = await ai.interactions.create(
    {
      model: req.model,
      store: req.store,
      system_instruction: req.systemInstruction,
      input: req.steps,
      generation_config: generationConfig,
    },
    {
      timeout_ms: req.timeoutMs,
      retries: { strategy: 'none' },
    }
  );

  return extractInteractionText(interaction);
};

let customInvokerForTests: GeminiInvoker | null = null;

/**
 * Test seam for verifying Gemini error/timeout/quota/context behavior without live API calls.
 */
export function __setGeminiInvokerForTests(invoker: GeminiInvoker | null): void {
  customInvokerForTests = invoker;
}

const SAFE_ERROR_CODES = new Set([
  'INVALID_ARGUMENT',
  'UNAVAILABLE',
  'RESOURCE_EXHAUSTED',
  'NOT_FOUND',
  'PERMISSION_DENIED',
  'UNAUTHENTICATED',
  'DEADLINE_EXCEEDED',
  'INTERNAL',
  'CANCELLED',
  'ABORTED',
  'FAILED_PRECONDITION',
  'ECONNRESET',
  'ENOTFOUND',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'ETIMEDOUT',
]);

function extractHttpStatus(err: any): number {
  const candidates = [
    err?.status,
    err?.statusCode,
    err?.httpStatus,
    err?.response?.status,
    err?.response?.statusCode,
    err?.cause?.status,
    err?.cause?.statusCode,
    err?.error?.code,
    err?.code,
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (Number.isInteger(num) && num >= 400 && num <= 599) {
      return num;
    }
  }
  return 0;
}

function sanitizeSafeToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().toUpperCase();
  return SAFE_ERROR_CODES.has(trimmed) ? trimmed : '';
}

function extractSafeErrorDiagnostics(err: any): {
  upstreamStatus: number;
  code: string;
  errorName: string;
} {
  const upstreamStatus = extractHttpStatus(err);
  const code =
    sanitizeSafeToken(err?.error?.status) ||
    sanitizeSafeToken(err?.error?.error?.status) ||
    sanitizeSafeToken(err?.code) ||
    sanitizeSafeToken(err?.cause?.code) ||
    '';
  const rawName = typeof err?.name === 'string' ? err.name.trim() : '';
  const errorName = /^[a-zA-Z0-9_]{1,48}$/.test(rawName) ? rawName : 'Error';
  return { upstreamStatus, code, errorName };
}

function isThinkingConfigRejection(err: any): boolean {
  const status = extractHttpStatus(err);
  const msg = String(err?.message || '').toLowerCase();
  const code = sanitizeSafeToken(err?.error?.status) || sanitizeSafeToken(err?.error?.error?.status);
  return (
    (status === 400 || code === 'INVALID_ARGUMENT') &&
    (msg.includes('thinking_level') || msg.includes('thinking config') || msg.includes('thinking'))
  );
}

function isTransientRetryableFailure(mapped: AiServiceError): boolean {
  return mapped.category === 'upstream_unavailable' || mapped.category === 'connection_error';
}

export function mapUpstreamGeminiError(err: any): AiServiceError {
  if (err instanceof AiServiceError) return err;

  const { upstreamStatus: status, code, errorName: name } = extractSafeErrorDiagnostics(err);
  const rawMessage = String(err?.message || '').toLowerCase();
  const causeMessage = String(err?.cause?.message || '').toLowerCase();
  const combinedMessage = `${rawMessage} ${causeMessage}`;

  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    name === 'RequestTimeoutError' ||
    name === 'APIConnectionTimeoutError' ||
    name === 'ContinuationTimeoutError' ||
    status === 408 ||
    status === 504 ||
    code === 'ETIMEDOUT' ||
    code === 'DEADLINE_EXCEEDED' ||
    combinedMessage.includes('timeout') ||
    combinedMessage.includes('timed out') ||
    combinedMessage.includes('aborted')
  ) {
    return new AiServiceError(
      504,
      'The AI coach took too long to respond. Please try again in a moment.',
      'timeout'
    );
  }

  if (
    status === 429 ||
    name === 'RateLimitError' ||
    code === 'RESOURCE_EXHAUSTED' ||
    combinedMessage.includes('resource_exhausted') ||
    combinedMessage.includes('quota') ||
    combinedMessage.includes('rate limit')
  ) {
    return new AiServiceError(
      429,
      'AI Fitness Coach is temporarily busy due to usage limits. Please try again shortly.',
      'quota'
    );
  }

  if (
    status === 404 ||
    name === 'NotFoundError' ||
    code === 'NOT_FOUND' ||
    combinedMessage.includes('not_found') ||
    (combinedMessage.includes('model') && combinedMessage.includes('not found')) ||
    combinedMessage.includes('unavailable model')
  ) {
    return new AiServiceError(
      503,
      'The configured AI model is currently unavailable. Please try again later.',
      'model_unavailable'
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    name === 'AuthenticationError' ||
    name === 'PermissionDeniedError' ||
    code === 'PERMISSION_DENIED' ||
    code === 'UNAUTHENTICATED' ||
    combinedMessage.includes('api_key_invalid') ||
    combinedMessage.includes('permission_denied') ||
    combinedMessage.includes('api key not valid')
  ) {
    return new AiServiceError(
      503,
      'AI Fitness Coach is temporarily unavailable due to a server configuration issue.',
      'upstream_auth'
    );
  }

  if (
    status === 400 ||
    status === 422 ||
    name === 'BadRequestError' ||
    name === 'UnprocessableEntityError' ||
    code === 'INVALID_ARGUMENT'
  ) {
    return new AiServiceError(
      502,
      'The AI coach could not process this request right now. Please try rephrasing your question.',
      'invalid_request'
    );
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    name === 'InternalServerError' ||
    code === 'UNAVAILABLE' ||
    code === 'INTERNAL' ||
    combinedMessage.includes('overloaded') ||
    combinedMessage.includes('high demand') ||
    combinedMessage.includes('service unavailable')
  ) {
    return new AiServiceError(
      503,
      'The AI coach service is temporarily busy. Please try again in a moment.',
      'upstream_unavailable'
    );
  }

  if (
    name === 'APIConnectionError' ||
    name === 'ConnectionError' ||
    name === 'ContinuationInterruptedError' ||
    code === 'ECONNRESET' ||
    code === 'ENOTFOUND' ||
    code === 'ECONNREFUSED' ||
    code === 'EAI_AGAIN' ||
    combinedMessage.includes('fetch failed') ||
    combinedMessage.includes('unable to make request') ||
    combinedMessage.includes('connection error') ||
    combinedMessage.includes('socket hang up')
  ) {
    return new AiServiceError(
      503,
      'Unable to connect to the AI coach service right now. Please try again in a moment.',
      'connection_error'
    );
  }

  return new AiServiceError(
    502,
    'Unable to generate a coaching reply right now. Please try again.',
    'upstream_error'
  );
}

const TRANSIENT_RETRY_BACKOFF_MS = 500;
const MIN_RETRY_REMAINING_MS = 5000;

export async function generateCoachReply(params: {
  message: string;
  history: AiHistoryTurn[];
  runnerContext: RunnerContextSummary;
}): Promise<{ reply: string; model: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError(
      503,
      'AI Fitness Coach is not configured on the server yet.',
      'not_configured'
    );
  }

  const model = getGeminiModel();
  const timeoutMs = getGeminiTimeoutMs();
  const maxOutputTokens = getGeminiMaxOutputTokens();
  const thinkingLevel = getGeminiThinkingLevel();
  const systemInstruction =
    RUNWARS_COACH_SYSTEM_INSTRUCTION + formatRunnerContextForPrompt(params.runnerContext);
  const steps = buildConversationSteps(params.history, params.message);

  const invoke = customInvokerForTests || defaultGeminiInvoker;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  let omitThinkingLevel = false;
  let transientRetried = false;
  let attempts = 0;

  while (true) {
    attempts += 1;
    const remainingMs = Math.max(1000, deadline - Date.now());
    try {
      const reply = await invoke({
        apiKey,
        model,
        store: false,
        systemInstruction,
        steps,
        maxOutputTokens,
        thinkingLevel,
        omitThinkingLevel,
        timeoutMs: remainingMs,
      });

      const trimmedReply = typeof reply === 'string' ? reply.trim() : '';
      if (!trimmedReply) {
        throw new AiServiceError(
          502,
          'The AI coach returned an empty response. Please try rephrasing your question.',
          'empty_reply'
        );
      }

      return { reply: trimmedReply, model };
    } catch (err: any) {
      const mapped = mapUpstreamGeminiError(err);
      const diag = extractSafeErrorDiagnostics(err);
      const elapsedMs = Date.now() - startedAt;
      const budgetLeftMs = deadline - Date.now();

      // Safe fallback #1: if a configured model rejects thinking_level, retry once without it.
      if (!omitThinkingLevel && isThinkingConfigRejection(err) && budgetLeftMs >= MIN_RETRY_REMAINING_MS) {
        omitThinkingLevel = true;
        console.warn(
          `[AICoach] Retrying without thinking_level: upstreamStatus=${diag.upstreamStatus || 'none'} code=${diag.code || 'none'} errorName=${diag.errorName} model=${model} attempt=${attempts}`
        );
        continue;
      }

      // Safe fallback #2: single retry on fast transient 500/503/connection blip only.
      if (
        !transientRetried &&
        isTransientRetryableFailure(mapped) &&
        elapsedMs < timeoutMs * 0.4 &&
        budgetLeftMs >= MIN_RETRY_REMAINING_MS + TRANSIENT_RETRY_BACKOFF_MS
      ) {
        transientRetried = true;
        console.warn(
          `[AICoach] Retrying transient failure: category=${mapped.category} upstreamStatus=${diag.upstreamStatus || 'none'} code=${diag.code || 'none'} errorName=${diag.errorName} model=${model} attempt=${attempts}`
        );
        await new Promise((resolve) => setTimeout(resolve, TRANSIENT_RETRY_BACKOFF_MS));
        continue;
      }

      // Log only safe diagnostic metadata — never log apiKey, prompts, or raw upstream bodies
      console.warn(
        `[AICoach] Request failed: status=${mapped.status} category=${mapped.category} upstreamStatus=${diag.upstreamStatus || 'none'} code=${diag.code || 'none'} errorName=${diag.errorName} model=${model} attempt=${attempts}`
      );
      throw mapped;
    }
  }
}
