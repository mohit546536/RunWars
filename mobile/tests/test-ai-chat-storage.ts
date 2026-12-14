import {
  StorageAdapter,
  buildRecentContextMessages,
  createAiChatStorage,
  createConversation,
  createMessage,
  deriveConversationTitle,
  getAiChatStorageKey,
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
    assert.strictEqual(charBounded.length, 2, 'Should stop once char budget exceeded');
    assert.strictEqual(charBounded[1].text, 'short follow-up');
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

  console.log(`\nALL ${passed} AI LOCAL STORAGE TESTS PASSED ✅`);
}

main().catch((err) => {
  console.error('❌ AI Local Storage Tests Failed:', err);
  process.exit(1);
});
