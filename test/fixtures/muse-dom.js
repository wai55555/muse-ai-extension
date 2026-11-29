// muse.ai DOM fixture builder used by the selector tests.

'use strict';
const { h, createDocument } = require('../harness');

function buildMuseDom(options) {
  const opts = options || {};
  const doc = createDocument({ pathname: opts.pathname || '/c/conv-alpha-123', title: 'muse.ai' });
  const body = doc.body;

  const sidebar = h('nav', { 'data-testid': 'hatch-sidebar' });
  const rows = h('div', { 'data-testid': 'hatch-thread-list' });
  const names = opts.rowNames || ['Alpha chat', 'Beta chat', 'Alpha chat'];
  names.forEach((name, index) => {
    const row = h('div', {
      'data-testid': 'hatch-thread-row',
      'data-slot': 'context-menu-trigger'
    });
    if (index === 0) row.setAttribute('aria-current', 'page');
    const titleChild = h('span', { title: name }, [name]);
    row.appendChild(titleChild);
    rows.appendChild(row);
  });
  sidebar.appendChild(rows);
  body.appendChild(sidebar);

  const main = h('main', {});
  const pill = h('div', { 'data-hatch-avatar-accessory': 'status-pill', 'aria-label': opts.pillLabel || 'muse' });
  pill.appendChild(h('span', {}, [opts.pillLabel || 'muse']));
  main.appendChild(pill);

  const log = opts.omitLogAttributes
    ? h('div', {})
    : h('div', { role: 'log', 'aria-label': 'Chat messages' });
  const messages = opts.messages || [
    { id: 'm0', role: 'user', text: 'make an image' },
    { id: 'm1', role: 'assistant', text: 'here you go', media: [{ type: 'image', src: 'https://cdn.example/a.png', complete: true, naturalWidth: 512, naturalHeight: 512 }] }
  ];
  for (const message of messages) {
    const item = h('div', {
      'data-message-item': 'true',
      'data-message-id': message.id,
      'data-message-role': message.role
    });
    item.appendChild(h('div', {}, [message.text || '']));
    for (const media of message.media || []) {
      if (media.type === 'image') {
        const wrapper = h('div', { 'data-testid': 'hatch-chat-attachment-presentation-image' });
        const img = h('img', { src: media.src });
        img.complete = media.complete !== false;
        img.naturalWidth = media.naturalWidth || 0;
        img.naturalHeight = media.naturalHeight || 0;
        wrapper.appendChild(img);
        item.appendChild(wrapper);
      } else {
        const wrapper = h('div', { 'data-hatch-video-wrapper': 'true', 'data-hatch-video-src': media.src });
        wrapper.readyState = media.readyState === undefined ? 3 : media.readyState;
        item.appendChild(wrapper);
      }
    }
    log.appendChild(item);
  }
  main.appendChild(log);

  if (opts.decoyMessage) {
    main.appendChild(h('div', { 'data-message-item': 'true', 'data-message-id': 'decoy', 'data-message-role': 'assistant' }, ['decoy']));
  }

  if (opts.errorNoticeText) {
    const notice = h('div', { 'data-testid': 'assistant-response-error-notice' }, [opts.errorNoticeText]);
    main.appendChild(notice);
  }

  if (opts.composer !== false) {
    const composer = h('div', { 'data-hatch-composer-root': 'true', 'aria-busy': opts.busy ? 'true' : 'false' });
    if (opts.stopButtons) {
      for (const variant of opts.stopButtons) {
        const button = h('button', { 'data-testid': 'hatch-composer-stop-button' });
        if (variant === 'inert') {
          const block = h('div', { inert: 'true' });
          block.appendChild(button);
          composer.appendChild(block);
        } else if (variant === 'hidden') {
          button.setAttribute('hidden', '');
          button.hidden = true;
          composer.appendChild(button);
        } else if (variant === 'disabled') {
          button.setAttribute('disabled', '');
          composer.appendChild(button);
        } else if (variant === 'climb') {
          const block = h('div', { 'aria-hidden': 'true' });
          block.appendChild(button);
          composer.appendChild(block);
        } else {
          composer.appendChild(button);
        }
      }
    }
    if (opts.progressbar) composer.appendChild(h('div', { role: 'progressbar' }));
    main.appendChild(composer);
  }

  if (opts.approvalCard) {
    const stack = h('div', { 'data-hatch-composer-approval-stack': 'true' });
    const card = h('div', { 'data-testid': 'hatch-inline-approval-card' });
    if (opts.approvalCard.clue) card.appendChild(h('p', {}, [opts.approvalCard.clue]));
    const title = h('span', { title: opts.approvalCard.title || 'network access' }, [opts.approvalCard.title || 'network access']);
    card.appendChild(title);
    for (const label of opts.approvalCard.buttons || []) {
      card.appendChild(h('button', {}, [label]));
    }
    stack.appendChild(card);
    main.appendChild(stack);
  }

  if (opts.backgroundApproval) {
    const surface = h('div', { 'data-hatch-background-approval-surface': 'true' }, [
      h('span', { title: 'background task' }, ['background task']),
      h('button', {}, ['拒否']),
      h('button', {}, ['許可'])
    ]);
    main.appendChild(surface);
  }

  if (opts.panelApproval) {
    const panel = h('div', { role: 'tabpanel', 'aria-label': '承認' });
    panel.appendChild(h('button', { 'aria-expanded': 'false' }, ['network access']));
    main.appendChild(panel);
  }

  body.appendChild(main);
  doc.main = main;
  doc.sidebar = sidebar;
  doc.rows = rows;
  doc.log = log;
  doc.pill = pill;
  return doc;
}

module.exports = { buildMuseDom };
