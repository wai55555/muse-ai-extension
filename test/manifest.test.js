'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ROOT } = require('./harness');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

function exists(relative) {
  return fs.existsSync(path.join(ROOT, relative));
}

function walkJs(dir, out) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return out;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(rel, out);
    else if (entry.name.endsWith('.js')) out.push(rel);
  }
  return out;
}

test('manifest permissions match the specification exactly (REQ-1.4 / REQ-10.2)', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.slice().sort(), ['alarms', 'notifications', 'offscreen', 'scripting', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['https://muse.ai/*']);
  for (const forbidden of ['tabs', 'unlimitedStorage', 'debugger', 'webRequest', 'cookies', 'activeTab', 'history', 'clipboardWrite']) {
    assert.equal(manifest.permissions.includes(forbidden), false, `${forbidden} を要求してはならない`);
  }
  assert.equal(manifest.optional_host_permissions, undefined, 'U-17 の叩き台は常時付与');
});

test('the content script runs only on muse.ai at document_idle (REQ-1.1)', () => {
  assert.equal(manifest.content_scripts.length, 1);
  const entry = manifest.content_scripts[0];
  assert.deepEqual(entry.matches, ['https://muse.ai/*']);
  assert.equal(entry.run_at, 'document_idle');
  assert.equal(entry.all_frames, undefined);
  const selectorIndex = entry.js.indexOf('src/shared/selectors.js');
  const contentIndex = entry.js.indexOf('src/content/content.js');
  assert.ok(selectorIndex >= 0 && contentIndex > selectorIndex);
  for (const file of entry.js) assert.ok(exists(file), `${file} が存在しない`);
});

test('all files referenced by the manifest exist', () => {
  assert.ok(exists(manifest.background.service_worker));
  assert.ok(exists(manifest.action.default_popup));
  for (const size of Object.keys(manifest.icons)) assert.ok(exists(manifest.icons[size]));
  for (const size of Object.keys(manifest.action.default_icon)) assert.ok(exists(manifest.action.default_icon[size]));
  assert.ok(manifest.commands && manifest.commands['toggle-mute'], 'U-18 の叩き台どおりショートカットを持つ');
});

test('offscreen is used only for AUDIO_PLAYBACK (REQ-6.1)', () => {
  const audio = fs.readFileSync(path.join(ROOT, 'src/background/audio.js'), 'utf8');
  assert.ok(audio.includes("reasons: ['AUDIO_PLAYBACK']"));
  assert.equal(audio.includes("'BLOBS'"), false);
  assert.equal(audio.includes("'DOM_PARSER'"), false);
  const content = fs.readFileSync(path.join(ROOT, 'src/content/content.js'), 'utf8');
  assert.equal(/new\s+Audio\s*\(/.test(content), false);
  assert.equal(/AudioContext/.test(content), false);
});

test('read-only boundary: no mutating RPC names in the source (REQ-0.5)', () => {
  const files = walkJs('src', []);
  const forbidden = [
    'egress.approval.decide',
    'egress.permissions',
    'allow_always',
    'tabs.reload'
  ];
  for (const file of files) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const token of forbidden) {
      assert.equal(code.includes(token), false, `${file} に ${token} が含まれる`);
    }
  }
});

test('contains no exfiltration, telemetry, or external URLs (REQ-0.7 / REQ-0.11 / REQ-8.9)', () => {
  const files = walkJs('src', []);
  for (const file of files) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.equal(/\bfetch\s*\(/.test(code), false, `${file} が fetch を使っている`);
    assert.equal(/XMLHttpRequest/.test(code), false, `${file} が XHR を使っている`);
    assert.equal(/WebSocket/.test(code), false, `${file} が WebSocket を使っている`);
    assert.equal(/sendBeacon/.test(code), false, `${file} が sendBeacon を使っている`);
    const remote = code.match(/https?:\/\/[A-Za-z0-9.-]+/g) || [];
    for (const url of remote) {
      const allowed = url === 'https://muse.ai' || url.indexOf('http://www.w3.org') === 0
        || url.indexOf('https://www.w3.org') === 0;
      assert.ok(allowed, `${file} に外部 URL ${url} がある`);
    }
  }
});

test('every JS file parses as a classic script', () => {
  for (const file of walkJs('src', [])) {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.doesNotThrow(() => new vm.Script(code, { filename: file }), `${file} が構文エラー`);
    assert.equal(/^\s*import\s+/m.test(code), false, `${file} が ESM import を持つ（classic script で動かない）`);
    assert.equal(/^\s*export\s+/m.test(code), false, `${file} が ESM export を持つ`);
  }
});

