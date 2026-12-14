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
const MAX_CONVERSATIONS_PER_USER = 50;
const MAX_MESSAGES_PER_CONVERSATION = 100;
const MAX_TITLE_LENGTH = 48;
const DEFAULT_MAX_CONTEXT_MESSAGES = 8;
const DEFAULT_MAX_CONTEXT_CHARS = 4000;

export function getAiChatStorageKey(userId: string): string {
  const safeUser = (userId || 'anonymous').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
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
 * Never sends full multi-chat history or older unneeded messages to the backend.
 */
export function buildRecentContextMessages(
  messages: AiChatMessage[],
  maxMessages = DEFAULT_MAX_CONTEXT_MESSAGES,
  maxChars = DEFAULT_MAX_CONTEXT_CHARS
): AiHistoryTurn[] {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const sliced = messages.slice(-Math.max(0, maxMessages));
  const selected: AiHistoryTurn[] = [];
  let charCount = 0;

  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const msg = sliced[i];
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant')) continue;
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text) continue;
    if (selected.length > 0 && charCount + text.length > maxChars) {
      break;
    }
    const clipped = text.length > maxChars ? text.slice(0, maxChars) : text;
    selected.unshift({ role: msg.role, text: clipped });
    charCount += clipped.length;
  }

  return selected;
}

function normalizeConversation(raw: any): AiChatConversation | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') return null;
  const messages: AiChatMessage[] = Array.isArray(raw.messages)
    ? raw.messages
        .filter(
          (m: any) =>
            m &&
            typeof m.id === 'string' &&
            (m.role === 'user' || m.role === 'assistant') &&
            typeof m.text === 'string'
        )
        .slice(-MAX_MESSAGES_PER_CONVERSATION)
        .map((m: any) => ({
          id: m.id,
          role: m.role,
          text: m.text,
          timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
        }))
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
    if (!userId) return [];
    const key = getAiChatStorageKey(userId);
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
    if (!userId) return;
    const key = getAiChatStorageKey(userId);
    const trimmed = sortByNewest(conversations).slice(0, MAX_CONVERSATIONS_PER_USER);
    await adapter.setItem(key, JSON.stringify(trimmed));
  }

  return {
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
      const all = await readAll(userId);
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
      await writeAll(userId, sorted);
      return sorted;
    },

    async renameConversation(
      userId: string,
      chatId: string,
      newTitle: string
    ): Promise<AiChatConversation[]> {
      const cleaned = newTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
      if (!cleaned) {
        return readAll(userId);
      }
      const all = await readAll(userId);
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
      await writeAll(userId, sorted);
      return sorted;
    },

    async deleteConversation(
      userId: string,
      chatId: string
    ): Promise<AiChatConversation[]> {
      const all = await readAll(userId);
      const filtered = all.filter((c) => c.id !== chatId);
      await writeAll(userId, filtered);
      return filtered;
    },

    async clearAllConversations(userId: string): Promise<void> {
      if (!userId) return;
      await adapter.removeItem(getAiChatStorageKey(userId));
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
  const sameUser = params.requestUserId === params.activeUserId;
  const sameChat = params.requestChatId === params.activeChatId;
  return {
    shouldPersist: !params.wasDeleted,
    shouldUpdateConversationList: params.isMounted && sameUser && !params.wasDeleted,
    shouldUpdateActiveChat: params.isMounted && sameUser && sameChat && !params.wasDeleted,
  };
}

export const aiChatStorage = createAiChatStorage(AsyncStorage);
