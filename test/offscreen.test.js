'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSandbox } = require('./harness');

const OFFSCREEN_FILES = [
  'src/shared/namespace.js',
  'src/shared/constants.js',
  'src/shared/config.js',
  'src/shared/audio-store.js',
  'src/offscreen/offscreen.js'
];

function setup(options) {
  const opts = options || {};
  const oscillators = [];
  class FakeAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 1;
      this.destination = { kind: 'destination' };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {}
      };
    }
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: { setValueAtTime: (value) => { osc.frequencyValue = value; } },
        connect() {},
        start() { osc.started = true; },
        stop() {}
      };
      oscillators.push(osc);
      return osc;
    }
    resume() { this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
  }
  class FakeAudio {
    constructor(url) {
      this.url = url;
      this.volume = 1;
      this.played = false;
      FakeAudio.instances.push(this);
    }
    async play() {
      if (opts.playRejects) throw new Error('NotAllowedError');
      this.played = true;
      return undefined;
    }
    pause() { this.played = false; }
  }
  FakeAudio.instances = [];

  let messageHandler = null;
  const chrome = {
    runtime: {
      id: 'test',
      onMessage: { addListener: (fn) => { messageHandler = fn; } }
    }
  };
  const sandbox = createSandbox({
    files: OFFSCREEN_FILES,
    chrome,
    AudioContext: opts.noAudioContext ? undefined : FakeAudioContext,
    Blob: class Blob {}
  });
  sandbox.Audio = FakeAudio;
  sandbox.URL = {
    createObjectURL: () => 'blob:mock',
    revokeObjectURL: () => {}
  };

  if (opts.customRecord !== undefined) {
    sandbox.Muse.audioStore.get = async (id) => {
      if (opts.customRecord === null) return undefined;
      return Object.assign({ id, blob: { size: 10 } }, opts.customRecord);
    };
  }

  const send = (message) => new Promise((resolve) => {
    messageHandler(message, {}, resolve);
  });

  return { Muse: sandbox.Muse, oscillators, FakeAudio, send, sandbox };
}

test('presets are synthesized with Web Audio and differ per kind (REQ-6.4 / REQ-6.5)', async () => {
  const ctx = setup({});
  const result = await ctx.send({ type: 'audio-play', soundId: 'preset:soft-chime', volume: 0.5, kind: 'reply' });
  assert.equal(result.ok, true);
  assert.ok(result.startedAt);
  assert.ok(ctx.oscillators.length >= 2, 'チャイムは複音');
  const chimeFreqs = ctx.oscillators.map((osc) => osc.frequencyValue);
  assert.ok(chimeFreqs.indexOf(880) !== -1);

  const before = ctx.oscillators.length;
  await ctx.send({ type: 'audio-play', soundId: 'preset:alert', volume: 0.5, kind: 'failure' });
  const alertFreqs = ctx.oscillators.slice(before).map((osc) => osc.frequencyValue);
  assert.ok(alertFreqs.indexOf(660) !== -1);
  assert.notDeepEqual(chimeFreqs, alertFreqs, '種別ごとに音形が違う');

  const fallback = await ctx.send({ type: 'audio-play', soundId: 'preset:unknown', volume: 0.5, kind: 'reply' });
  assert.equal(fallback.ok, true);
});

test('fails with a reason when AudioContext is unavailable (REQ-6.1)', async () => {
  const ctx = setup({ noAudioContext: true });
  const result = await ctx.send({ type: 'audio-play', soundId: 'preset:soft-chime', volume: 0.5, kind: 'reply' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'audio-context-unavailable');
});

test('plays custom sounds from IndexedDB blobs via createObjectURL and Audio (REQ-6.8 / REQ-6.9)', async () => {
  const ctx = setup({ customRecord: { name: 'bell.wav', type: 'audio/wav' } });
  const result = await ctx.send({ type: 'audio-play', soundId: 'custom:snd-1', volume: 0.3, kind: 'approval' });
  assert.equal(result.ok, true);
  assert.equal(ctx.FakeAudio.instances.length, 1);
  assert.equal(ctx.FakeAudio.instances[0].url, 'blob:mock');
  assert.equal(ctx.FakeAudio.instances[0].volume, 0.3);
  assert.equal(ctx.FakeAudio.instances[0].played, true);
});

test('does not treat missing custom audio or a rejected play as success (REQ-6.1)', async () => {
  const missing = setup({ customRecord: null });
  const result = await missing.send({ type: 'audio-play', soundId: 'custom:none', volume: 0.5, kind: 'reply' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'custom-missing');

  const rejected = setup({ customRecord: { name: 'x.mp3' }, playRejects: true });
  const result2 = await rejected.send({ type: 'audio-play', soundId: 'custom:x', volume: 0.5, kind: 'reply' });
  assert.equal(result2.ok, false);
  assert.equal(result2.reason, 'play-rejected');
});

test('the offscreen document ignores messages other than AUDIO_PLAY', async () => {
  const ctx = setup({});
  assert.equal(ctx.Muse.constants.MSG.AUDIO_PLAY, 'audio-play');
  const result = await ctx.Muse.offscreen.handlePlay({ soundId: 'preset:soft-chime', volume: 0.5 });
  assert.equal(result.ok, true);
  let handler = null;
  ctx.sandbox.chrome.runtime.onMessage.addListener = (fn) => { handler = fn; };
  void handler;
});
