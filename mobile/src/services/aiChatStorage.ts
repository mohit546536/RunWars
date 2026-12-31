import AsyncStorage from '@react-native-async-storage/async-storage';

export type AiMessageRole = 'user' | 'assistant';

export interface AiChatMessage {
  id: string;
  role: AiMessageRole;
  text: string;
  timestamp: number;
}

export interface AiChatConversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: AiChatMessage[];
  metadata?: {
    lastPromptPreview?: string;
    messageCount?: number;
  };
}

export interface AiHistoryTurn {
  role: AiMessageRole;
  text: string;
}

export interface StorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const STORAGE_PREFIX = '@runwars_ai_chats_v1:';
const LEGACY_UNSCOPED_STORAGE_KEYS = ['@runwars_ai_chats_v1', '@runwars_ai_chats'];
const INVALID_USER_IDS = new Set(['', 'anonymous', 'null', 'undefined']);
const MAX_CONVERSATIONS_PER_USER = 50;
const MAX_MESSAGES_PER_CONVERSATION = 100;
const MAX_TITLE_LENGTH = 48;
const DEFAULT_MAX_CONTEXT_MESSAGES = 8;
const DEFAULT_MAX_CONTEXT_CHARS = 4000;
// Keep each individual history turn <= 2000 chars so payloads stay compatible with strict validators too.
export const DEFAULT_MAX_HISTORY_TURN_CHARS = 2000;

export function normalizeMessageRole(rawRole: unknown): AiMessageRole | null {
  if (typeof rawRole !== 'string') return null;
  const role = rawRole.trim().toLowerCase();
  if (role === 'user') return 'user';
  if (role === 'assistant' || role === 'model' || role === 'ai' || role === 'bot') {
    return 'assistant';
  }
  return null;
}

export function normalizeChatUserId(userId: unknown): string | null {
  if (typeof userId === 'string' || typeof userId === 'number') {
    const trimmed = String(userId).trim();
    if (!trimmed || INVALID_USER_IDS.has(trimmed.toLowerCase())) return null;
    return trimmed;
  }
  if (userId && typeof (userId as any).toString === 'function') {
    const str = String((userId as any).toString()).trim();
    if (!str || str === '[object Object]' || INVALID_USER_IDS.has(str.toLowerCase())) return null;
    return str;
  }
  return null;
}

export function getAiChatStorageKey(userId: string): string {
  const normalized = normalizeChatUserId(userId);
  if (!normalized) {
    throw new Error('A valid authenticated user ID is required for AI chat storage.');
  }
  const safeUser = normalized.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${STORAGE_PREFIX}${safeUser}`;
}

export function generateLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveConversationTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  if (cleaned.length <= MAX_TITLE_LENGTH) return cleaned;
  return `${cleaned.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}

export function createConversation(title = 'New Chat', now = Date.now()): AiChatConversation {
  return {
    id: generateLocalId('chat'),
    title: title.trim() || 'New Chat',
    createdAt: now,
    updatedAt: now,
    messages: [],
    metadata: {
      lastPromptPreview: '',
      messageCount: 0,
    },
  };
}

export function createMessage(
  role: AiMessageRole,
  text: string,
  timestamp = Date.now()
): AiChatMessage {
  return {
    id: generateLocalId('msg'),
    role,
    text,
    timestamp,
  };
}

/**
 * Selects only the most recent conversation turns within message and character budgets.
 * Clips each individual turn to `maxTurnChars` (2000) so long Gemini replies never trigger
 * HTTP 400 validation errors on follow-up turns, and normalizes legacy roles safely.
 */
export function buildRecentContextMessages(
  messages: AiChatMessage[],
  maxMessages = DEFAULT_MAX_CONTEXT_MESSAGES,
  maxChars = DEFAULT_MAX_CONTEXT_CHARS,
  maxTurnChars = DEFAULT_MAX_HISTORY_TURN_CHARS
): AiHistoryTurn[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const sliced = messages.slice(-Math.max(0, maxMessages));
  const selected: AiHistoryTurn[] = [];
  let charCount = 0;
  const perTurnCap = Math.max(1, Math.min(maxTurnChars, maxChars));

  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const msg: any = sliced[i];
    const role = normalizeMessageRole(msg?.role);
    if (!role) continue;
    const rawText =
      typeof msg?.text === 'string'
        ? msg.text
        : typeof msg?.content === 'string'
          ? msg.content
          : '';
    const text = rawText.trim();
    if (!text) continue;
    const clipped = text.length > perTurnCap ? text.slice(0, perTurnCap).trimEnd() : text;
    if (!clipped) continue;
    if (selected.length > 0 && charCount + clipped.length > maxChars) {
      break;
    }
    selected.unshift({ role, text: clipped });
    charCount += clipped.length;
  }

  // Ensure history sent to the backend starts with a user turn when possible
  while (selected.length > 0 && selected[0].role === 'assistant') {
    selected.shift();
  }

  return selected;
}

