(function attachCodexCredentialBuilder(root, factory) {
  const api = factory();

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.CodexCredentialBuilder = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : undefined, function createCodexCredentialBuilder() {
  'use strict';

  const SESSION_ENDPOINT = 'https://chatgpt.com/api/auth/session';
  const OPENAI_AUTH_CLAIM = 'https://api.openai.com/auth';
  const DEFAULT_TIMEOUT_MS = 10000;

  function decodeBase64Url(base64Url) {
    if (typeof base64Url !== 'string') {
      throw new TypeError('base64url 内容必须是字符串。');
    }

    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    let binary;

    if (typeof atob === 'function') {
      binary = atob(padded);
    } else if (typeof Buffer !== 'undefined') {
      binary = Buffer.from(padded, 'base64').toString('binary');
    } else {
      throw new Error('当前环境不支持 base64 解码。');
    }

    if (typeof TextDecoder === 'function') {
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    }

    return binary;
  }

  function decodeJwtPayload(jwt) {
    if (typeof jwt !== 'string' || !jwt) {
      throw new TypeError('access_token 必须是非空字符串。');
    }

    const segments = jwt.split('.');
    if (segments.length !== 3 || !segments[1]) {
      throw new Error('access_token 不是有效的 JWT 格式。');
    }

    let decoded;
    try {
      decoded = decodeBase64Url(segments[1]);
    } catch {
      throw new Error('access_token payload base64 解码失败。');
    }

    try {
      const payload = JSON.parse(decoded);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('payload 不是对象');
      }
      return payload;
    } catch {
      throw new Error('access_token payload 不是合法 JSON。');
    }
  }

  function extractAccountId(payload, fallback) {
    const claim = payload && payload[OPENAI_AUTH_CLAIM];
    if (claim && typeof claim.chatgpt_account_id === 'string' && claim.chatgpt_account_id) {
      return claim.chatgpt_account_id;
    }

    if (typeof fallback === 'string' && fallback) {
      return fallback;
    }

    throw new Error('access_token 中没有 chatgpt_account_id,且响应里也没有 account.id。');
  }

  async function fetchSession(fetchImpl, options = {}) {
    const fetcher = fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetcher) {
      throw new Error('当前环境没有 fetch 实现。');
    }

    const timeoutMs = options.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : options.timeoutMs;
    const controller = typeof AbortController === 'function' && timeoutMs > 0
      ? new AbortController()
      : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const requestOptions = {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    };

    let response;
    try {
      response = await fetcher(SESSION_ENDPOINT, requestOptions);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error(`请求 /api/auth/session 超时(${timeoutMs}ms),请检查网络后重试。`);
      }
      throw new Error(`请求 /api/auth/session 失败:${error instanceof Error ? error.message : String(error)}`);
    } finally {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error('未登录或 cookie 已过期,请先在浏览器访问 chatgpt.com 重新登录。');
    }
    if (!response.ok) {
      throw new Error(`请求 /api/auth/session 失败:HTTP ${response.status}`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('/api/auth/session 返回了无法解析的 JSON。');
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('/api/auth/session 返回的不是 JSON 对象。');
    }
    if (typeof data.accessToken !== 'string' || !data.accessToken) {
      throw new Error('响应里没有 accessToken,可能未登录或 session 已失效。');
    }

    return data;
  }

  function isoFromEpochSeconds(seconds) {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) {
      return null;
    }

    try {
      return new Date(seconds * 1000).toISOString();
    } catch {
      return null;
    }
  }

  function buildAuthFile(sessionData, options = {}) {
    if (!sessionData || typeof sessionData.accessToken !== 'string' || !sessionData.accessToken) {
      throw new Error('sessionData 中缺少 accessToken。');
    }

    const accessToken = sessionData.accessToken;
    const payload = decodeJwtPayload(accessToken);
    const accountId = extractAccountId(payload, sessionData.account && sessionData.account.id);
    const lastRefresh = options.lastRefresh || new Date().toISOString();

    return {
      auth: {
        OPENAI_API_KEY: null,
        tokens: {
          id_token: accessToken,
          access_token: accessToken,
          refresh_token: '',
          account_id: accountId,
        },
        last_refresh: lastRefresh,
      },
      meta: {
        email: (sessionData.user && sessionData.user.email) || null,
        planType: (sessionData.account && sessionData.account.planType) || null,
        accessTokenExpiresAt: isoFromEpochSeconds(payload.exp),
        sessionExpires: typeof sessionData.expires === 'string' ? sessionData.expires : null,
      },
    };
  }

  async function buildFromBrowser(fetchImpl, options = {}) {
    const sessionData = await fetchSession(fetchImpl, options);
    return buildAuthFile(sessionData, options);
  }

  return Object.freeze({
    DEFAULT_TIMEOUT_MS,
    OPENAI_AUTH_CLAIM,
    SESSION_ENDPOINT,
    buildAuthFile,
    buildFromBrowser,
    decodeJwtPayload,
    extractAccountId,
    fetchSession,
  });
});
