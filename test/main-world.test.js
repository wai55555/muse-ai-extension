'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT, FakeNode, createDocument, createSandbox, BG_FILES } = require('./harness');

const SOURCE = fs.readFileSync(path.join(ROOT, 'src/main-world/provider-rpc.js'), 'utf8');

const plain = (value) => JSON.parse(JSON.stringify(value));

function makeWorld(options) {
  const opts = options || {};
  const doc = createDocument({});
  const posted = [];
  const win = {
    location: { origin: 'https://muse.ai' },
    postMessage(message) { posted.push(message); }
  };
  const provider = opts.provider === null ? null : makeProvider(Object.assign({ onRequest: opts.onRequest }, opts.provider || {}));
  if (provider) {
    const anchor = new FakeNode('div');
    anchor.setAttribute('aria-label', 'Chat messages');
    doc.body.appendChild(anchor);
    const providerFiber = {
      memoizedProps: { value: provider },
      memoizedState: null,
      stateNode: null,
      type: null,
      return: null,
      child: null,
      sibling: null
    };
    anchor.__reactFiber$test = {
      memoizedProps: {},
      memoizedState: null,
      stateNode: null,
      type: null,
      return: providerFiber,
      child: null,
      sibling: null
    };
  }
  if (opts.queryClient) {
    const rootFiber = doc.documentElement;
    rootFiber.__reactFiber$root = {
      memoizedProps: {},
      memoizedState: null,
      stateNode: { client: opts.queryClient },
      type: null,
      return: null,
      child: null,
      sibling: null
    };
  }
  const context = vm.createContext({
    document: doc,
    window: win,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    Map,
    Set
  });
  vm.runInContext(SOURCE, context, { filename: 'provider-rpc.js' });
  const fn = context.museProviderRpc;
  return {
    doc,
    win,
    posted,
    provider,
    fn,
    context,
    call: (payload) => Promise.resolve(fn(payload))
  };
}

function makeLoadedWorld(options) {
  const opts = options || {};
  const doc = createDocument({});
  const posted = [];
  const win = {
    location: { origin: 'https://muse.ai' },
    postMessage(message) { posted.push(message); }
  };
  const provider = makeProvider(Object.assign({ onRequest: opts.onRequest }, opts.provider || {}));
  const anchor = new FakeNode('div');
  anchor.setAttribute('aria-label', 'Chat messages');
  doc.body.appendChild(anchor);
  const providerFiber = {
    memoizedProps: { value: provider },
    memoizedState: null,
    stateNode: null,
    type: null,
    return: null,
    child: null,
    sibling: null
  };
  anchor.__reactFiber$test = {
    memoizedProps: {},
    memoizedState: null,
    stateNode: null,
    type: null,
    return: providerFiber,
    child: null,
    sibling: null
  };
  const sandbox = createSandbox({ document: doc, window: win, files: BG_FILES });
  return {
    sandbox,
    fn: sandbox.MuseInjected.providerRpc,
    provider,
    posted,
    call: (payload) => Promise.resolve(sandbox.MuseInjected.providerRpc(payload))
  };
}

function makeProvider(options) {
  const opts = options || {};
  const provider = {
    gatewayUrl: 'wss://hatch.example/v1/noise',
    vmName: 'vm-1',
    isReady: opts.isReady === undefined ? true : opts.isReady,
    connectionState: opts.connectionState || 'connected',
    events: [],
    onEvent(handler) { provider.events.push(handler); },
    ensureLiveConnection() { return Promise.resolve(); },
    async sendRequest(name, params) {
      provider.calls = provider.calls || [];
      provider.calls.push({ name, params });
      if (opts.onRequest) return opts.onRequest(name, params);
      return { pending_approvals: [] };
    }
  };
  return provider;
}

const BASE_PAYLOAD = {
  op: 'init',
  selectors: { chatMessagesAnchor: '[aria-label="Chat messages"]', messageItem: '[data-message-item]' },
  rpc: { approvalRequest: 'egress.approvals', taskRequestCandidates: ['egress.tasks', 'tasks.list'] },
  pushEvents: ['approvals.snapshot', 'task.status'],
  sourceTag: 'muse-ai-extension',
  timeoutMs: 2000
};