test('contains no inline scripts (CSP compliant)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/popup/popup.html'), 'utf8')
    + fs.readFileSync(path.join(ROOT, 'src/offscreen/offscreen.html'), 'utf8');
  assert.equal(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/.test(html), false);
  assert.equal(/onclick=/.test(html), false);
});

test('every element id used by popup.js exists in the HTML', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/popup/popup.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'src/popup/popup.js'), 'utf8');
  const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g)).map((match) => match[1]));
  const referenced = new Set(Array.from(js.matchAll(/\$\('([^']+)'\)/g)).map((match) => match[1]));
  assert.ok(referenced.size > 10);
  const dynamicIds = ['test-note'];
  for (const id of referenced) {
    if (dynamicIds.indexOf(id) !== -1) {
      assert.ok(js.includes("id: '" + id + "'"), `動的生成の #${id} が popup.js に無い`);
      continue;
    }
    assert.ok(ids.has(id), `popup.js が参照する #${id} が popup.html に無い`);
  }
  const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g)).map((match) => match[1]);
  for (const required of ['../shared/namespace.js', '../shared/constants.js', '../shared/settings.js', '../shared/audio-store.js', 'popup.js']) {
    assert.ok(scripts.indexOf(required) !== -1, `${required} が読み込まれていない`);
  }
});

test('the offscreen HTML loads the shared modules and offscreen.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/offscreen/offscreen.html'), 'utf8');
  const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g)).map((match) => match[1]);
  for (const required of ['../shared/namespace.js', '../shared/constants.js', '../shared/audio-store.js', 'offscreen.js']) {
    assert.ok(scripts.indexOf(required) !== -1, `${required} が読み込まれていない`);
  }
  for (const src of scripts) {
    assert.ok(exists(path.join('src/offscreen', src)), `${src} が存在しない`);
  }
});

test('the content-script shared modules exist in the correct order', () => {
  const entry = manifest.content_scripts[0];
  const requiredOrder = [
    'src/shared/namespace.js',
    'src/shared/constants.js',
    'src/shared/config.js',
    'src/shared/selectors.js',
    'src/shared/settings.js',
    'src/shared/i18n.js',
    'src/shared/state-machine.js',
    'src/shared/masking.js',
    'src/shared/dom-utils.js',
    'src/content/content.js'
  ];
  assert.deepEqual(entry.js, requiredOrder);
});

test('manifest strings are localized for English and Japanese (_locales)', () => {
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.name, '__MSG_extName__');
  assert.equal(manifest.short_name, '__MSG_extShortName__');
  assert.equal(manifest.description, '__MSG_extDescription__');
  assert.equal(manifest.action.default_title, '__MSG_actionTitle__');
  assert.equal(manifest.commands['toggle-mute'].description, '__MSG_commandToggleMute__');

  const fields = [
    manifest.name,
    manifest.short_name,
    manifest.description,
    manifest.action.default_title,
    manifest.commands['toggle-mute'].description
  ];
  const messagesByLocale = {};
  for (const locale of ['en', 'ja']) {
    const file = path.join(ROOT, '_locales', locale, 'messages.json');
    assert.ok(fs.existsSync(file), `${locale}/messages.json exists`);
    const messages = JSON.parse(fs.readFileSync(file, 'utf8'));
    messagesByLocale[locale] = messages;
    const resolve = (value) => value.replace(/__MSG_([A-Za-z0-9_@]+)__/g, (match, key) => {
      const entry = messages[key] || messages[Object.keys(messages).find((name) => name.toLowerCase() === key.toLowerCase())];
      return entry ? entry.message : match;
    });
    for (const field of fields) {
      const resolved = resolve(field);
      assert.equal(resolved.indexOf('__MSG_'), -1, `${locale}: unresolved placeholder in ${field}`);
      assert.ok(resolved.length > 0);
    }
    const name = resolve(manifest.name);
    const description = resolve(manifest.description);
    assert.ok(name.length <= 45, `${locale}: name within the store limit`);
    assert.ok(description.length <= 132, `${locale}: description within 132 characters`);
  }
  assert.match(messagesByLocale.ja.extDescription.message, /[ぁ-んァ-ヶ一-龠]/, 'Japanese description is Japanese');
  assert.match(messagesByLocale.en.extDescription.message, /^Unofficial muse\.ai helper/, 'English description present');
  assert.match(messagesByLocale.ja.extName.message, /非公式/);
});
