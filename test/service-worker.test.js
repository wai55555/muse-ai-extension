'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, createSandbox, createFakeChrome } = require('./harness');

function loadServiceWorker(options) {
  const opts = options || {};
  const fake = createFakeChrome({
    tabs: opts.tabs || [{ id: 1, url: 'https://muse.ai/c/conv-alpha-123', active: true, windowId: 1, lastAccessed: 1 }],
    windows: [{ id: 1, focused: true, state: 'normal' }],
    onTabMessage: (tabId, message) => {
      if (message.type === 'ping') return { ok: true, snapshot: null };
      if (message.type === 'probe-visibility') return { ok: true, visibility: { visible: true, hasFocus: true } };
      return { ok: true };
    },
    scriptResults: opts.scriptResults || []
  });
  const sandbox = createSandbox({ files: [], chrome: fake.chrome, lang: 'ja' });
  sandbox.importScripts = (...paths) => {
    for (const file of paths) {
      const full = path.join(ROOT, String(file).replace(/^\//, ''));
      const code = fs.readFileSync(full, 'utf8');
      vm.runInContext(code, sandbox, { filename: file });
    }
  };
  const swPath = path.join(ROOT, 'src/background/service-worker.js');
  vm.runInContext(fs.readFileSync(swPath, 'utf8'), sandbox, { filename: 'service-worker.js' });
  return { sandbox, fake, Muse: sandbox.Muse };
}

test('the service worker registers listeners synchronously and exposes state', async () => {
  const ctx = loadServiceWorker();
  assert.equal(ctx.fake.listeners.message.length, 1);
  assert.equal(ctx.fake.listeners.alarm.length, 1);
  assert.equal(ctx.fake.listeners.notificationClicked.length, 1);
  assert.equal(ctx.fake.listeners.notificationClosed.length, 1);
  assert.equal(ctx.fake.listeners.tabRemoved.length, 1);
  assert.equal(ctx.fake.listeners.command.length, 1);
  assert.equal(ctx.fake.listeners.updated.length, 1);
  assert.ok(ctx.Muse.core.runtime, 'runtime を公開する');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(ctx.Muse.core.runtime.memory.initialized, true);
  assert.ok(ctx.fake.created.scan);
});

test('responds to popup messages (get-state, mute, settings)', async () => {
  const ctx = loadServiceWorker();
  await new Promise((resolve) => setTimeout(resolve, 10));
  const respond = (message) => new Promise((resolve) => {
    const listener = ctx.fake.listeners.message[0];
    const returned = listener(message, {}, resolve);
    assert.equal(returned, true, '非同期応答のために true を返す');
  });

  const state = await respond({ type: 'popup-get-state' });
  assert.equal(state.ok !== false, true);
  assert.equal(state.settings.types.reply.minDurationMs, 0);

  const muted = await respond({ type: 'popup-mute', action: 'temp', minutes: 15 });
  assert.ok(muted.settings.global.mute.until > Date.now());

  const settings = await respond({ type: 'popup-set-settings', settings: { types: { reply: { volume: 0.2 } } } });
  assert.equal(settings.settings.types.reply.volume, 0.2);
  assert.equal(settings.settings.types.reply.soundEnabled, true, 'normalize を通す');
});

test('alarm, tab-removed, and command listeners do not throw', async () => {
  const ctx = loadServiceWorker();
  await new Promise((resolve) => setTimeout(resolve, 10));
  ctx.fake.emit('alarm', { name: 'scan' });
  ctx.fake.emit('alarm', { name: 'unknown' });
  ctx.fake.emit('notificationClicked', 'muse:1:reply:m1');
  ctx.fake.emit('notificationClosed', 'muse:1:approval:ap-1');
  ctx.fake.emit('tabRemoved', 1);
  ctx.fake.emit('command', 'toggle-mute');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(typeof ctx.Muse.core.runtime.memory, 'object');
});

test('starts the scan alarm and initial scan on install', async () => {
  const ctx = loadServiceWorker();
  ctx.fake.emit('installed', { reason: 'install' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(ctx.fake.created.scan);
});