test('the MAIN-world function is self-contained (REQ-10.4)', () => {
  const world = makeWorld({});
  const source = world.fn.toString();
  const isolated = vm.createContext({
    document: world.doc,
    window: world.win,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error
  });
  const fn = vm.runInContext('(' + source + ')', isolated);
  assert.equal(typeof fn, 'function');
  assert.equal(/\bMuse\b/.test(source), false);
  assert.equal(/import\s*\(/.test(source), false);
  assert.equal(/\brequire\s*\(/.test(source), false);
});

test('discovers the provider, subscribes once, and posts wakes (REQ-3.1)', async () => {
  const world = makeWorld({});
  const result = plain(await world.call(BASE_PAYLOAD));
  assert.equal(result.ok, true);
  assert.equal(result.route, 'rpc');
  assert.equal(result.connectionState, 'connected');
  assert.deepEqual(Array.from(result.subscribed), ['approvals.snapshot', 'task.status']);
  assert.equal(typeof result.targetKeyHash, 'string');

  assert.equal(world.provider.events.length, 2);
  world.provider.events[0]();
  assert.equal(world.posted.length, 1);
  assert.equal(world.posted[0].type, 'wake');
  assert.equal(world.posted[0].event, 'approvals.snapshot');
  assert.deepEqual(Object.keys(world.posted[0]).sort(), ['at', 'event', 'source', 'type']);

  await world.call(BASE_PAYLOAD);
  assert.equal(world.provider.events.length, 2);
});

test('rejects providers that do not meet the connection conditions (REQ-3.1)', async () => {
  const notReady = makeWorld({ provider: { isReady: false } });
  const result = plain(await notReady.call(BASE_PAYLOAD));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'not-connected');

  const noAnchor = makeWorld({ provider: null });
  const result2 = plain(await noAnchor.call(BASE_PAYLOAD));
  assert.equal(result2.ok, false);
  assert.equal(result2.code, 'anchor-count');
});

test('dedupes approval responses by id and returns allow-listed pending items (REQ-2.16 / REQ-0.7)', async () => {
  const world = makeWorld({
    onRequest: (name) => {
      if (name !== 'egress.approvals') return {};
      return {
        pending_approvals: [
          { approval_id: 'ap-1', status: 'pending', payload: { type: 'network' }, payloadPreview: { type: 'network' }, request_expires_at_ms: 1234 },
          { approval_id: 'ap-2', status: 'pending', payload: { type: 'outgoing_media' }, session_id: 'conv-alpha-123' },
          { approval_id: 'ap-3', status: 'decided', payload: { type: 'network' } }
        ],
        pending: [{ approval_id: 'ap-1', status: 'pending', payload: { type: 'network' } }],
        recent_approvals: [{ approval_id: 'ap-9', status: 'decided' }],
        next_cursor: 'cursor',
        schema_version: 1,
        emitted_at_ms: 99,
        secretText: 'this must not leak'
      };
    }
  });
  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'approvals' })));
  assert.equal(result.ok, true);
  assert.equal(result.pending.length, 2);
  assert.deepEqual(result.pending.map((item) => item.id), ['ap-1', 'ap-2']);
  assert.equal(result.pending[0].type, 'network');
  assert.equal(result.pending[0].expiresAt, 1234);
  assert.equal(result.pending[1].sessionId, 'conv-alpha-123', 'session_id は帰属判定にだけ使う');
  assert.equal(result.doubleListed, true);
  assert.ok(result.responseKeys.includes('secretText'), 'キー名だけは診断に使える');
  assert.equal(JSON.stringify(result).includes('this must not leak'), false, '値は返さない');
  assert.equal(world.provider.calls[0].params && Object.keys(world.provider.calls[0].params).length, 0);
});

test('detects a changed targetKey right before a request and aborts (REQ-3.1)', async () => {
  const world = makeWorld({});
  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, {
    op: 'approvals',
    expectedTargetKeyHash: 'deadbeef'
  })));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'target-changed');
  assert.equal((world.provider.calls || []).length, 0);
});