function normalizeConversation(raw: any): AiChatConversation | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const messages: AiChatMessage[] = Array.isArray(raw.messages)
    ? raw.messages
        .map((m: any, idx: number): AiChatMessage | null => {
          if (!m || typeof m !== 'object') return null;
          const role = normalizeMessageRole(m.role);
          if (!role) return null;
          const text =
            typeof m.text === 'string'
              ? m.text
              : typeof m.content === 'string'
                ? m.content
                : null;
          if (text === null) return null;
          const id =
            typeof m.id === 'string' && m.id.trim()
              ? m.id
              : `legacy_msg_${raw.id}_${idx}`;
          return {
            id,
            role,
            text,
            timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
          };
        })
        .filter((m: AiChatMessage | null): m is AiChatMessage => m !== null)
        .slice(-MAX_MESSAGES_PER_CONVERSATION)
    : [];

  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : createdAt;
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, MAX_TITLE_LENGTH)
      : lastUserMsg
        ? deriveConversationTitle(lastUserMsg.text)
        : 'New Chat';

  return {
    id: raw.id,
    title,
    createdAt,
    updatedAt,
    messages,
    metadata: {
      lastPromptPreview:
        typeof raw.metadata?.lastPromptPreview === 'string'
          ? raw.metadata.lastPromptPreview
          : lastUserMsg?.text.slice(0, 80) || '',
      messageCount: messages.length,
    },
  };
}

