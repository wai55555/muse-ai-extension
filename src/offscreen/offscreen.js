// Offscreen document: Web Audio preset synthesis and custom Blob playback.

(function defineOffscreen(globalScope) {
  'use strict';
  const Muse = globalScope.Muse;
  if (!Muse) return;

  let audioContext = null;
  let currentElement = null;
  let currentObjectUrl = null;

  function getContext() {
    if (!audioContext) {
      const Ctor = globalScope.AudioContext || globalScope.webkitAudioContext;
      if (!Ctor) throw new Error('audio-context-unavailable');
      audioContext = new Ctor();
    }
    if (audioContext.state === 'suspended' && typeof audioContext.resume === 'function') {
      audioContext.resume().catch(() => {});
    }
    return audioContext;
  }

  function envelope(ctx, startAt, duration, peak) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    return gain;
  }

  function tone(ctx, freq, startAt, duration, peak, type) {
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, startAt);
    const gain = envelope(ctx, startAt, duration, peak);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.02);
    return osc;
  }

  const PRESETS = {
    'preset:soft-chime': (ctx, t, volume) => {
      tone(ctx, 880, t, 0.34, 0.28 * volume, 'sine');
      tone(ctx, 1318.5, t + 0.075, 0.42, 0.20 * volume, 'sine');
    },
    'preset:bright-bell': (ctx, t, volume) => {
      tone(ctx, 1568, t, 0.28, 0.22 * volume, 'triangle');
      tone(ctx, 2093, t + 0.03, 0.36, 0.16 * volume, 'triangle');
      tone(ctx, 1046.5, t + 0.12, 0.30, 0.12 * volume, 'sine');
    },
    'preset:low-pulse': (ctx, t, volume) => {
      tone(ctx, 392, t, 0.20, 0.26 * volume, 'sine');
      tone(ctx, 392, t + 0.26, 0.24, 0.22 * volume, 'sine');
    },
    'preset:alert': (ctx, t, volume) => {
      tone(ctx, 660, t, 0.16, 0.24 * volume, 'square');
      tone(ctx, 880, t + 0.18, 0.16, 0.22 * volume, 'square');
      tone(ctx, 660, t + 0.36, 0.22, 0.20 * volume, 'square');
    }
  };

  function playPreset(soundId, volume) {
    const ctx = getContext();
    const synth = PRESETS[soundId] || PRESETS['preset:soft-chime'];
    const startAt = ctx.currentTime + 0.02;
    synth(ctx, startAt, typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 0.7);
    return { ok: true, reason: 'ok', startedAt: Date.now() };
  }

  function stopCurrent() {
    if (currentElement) {
      try {
        currentElement.pause();
      } catch (err) { /* ignore */ }
      currentElement = null;
    }
    if (currentObjectUrl) {
      try {
        globalScope.URL.revokeObjectURL(currentObjectUrl);
      } catch (err) { /* ignore */ }
      currentObjectUrl = null;
    }
  }

  async function playCustom(soundId, volume) {
    const id = soundId.slice('custom:'.length);
    if (!Muse.audioStore) return { ok: false, reason: 'audio-store-unavailable' };
    let record;
    try {
      record = await Muse.audioStore.get(id);
    } catch (err) {
      return { ok: false, reason: 'audio-store-error' };
    }
    if (!record || !record.blob) return { ok: false, reason: 'custom-missing' };
    stopCurrent();
    const url = globalScope.URL.createObjectURL(record.blob);
    currentObjectUrl = url;
    const element = new globalScope.Audio(url);
    element.volume = typeof volume === 'number' ? Math.max(0, Math.min(1, volume)) : 0.7;
    element.preload = 'auto';
    currentElement = element;
    try {
      await element.play();
    } catch (err) {
      stopCurrent();
      return { ok: false, reason: 'play-rejected' };
    }
    return { ok: true, reason: 'ok', startedAt: Date.now() };
  }

  async function handlePlay(message) {
    const soundId = message.soundId || 'preset:soft-chime';
    const volume = typeof message.volume === 'number' ? message.volume : 0.7;
    if (soundId.indexOf('custom:') === 0) {
      return playCustom(soundId, volume);
    }
    try {
      return playPreset(soundId, volume);
    } catch (err) {
      return { ok: false, reason: err && err.message ? String(err.message) : 'synthesis-failed' };
    }
  }

  if (globalScope.chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || message.type !== Muse.constants.MSG.AUDIO_PLAY) return false;
      handlePlay(message).then((result) => {
        sendResponse(result);
      }, (err) => {
        sendResponse({ ok: false, reason: err && err.message ? String(err.message) : 'unknown' });
      });
      return true;
    });
  }

  Muse.offscreen = { PRESETS, handlePlay, playPreset, playCustom, stopCurrent };
})(typeof globalThis !== 'undefined' ? globalThis : this);