test('tries task RPC candidates in order and normalizes statuses (REQ-3.11 / P-3)', async () => {
  const world = makeWorld({
    onRequest: (name) => {
      if (name === 'egress.tasks') throw new Error('unknown-method');
      if (name === 'tasks.list') {
        return { tasks: [
          { task_id: 't1', status: 'completed' },
          { task_id: 't2', status: 'errored' },
          { task_id: 't3', state: 'in_progress' }
        ] };
      }
      return {};
    }
  });
  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'tasks' })));
  assert.equal(result.ok, true);
  assert.equal(result.request, 'tasks.list');
  assert.deepEqual(result.tasks.map((task) => [task.id, task.status]), [['t1', 'completed'], ['t2', 'failed'], ['t3', 'running']]);

  const missing = makeWorld({ onRequest: () => ({ ok: true }) });
  const result2 = plain(await missing.call(Object.assign({}, BASE_PAYLOAD, { op: 'tasks' })));
  assert.equal(result2.ok, false);
  assert.equal(result2.code, 'task-request-missing');
});

test('lists pending approvals from the React Query bridge (REQ-3.2 / P-5)', async () => {
  const queries = [
    { state: { data: { pending: [{ approvalId: 'a1', payloadPreview: { type: 'network' } }] } } },
    { state: { data: { pendingApprovals: [{ approvalId: 'a2', type: 'device' }] } } },
    { state: { data: { unrelated: true } } }
  ];
  const queryClient = { getQueryCache: () => ({ getAll: () => queries }) };
  const world = makeWorld({ queryClient });
  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'bridge-approvals' })));
  assert.equal(result.ok, true);
  assert.deepEqual(result.pending.map((item) => item.id), ['a1', 'a2']);
  assert.equal(result.pending[0].type, 'network');
});

test('returns a result for unknown ops without throwing', async () => {
  const world = makeWorld({});
  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'unknown' })));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'unknown-op');
});

test('discovers the provider and reads approvals through the real file loading path', async () => {
  const world = makeLoadedWorld({
    onRequest: (name) => {
      if (name === 'egress.approvals') {
        return { pending_approvals: [{ approval_id: 'ap-1', status: 'pending', payload: { type: 'network' } }] };
      }
      return {};
    }
  });
  const init = plain(await world.call(BASE_PAYLOAD));
  assert.equal(init.ok, true);
  assert.deepEqual(Array.from(init.subscribed), ['approvals.snapshot', 'task.status']);

  const result = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'approvals' })));
  assert.equal(result.ok, true);
  assert.deepEqual(result.pending.map((item) => item.id), ['ap-1']);

  const tasks = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'tasks' })));
  assert.equal(tasks.ok, false, '候補が全て失敗したら task-request-missing');

  const stamped = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'stamp-created-at' })));
  assert.equal(stamped.ok, true);
  assert.equal(typeof stamped.messages, 'number');

  const probe = plain(await world.call(Object.assign({}, BASE_PAYLOAD, { op: 'probe-provider' })));
  assert.equal(probe.ok, true);
  assert.equal(probe.route, 'rpc');
  assert.ok(Array.isArray(probe.pushEvents));
});

test('uses data-message-item as the provider anchor when aria-label is absent (P-9)', async () => {
  const doc = createDocument({});
  const posted = [];
  const win = { location: { origin: 'https://muse.ai' }, postMessage(message) { posted.push(message); } };
  const provider = makeProvider({ onRequest: () => ({ pending_approvals: [] }) });
  const messageEl = new FakeNode('div');
  messageEl.setAttribute('data-message-item', 'true');
  const providerFiber = {
    memoizedProps: { value: provider }, memoizedState: null, stateNode: null, type: null,
    return: null, child: null, sibling: null
  };
  messageEl.__reactFiber$test = {
    memoizedProps: {}, memoizedState: null, stateNode: null, type: null,
    return: providerFiber, child: null, sibling: null
  };
  doc.body.appendChild(messageEl);
  const sandbox = createSandbox({ document: doc, window: win, files: BG_FILES });
  const payload = Object.assign({}, BASE_PAYLOAD, {
    selectors: {
      chatMessagesAnchor: '[aria-label="Chat messages"]',
      chatAnchorCandidates: ['[aria-label="Chat messages"]', '[role="log"]', '[data-message-item]'],
      messageItem: '[data-message-item]'
    }
  });
  const init = plain(await sandbox.MuseInjected.providerRpc(payload));
  assert.equal(init.ok, true);
  const probe = plain(await sandbox.MuseInjected.providerRpc(Object.assign({}, payload, { op: 'probe-provider' })));
  assert.equal(probe.ok, true);
  assert.equal(probe.anchorSelectorUsed, '[data-message-item]');
  assert.equal(probe.anchorCount, 1);
});
