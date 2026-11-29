# Phase 0 プローブ計画（実機での確定手順）

仕様書 §9 の P-0〜P-16 を実機（実 muse.ai、ログイン済み）で実行し、`src/shared/config.js`
と `src/shared/selectors.js` の「仮」を確定するための手順書。実装は Phase 0 の結果に
よらず動くが、数値・方式は本手順の結果で置き換える。

## 準備

1. `chrome://extensions` で「デベロッパーモード」を有効にし、「パッケージ化されていない
   拡張を読み込む」で本リポジトリのルート（`manifest.json` があるディレクトリ）を指定する。
2. `https://muse.ai/` にログインしたタブを 1 つ以上開く。
3. 拡張の Service Worker のコンソール（`chrome://extensions` → 対象拡張 → `service worker`）
   を開く。診断は popup の「診断情報をコピー」と「Phase 0 プローブ」で取得できる。
4. 記録するのは **イベント名・キー一覧・列挙値・所要時間** までとする。返信本文・
   プロンプト・会話名・ID の実値は記録しない（仕様 §9 / §8.3 のマスキング規則）。
   プローブ結果は `Muse.masking` を通した形で表示される（文字列は長さのみ）。

## プローブの実行方法

- popup →「Phase 0 プローブ」: アクティブな muse.ai タブで次を 1 回ずつ実行し、値を伏せた
  レポートを表示する（送信はしない）。
  - `probe-provider`: Provider の接続状態・`gatewayUrl` の有無・`vmName` の有無・
    利用可能なメソッド名・購読済みイベント名
  - `probe-events`: `approvals.snapshot` / `task.status` の購読成否
  - `approvals`: `egress.approvals` の応答キー一覧・pending 件数・二重掲載の有無
  - `tasks`: タスク一覧 RPC の候補名のうち応答したもの・正規化した状態値
  - `bridge-approvals`: React Query キャッシュ経路の pending 件数・クエリ件数
  - `stamp-created-at`: fiber から `createdAt` を掘れたメッセージ数
- SW コンソールから直接確かめる場合:

```js
// 例: RPC の状態と直近のスナップショットを確認する
await Muse.core.runtime.scan('manual');
Muse.core.runtime.memory.rpcState;      // 経路・接続状態・タスク RPC 名
Muse.core.runtime.probePhase0();        // マスキング済みレポート
```

- DOM 側の値（有効な stop 件数、テキスト安定、メディア ready）は content script が
  スナップショットとして送っている。SW コンソールで
  `Muse.core.runtime.memory.tabSnapshots` を見ると、許可リスト済みフィールドだけが入っている。

---

## P-0（最優先）: 裏タブ（hidden／遮蔽）での検出

**目的**: 通知の主用途は裏タブ。DOM 方式と RPC 方式の双方で、裏タブでも完了が観測できるか。

**手順**
1. muse.ai のタブを 2 つ開く。片方（A）で長い生成を開始し、もう片方（B）を前面にする。
2. A が hidden のまま完了するのを待ち、`Muse.core.runtime.memory.tabSnapshots` の A の
   `messages.textStableMs` / `stopActive` / `media.readyAll` が更新されるかを見る。
3. 同時に、B のタブで `approvals.snapshot` が届くか（`rpcState.subscribed` と
   `suppressLog` / `rpcApprovals`）を確認する。
4. hidden 時に `innerText` が空になるかを、DevTools の Elements で A を選び
   `$0.innerText` と `$0.textContent` を比較して確認する。

**記録**: hidden 中の更新有無（DOM / RPC）、`innerText` の空有無、完了検出までの遅延。
**確定する設計**: §1.5 の既知の制限の要否、`config.reply` の静穏値、DOM 方式の限界の明記。
**反映先**: `config.driving`, `config.reply`, `config.visual`、README の「既知の制限」。

## P-1: `task.status` / `agent.status` / `activity.updated` の形

