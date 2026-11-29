# 実 Chrome での疎通確認（開発時のみ）

CI では実行しないが、実ブラウザでの読み込みと主要経路の確認手順を残す。
自動テストは fake DOM／fake chrome、こちらは実 Chrome の拡張 API と content script を通す。

## 前提

- Chrome 158 以降（`Extensions.loadUnpacked` を使うため `--enable-unsafe-extension-debugging` が必要）
- Chrome は `--load-extension` を CLI から受け付けない（`--disable-extensions-except is not allowed`）。
  そのため DevTools プロトコルの `Extensions.loadUnpacked` を使うか、
  `chrome://extensions` から手動で読み込む。
- 確認用の muse.ai 相当ページは `test/fixtures/muse-page.html`
  （`node tools/make_fixture_html.js` で再生成）。

## 手順（CDP を使う場合）

1. Chrome を起動する:

```
chrome.exe --headless=new --disable-gpu --no-first-run --no-default-browser-check ^
  --enable-unsafe-extension-debugging --remote-debugging-port=9345 ^
  --user-data-dir=C:\temp\muse-ext-smoke about:blank
```

2. DevTools プロトコルで拡張を読み込む（`/json/version` の `webSocketDebuggerUrl` へ接続）:

```json
{"id":1,"method":"Extensions.loadUnpacked","params":{"path":"C:\\github\\muse-ai-extension"}}
```

3. ページを開く。ネットワークに出さず fixture を使う場合は、ページターゲットで
   `Fetch.enable`（`urlPattern: https://muse.ai/*` / `resourceType: Document`）してから
   `Page.navigate` し、`Fetch.requestPaused` に対して `Fetch.fulfillRequest` で
   `test/fixtures/muse-page.html` を base64 で返す。

4. 確認する（`Runtime.evaluate`）:

| 確認 | 期待 |
|---|---|
| ポップアップ（`chrome-extension://<id>/src/popup/popup.html`） | `#status-line` に「muse.ai タブ n 件…」が出る（「状態を取得できませんでした」にならない） |
| content 注入 | `#muse-ext-style` が 1 つ、行に `data-muse-ext-conversation-id` が付く |
| 返信完了 | composer に有効な stop を追加→5 秒以上待って削除→SW の `notificationMap` に `muse:<tab>:reply:<msg>`、`playbackLog` に成功、行が `done-unread`、favicon が data URI、title に ● |
| しきい値未満 | 音・バルーンは出ないが、未読・サイドバー・favicon は通常どおり（REQ-2.6） |
| 承認（DOM フォールバック） | composer 内に拒否＋許可ボタンを持つカードを追加→`waiting` 通知＋`preset:bright-bell`、行が `waiting`。カード削除で通知クリア・`idle` 復帰 |
| health | muse.ai のログアウトページ等では `selector-missing` として popup とバッジ「!」に出る（黙って鳴らない状態を作らない） |

5. 終了は browser ターゲットへ `Browser.close`。

## 実測結果（2026-11-28 / Chrome 158.0.8127.37 / headless=new）

- 拡張の読み込み: 成功（拡張 ID 発行、service worker 起動、`Muse.core.runtime.memory.initialized = true`）
- popup: 「muse.ai タブ 1 件　稼働中 0 / 承認待ち 0 / 未読 n」を表示、種別タブ 4 と設定パネルを描画
- 返信完了（生成 8 秒 > しきい値 5 秒）:
  - 通知 `muse:<tabId>:reply:m1` を作成
  - 音 `preset:soft-chime` 再生成功（offscreen）
  - 未読 1、サイドバー行 `done-unread`、favicon 差し替え、title 前置
- しきい値未満（生成 3 秒、しきい値を明示設定した場合）: 音・バルーンなし。
  未読 1・`done-unread`・favicon は通常どおり（仕様どおり）
- **既定しきい値 0（）**: 生成 2 秒の返信でも通知 `muse:<tabId>:reply:m1`、音
  `preset:soft-chime` 成功、未読 1、`done-unread` を確認
- 承認カード（拒否＋許可）:
  - RPC は `no-fiber` で失敗→`route: dom` に切替
  - DOM フォールバックで `dom:card:<hash>` を検出し通知＋`preset:bright-bell` 再生成功
  - サイドバー行 `waiting`、解消（カード削除）で通知クリア・`idle` 復帰
- ログアウト状態の muse.ai: `selector-missing` を health に記録し、ポップアップ／バッジ「!」に表示

## 孤児化からの自己回復（）

拡張を再読み込みして content script を孤児化させた状態で、SW のスキャンを 1 回実行すると:

- `PING` 失敗 → `chrome.scripting.executeScript({ files: <manifest の content_scripts[0].js> })` で再注入
- 再注入後に `PING` し直し、スナップショットが返れば health を `ok` に戻す
- **タブのリロードはしない**（入力中の文章を失わない）
- 再注入は 60 秒に 1 回まで。回復しなければ `tab-gone` としてバッジ「!」／popup に表示

実測（Chrome 158 / v1.0.0）: 拡張の再読み込み後も `reinjectAt` が記録され、health は `ok`、
スナップショット 1 件、サイドバー行の描画が復帰した。popup は `v1.0.0` を表示し、
`build.settingsSchema = 2` / `replyThreshold = 0` / `capabilities` に再注入・既定 0・失敗コード
リセットが並ぶことを確認。

## ビルド識別（v1.0.0〜）

診断出力に次を含める。古いビルドが動いている場合はここで判別できる。

- `version`: マニフェストのバージョン（例 `1.0.0`。セマンティックバージョンはマスクしない）
- `build.settingsSchema`: 設定スキーマ（2 以上で新既定しきい値 0）
- `build.capabilities`: `reinject-content-script` / `threshold-default-zero` / `failure-code-reset`

また、popup を開いた時点で health に異常（`tab-gone` 等）があれば、**自動で 1 回だけ再照会**し、
孤児化した content script の再注入を試みる。

## この確認で見つけて直した不具合

- `popup-get-state` の応答に `ok: true` が無く、ポップアップが常に
  「状態を取得できませんでした」と表示していた。SW 側に `ok` を追加し、
  popup 側も状態の実体があれば表示するよう防御的にした。
  併せてテストのモックが `ok` を付け足していたため不具合を検出できなかった点を改め、
  実応答形のまま検証する回帰テストにした。
