// MV3 service worker glue: synchronous listener registration only.

importScripts(
  '/src/shared/namespace.js',
  '/src/shared/constants.js',
  '/src/shared/config.js',
  '/src/shared/selectors.js',
  '/src/shared/settings.js',
  '/src/shared/i18n.js',
  '/src/shared/masking.js',
  '/src/shared/state-machine.js',
  '/src/main-world/provider-rpc.js',
  '/src/background/notifier.js',
  '/src/background/badge.js',
  '/src/background/audio.js',
  '/src/background/core.js'
);

(function startServiceWorker(globalScope) {
  'use strict';
  const Muse = globalScope.Muse;
  if (!Muse || !Muse.core) return;

  const runtime = Muse.core.createRuntime({
    chrome,
    config: Muse.config,
    now: () => Date.now()
  });
  Muse.core.runtime = runtime;

  runtime.init().catch(() => {});
  runtime.ensureScanAlarm();

  chrome.runtime.onInstalled.addListener(() => {
    runtime.init().then(() => {
      runtime.ensureScanAlarm();
      runtime.scan('installed').catch(() => {});
    }).catch(() => {});
  });

  chrome.runtime.onStartup.addListener(() => {
    runtime.init().then(() => {
      runtime.ensureScanAlarm();
      runtime.scan('startup').catch(() => {});
    }).catch(() => {});
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    runtime.handleMessage(message, sender).then((response) => {
      try {
        sendResponse(response || { ok: true });
      } catch (err) {
      }
    }).catch((err) => {
      try {
        sendResponse({ ok: false, error: err && err.message ? String(err.message).length : 0 });
      } catch (err2) {
        /* ignore */
      }
    });
    return true;
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    runtime.handleAlarm(alarm).catch(() => {});
  });

  chrome.notifications.onClicked.addListener((notificationId) => {
    runtime.onNotificationClicked(notificationId).catch(() => {});
  });

  chrome.notifications.onClosed.addListener((notificationId) => {
    if (runtime.memory && runtime.memory.notificationMap) {
      delete runtime.memory.notificationMap[notificationId];
    }
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    runtime.handleTabRemoved(tabId).catch(() => {});
  });

  if (chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (!changeInfo || !changeInfo.status) return;
      if (changeInfo.status === 'loading') {
        runtime.handleTabUpdated(tabId, changeInfo).catch(() => {});
        return;
      }
      if (changeInfo.status !== 'complete') return;
      if (!tab || typeof tab.url !== 'string') return;
      if (tab.url !== 'https://muse.ai' && tab.url.indexOf('https://muse.ai/') !== 0) return;
      runtime.scan('tab-updated').catch(() => {});
    });
  }

  if (chrome.commands && chrome.commands.onCommand) {
    chrome.commands.onCommand.addListener((command) => {
      runtime.handleCommand(command).catch(() => {});
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