**手順**: popup のプローブで `probe-events` を実行し、その後 SW コンソールで
`window.__museExtPush`（MAIN world ではなくページ側）ではなく、プローブ結果の
`pushEvents` と `tasks` を見る。イベント発火時に wake が来るかは、
`Muse.core.runtime.memory.rpcState[tabId].reason` が `push` になることで確認できる。

**記録**: 購読できたイベント名、`tasks` の応答キー、終端状態の実値（completed / failed /
errored / cancelled / canceled）、activity の表現。
**確定する設計**: 背景作業の完了検出（§3.3）、`config.rpc.pushEvents` への追加、
`config.rpc.taskRequestCandidates` の確定。
**反映先**: `config.rpc`, `config.approval.backgroundQuietMs`。

## P-2: 返信完了の push イベント（`delta.message_done` 等）

**手順**: `probe-events` の後、生成を 1 回行い、`config.rpc.messageDoneEvents` のイベントが
wake として届くかを `Muse.core.runtime.memory` の `rpcState`（reason=push の回数）で見る。
購読開始時の再送バンドル（replay）に終端状態が含まれるかも、購読直後の wake 回数で確認する。

**記録**: イベント名の有無、replay の有無、ペイロードのキー一覧（値は記録しない）。
**確定する設計**: DOM 方式との併用／置換の可否（v1 の正式解は DOM 方式のまま）。
**反映先**: `config.rpc.messageDoneEvents`（採用時のみ）。

## P-3: 背景タスク一覧 RPC の有無

**手順**: プローブの `tasks` 結果の `request` と `tasks` を見る。応答が無い場合は
`config.rpc.taskRequestCandidates` に実測名を追加して再実行する。

**記録**: 応答した RPC 名、応答キー、状態値の列挙、全セッション分が取れるか。
**確定する設計**: §3.3 の主経路、§3.12 の縮小案の要否（取れない範囲は popup に「対象外」）。
**反映先**: `config.rpc.taskRequestCandidates`, `config.approval`。

## P-4: 承認 RPC の応答形式

**手順**: プローブの `approvals` 結果の `responseKeys` / `lists` / `doubleListed` /
`pending[].type` を見る。`payload.type` の実形と出現頻度は、承認が出た状態で
`Muse.core.runtime.memory.journal.sessions.__approvals__.pendingApprovals` を見る。

**記録**: pending 集合の在処（`pending_approvals` / `pending` 等）、二重掲載の有無、
`payload.type` の実値一覧、`request_expires_at_ms` の有無。
**確定する設計**: §3.1 の読み取り、`Muse.approvalTypeLabels` の追加、U-25（文面のみか音もか）。
**反映先**: `src/main-world/provider-rpc.js` の `normalizeApprovals`、`src/shared/selectors.js`。

## P-5: 承認の第 2 経路（bridge）の安定性

**手順**: プローブの `bridge-approvals` の `pending` 件数と、`approvals` の件数を比較する。
`queryCount` が極端に大きい場合は走査コストを記録する。

**記録**: 両経路の一致／不一致、取得コスト、React Query のフィールド名。
**確定する設計**: `config.rpc.bridgeRouteEnabled` の採否（既定 false）。
**反映先**: `config.rpc.bridgeRouteEnabled`, `docs/decisions.md` の U 項目。

## P-6: 有効な stop ボタンの判定とストリーミング属性の例外

**手順**: 生成中とアイドル時で、`document.querySelectorAll('[data-testid="hatch-composer-stop-button"]')`
の件数と、各要素の `disabled` / `aria-disabled` / `inert` / `aria-hidden` / `hidden` を記録する。
選択肢ボタン付きメッセージで完了後も残るストリーミング属性の実形も記録する。

**記録**: アイドル時の残留の仕方、有効判定に必要な条件、属性名。
**確定する設計**: `dom.countActiveStops` の条件、§3.6 の補助信号の扱い。
**反映先**: `src/shared/dom-utils.js`（`countActiveStops`）、`src/shared/selectors.js`。

