'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox } = require('./harness');
const { buildMuseDom } = require('./fixtures/muse-dom');

function load(doc) {
  const sandbox = createSandbox({ document: doc });
  return sandbox.Muse;
}

test('selectors use attributes and test ids, not class-name substrings (REQ-0.10)', () => {
  const Muse = load(buildMuseDom({}));
  const raw = JSON.stringify(Muse.selectors);
  assert.equal(raw.includes('class*='), false);
  assert.ok(Muse.selectors.threadRow.includes('data-testid="hatch-thread-row"'));
  assert.ok(Muse.selectors.stopButton.includes('data-testid="hatch-composer-stop-button"'));
});

test('counts only enabled stop buttons (REQ-3.6 / P-6)', () => {
  const doc = buildMuseDom({ stopButtons: ['active', 'inert', 'hidden', 'disabled', 'climb'] });
  const Muse = load(doc);
  assert.equal(Muse.dom.countActiveStops(doc, Muse.selectors), 1);

  const idle = buildMuseDom({ stopButtons: ['inert', 'climb'] });
  const Muse2 = load(idle);
  assert.equal(Muse2.dom.countActiveStops(idle, Muse2.selectors), 0);
});

test('scopes message enumeration to the log region (REQ-3.8)', () => {
  const doc = buildMuseDom({ decoyMessage: true });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  assert.equal(collected.items.length, 2);
  assert.deepEqual(collected.items.map((item) => item.id), ['m0', 'm1']);
  assert.deepEqual(collected.items.map((item) => item.role), ['user', 'assistant']);
});

test('limits media attribution to messages after the last user message (REQ-3.16)', () => {
  const doc = buildMuseDom({
    messages: [
      { id: 'm0', role: 'user', text: 'first prompt' },
      { id: 'm1', role: 'assistant', text: 'old result', media: [{ type: 'image', src: 'https://cdn/old.png' }] },
      { id: 'm2', role: 'user', text: 'second prompt' },
      { id: 'm3', role: 'assistant', text: 'new result', media: [{ type: 'image', src: 'https://cdn/new.png' }] }
    ]
  });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  const anchored = Muse.dom.anchoredMedia(collected.items, Muse.selectors);
  assert.equal(anchored.anchored, true);
  assert.equal(anchored.anchorId, 'm2');
  assert.deepEqual(Array.from(anchored.sigs), ['i:https://cdn/new.png']);
});

test('does not apply the anchor rule when no user message exists (REQ-3.16)', () => {
  const doc = buildMuseDom({
    messages: [{ id: 'm1', role: 'assistant', text: 'scheduled result', media: [{ type: 'image', src: 'https://cdn/x.png' }] }]
  });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  const anchored = Muse.dom.anchoredMedia(collected.items, Muse.selectors);
  assert.equal(anchored.anchored, false);
});

test('marks the anchor ambiguous when identical user messages repeat (REQ-3.17)', () => {
  const doc = buildMuseDom({
    messages: [
      { id: 'm0', role: 'user', text: 'same prompt' },
      { id: 'm1', role: 'assistant', text: 'a' },
      { id: 'm2', role: 'user', text: 'same prompt' },
      { id: 'm3', role: 'assistant', text: 'b' }
    ]
  });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  const anchored = Muse.dom.anchoredMedia(collected.items, Muse.selectors);
  assert.equal(anchored.multipleAnchors, true);
});

test('checks media readiness with video readyState and image dimension floors (REQ-3.14)', () => {
  const Muse = load(buildMuseDom({}));
  const cfg = { media: { videoMinReadyState: 2, imageMinNaturalWidth: 256, imageMinNaturalHeight: 256 } };
  const image = { complete: true, naturalWidth: 300, naturalHeight: 300 };
  assert.equal(Muse.dom.mediaReady(image, cfg, 'image'), true);
  assert.equal(Muse.dom.mediaReady({ complete: true, naturalWidth: 100, naturalHeight: 100 }, cfg, 'image'), false);
  assert.equal(Muse.dom.mediaReady({ complete: false, naturalWidth: 300, naturalHeight: 300 }, cfg, 'image'), false);
  assert.equal(Muse.dom.mediaReady({ readyState: 2 }, cfg, 'video'), true);
  assert.equal(Muse.dom.mediaReady({ readyState: 1 }, cfg, 'video'), false);
});

