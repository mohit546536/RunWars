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

  const steps: GeminiInvokeRequest['steps'] = selected.map((turn) =>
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

  steps.push({
    type: 'user_input',
    content: [{ type: 'text', text: currentMessage }],
  });

  return steps;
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

  const interaction = await ai.interactions.create(
    {
      model: req.model,
      store: req.store,
      system_instruction: req.systemInstruction,
      input: req.steps,
      generation_config: {
        max_output_tokens: req.maxOutputTokens,
        thinking_level: req.thinkingLevel,
      },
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

export function mapUpstreamGeminiError(err: any): AiServiceError {
  if (err instanceof AiServiceError) return err;

  const status = Number(err?.status ?? err?.statusCode ?? err?.code) || 0;
  const name = String(err?.name || '');
  const rawMessage = String(err?.message || '').toLowerCase();

  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    name === 'RequestTimeoutError' ||
    status === 408 ||
    status === 504 ||
    err?.code === 'ETIMEDOUT' ||
    rawMessage.includes('timeout') ||
    rawMessage.includes('timed out') ||
    rawMessage.includes('aborted')
  ) {
    return new AiServiceError(
      504,
      'The AI coach took too long to respond. Please try again in a moment.',
      'timeout'
    );
  }

  if (
    status === 429 ||
    rawMessage.includes('resource_exhausted') ||
    rawMessage.includes('quota') ||
    rawMessage.includes('rate limit')
  ) {
    return new AiServiceError(
      429,
      'AI Fitness Coach is temporarily busy due to usage limits. Please try again shortly.',
      'quota'
    );
  }

  if (
    status === 404 ||
    rawMessage.includes('not_found') ||
    (rawMessage.includes('model') && rawMessage.includes('not found')) ||
    rawMessage.includes('unavailable model')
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
    rawMessage.includes('api_key_invalid') ||
    rawMessage.includes('permission_denied') ||
    rawMessage.includes('api key not valid')
  ) {
    return new AiServiceError(
      503,
      'AI Fitness Coach is temporarily unavailable due to a server configuration issue.',
      'upstream_auth'
    );
  }

  return new AiServiceError(
    502,
    'Unable to generate a coaching reply right now. Please try again.',
    'upstream_error'
  );
}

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

  try {
    const reply = await invoke({
      apiKey,
      model,
      store: false,
      systemInstruction,
      steps,
      maxOutputTokens,
      thinkingLevel,
      timeoutMs,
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
    // Log only safe diagnostic metadata — never log apiKey, prompts, or raw upstream bodies
    console.warn(`[AICoach] Request failed: status=${mapped.status} category=${mapped.category}`);
    throw mapped;
  }
}
