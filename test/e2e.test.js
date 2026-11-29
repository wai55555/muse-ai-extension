'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox, createFakeChrome, BG_FILES, SHARED_FILES, h } = require('./harness');
const { buildMuseDom } = require('./fixtures/muse-dom');

const CONTENT_FILES = SHARED_FILES.concat(['src/content/content.js']);
const CONV = 'conv-alpha-123';

function buildPipeline() {
  const clock = { value: 1_000_000 };
  const doc = buildMuseDom({ pathname: '/c/' + CONV, stopButtons: [] });
  doc.hidden = true;
  doc.hasFocus = () => false;
  const tabMessages = [];
  let contentRuntime = null;

  const fake = createFakeChrome({
    tabs: [{ id: 1, url: 'https://muse.ai/c/' + CONV, active: true, windowId: 1, lastAccessed: 1 }],
    windows: [{ id: 1, focused: true, state: 'normal' }],
    local: {},
    scriptResults: [
      { ok: true, route: 'rpc', targetKeyHash: 'abc', subscribed: ['approvals.snapshot'], connectionState: 'connected' },
      { ok: true, pending: [], pendingCount: 0, responseKeys: [] },
      { ok: false, code: 'task-request-missing' }
    ],
    onRuntimeMessage: (message) => {
      // content -> SW
      return swCore.handleMessage(message, { tab: { id: 1, url: 'https://muse.ai/c/' + CONV } });
    },
    onTabMessage: (tabId, message) => {
      // SW -> content
      tabMessages.push({ tabId, message });
      if (!contentRuntime) return { ok: false };
      let response;
      contentRuntime.onRuntimeMessage(message, null, (value) => { response = value; });
      return response;
    }
  });

  const swSandbox = createSandbox({ files: BG_FILES, chrome: fake.chrome, lang: 'ja' });
  const config = swSandbox.Muse.config;
  config.notification.aggregateWindowMs = 0;
  const audioCalls = [];
  const swCore = swSandbox.Muse.core.createRuntime({
    chrome: fake.chrome,
    config,
    now: () => clock.value,
    lang: 'ja',
    audio: {
      async play(job) {
        audioCalls.push(job);
        return { ok: true, reason: 'ok', at: clock.value, soundId: job.soundId, kind: job.kind };
      }
    }
  });

  const contentSandbox = createSandbox({ files: CONTENT_FILES });
  contentSandbox.chrome = fake.chrome;
  const fakeWindow = {
    location: { origin: 'https://muse.ai', pathname: doc.location.pathname },
    addEventListener() {},
    MutationObserver: class { observe() {} disconnect() {} }
  };
  contentRuntime = contentSandbox.Muse.content.createRuntime({
    document: doc,
    window: fakeWindow,
    chrome: fake.chrome,
    now: () => clock.value,
    config
  });

  return {
    fake,
    doc,
    clock,
    audioCalls,
    tabMessages,
    swCore,
    content: contentRuntime,
    Muse: swSandbox.Muse,
    async observe() {
      const snapshot = contentRuntime.snapshot();
      await swCore.handleMessage(snapshot, { tab: { id: 1 } });
      return snapshot;
    },
    async settle() {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
}

test('end-to-end from DOM observation through the state machine to notification, badge, and sidebar', async () => {
  const p = buildPipeline();
  await p.swCore.init();

  await p.observe();
  await p.settle();
  assert.equal(p.fake.created.notifications && Object.keys(p.fake.created.notifications).length, 0);

  const composer = p.doc.querySelector('[data-hatch-composer-root]');
  const stop = h('button', { 'data-testid': 'hatch-composer-stop-button' });
  composer.appendChild(stop);
  p.clock.value += 1000;
  await p.observe();
  const session = p.swCore.memory.journal.sessions[CONV];
  assert.equal(!!session.run, true, '開始を観測して稼働中になる');
  assert.equal(p.Muse.stateMachine.displayState(session), 'running');

  const message = h('div', {
    'data-message-item': 'true', 'data-message-id': 'm2', 'data-message-role': 'assistant'
  }, ['the answer is ready']);
  p.doc.log.appendChild(message);
  p.clock.value += 4000;
  await p.observe();
  assert.equal(Object.keys(p.fake.created.notifications).length, 0, 'stop が残っている間は鳴らさない');

  stop.parentElement.removeChild(stop);
  p.clock.value += 4000;
  await p.observe();
  p.clock.value += 3000;
  await p.observe();
  await p.settle();

  const notifications = Object.keys(p.fake.created.notifications);
  assert.equal(notifications.length, 1, '完了通知が 1 件');
  assert.equal(notifications[0], 'muse:1:reply:m2');
  assert.equal(p.fake.created.notifications[notifications[0]].title, '返信が完了しました');
  assert.equal(p.audioCalls.length, 1);
  const badges = p.fake.created.badges;
  assert.equal(badges[badges.length - 1], '1', '未読がバッジ件数に出る');
  assert.equal(p.swCore.memory.journal.sessions[CONV].unread, true);

  await p.settle();
  const row = p.doc.rows.children[0];
  assert.equal(row.getAttribute('data-muse-ext-state'), 'done-unread');
  assert.equal(p.doc.querySelectorAll('#muse-ext-style').length, 1);
  assert.equal(row.textContent, 'Alpha chat');

  p.doc.hidden = false;
  p.doc.hasFocus = () => true;
  await p.observe();
  await p.settle();
  assert.equal(p.swCore.memory.journal.sessions[CONV].unread, false);
  assert.equal(row.getAttribute('data-muse-ext-state'), null);
  const lastStates = p.tabMessages.filter((entry) => entry.message.type === 'sidebar-states').pop();
  assert.deepEqual(JSON.parse(JSON.stringify(lastStates.message.states)), { [CONV]: 'idle' });
});
