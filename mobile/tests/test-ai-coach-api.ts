declare const require: any;
declare const __dirname: string;
declare const process: any;

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

// Stub react-native and static image assets minimally so we can execute the real aiApi.sendMessage in Node/tsx
const originalLoad = Module._load;
Module._load = function (request: string, parent: any, isMain: boolean) {
  if (request === 'react-native') {
    return {
      Platform: { OS: 'android', select: (obj: any) => obj.android ?? obj.default },
    };
  }
  if (/\.(jpg|jpeg|png|webp|gif)$/i.test(request)) {
    return 0;
  }
  return originalLoad.apply(this, arguments);
};

// Provide minimal __DEV__ global expected by Expo/RN api.ts resolution
(globalThis as any).__DEV__ = false;

const { aiApi, AiApiError } = require('../src/services/api');

function mockResponse(status: number, body: string, contentType = 'application/json') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null),
    },
    text: async () => body,
  };
}

async function runTests() {
  const originalFetch = globalThis.fetch;
  let passed = 0;

  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  try {
    await check('1. Successful Gemini reply parses cleanly and sends Bearer JWT without userId', async () => {
      let seenUrl = '';
      let seenHeaders: any = null;
      let seenBody: any = null;

      globalThis.fetch = (async (url: string, init: any) => {
        seenUrl = url;
        seenHeaders = init?.headers;
        seenBody = JSON.parse(init?.body || '{}');
        return mockResponse(
          200,
          JSON.stringify({
            success: true,
            reply: '### Easy Run\n- Keep pace conversational.',
            model: 'gemini-3.5-flash-lite',
            contextUsed: true,
            remainingRequests: 14,
          })
        );
      }) as any;

      const res = await aiApi.sendMessage('jwt_token_123', {
        message: 'Give me a recovery tip.',
        history: [{ role: 'user', text: 'Hi' }],
      });

      assert(seenUrl.endsWith('/api/ai/chat'), `Unexpected URL: ${seenUrl}`);
      assert.strictEqual(seenHeaders.Authorization, 'Bearer jwt_token_123');
      assert.strictEqual('userId' in seenBody, false, 'Must never send userId from mobile');
      assert.strictEqual(res.reply, '### Easy Run\n- Keep pace conversational.');
      assert.strictEqual(res.model, 'gemini-3.5-flash-lite');
      assert.strictEqual(res.contextUsed, true);
      assert.strictEqual(res.remainingRequests, 14);
    });

    await check('2. Handles 401 auth failure with clear session-expired error', async () => {
      globalThis.fetch = (async () =>
        mockResponse(401, JSON.stringify({ success: false, message: 'Invalid token.' }))) as any;

      let caught: any = null;
      try {
        await aiApi.sendMessage('expired_token', { message: 'Hello' });
      } catch (err) {
        caught = err;
      }
      assert(caught instanceof AiApiError);
      assert.strictEqual(caught.status, 401);
      assert(caught.message.toLowerCase().includes('session has expired'));
    });

    await check('3. Preserves specific messages for 409 in-flight, 429 rate limit, 503 missing key/model, and 502 upstream errors', async () => {
      const cases = [
        {
          status: 409,
          body: {
            success: false,
            message: 'Your previous AI coach message is still being processed. Please wait a moment.',
            errorCode: 'in_flight',
          },
          expectedCode: 'in_flight',
          expectedSubstr: 'still being processed',
        },
        {
          status: 429,
          body: {
            success: false,
            message: 'AI Fitness Coach is temporarily busy due to usage limits. Please try again shortly.',
            errorCode: 'quota',
          },
          expectedCode: 'quota',
          expectedSubstr: 'usage limits',
        },
        {
          status: 503,
          body: {
            success: false,
            message: 'AI Fitness Coach is not configured on the server yet.',
            errorCode: 'not_configured',
          },
          expectedCode: 'not_configured',
          expectedSubstr: 'not configured',
        },
        {
          status: 503,
          body: {
            success: false,
            message: 'The configured AI model is currently unavailable. Please try again later.',
            errorCode: 'model_unavailable',
          },
          expectedCode: 'model_unavailable',
          expectedSubstr: 'model is currently unavailable',
        },
        {
          status: 502,
          body: {
            success: false,
            message: 'The AI coach could not process this request right now. Please try rephrasing your question.',
            errorCode: 'invalid_request',
          },
          expectedCode: 'invalid_request',
          expectedSubstr: 'rephrasing',
        },
      ];

      for (const tc of cases) {
        globalThis.fetch = (async () => mockResponse(tc.status, JSON.stringify(tc.body))) as any;
        let caught: any = null;
        try {
          await aiApi.sendMessage('jwt_token', { message: 'Test' });
        } catch (err) {
          caught = err;
        }
        assert(caught instanceof AiApiError, `Expected AiApiError for status ${tc.status}`);
        assert.strictEqual(caught.status, tc.status);
        assert.strictEqual(caught.errorCode, tc.expectedCode);
        assert(
          caught.message.toLowerCase().includes(tc.expectedSubstr),
          `Expected "${tc.expectedSubstr}" in "${caught.message}"`
        );
      }
    });

    await check('4. Handles provider 504 timeout and client AbortError cleanly', async () => {
      globalThis.fetch = (async () =>
        mockResponse(
          504,
          JSON.stringify({
            success: false,
            message: 'The AI coach took too long to respond. Please try again in a moment.',
            errorCode: 'timeout',
          })
        )) as any;

      let caught504: any = null;
      try {
        await aiApi.sendMessage('jwt_token', { message: 'Slow' });
      } catch (err) {
        caught504 = err;
      }
      assert(caught504 instanceof AiApiError);
      assert.strictEqual(caught504.status, 504);
      assert.strictEqual(caught504.errorCode, 'timeout');

      globalThis.fetch = (async (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            const abortErr: any = new Error('Aborted');
            abortErr.name = 'AbortError';
            reject(abortErr);
          });
        })) as any;

      let caughtAbort: any = null;
      try {
        await aiApi.sendMessage('jwt_token', { message: 'Client timeout' }, 25);
      } catch (err) {
        caughtAbort = err;
      }
      assert(caughtAbort instanceof AiApiError);
      assert.strictEqual(caughtAbort.status, 504);
      assert.strictEqual(caughtAbort.errorCode, 'timeout');
    });

    await check('5. Rejects HTML error pages, malformed JSON, non-JSON 200, and empty reply safely', async () => {
      const invalidCases = [
        { res: mockResponse(502, '<!DOCTYPE html><html><body>Bad Gateway</body></html>', 'text/html'), desc: 'HTML 502' },
        { res: mockResponse(200, '{broken json', 'application/json'), desc: 'Malformed JSON' },
        { res: mockResponse(200, '<html>ok?</html>', 'text/html'), desc: 'HTML 200' },
        { res: mockResponse(200, JSON.stringify({ success: true, reply: '   ' }), 'application/json'), desc: 'Empty reply' },
      ];

      for (const tc of invalidCases) {
        globalThis.fetch = (async () => tc.res) as any;
        let caught: any = null;
        try {
          await aiApi.sendMessage('jwt_token', { message: 'Invalid' });
        } catch (err) {
          caught = err;
        }
        assert(caught instanceof AiApiError, `Expected AiApiError for ${tc.desc}`);
        assert(!caught.message.toLowerCase().includes('<html'), `Raw HTML leaked for ${tc.desc}`);
        assert(!caught.message.includes('{broken'), `Raw JSON leaked for ${tc.desc}`);
      }
    });

    await check('6. Succeeds on retry immediately after a temporary failure', async () => {
      let attempt = 0;
      globalThis.fetch = (async () => {
        attempt += 1;
        if (attempt === 1) {
          return mockResponse(
            503,
            JSON.stringify({
              success: false,
              message: 'The AI coach service is temporarily busy. Please try again in a moment.',
              errorCode: 'upstream_unavailable',
            })
          );
        }
        return mockResponse(
          200,
          JSON.stringify({
            success: true,
            reply: 'Back online — stay hydrated!',
            model: 'gemini-3.5-flash-lite',
            contextUsed: false,
          })
        );
      }) as any;

      let firstFailed = false;
      try {
        await aiApi.sendMessage('jwt_token', { message: 'Retry me' });
      } catch {
        firstFailed = true;
      }
      assert.strictEqual(firstFailed, true);

      const second = await aiApi.sendMessage('jwt_token', { message: 'Retry me' });
      assert.strictEqual(second.reply, 'Back online — stay hydrated!');
      assert.strictEqual(attempt, 2);
    });

    await check('7. Source invariants: welcome dashboard default (no auto-restore), history/new-chat preserved, logout safety, no anonymous bucket, dedup, Retry, and 50s timeout', () => {
      const mobileRoot = path.resolve(__dirname, '..');
      const authCtx = fs.readFileSync(path.join(mobileRoot, 'src/context/AuthContext.tsx'), 'utf8');
      const storageSrc = fs.readFileSync(path.join(mobileRoot, 'src/services/storage.ts'), 'utf8');
      const screenSrc = fs.readFileSync(path.join(mobileRoot, 'src/screens/ai/AiCoachScreen.tsx'), 'utf8');
      const apiSrc = fs.readFileSync(path.join(mobileRoot, 'src/services/api.ts'), 'utf8');

      assert(!authCtx.includes('runwars_ai_chats'), 'AuthContext logout must never reference/delete AI chat keys');
      assert(!storageSrc.includes('runwars_ai_chats'), 'storage.clearSession must never delete AI chat keys');
      assert(!screenSrc.includes("|| 'anonymous'"), 'AiCoachScreen must never fall back to anonymous storage key');
      assert(screenSrc.includes('migrateLegacyConversations'), 'AiCoachScreen must invoke non-destructive legacy migration');
      assert(screenSrc.includes('useState<AiChatConversation>(() => createConversation())'), 'AiCoachScreen must initialize on a clean welcome dashboard');
      assert(!screenSrc.includes('hasRestoredLatestRef'), 'AiCoachScreen must NOT auto-restore the latest conversation on open/restart');
      assert(!screenSrc.includes('const latest = saved[0]'), 'AiCoachScreen must NOT auto-select saved[0]');
      assert(screenSrc.includes('AI_COACH_HERO') && screenSrc.includes('SUGGESTED_PROMPTS') && screenSrc.includes('Ask anything...'), 'Welcome dashboard elements must remain intact');
      assert(screenSrc.includes('handleSelectConversation') && screenSrc.includes('Previous Chats') && screenSrc.includes('handleNewChat'), 'History modal selection and New Chat must remain intact');
      assert(screenSrc.includes('sendingChatIdsRef.current.has(requestChatId)'), 'Duplicate submit ref guard required');
      assert(screenSrc.includes('alreadyHasPrompt'), 'Retry must deduplicate user prompt');
      assert(screenSrc.includes('welcomeErrorWrap') && (screenSrc.match(/styles\.retryBtn/g) || []).length >= 2, 'Retry button required in both chat and welcome error banners');
      assert(apiSrc.includes('timeoutMs = 50000'), 'AI API timeout must remain 50000 ms');
    });

    await check('8. Normalizes >2000-char replies, >8 turns, legacy roles, blanks, and sends X-App-Version header', async () => {
      let seenHeaders: any = null;
      let seenBody: any = null;
      globalThis.fetch = (async (_url: string, init: any) => {
        seenHeaders = init?.headers;
        seenBody = JSON.parse(init?.body || '{}');
        return mockResponse(
          200,
          JSON.stringify({
            success: true,
            reply: 'Hinglish mein aapka running plan ready hai!',
            model: 'gemini-3.5-flash-lite',
            contextUsed: true,
          })
        );
      }) as any;

      const longReply = 'Beginner 5K plan: '.repeat(160).trim(); // 2879 chars
      const noisyHistory: any[] = [
        { role: 'user', text: 'Turn 0' },
        { role: 'assistant', text: 'Turn 1' },
        { role: 'user', text: 'Turn 2' },
        { role: 'model', text: longReply },
        { role: 'user', text: '   ' },
        { role: 'ai', content: 'Keep easy pace.' },
        { role: 'user', text: 'In hinglish' },
        { role: 'user', text: 'In hinglish' },
        { role: 'user', text: 'Earlier turn' },
        { role: 'assistant', text: 'Okay!' },
      ];

      const res = await aiApi.sendMessage('jwt_token', {
        message: '  Abck  ',
        history: noisyHistory,
      });

      assert.strictEqual(res.reply, 'Hinglish mein aapka running plan ready hai!');
      assert.strictEqual(seenHeaders['X-App-Version'], '1.0.2');
      assert.strictEqual(seenBody.message, 'Abck');
      assert(seenBody.history.length <= 8, 'History must cap at 8 turns');
      assert(
        seenBody.history.every((t: any) => (t.role === 'user' || t.role === 'assistant') && t.text.trim().length > 0 && t.text.length <= 2000),
        'Every normalized history turn must have valid role, non-empty text, and <= 2000 chars'
      );
      if (seenBody.history.length > 0) {
        assert.strictEqual(seenBody.history[0].role, 'user', 'Normalized history must start on user');
      }
    });

    await check('9. Rejects empty/oversized client messages, replaces generic Invalid request data., preserves validation meta, and retries cleanly', async () => {
      // Client-side empty check (does not even call fetch)
      let fetchCalls = 0;
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        return mockResponse(200, '{}');
      }) as any;

      let emptyErr: any = null;
      try {
        await aiApi.sendMessage('jwt_token', { message: '   ' });
      } catch (err) {
        emptyErr = err;
      }
      assert(emptyErr instanceof AiApiError);
      assert.strictEqual(emptyErr.errorCode, 'validation_error');
      assert.strictEqual(emptyErr.stage, 'client_validation');
      assert.strictEqual(fetchCalls, 0);

      // Generic backend "Invalid request data." -> friendly message + preserved metadata
      globalThis.fetch = (async () =>
        mockResponse(
          400,
          JSON.stringify({
            success: false,
            message: 'Invalid request data.',
            errors: [{ field: 'history.1.text', message: 'Too big' }],
          })
        )) as any;

      let valErr: any = null;
      try {
        await aiApi.sendMessage('jwt_token', { message: 'In hinglish' });
      } catch (err) {
        valErr = err;
      }
      assert(valErr instanceof AiApiError);
      assert.strictEqual(valErr.status, 400);
      assert.strictEqual(valErr.errorCode, 'validation_error');
      assert(valErr.message !== 'Invalid request data.', 'Generic Invalid request data. must be converted to a useful message');
      assert.deepStrictEqual(valErr.failedFields, ['history.1.text']);
      assert.strictEqual(valErr.validationErrors?.[0]?.field, 'history.1.text');
      assert.strictEqual(valErr.appVersion, '1.0.2');

      // Retry succeeds immediately
      globalThis.fetch = (async () =>
        mockResponse(
          200,
          JSON.stringify({
            success: true,
            reply: 'Hinglish reply after retry!',
            model: 'gemini-3.5-flash-lite',
            contextUsed: true,
          })
        )) as any;
      const retryRes = await aiApi.sendMessage('jwt_token', { message: 'In hinglish' });
      assert.strictEqual(retryRes.reply, 'Hinglish reply after retry!');
    });

    console.log(`\nALL ${passed} AI COACH MOBILE API & INVARIANT TESTS PASSED ✅`);
  } finally {
    globalThis.fetch = originalFetch;
    Module._load = originalLoad;
  }
}

runTests().catch((err) => {
  console.error('❌ AI Coach Mobile API Tests Failed:', err);
  process.exit(1);
});
