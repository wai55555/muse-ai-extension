// Pure notification planning (suppression), notification IDs, and icons.

(function defineNotifier(globalScope) {
  'use strict';
  const Muse = globalScope.Muse;
  const { KIND, SUPPRESS } = Muse.constants;

  function plan(input) {
    const opts = input || {};
    const kind = opts.kind;
    const settings = opts.settings || {};
    const forced = !!opts.forced;
    const typeCfg = Muse.settings.typeSettings(settings, kind);
    const reasons = [];
    const bypassed = [];

    let sound = typeCfg.soundEnabled !== false;
    let balloon = true;
    let visual = kind !== KIND.FAILURE && typeCfg.visual !== false;

    if (settings.global && settings.global.enabled === false) {
      sound = false;
      balloon = false;
      visual = false;
      reasons.push(SUPPRESS.TYPE_DISABLED);
    }
    if (!sound) reasons.push(SUPPRESS.TYPE_DISABLED);

    if (!opts.thresholdMet) {
      sound = false;
      balloon = false;
      reasons.push(SUPPRESS.BELOW_THRESHOLD);
    }

    if (opts.muted) {
      if (forced) {
        bypassed.push(SUPPRESS.MUTED);
      } else {
        sound = false;
        balloon = false;
        reasons.push(SUPPRESS.MUTED);
      }
    }

    if (opts.foreground) {
      if (!typeCfg.foregroundSound) {
        if (forced) bypassed.push(SUPPRESS.FOREGROUND_SOUND);
        else {
          sound = false;
          reasons.push(SUPPRESS.FOREGROUND_SOUND);
        }
      }
      if (!typeCfg.foregroundBalloon) {
        if (forced) bypassed.push(SUPPRESS.FOREGROUND_BALLOON);
        else {
          balloon = false;
          reasons.push(SUPPRESS.FOREGROUND_BALLOON);
        }
      }
    }

    return { sound, balloon, visual, reasons, bypassed };
  }

  function sanitizeEventId(eventId) {
    return String(eventId == null ? 'na' : eventId).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
  }

  function notificationId(tabId, kind, eventId) {
    return ['muse', String(tabId == null ? '0' : tabId), sanitizeEventId(kind), sanitizeEventId(eventId)].join(':');
  }

  function parseNotificationId(id) {
    if (typeof id !== 'string') return null;
    const parts = id.split(':');
    if (parts.length < 4 || parts[0] !== 'muse') return null;
    return {
      tabId: Number(parts[1]),
      kind: parts[2],
      eventId: parts.slice(3).join(':')
    };
  }

  function aggregateKey(tabId, kind) {
    return String(tabId) + '|' + kind;
  }

  function iconFor(kind) {
    const sizes = { 16: 'icon16.png', 32: 'icon32.png', 48: 'icon48.png', 128: 'icon128.png' };
    const prefix = kind === KIND.APPROVAL ? 'icon-approval'
      : kind === KIND.BACKGROUND ? 'icon-background'
        : kind === KIND.FAILURE ? 'icon-failure' : 'icon-reply';
    const out = {};
    for (const size of Object.keys(sizes)) out[size] = 'icons/' + prefix + '-' + size + '.png';
    return out;
  }

  Muse.notifier = { plan, notificationId, parseNotificationId, aggregateKey, iconFor, sanitizeEventId };
})(typeof globalThis !== 'undefined' ? globalThis : this);