## P-7: fiber からの `createdAt`

**手順**: プローブの `stamp-created-at` の `found` / `stamped` を見る。

**記録**: 取得できた件数、プロパティ名、値の形式（ms / 秒 / ISO 文字列）。
**確定する設計**: 新規返信と履歴再描画の見分け、応答時間の算出（v1 では補助）。
**反映先**: `src/main-world/provider-rpc.js`（`stampCreatedAt`）、`src/content/content.js`。

## P-8: サイドバー行の状態取得と同一性学習

**手順**: サイドバーを開いた状態で、行をクリックして会話を切り替え、1 秒以上待つ。
`chrome.storage.local.get('threadNameMap')` で学習結果を確認する。同名行を作り、
非アクティブ行に表示が出ないこと（`data-muse-ext-ambiguous="1"`）を確認する。

**記録**: 学習の成否、ペイン側の識別子属性の有無、同名行の扱い。
**確定する設計**: §4.1 / REQ-4.2 の確定条件、`config.sidebar.nameLearningHoldMs`。
**反映先**: `config.sidebar`, `src/shared/selectors.js`（`paneThreadIdSelector`）。

## P-9: ロケール依存・セレクタの実形

**手順**: プローブ（「Phase 0 プローブ」）の `dom.selectorCounts` と `dom.messageStats` を見る。
日本語 UI に切り替えて、`[aria-label="Chat messages"]` が一致するか、承認ボタンの文言
（許可／拒否／常に許可 等）が一致するかを確認する。生成中にも実行し、`stopButtons` の件数を確認する。

**実測（2026-11-28 / 日本語 UI）**:
- `[aria-label="Chat messages"]` = **0 件**、`[role="log"]` = **0 件**
- `[data-message-item]` = **23 件**（`stamp-created-at` の `messages` と一致）
- `thread rows` = 50、`status pill` あり、`bridge-approvals` は成功（queryCount 69）

→ アンカーとログのセレクタは実ページで成立しない。**フォールバックを実装済み**:
`selectors.chatAnchorCandidates`（`[aria-label]` → `[role="log"]` → `[data-message-item]`）と
`selectors.messageLogCandidates`、および `[data-message-item]` の共通祖先をスコープにする
`dom.resolveMessageScope`。health も「メッセージが取れていれば ok」に変更した。

**残る確認**: `messageStats`（`withRole` / `user` / `assistant` / `withId`）で
`data-message-role` / `data-message-id` の実形を確認する。`assistant` が 0 の場合は
role 属性の実名を記録し、`selectors.messageRoleAttr` を確定する。

**実測（続き）**: `bridge_approvals` は `ok: true` / `queryCount: 69` で pending を読めた。
Provider 面（fiber からの HatchRpcProvider）は anchor 不在のため取れない。
→ ** bridge 経路を承認のフォールバック主経路に昇格**（Provider 不可のとき bridge が
読めれば `route: bridge` として承認を検出し、検出異常にしない）。返信完了は DOM 方式で動く。

**記録**: 一致／不一致のセレクタ、ボタン文言の実値、`messageStats` の数値。
**確定する設計**: `selectors.js` の候補配列・`selectorPatterns` の語彙追加、bridge 経路の採否（P-5）。
**反映先**: `src/shared/selectors.js`, `src/shared/dom-utils.js`, `src/background/core.js`。

## P-10: favicon / title の競合とフォアグラウンド判定

**手順**: 完了時に favicon が差し替わり、タブを見ると元に戻るかを確認する。muse.ai 側が
favicon を書き換えないか、head の監視で競合しないかを見る。ウィンドウを非フォーカスに
した状態で通知が出るか（前面抑制が効かないこと）も確認する。

**記録**: 競合の有無、復元の成否、`visibilityState` / `hasFocus` の実挙動。
**確定する設計**: `config.visual` の方式、§5.5 の二重化。
**反映先**: `config.visual`, `src/content/content.js`（`applyVisualFlag`）。

