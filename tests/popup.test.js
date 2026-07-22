const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function createElement() {
  return {
    addEventListener(type, handler) {
      this.handlers[type] = handler;
    },
    appendChild() {},
    removeChild() {},
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    select() {},
    attributes: {},
    handlers: {},
    hidden: true,
    textContent: '',
  };
}

test('popup masks preview tokens but copies the complete auth.json', async () => {
  const ids = [
    'grabButton',
    'copyPreviewButton',
    'togglePreviewButton',
    'status',
    'preview',
    'previewContent',
  ];
  const elements = Object.fromEntries(ids.map(id => [id, createElement()]));
  const copied = [];
  const auth = {
    OPENAI_API_KEY: null,
    tokens: {
      id_token: 'secret-id-token',
      access_token: 'secret-access-token',
      refresh_token: '',
      account_id: 'account-id',
    },
    last_refresh: '2026-07-22T00:00:00.000Z',
  };
  const context = {
    document: {
      body: {
        appendChild() {},
        removeChild() {},
      },
      createElement: () => createElement(),
      getElementById: id => elements[id],
      execCommand: () => true,
    },
    navigator: {
      clipboard: {
        writeText: async value => copied.push(value),
      },
    },
    window: {
      CodexCredentialBuilder: {
        buildFromBrowser: async () => ({
          auth,
          meta: {
            email: 'user@example.com',
            planType: 'Plus',
            accessTokenExpiresAt: null,
            sessionExpires: null,
          },
        }),
      },
    },
  };

  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', 'popup.js'), 'utf8'),
    context,
  );

  await elements.grabButton.handlers.click();

  assert.equal(copied.length, 1);
  assert.match(copied[0], /secret-access-token/);
  assert.match(elements.previewContent.textContent, /\[已隐藏\]/);
  assert.doesNotMatch(elements.previewContent.textContent, /secret-access-token/);
  assert.equal(elements.copyPreviewButton.hidden, false);

  elements.togglePreviewButton.handlers.click({
    preventDefault() {},
    stopPropagation() {},
  });
  assert.match(elements.previewContent.textContent, /secret-access-token/);

  await elements.copyPreviewButton.handlers.click({
    preventDefault() {},
    stopPropagation() {},
  });
  assert.equal(copied.length, 2);
  assert.equal(copied[1], copied[0]);
});
