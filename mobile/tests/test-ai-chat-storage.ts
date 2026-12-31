import {
  StorageAdapter,
  buildRecentContextMessages,
  createAiChatStorage,
  createConversation,
  createMessage,
  deriveConversationTitle,
  getAiChatStorageKey,
  normalizeChatUserId,
  resolvePendingReplyTarget,
} from '../src/services/aiChatStorage';

const assert = Object.assign(
  (condition: unknown, message?: string) => {
    if (!condition) {
      throw new Error(message || 'Assertion failed');
    }
  },
  {
    strictEqual(actual: unknown, expected: unknown, message?: string) {
      if (actual !== expected) {
        throw new Error(
          `${message ? `${message}: ` : ''}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    },
  }
);

function createMemoryStorage(): StorageAdapter & { dump: () => Map<string, string> } {
  const store = new Map<string, string>();
  return {
    async getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async setItem(key: string, value: string) {
      store.set(key, value);
    },
    async removeItem(key: string) {
      store.delete(key);
    },
    dump() {
      return store;
    },
  };
}

async function main() {
  console.log('--- RUNWARS MOBILE AI LOCAL CHAT STORAGE TESTS ---');
  let passed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  }

  await check('1. Persists conversations locally across re-instantiated storage (app restart simulation)', async () => {
    const memory = createMemoryStorage();
    const session1 = createAiChatStorage(memory);

    const chat = createConversation(deriveConversationTitle('How can I improve my running stamina?'), 1000);
    chat.messages.push(createMessage('user', 'How can I improve my running stamina?', 1001));
    chat.messages.push(createMessage('assistant', 'Build aerobic base gradually.', 1002));
    chat.updatedAt = 1002;
    await session1.saveConversation('user_1', chat);

    // Simulate closing and reopening app
    const session2 = createAiChatStorage(memory);
    const list = await session2.listConversations('user_1');
    assert.strictEqual(list.length, 1);
    assert.strictEqual(list[0].id, chat.id);
    assert.strictEqual(list[0].title, 'How can I improve my running stamina?');
    assert.strictEqual(list[0].messages.length, 2);
    assert.strictEqual(list[0].metadata?.messageCount, 2);
  });

  await check('2. Supports renaming, deleting single chat, and clearing all history', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    const c1 = createConversation('Chat One', 100);
    c1.messages.push(createMessage('user', 'First prompt', 101));
    const c2 = createConversation('Chat Two', 200);
    c2.messages.push(createMessage('user', 'Second prompt', 201));

    await store.saveConversation('user_1', c1);
    await store.saveConversation('user_1', c2);

    await store.renameConversation('user_1', c1.id, '5K Training Plan');
    const afterRename = await store.getConversation('user_1', c1.id);
    assert.strictEqual(afterRename?.title, '5K Training Plan');

    const afterDelete = await store.deleteConversation('user_1', c2.id);
    assert.strictEqual(afterDelete.length, 1);
    assert.strictEqual(afterDelete[0].id, c1.id);

    await store.clearAllConversations('user_1');
    const afterClear = await store.listConversations('user_1');
    assert.strictEqual(afterClear.length, 0);
  });

  await check('3. Isolates local chat history per user ID', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    const cA = createConversation('Alpha Private Chat', 100);
    await store.saveConversation('alpha', cA);

    const cB = createConversation('Beta Private Chat', 200);
    await store.saveConversation('beta', cB);

    const alphaChats = await store.listConversations('alpha');
    const betaChats = await store.listConversations('beta');

    assert.strictEqual(alphaChats.length, 1);
    assert.strictEqual(alphaChats[0].title, 'Alpha Private Chat');
    assert.strictEqual(betaChats.length, 1);
    assert.strictEqual(betaChats[0].title, 'Beta Private Chat');

    await store.clearAllConversations('alpha');
    assert.strictEqual((await store.listConversations('beta')).length, 1);
  });

  await check('4. Sends only bounded recent conversation turns to backend', () => {
    const messages = Array.from({ length: 20 }, (_, i) =>
      createMessage(i % 2 === 0 ? 'user' : 'assistant', `Message number ${i}`, i * 1000)
    );
    const context = buildRecentContextMessages(messages, 8, 4000);
    assert.strictEqual(context.length, 8);
    assert.strictEqual(context[0].text, 'Message number 12');
    assert.strictEqual(context[7].text, 'Message number 19');

    const charBounded = buildRecentContextMessages(
      [
        createMessage('user', 'x'.repeat(2500), 1),
        createMessage('assistant', 'y'.repeat(2500), 2),
        createMessage('user', 'short follow-up', 3),
      ],
      8,
      3000
    );
    assert.strictEqual(charBounded.length, 1, 'Should stop once char budget exceeded and strip orphan leading assistant turn');
    assert.strictEqual(charBounded[0].role, 'user');
    assert.strictEqual(charBounded[0].text, 'short follow-up');

    const charBoundedUserPair = buildRecentContextMessages(
      [
        createMessage('user', 'older', 1),
        createMessage('assistant', 'a'.repeat(2500), 2),
        createMessage('user', 'recent q', 3),
        createMessage('assistant', 'recent a', 4),
        createMessage('user', 'follow-up', 5),
      ],
      8,
      1000
    );
    assert.strictEqual(charBoundedUserPair.length, 3, 'Should keep latest user-led turns within char budget');
    assert.strictEqual(charBoundedUserPair[0].text, 'recent q');
    assert.strictEqual(charBoundedUserPair[2].text, 'follow-up');
  });

  await check('5. Recovers cleanly from corrupted AsyncStorage JSON', async () => {
    const memory = createMemoryStorage();
    await memory.setItem(getAiChatStorageKey('user_corrupt'), '{broken json!!!');
    const store = createAiChatStorage(memory);
    const list = await store.listConversations('user_corrupt');
    assert.strictEqual(list.length, 0);
  });

  await check('6. Caps stored conversations to 50 and derives concise titles', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    for (let i = 0; i < 55; i += 1) {
      const c = createConversation(`Chat ${i}`, i * 10);
      c.updatedAt = i * 10;
      await store.saveConversation('user_cap', c);
    }

    const list = await store.listConversations('user_cap');
    assert.strictEqual(list.length, 50);
    assert.strictEqual(list[0].title, 'Chat 54');

    const longTitle = deriveConversationTitle('A'.repeat(120));
    assert(longTitle.length <= 48 && longTitle.endsWith('…'));
  });

  await check('7. Chat switching race guard preserves Chat A reply without overwriting Chat B or leaking across accounts', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    const chatA = createConversation('Chat A', 1000);
    chatA.messages.push(createMessage('user', 'Question in A', 1001));
    await store.saveConversation('user_1', chatA);

    const chatB = createConversation('Chat B', 2000);
    chatB.messages.push(createMessage('user', 'Question in B', 2001));
    await store.saveConversation('user_1', chatB);

    // User sent in Chat A, then switched active screen to Chat B before reply arrived
    const switchedDecision = resolvePendingReplyTarget({
      requestUserId: 'user_1',
      activeUserId: 'user_1',
      requestChatId: chatA.id,
      activeChatId: chatB.id,
      isMounted: true,
      wasDeleted: false,
    });
    assert.strictEqual(switchedDecision.shouldPersist, true);
    assert.strictEqual(switchedDecision.shouldUpdateConversationList, true);
    assert.strictEqual(switchedDecision.shouldUpdateActiveChat, false, 'Must NOT overwrite Chat B on screen');

    // Persisting Chat A's late reply keeps Chat B intact and updates Chat A in storage
    const completedChatA = {
      ...chatA,
      updatedAt: 2500,
      messages: [...chatA.messages, createMessage('assistant', 'Reply for A', 2500)],
    };
    await store.saveConversation('user_1', completedChatA);

    const savedA = await store.getConversation('user_1', chatA.id);
    const savedB = await store.getConversation('user_1', chatB.id);
    assert.strictEqual(savedA?.messages.length, 2);
    assert.strictEqual(savedA?.messages[1].text, 'Reply for A');
    assert.strictEqual(savedB?.messages.length, 1);
    assert.strictEqual(savedB?.messages[0].text, 'Question in B');

    // Deleted chat while pending -> never resurrect or update UI
    const deletedDecision = resolvePendingReplyTarget({
      requestUserId: 'user_1',
      activeUserId: 'user_1',
      requestChatId: chatA.id,
      activeChatId: chatB.id,
      isMounted: true,
      wasDeleted: true,
    });
    assert.strictEqual(deletedDecision.shouldPersist, false);
    assert.strictEqual(deletedDecision.shouldUpdateConversationList, false);
    assert.strictEqual(deletedDecision.shouldUpdateActiveChat, false);

    // Account switch while pending -> never update new user's visible screen or list
    const switchedAccountDecision = resolvePendingReplyTarget({
      requestUserId: 'user_1',
      activeUserId: 'user_2',
      requestChatId: chatA.id,
      activeChatId: chatA.id,
      isMounted: true,
      wasDeleted: false,
    });
    assert.strictEqual(switchedAccountDecision.shouldUpdateConversationList, false);
    assert.strictEqual(switchedAccountDecision.shouldUpdateActiveChat, false);
  });

  await check('8. Logout session cleanup preserves per-user chats and re-login restores newest chat first', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    await memory.setItem('@runwars_session_token', 'jwt_user_a');
    await memory.setItem('@runwars_session_user', JSON.stringify({ id: 'user_a' }));
    await memory.setItem('@runwars_active_run_snapshot_v1', '{}');

    const older = createConversation('Older Chat', 1000);
    older.messages.push(createMessage('user', 'Old prompt', 1001));
    older.updatedAt = 1001;
    const newer = createConversation('Latest Plan', 2000);
    newer.messages.push(createMessage('user', 'Build my 10K plan', 2001));
    newer.messages.push(createMessage('assistant', 'Here is your 10K plan.', 2002));
    newer.updatedAt = 2002;

    await store.saveConversation('user_a', older);
    await store.saveConversation('user_a', newer);

    // Simulate exact keys removed during AuthContext.logout()
    await memory.removeItem('@runwars_session_token');
    await memory.removeItem('@runwars_session_user');
    await memory.removeItem('@runwars_active_run_snapshot_v1');

    // Re-login as same account on a fresh storage instance
    const afterRelogin = createAiChatStorage(memory);
    const restored = await afterRelogin.migrateLegacyConversations('user_a');
    assert.strictEqual(restored.length, 2);
    assert.strictEqual(restored[0].id, newer.id, 'Newest chat must be first for auto-restore');
    assert.strictEqual(restored[0].messages.length, 2);
    assert.strictEqual(restored[1].id, older.id);

    // Different account logging in on same device must see zero chats from user_a
    const userBChats = await afterRelogin.migrateLegacyConversations('user_b');
    assert.strictEqual(userBChats.length, 0);
  });

  await check('9. Migrates un-scoped legacy keys non-destructively without overwriting newer records or touching other users', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    const existingConv = createConversation('Fresh User Title', 5000);
    existingConv.updatedAt = 5000;
    existingConv.messages.push(createMessage('user', 'Latest message', 5001));
    await store.saveConversation('user_a', existingConv);

    const otherUserConv = createConversation('Other User Private', 4000);
    await store.saveConversation('user_b', otherUserConv);

    // Keep an existing anonymous bucket untouched (must never silently leak or delete)
    await memory.setItem('@runwars_ai_chats_v1:anonymous', JSON.stringify([createConversation('Anon', 100)]));

    // Seed un-scoped legacy keys: one containing older version of existingConv + one unique legacy chat
    const staleDup = { ...existingConv, title: 'Old Legacy Title', updatedAt: 1000 };
    const uniqueLegacy = createConversation('Legacy Recovered Chat', 3000);
    uniqueLegacy.updatedAt = 3000;
    uniqueLegacy.messages.push(createMessage('user', 'Old tip', 3001));

    await memory.setItem('@runwars_ai_chats_v1', JSON.stringify([staleDup, uniqueLegacy]));
    await memory.setItem('@runwars_ai_chats', '{corrupt legacy json');

    const migrated = await store.migrateLegacyConversations('user_a');
    assert.strictEqual(migrated.length, 2);
    assert.strictEqual(migrated[0].id, existingConv.id);
    assert.strictEqual(migrated[0].title, 'Fresh User Title', 'Newer per-user chat must win over stale legacy copy');
    assert.strictEqual(migrated[1].id, uniqueLegacy.id);
    assert.strictEqual(await memory.getItem('@runwars_ai_chats_v1'), null, 'Migrated un-scoped key should be removed after write');
    assert.strictEqual(await memory.getItem('@runwars_ai_chats'), '{corrupt legacy json', 'Corrupted legacy key must not be silently deleted');
    assert((await memory.getItem('@runwars_ai_chats_v1:anonymous')) !== null, 'Must never silently leak or delete anonymous key');
    assert.strictEqual((await store.listConversations('user_b')).length, 1, 'Other account chats must remain untouched');
    // Second account must NOT receive migrated legacy chats
    assert.strictEqual((await store.migrateLegacyConversations('user_b')).length, 1);
  });

  await check('10. Rejects empty and anonymous user IDs so accounts never share a bucket', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);

    assert.strictEqual(normalizeChatUserId(''), null);
    assert.strictEqual(normalizeChatUserId('   '), null);
    assert.strictEqual(normalizeChatUserId('anonymous'), null);
    assert.strictEqual(normalizeChatUserId('ANONYMOUS'), null);
    assert.strictEqual(normalizeChatUserId('null'), null);
    assert.strictEqual(normalizeChatUserId('undefined'), null);
    assert.strictEqual(normalizeChatUserId(' 67abc123 '), '67abc123');

    let threw = false;
    try {
      getAiChatStorageKey('anonymous');
    } catch {
      threw = true;
    }
    assert.strictEqual(threw, true, 'getAiChatStorageKey must reject anonymous');

    const c = createConversation('Should Not Save', 100);
    assert.strictEqual((await store.saveConversation('', c)).length, 0);
    assert.strictEqual((await store.saveConversation('anonymous', c)).length, 0);
    assert.strictEqual((await store.listConversations('anonymous')).length, 0);
    assert.strictEqual((await store.migrateLegacyConversations('anonymous')).length, 0);

    const invalidTarget = resolvePendingReplyTarget({
      requestUserId: 'anonymous',
      activeUserId: 'anonymous',
      requestChatId: 'chat_1',
      activeChatId: 'chat_1',
      isMounted: true,
      wasDeleted: false,
    });
    assert.strictEqual(invalidTarget.shouldPersist, false);
    assert.strictEqual(invalidTarget.shouldUpdateActiveChat, false);
    assert.strictEqual(invalidTarget.shouldUpdateConversationList, false);
  });

  await check('11. Strips leading assistant turns when slicing odd-length history', () => {
    const oddMessages = [
      createMessage('user', 'u1', 1),
      createMessage('assistant', 'a1', 2),
      createMessage('user', 'u2', 3),
      createMessage('assistant', 'a2', 4),
      createMessage('user', 'u3', 5),
      createMessage('assistant', 'a3', 6),
      createMessage('user', 'u4', 7),
      createMessage('assistant', 'a4', 8),
      createMessage('user', 'u5', 9),
    ];
    // Last 8 starts with a1 -> should strip leading assistant turn so context begins with u2
    const context = buildRecentContextMessages(oddMessages, 8, 4000);
    assert.strictEqual(context[0].role, 'user');
    assert.strictEqual(context[0].text, 'u2');
    assert.strictEqual(context[context.length - 1].text, 'u5');
  });

  await check('12. Clips long >2000-char assistant replies in API context while preserving full stored message', async () => {
    const memory = createMemoryStorage();
    const store = createAiChatStorage(memory);
    const longReply = 'Beginner 5K plan: '.repeat(160).trim(); // 2879 chars
    assert(longReply.length > 2000);

    const chat = createConversation('Long Reply Chat', 1000);
    chat.messages.push(createMessage('user', 'Create a beginner running plan', 1001));
    chat.messages.push(createMessage('assistant', longReply, 1002));
    chat.messages.push(createMessage('user', 'In hinglish', 1003));
    chat.messages.push(createMessage('user', 'In hinglish', 1004));
    await store.saveConversation('user_hinglish', chat);

    // Full message remains preserved intact in local storage
    const stored = await store.getConversation('user_hinglish', chat.id);
    assert.strictEqual(stored?.messages[1].text.length, longReply.length);

    // API payload clips each individual turn to <= 2000 chars and keeps total <= 4000
    const context = buildRecentContextMessages(stored!.messages);
    assert.strictEqual(context.length, 4);
    assert.strictEqual(context[0].role, 'user');
    assert.strictEqual(context[1].role, 'assistant');
    assert(context[1].text.length <= 2000, `Expected <= 2000 chars, got ${context[1].text.length}`);
    assert.strictEqual(context[2].text, 'In hinglish');
    assert.strictEqual(context[3].text, 'In hinglish');
    assert(context.reduce((sum, t) => sum + t.text.length, 0) <= 4000);
  });

  await check('13. Normalizes legacy chat history roles/fields safely without deleting existing chats', async () => {
    const memory = createMemoryStorage();
    const key = getAiChatStorageKey('user_legacy_fmt');
    await memory.setItem(
      key,
      JSON.stringify([
        {
          id: 'old_chat_1',
          title: 'Old Format Chat',
          createdAt: 100,
          updatedAt: 200,
          messages: [
            { role: 'USER', content: 'How to start 5K?', timestamp: 101 },
            { role: 'model', text: 'Run easy 3x weekly.', timestamp: 102 },
            { role: 'ai', content: 'Rest days matter too.', timestamp: 103 },
            { role: 'user', text: '   ', timestamp: 104 },
          ],
        },
      ])
    );

    const store = createAiChatStorage(memory);
    const list = await store.listConversations('user_legacy_fmt');
    assert.strictEqual(list.length, 1, 'Legacy chat must never be deleted');
    assert.strictEqual(list[0].messages[0].role, 'user');
    assert.strictEqual(list[0].messages[1].role, 'assistant');
    assert.strictEqual(list[0].messages[2].role, 'assistant');
    assert(Boolean(list[0].messages[0].id), 'Missing legacy id must be backfilled');

    const context = buildRecentContextMessages(list[0].messages);
    assert.strictEqual(context.length, 3, 'Blank whitespace message skipped safely');
    assert.strictEqual(context[0].text, 'How to start 5K?');
    assert.strictEqual(context[1].role, 'assistant');
  });

  console.log(`\nALL ${passed} AI LOCAL STORAGE TESTS PASSED ✅`);
}

main().catch((err) => {
  console.error('❌ AI Local Storage Tests Failed:', err);
  process.exit(1);
});