function sortByNewest(conversations: AiChatConversation[]): AiChatConversation[] {
  return [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function createAiChatStorage(adapter: StorageAdapter = AsyncStorage) {
  async function readAll(userId: string): Promise<AiChatConversation[]> {
    const normalizedUserId = normalizeChatUserId(userId);
    if (!normalizedUserId) return [];
    const key = getAiChatStorageKey(normalizedUserId);
    try {
      const raw = await adapter.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const valid = parsed
        .map(normalizeConversation)
        .filter((c): c is AiChatConversation => c !== null);
      return sortByNewest(valid);
    } catch {
      return [];
    }
  }

  async function writeAll(userId: string, conversations: AiChatConversation[]): Promise<void> {
    const normalizedUserId = normalizeChatUserId(userId);
    if (!normalizedUserId) return;
    const key = getAiChatStorageKey(normalizedUserId);
    const trimmed = sortByNewest(conversations).slice(0, MAX_CONVERSATIONS_PER_USER);
    await adapter.setItem(key, JSON.stringify(trimmed));
  }

  return {
    /**
     * Safely migrates older un-scoped legacy chat keys into the authenticated user's
     * per-account bucket without overwriting newer records or touching other users' keys.
     * Deletes a legacy key only after the merged per-user write succeeds.
     */
    async migrateLegacyConversations(userId: string): Promise<AiChatConversation[]> {
      const normalizedUserId = normalizeChatUserId(userId);
      if (!normalizedUserId) return [];

      const existing = await readAll(normalizedUserId);
      const mergedById = new Map<string, AiChatConversation>();
      for (const conv of existing) {
        mergedById.set(conv.id, conv);
      }

      const keysToRemove: string[] = [];
      let migratedAny = false;

      for (const legacyKey of LEGACY_UNSCOPED_STORAGE_KEYS) {
        let raw: string | null = null;
        try {
          raw = await adapter.getItem(legacyKey);
        } catch {
          continue;
        }
        if (!raw) continue;

        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          // Preserve unreadable legacy data rather than deleting it silently
          continue;
        }
        if (!Array.isArray(parsed)) continue;

        const validLegacy = parsed
          .map(normalizeConversation)
          .filter((c): c is AiChatConversation => c !== null);

        if (validLegacy.length === 0) continue;

        for (const legacyConv of validLegacy) {
          const current = mergedById.get(legacyConv.id);
          if (!current || legacyConv.updatedAt > current.updatedAt) {
            mergedById.set(legacyConv.id, legacyConv);
            migratedAny = true;
          }
        }
        keysToRemove.push(legacyKey);
      }

      if (keysToRemove.length === 0) {
        return existing;
      }

      const merged = sortByNewest(Array.from(mergedById.values())).slice(0, MAX_CONVERSATIONS_PER_USER);
      if (migratedAny || existing.length === 0) {
        await writeAll(normalizedUserId, merged);
      }

      for (const legacyKey of keysToRemove) {
        try {
          await adapter.removeItem(legacyKey);
        } catch {
          // Non-fatal; write already succeeded
        }
      }

      return merged;
    },

    async listConversations(userId: string): Promise<AiChatConversation[]> {
      return readAll(userId);
    },

    async getConversation(
      userId: string,
      chatId: string
    ): Promise<AiChatConversation | null> {
      const all = await readAll(userId);
      return all.find((c) => c.id === chatId) || null;
    },

    async saveConversation(
      userId: string,
      conversation: AiChatConversation
    ): Promise<AiChatConversation[]> {
      const normalizedUserId = normalizeChatUserId(userId);
      if (!normalizedUserId) return [];
      const all = await readAll(normalizedUserId);
      const lastUserMsg = [...conversation.messages].reverse().find((m) => m.role === 'user');
      const normalized: AiChatConversation = {
        ...conversation,
        title: (conversation.title || '').trim().slice(0, MAX_TITLE_LENGTH) || 'New Chat',
        messages: conversation.messages.slice(-MAX_MESSAGES_PER_CONVERSATION),
        metadata: {
          lastPromptPreview: lastUserMsg?.text.replace(/\s+/g, ' ').trim().slice(0, 80) || '',
          messageCount: Math.min(conversation.messages.length, MAX_MESSAGES_PER_CONVERSATION),
        },
      };

      const existingIdx = all.findIndex((c) => c.id === normalized.id);
      if (existingIdx >= 0) {
        all[existingIdx] = normalized;
      } else {
        all.unshift(normalized);
      }

      const sorted = sortByNewest(all).slice(0, MAX_CONVERSATIONS_PER_USER);
      await writeAll(normalizedUserId, sorted);
      return sorted;
    },

    async renameConversation(
      userId: string,
      chatId: string,
      newTitle: string
    ): Promise<AiChatConversation[]> {
      const normalizedUserId = normalizeChatUserId(userId);
      if (!normalizedUserId) return [];
      const cleaned = newTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
      if (!cleaned) {
        return readAll(normalizedUserId);
      }
      const all = await readAll(normalizedUserId);
      const updated = all.map((c) =>
        c.id === chatId
          ? {
              ...c,
              title: cleaned,
              updatedAt: Date.now(),
            }
          : c
      );
      const sorted = sortByNewest(updated);
      await writeAll(normalizedUserId, sorted);
      return sorted;
    },

    async deleteConversation(
      userId: string,
      chatId: string
    ): Promise<AiChatConversation[]> {
      const normalizedUserId = normalizeChatUserId(userId);
      if (!normalizedUserId) return [];
      const all = await readAll(normalizedUserId);
      const filtered = all.filter((c) => c.id !== chatId);
      await writeAll(normalizedUserId, filtered);
      return filtered;
    },

    async clearAllConversations(userId: string): Promise<void> {
      const normalizedUserId = normalizeChatUserId(userId);
      if (!normalizedUserId) return;
      await adapter.removeItem(getAiChatStorageKey(normalizedUserId));
    },
  };
}

export interface PendingReplyResolution {
  shouldPersist: boolean;
  shouldUpdateConversationList: boolean;
  shouldUpdateActiveChat: boolean;
}

/**
 * Pure guard deciding whether an async AI reply may persist to storage,
 * refresh the sidebar list, or update the currently visible chat screen.
 * Prevents slow replies from Chat A from overwriting Chat B or leaking across accounts.
 */
export function resolvePendingReplyTarget(params: {
  requestUserId: string;
  activeUserId: string;
  requestChatId: string;
  activeChatId: string;
  isMounted: boolean;
  wasDeleted: boolean;
}): PendingReplyResolution {
  const normalizedReqUser = normalizeChatUserId(params.requestUserId);
  const normalizedActiveUser = normalizeChatUserId(params.activeUserId);
  const sameUser = Boolean(normalizedReqUser && normalizedReqUser === normalizedActiveUser);
  const sameChat = Boolean(params.requestChatId && params.requestChatId === params.activeChatId);
  return {
    shouldPersist: Boolean(normalizedReqUser) && !params.wasDeleted,
    shouldUpdateConversationList: params.isMounted && sameUser && !params.wasDeleted,
    shouldUpdateActiveChat: params.isMounted && sameUser && sameChat && !params.wasDeleted,
  };
}

export const aiChatStorage = createAiChatStorage(AsyncStorage);
