(function initializePopup(){
  'use strict';

  const grabButton = document.getElementById('grabButton');
  const copyPreviewButton = document.getElementById('copyPreviewButton');
  const togglePreviewButton = document.getElementById('togglePreviewButton');
  const status = document.getElementById('status');
  const preview = document.getElementById('preview');
  const previewContent = document.getElementById('previewContent');
  const builder = window.CodexCredentialBuilder;
  let currentAuthJson = '';
  let isPreviewRevealed = false;

  function setStatus(message, kind = 'hint') {
    status.textContent = message;
    status.className = kind;
  }

  function setBusy(isBusy) {
    grabButton.disabled = isBusy;
    grabButton.textContent = isBusy ? '正在抓取...' : '抓取并复制 auth.json';
    grabButton.setAttribute('aria-busy', String(isBusy));
  }

  function setPreviewVisible(isVisible) {
    preview.hidden = !isVisible;
    copyPreviewButton.hidden = !isVisible;
    togglePreviewButton.hidden = !isVisible;
  }

  function maskSecret(value) {
    return value ? '[已隐藏]' : value;
  }

  function renderPreview(auth) {
    const previewAuth = JSON.parse(JSON.stringify(auth));
    const tokens = previewAuth.tokens || {};
    tokens.id_token = maskSecret(tokens.id_token);
    tokens.access_token = maskSecret(tokens.access_token);
    tokens.refresh_token = maskSecret(tokens.refresh_token);
    previewContent.textContent = JSON.stringify(previewAuth, null, 2);
  }

  function setPreviewRevealed(isRevealed) {
    isPreviewRevealed = isRevealed;
    togglePreviewButton.textContent = isRevealed ? '隐藏敏感信息' : '显示敏感信息';
    togglePreviewButton.setAttribute('aria-pressed', String(isRevealed));

    if (!currentAuthJson) {
      previewContent.textContent = '';
      return;
    }

    if (isRevealed) {
      previewContent.textContent = currentAuthJson;
      return;
    }

    renderPreview(JSON.parse(currentAuthJson));
  }

  function clearPreview() {
    currentAuthJson = '';
    isPreviewRevealed = false;
    previewContent.textContent = '';
    togglePreviewButton.textContent = '显示敏感信息';
    togglePreviewButton.setAttribute('aria-pressed', 'false');
    setPreviewVisible(false);
  }

  function formatExpiry(iso) {
    if (!iso) return '未知';
    const ms = Date.parse(iso) - Date.now();
    if (Number.isNaN(ms)) return iso;
    if (ms <= 0) return `${iso}(已过期)`;
    const days = ms / 86400000;
    if (days >= 1) return `${iso}(约 ${days.toFixed(1)} 天后过期)`;
    const hours = ms / 3600000;
    if (hours >= 1) return `${iso}(约 ${hours.toFixed(1)} 小时后过期)`;
    const minutes = Math.max(1, Math.floor(ms / 60000));
    return `${iso}(约 ${minutes} 分钟后过期)`;
  }

  async function copyToClipboard(text) {
    if (!text) {
      throw new Error('没有可复制的 auth.json 内容。');
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }

    const fallback = document.createElement('textarea');
    fallback.value = text;
    fallback.style.position = 'fixed';
    fallback.style.opacity = '0';
    document.body.appendChild(fallback);

    let ok = false;
    try {
      fallback.select();
      ok = document.execCommand('copy');
    } finally {
      document.body.removeChild(fallback);
    }

    if (!ok) {
      throw new Error('剪贴板写入失败,请检查浏览器权限后重试。');
    }
  }

  async function grabAndCopyAuth() {
    setBusy(true);
    setStatus('正在请求 chatgpt.com/api/auth/session ...', 'hint');
    clearPreview();

    try {
      if (!builder || typeof builder.buildFromBrowser !== 'function') {
        throw new Error('凭据构造器加载失败,请重新加载扩展。');
      }

      const result = await builder.buildFromBrowser();
      currentAuthJson = JSON.stringify(result.auth, null, 2);
      renderPreview(result.auth);
      setPreviewVisible(true);
      await copyToClipboard(currentAuthJson);

      const lines = [
        '已复制到剪贴板,粘贴覆盖到 ~/.codex/auth.json 即可。',
        `账号: ${result.meta.email || '(未知)'}  ·  套餐: ${result.meta.planType || '(未知)'}`,
        `account_id: ${result.auth.tokens.account_id}`,
        `access_token 过期: ${formatExpiry(result.meta.accessTokenExpiresAt)}`,
        `session cookie 过期: ${formatExpiry(result.meta.sessionExpires)}`,
        '提示: 没有 refresh_token,access_token 过期后请再点一次本按钮。预览中的 token 默认已隐藏。',
      ];
      setStatus(lines.join('\n'), 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyPreviewAuth(event) {
    event.preventDefault();
    event.stopPropagation();

    try {
      await copyToClipboard(currentAuthJson);
      setStatus('已复制完整 auth.json。', 'ok');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(message, 'error');
    }
  }

  function togglePreviewVisibility(event) {
    event.preventDefault();
    event.stopPropagation();
    setPreviewRevealed(!isPreviewRevealed);
    setStatus(
      isPreviewRevealed ? '已显示敏感信息,请勿将 token 分享给他人。' : '已隐藏敏感信息。',
      'hint',
    );
  }

  grabButton.addEventListener('click', grabAndCopyAuth);
  copyPreviewButton.addEventListener('click', copyPreviewAuth);
  togglePreviewButton.addEventListener('click', togglePreviewVisibility);
})();