test('classifies failures only from scoped surfaces, not reply text (REQ-2.11)', () => {
  const doc = buildMuseDom({
    messages: [
      { id: 'm0', role: 'user', text: 'quota' },
      { id: 'm1', role: 'assistant', text: 'I hit the limit reached message in your text, out of credits!' }
    ]
  });
  const Muse = load(doc);
  const result = Muse.dom.classifyFailure(doc, Muse.selectors, Muse.failurePatterns, { maxLeafLength: 240 });
  assert.equal(result, null, 'チャットバブル内の語では発火しない');

  const withNotice = buildMuseDom({ errorNoticeText: 'You are out of credits. Try again tomorrow.' });
  const Muse2 = load(withNotice);
  const detected = Muse2.dom.classifyFailure(withNotice, Muse2.selectors, Muse2.failurePatterns, { maxLeafLength: 240 });
  assert.equal(detected.code, 'quota');
  assert.equal(detected.surface, 'error-notice');
});

test('requires a deny-pair or approval clue to recognize an approval card (REQ-3.4)', () => {
  const onlyAllow = buildMuseDom({ approvalCard: { buttons: ['許可'] } });
  const Muse = load(onlyAllow);
  assert.equal(Muse.dom.detectApprovalCards(onlyAllow, Muse.selectors, Muse.selectorPatterns).length, 0);

  const withDeny = buildMuseDom({ approvalCard: { buttons: ['拒否', '許可'] } });
  const Muse2 = load(withDeny);
  const cards = Muse2.dom.detectApprovalCards(withDeny, Muse2.selectors, Muse2.selectorPatterns);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].surface, 'card');
  assert.equal(cards[0].hint, 'deny-pair');
  assert.ok(cards[0].id.startsWith('dom:card:'));

  const withClue = buildMuseDom({ approvalCard: { clue: 'Approval required for network access', buttons: ['Allow'] } });
  const Muse3 = load(withClue);
  const cards3 = Muse3.dom.detectApprovalCards(withClue, Muse3.selectors, Muse3.selectorPatterns);
  assert.equal(cards3.length, 1);
  assert.equal(cards3[0].type, 'network');
});

test('detects background approval surfaces and the approvals panel (REQ-3.3)', () => {
  const doc = buildMuseDom({ backgroundApproval: true, panelApproval: true });
  const Muse = load(doc);
  const cards = Muse.dom.detectApprovalCards(doc, Muse.selectors, Muse.selectorPatterns);
  const surfaces = cards.map((card) => card.surface).sort();
  assert.deepEqual(Array.from(surfaces), ['background', 'panel']);
});

test('reads sidebar row names, active state, and duplicate names (REQ-4.1 / REQ-4.5)', () => {
  const doc = buildMuseDom({});
  const Muse = load(doc);
  const rows = Muse.dom.threadRows(doc, Muse.selectors);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].name, 'Alpha chat');
  assert.equal(rows[0].active, true);
  assert.equal(rows[0].duplicateName, true);
  assert.equal(rows[1].duplicateName, false);
});

test('extracts conversation ids from paths and returns null otherwise (REQ-4.2)', () => {
  const Muse = load(buildMuseDom({}));
  assert.equal(Muse.dom.conversationIdFromPath('/c/conv-alpha-123'), 'conv-alpha-123');
  assert.equal(Muse.dom.conversationIdFromPath('/c/abc123/settings'), 'abc123');
  assert.equal(Muse.dom.conversationIdFromPath('/'), null);
  assert.equal(Muse.dom.conversationIdFromPath('/c/'), null);
});

test('distinguishes a dead shell from missing selectors (REQ-3.20)', () => {
  const empty = buildMuseDom({ composer: false, messages: [] });
  empty.body.textContent = '';
  const Muse = load(empty);
  assert.equal(Muse.dom.isDeadShell(empty, Muse.selectors, Muse.config), true);

  const normal = buildMuseDom({});
  const Muse2 = load(normal);
  assert.equal(Muse2.dom.isDeadShell(normal, Muse2.selectors, Muse2.config), false);
});

test('prefers textContent to survive hidden tabs (REQ-3.7)', () => {
  const doc = buildMuseDom({
    messages: [{ id: 'm1', role: 'assistant', text: 'hello from textContent' }],
    hidden: true
  });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  assert.equal(collected.items[0].text, 'hello from textContent');
});

test('enumerates messages from data-message-item when role/aria-label are absent (P-9)', () => {
  const doc = buildMuseDom({ omitLogAttributes: true });
  const Muse = load(doc);
  const collected = Muse.dom.collectMessages(doc, Muse.selectors);
  assert.equal(collected.items.length, 2);
  assert.deepEqual(Array.from(collected.items.map((item) => item.id)), ['m0', 'm1']);
  assert.ok(collected.selector, '使用したスコープ（フォールバック）を返す');

  const scope = Muse.dom.resolveMessageScope(doc, Muse.selectors);
  assert.ok(scope.selector.indexOf('data-message-item') !== -1);

  assert.equal(Muse.dom.queryAll(doc, Muse.selectors.chatMessagesAnchor).length, 0);
  assert.equal(Muse.dom.queryAll(doc, '[role="log"]').length, 0);
});
