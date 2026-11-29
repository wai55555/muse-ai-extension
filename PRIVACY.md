# Privacy Policy / プライバシーポリシー

Muse Notify (the "extension") is an unofficial browser extension that adds completion
notifications and a sidebar status view to muse.ai. This document explains what the
extension does with data.

## English

- **No data collection.** The extension does not collect, transmit, sell, or share personal
  data, conversation content, or usage analytics. There is no telemetry endpoint.
- **No conversation content leaves the page.** Content scripts read the page only to derive
  allow-listed values (conversation id, event id, message id, type, status, counts, hashes).
  Reply text, prompts, and titles are never sent to the background worker, notifications, or
  diagnostics. Diagnostics mask strings and identifiers (lengths or placeholders only).
- **Local storage only.** Settings, a deduplication journal, thread-name mappings, and
  optional custom notification sounds are stored locally in the browser
  (`chrome.storage` and IndexedDB). Nothing is synced to a server controlled by the author.
- **Network.** The extension makes no network requests except the browser loading the
  extension's own files, and `chrome.scripting` calls into the muse.ai page that is already
  open. It does not open WebSockets or reimplement muse.ai's private protocol.
- **Permissions.** `storage` (settings/journal), `scripting` (read the open muse.ai page),
  `alarms` (periodic rescan), `notifications` (desktop notifications), `offscreen` (play
  notification sounds), and host access to `https://muse.ai/*` only.
- **Third parties.** No third-party SDKs, analytics, ads, or remote code. Notification sounds
  are synthesized locally with Web Audio.
- **Removal.** Uninstalling the extension removes its local storage and IndexedDB data.

## 日本語（要約）

- 収集・送信・販売・共有は行いません。テレメトリ送信先はありません。
- 会話本文・プロンプト・タイトルはページ外（service worker／通知／診断）へ出しません。
  診断は文字列を長さや伏せ字にマスクします。
- 保存はブラウザ内のみ（`chrome.storage` と IndexedDB）。作者のサーバへ同期しません。
- 通信は拡張自身のファイル読み込みと、開いている muse.ai ページへの `chrome.scripting`
  呼び出しのみです。独自 WebSocket やプロトコル再実装は行いません。
- 権限は `storage` / `scripting` / `alarms` / `notifications` / `offscreen` と
  `https://muse.ai/*` のみです。
- 第三者 SDK・解析・広告・リモートコードはありません。通知音は Web Audio で端末内生成します。
- アンインストールでローカルデータは削除されます。

Contact: open an issue at <https://github.com/wai55555/muse-ai-extension/issues>.