## P-11: メディアの ready 条件・寸法下限・安定時間

**手順**: 画像生成と動画生成を 1 回ずつ行い、`video.readyState`、`img.complete`、
`naturalWidth/Height` の推移と、完了後もプレビュー寸法のままかを記録する。

**記録**: 実測の下限値、完了までの時間、プレビュー寸法の問題の有無。
**確定する設計**: `config.media`（下限・安定時間・猶予）。
**反映先**: `config.media`, `src/shared/dom-utils.js`（`mediaReady`）。

## P-12: タブ破棄・凍結時に push が届く範囲

**手順**: Memory Saver を有効にして muse.ai タブを放置し、破棄後に wake が届くかを見る。
`chrome://discards` で状態を確認する。

**記録**: 破棄後に検出できるか、必要なら `autoDiscardable:false` の要否。
**確定する設計**: `config.driving.preventDiscard` を true にするか（reload はしない）。
**反映先**: `config.driving.preventDiscard`。

## P-13: 駆動間隔の実測

**手順**: `config.driving.contentPollMs`（仮 3000）と `alarmScanMinutes`（仮 0.5）で運用し、
完了検出までの遅延と、SW の起動回数・CPU を計測する。`chrome://serviceworker-internals`
と拡張のタスクマネージャで確認する。

**記録**: 検出遅延の中央値・最大、常時コスト、アイドル時の RPC 回数。
**確定する設計**: 3 秒 / 30 秒の妥当性、必要なら push 購読の追加。
**反映先**: `config.driving`。

## P-14: 失敗系の持続確定時間と照合の発火条件

**手順**: クォータ枯渇・拒否・種別不一致を意図的に起こし（または既知の応答で再現し）、
`memory.suppressLog` と通知の時刻差を記録する。返信本文に「上限」等の語を含む応答で
誤爆しないことも確認する（`dom.classifyFailure` のスコープ）。

**記録**: 実際の表示から確定までの時間、誤爆の有無。
**確定する設計**: `config.failure` の各持続時間。
**反映先**: `config.failure`。

## P-15: テキスト安定の閾値と誤爆

**手順**: 中間メッセージが長時間不変のまま作業が続くケースを観測し、
`messages.textStableMs` と `stopActive` の推移を記録する。

**記録**: 中間メッセージの不変時間、stop が残り続けた時間、空バブルの有無。
**確定する設計**: `config.reply.textStableStartedMs`（仮 1200）と AND 条件の妥当性。
なお生成時間しきい値の既定は、ユーザー決定により **0（通知オン）** とした。P-15 の実測で
「短い返信がうるさい」等の根拠が得られた場合のみ、既定値を上げる再検討を行う。
**反映先**: `config.reply`, `config.thresholds`。

## P-16: 背景・スケジュール由来の返信の扱い

**手順**: スケジュール／背景作業で、開いているチャットに返信が到着する状況を作り、
`runArmed` が DOM 経路で成立するか、種別帰属が reply か background かを記録する。

**記録**: arming の成否、pill の表示、帰属の実形。
**確定する設計**: §3.2 と §3.3 の帰属ルール、`prevUser` 条件を採らない方針の確認。
**反映先**: `src/background/core.js`（`handleSnapshot` の背景検出）、`config.approval`。

---

## 記録テンプレート

```
P-XX:
  実施日:
  環境: Chrome x.y / OS / muse.ai のロケール
  手順:
  観測（イベント名・キー名・列挙値・時間のみ）:
  判定:
  反映したファイルと値:
```

## プローブ後の作業

1. 反映先のファイルを更新する（`config.js` / `selectors.js` / `provider-rpc.js` の正規化）。
2. `npm test` を実行し、フィクスチャ（`test/fixtures/muse-dom.js`）も実測に合わせて更新する。
3. `docs/decisions.md` の該当 U 項目を「確定」に変更し、根拠（P 番号）を書く。
4. `docs/manual-tests.md` の該当行に実機での結果を記録する。
