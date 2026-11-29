// DOM observation helpers shared by the content script and the tests.

(function defineDomUtils(globalScope) {
  'use strict';
  const Muse = globalScope.Muse;

  function hashString(value) {
    let hash = 0x811c9dc5;
    const str = String(value == null ? '' : value);
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  function textOf(element) {
    if (!element) return '';
    const value = typeof element.textContent === 'string' ? element.textContent : '';
    return value.replace(/\u200b/g, '').trim();
  }

  function attr(element, name) {
    if (!element || typeof element.getAttribute !== 'function') return null;
    return element.getAttribute(name);
  }

  function hasAttr(element, name) {
    return attr(element, name) !== null;
  }

  function queryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    return Array.prototype.slice.call(root.querySelectorAll(selector));
  }

  function queryOne(root, selector) {
    if (!root || typeof root.querySelector !== 'function') return null;
    return root.querySelector(selector);
  }

  function isInsideInactive(element, selectors) {
    let current = element;
    let depth = 0;
    while (current && depth < 40) {
      if (typeof current.matches === 'function' && selectors.inactiveAncestors
        && current.matches(selectors.inactiveAncestors)) {
        return true;
      }
      current = current.parentElement || null;
      depth += 1;
    }
    return false;
  }

  function countActiveStops(doc, selectors) {
    const stops = queryAll(doc, selectors.stopButton);
    let active = 0;
    for (const stop of stops) {
      if (attr(stop, 'disabled') !== null) continue;
      if (attr(stop, 'aria-disabled') === 'true') continue;
      if (stop.hidden === true) continue;
      if (isInsideInactive(stop, selectors)) continue;
      active += 1;
    }
    return active;
  }

  function composerBusy(doc, selectors) {
    const root = queryOne(doc, selectors.composerRoot) || queryOne(doc, selectors.composerChrome);
    if (!root) return false;
    if (attr(root, selectors.ariaBusyAttr) === 'true') return true;
    return queryAll(root, selectors.progressbar).length > 0;
  }

  function resolveMessageScope(doc, selectors) {
    const candidates = Array.isArray(selectors.messageLogCandidates)
      ? selectors.messageLogCandidates
      : [selectors.messageLog];
    for (const selector of candidates) {
      const elements = queryAll(doc, selector);
      if (elements.length > 0) {
        return { scope: elements[0], selector, items: queryAll(elements[0], selectors.messageItem) };
      }
    }
    const items = queryAll(doc, selectors.messageItem);
    if (items.length === 0) return { scope: null, selector: null, items: [] };
    let scope = items[0].parentElement || doc;
    for (const item of items) {
      while (scope && item.parentElement && !isAncestor(scope, item)) {
        scope = scope.parentElement;
      }
      if (!scope) break;
    }
    return { scope: scope || doc, selector: selectors.messageItem + ' (common ancestor)', items };
  }

  function isAncestor(candidate, node) {
    let current = node;
    let depth = 0;
    while (current && depth < 200) {
      if (current === candidate) return true;
      current = current.parentElement || null;
      depth += 1;
    }
    return false;
  }

  function collectMessages(doc, selectors) {
    const resolved = resolveMessageScope(doc, selectors);
    const log = resolved.scope;
    if (!log) return { log: null, items: [], selector: null };
    const nodes = resolved.items.length > 0 ? resolved.items : queryAll(log, selectors.messageItem);
    const items = nodes.map((el, index) => {
      const role = attr(el, selectors.messageRoleAttr) || '';
      const id = attr(el, selectors.messageIdAttr) || ('idx-' + index);
      return {
        el,
        index,
        id,
        role,
        text: textOf(el),
        textHash: hashString(textOf(el)),
        mediaSigs: mediaSignaturesOf(el, selectors)
      };
    });
    return { log, items, selector: resolved.selector };
  }

  function mediaSignaturesOf(element, selectors) {
    const sigs = [];
    for (const video of queryAll(element, selectors.mediaVideo)) {
      const src = attr(video, selectors.mediaVideoSrcAttr) || attr(video, 'src') || '';
      if (src) sigs.push('v:' + src);
      else sigs.push('v:' + hashString(textOf(video)));
    }
    for (const image of queryAll(element, selectors.mediaImage)) {
      const src = attr(image, 'src') || attr(image, 'currentSrc') || '';
      if (src) sigs.push('i:' + src);
    }
    return sigs;
  }

  function lastAssistant(items) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].role === 'assistant') return items[i];
    }
    return null;
  }

  function lastUserIndex(items) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].role === 'user') return i;
    }
    return -1;
  }

  function anchoredMedia(items, selectors) {
    const anchorIndex = lastUserIndex(items);
    if (anchorIndex === -1) {
      return { anchored: false, anchorIndex: -1, sigs: [], hasMultipleUserAfter: false, multipleAnchors: false };
    }
    const sigs = [];
    for (let i = anchorIndex + 1; i < items.length; i += 1) {
      if (items[i].role === 'user') break;
      for (const sig of items[i].mediaSigs) sigs.push(sig);
    }
    const anchor = items[anchorIndex];
    const sameTextUsers = items.filter((item) => item.role === 'user' && item.textHash === anchor.textHash).length;
    return {
      anchored: true,
      anchorIndex,
      anchorId: anchor.id,
      anchorTextHash: anchor.textHash,
      sigs,
      multipleAnchors: sameTextUsers > 1
    };
  }

  function mediaReady(element, cfg, kind) {
    const mediaCfg = (cfg && cfg.media) || {};
    if (kind === 'video') {
      const readyState = typeof element.readyState === 'number' ? element.readyState : 2;
      return readyState >= (mediaCfg.videoMinReadyState || 2);
    }
    const complete = element.complete !== false;
    const width = typeof element.naturalWidth === 'number' ? element.naturalWidth : 0;
    const height = typeof element.naturalHeight === 'number' ? element.naturalHeight : 0;
    return complete && width >= (mediaCfg.imageMinNaturalWidth || 0) && height >= (mediaCfg.imageMinNaturalHeight || 0);
  }

  function classifyFailure(doc, selectors, patterns, options) {
    const opts = options || {};
    const maxLen = typeof opts.maxLeafLength === 'number' ? opts.maxLeafLength : 200;
    const surfaces = [];

    for (const notice of queryAll(doc, selectors.responseErrorNotice)) {
      surfaces.push({ surface: 'error-notice', text: textOf(notice) });
    }
    const composer = queryOne(doc, selectors.composerRoot) || queryOne(doc, selectors.composerChrome);
    if (composer) {
      for (const leaf of queryAll(composer, selectors.statusLeafSelector)) {
        const text = textOf(leaf);
        if (text && text.length <= maxLen) surfaces.push({ surface: 'composer-status', text });
      }
    }
    for (const pill of queryAll(doc, selectors.statusPill)) {
      const text = textOf(pill) || attr(pill, 'aria-label') || '';
      if (text && text.length <= maxLen) surfaces.push({ surface: 'status-pill', text });
    }

    const order = ['quota', 'deliveryUnconfirmed', 'typeMismatch', 'refusal'];
    const codeMap = {
      quota: 'quota',
      deliveryUnconfirmed: 'delivery-unconfirmed',
      typeMismatch: 'type-mismatch',
      refusal: 'refusal'
    };
    for (const key of order) {
      const words = patterns[key] || [];
      for (const surface of surfaces) {
        const lower = surface.text.toLowerCase();
        for (const word of words) {
          if (lower.indexOf(String(word).toLowerCase()) !== -1) {
            return { code: codeMap[key], surface: surface.surface };
          }
        }
      }
    }
    return null;
  }

  function labelsMatch(text, labels) {
    if (!text) return false;
    const normalized = String(text).toLowerCase().replace(/\s+/g, ' ').trim();
    for (const label of labels) {
      const low = String(label).toLowerCase();
      if (normalized === low) return true;
      if (normalized.indexOf(low) === 0) return true;
    }
    return false;
  }

  function textWithoutButtons(container) {
    const cloneText = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        cloneText.push(node.textContent || '');
        return;
      }
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'BUTTON') return;
      if (typeof node.getAttribute === 'function' && node.getAttribute('role') === 'button') return;
      for (const child of node.children || []) walk(child);
    };
    walk(container);
    return cloneText.join(' ').replace(/\s+/g, ' ').trim();
  }

  function buttonLabels(container) {
    const labels = [];
    for (const button of queryAll(container, 'button, [role="button"]')) {
      const text = textOf(button) || attr(button, 'aria-label') || '';
      if (text) labels.push(text);
    }
    return labels;
  }

  function detectApprovalCards(doc, selectors, patterns, opts) {
    const options = opts || {};
    const candidates = [];
    for (const stack of queryAll(doc, selectors.approvalStack)) {
      const cards = queryAll(stack, selectors.approvalCard);
      if (cards.length === 0) candidates.push({ el: stack, surface: 'stack' });
      for (const card of cards) candidates.push({ el: card, surface: 'card' });
    }
    for (const surface of queryAll(doc, selectors.backgroundApprovalSurface)) {
      candidates.push({ el: surface, surface: 'background' });
    }
    for (const panel of queryAll(doc, '[role="tabpanel"]')) {
      const label = (attr(panel, 'aria-label') || '') + ' ' + textOf(panel).slice(0, 120);
      if (!labelsMatch(label, patterns.approvalsTabLabels) && !containsAny(label, patterns.approvalsTabLabels)) continue;
      for (const row of queryAll(panel, selectors.approvalPanelPreviewRow)) {
        candidates.push({ el: row, surface: 'panel' });
      }
    }

    const results = [];
    for (const candidate of candidates) {
      const labels = buttonLabels(candidate.el);
      const surfaceAttr = attr(candidate.el, selectors.approvalSurfaceAttr);
      const surface = surfaceAttr || candidate.surface;
      const cardText = textOf(candidate.el);
      const hasDeny = labels.some((label) => labelsMatch(label, patterns.denyButtonLabels));
      const hasAllow = labels.some((label) => labelsMatch(label, patterns.allowButtonLabels));
      const primaryAction = queryAll(candidate.el, selectors.approvalPrimaryAction).length > 0;
      const clueText = (attr(candidate.el, 'aria-label') || '') + ' ' + textWithoutButtons(candidate.el).slice(0, 200);
      const hasClue = containsAny(clueText, patterns.approvalClues);
      if (surface === 'panel') {
        if (!cardText && !attr(candidate.el, 'aria-label')) continue;
      } else {
        if (!hasDeny && !hasClue) continue;
        if (!hasAllow && !hasDeny && !primaryAction && !hasClue) continue;
      }
      const titleEl = queryOne(candidate.el, '[title]');
      const titleHash = hashString(
        (titleEl ? (attr(titleEl, 'title') || textOf(titleEl)) : '') + '|' + (cardText || '').slice(0, 120)
      );
      results.push({
        id: 'dom:' + surface + ':' + titleHash,
        surface,
        titleHash,
        type: guessApprovalType(cardText),
        hint: surface === 'panel' ? 'panel-row' : (hasDeny ? 'deny-pair' : 'clue')
      });
    }
    const seen = {};
    const unique = [];
    for (const item of results) {
      if (seen[item.id]) continue;
      seen[item.id] = true;
      unique.push(item);
    }
    return unique.slice(0, options.limit || 20);
  }

  function containsAny(haystack, needles) {
    if (!haystack) return false;
    const lower = String(haystack).toLowerCase();
    for (const needle of needles) {
      if (lower.indexOf(String(needle).toLowerCase()) !== -1) return true;
    }
    return false;
  }

  function guessApprovalType(text) {
    const lower = String(text || '').toLowerCase();
    if (/checkout|購入|決済|checkout/.test(lower)) return 'browser_checkout';
    if (/network|通信|ネットワーク/.test(lower)) return 'network';
    if (/device|デバイス/.test(lower)) return 'device';
    if (/connector|コネクタ/.test(lower)) return 'connector';
    if (/browser|ブラウザ/.test(lower)) return 'browser_action';
    return 'unknown';
  }

  function threadRows(doc, selectors) {
    const rows = queryAll(doc, selectors.threadRow);
    const out = [];
    const nameCounts = {};
    for (const row of rows) {
      const titleEl = queryOne(row, selectors.threadRowTitleChild);
      const name = titleEl ? (attr(titleEl, 'title') || textOf(titleEl)) : textOf(row);
      const active = !!queryOne(row, selectors.threadRowActive)
        || attr(row, 'aria-current') === 'page'
        || attr(row, 'data-active') === 'true';
      nameCounts[name] = (nameCounts[name] || 0) + 1;
      out.push({ el: row, name, active, nameHash: hashString(name) });
    }
    for (const item of out) item.duplicateName = nameCounts[item.name] > 1;
    return out;
  }

  function isDeadShell(doc, selectors, cfg) {
    const healthCfg = (cfg && cfg.health) || {};
    const minLen = typeof healthCfg.deadShellMinTextLength === 'number' ? healthCfg.deadShellMinTextLength : 40;
    const bodyText = textOf(doc.body);
    if (bodyText.length >= minLen) return false;
    const hasLog = !!queryOne(doc, selectors.messageLog);
    const hasComposer = !!queryOne(doc, selectors.composerRoot);
    return !hasLog && !hasComposer;
  }

  function conversationIdFromPath(pathname) {
    if (typeof pathname !== 'string') return null;
    const parts = pathname.split('/').filter((part) => part.length > 0);
    if (parts.length === 0) return null;
    const isId = (part) => /^[A-Za-z0-9_-]{6,}$/.test(part)
      && !/^(chats?|thread|threads|new|home|app|settings|c)$/i.test(part);
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (/^(c|chat|chats|thread|threads)$/i.test(parts[i]) && isId(parts[i + 1])) return parts[i + 1];
    }
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (isId(parts[i])) return parts[i];
    }
    return null;
  }

  Muse.dom = {
    hashString,
    textOf,
    attr,
    hasAttr,
    queryAll,
    queryOne,
    isInsideInactive,
    countActiveStops,
    composerBusy,
    collectMessages,
    resolveMessageScope,
    lastAssistant,
    lastUserIndex,
    anchoredMedia,
    mediaReady,
    mediaSignaturesOf,
    classifyFailure,
    detectApprovalCards,
    threadRows,
    isDeadShell,
    conversationIdFromPath,
    containsAny,
    labelsMatch
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
