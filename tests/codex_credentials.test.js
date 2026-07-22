const assert = require('node:assert/strict');
const test = require('node:test');

const builder = require('../codex_credentials.js');

function createToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

test('decodes UTF-8 JWT payloads', () => {
  const token = createToken({ name: '测试用户', locale: 'zh-CN' });

  assert.deepEqual(builder.decodeJwtPayload(token), {
    name: '测试用户',
    locale: 'zh-CN',
  });
});

test('builds auth.json and prefers the token account claim', () => {
  const accessToken = createToken({
    exp: 1893456000,
    [builder.OPENAI_AUTH_CLAIM]: { chatgpt_account_id: 'claim-account' },
  });

  const result = builder.buildAuthFile({
    accessToken,
    user: { email: 'user@example.com' },
    account: { id: 'response-account', planType: ' Plus ' },
    expires: '2030-01-01T00:00:00.000Z',
  }, { lastRefresh: '2026-07-22T00:00:00.000Z' });

  assert.equal(result.auth.tokens.account_id, 'claim-account');
  assert.equal(result.auth.tokens.access_token, accessToken);
  assert.equal(result.auth.tokens.id_token, accessToken);
  assert.equal(result.auth.tokens.refresh_token, '');
  assert.equal(result.auth.last_refresh, '2026-07-22T00:00:00.000Z');
  assert.equal(result.meta.email, 'user@example.com');
  assert.equal(result.meta.planType, ' Plus ');
  assert.equal(result.meta.accessTokenExpiresAt, '2030-01-01T00:00:00.000Z');
});

test('falls back to account.id when the token has no account claim', () => {
  const accessToken = createToken({ sub: 'user-id' });
  const result = builder.buildAuthFile({
    accessToken,
    account: { id: 'response-account' },
  });

  assert.equal(result.auth.tokens.account_id, 'response-account');
});

test('fetchSession sends the browser session request and validates the response', async () => {
  const accessToken = createToken({ sub: 'user-id' });
  const calls = [];
  const data = await builder.fetchSession(async (url, options) => {
    calls.push({ url, options });
    return {
      status: 200,
      ok: true,
      json: async () => ({ accessToken }),
    };
  });

  assert.equal(data.accessToken, accessToken);
  assert.equal(calls[0].url, builder.SESSION_ENDPOINT);
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.headers.Accept, 'application/json');
  assert.ok(calls[0].options.signal);
});

test('fetchSession reports request timeouts', async () => {
  await assert.rejects(
    builder.fetchSession((_url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      }, { once: true });
    }),
    { timeoutMs: 5 },
    ),
    /超时\(5ms\)/,
  );
});

test('rejects malformed access tokens', () => {
  assert.throws(() => builder.decodeJwtPayload('not-a-jwt'), /JWT/);
  assert.throws(() => builder.buildAuthFile({ accessToken: createToken({}) }), /account_id/);
});
