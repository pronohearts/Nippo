# Nippo Web

ブラウザのみで動作する日報管理アプリです。  
画面は `日報入力` / `日報確認` / `集計分析` の3タブ構成です。

## 起動方法
1. `index.html` をブラウザで開く
2. 初回ロード時にローディングモーダルを表示し、データを読み込み
3. 読み込み順は `Google Sheets（有効時） -> LocalStorage（フォールバック）`

ビルド工程は不要です（静的ファイルのみ）。

## 画面仕様
### 1. 日報入力 (`register-tab`)
- 入力項目
  - 作業者（必須）
  - 今日の日付（必須）
  - 今日のタスク（複数行）
  - 今日の日次メタ情報: `進捗（日付単位）` / `所感` / `連絡事項`
  - 明日のタスク（複数行、日付は自動計算）
- 明日の日付は、今日の日付から `土日 + 日本の祝日` を除外して自動設定
- タスク行は追加・削除可能
- `明日のタスク` の実績工数は入力不可（保存時は `0`）
- `日報を更新` 実行時のバリデーション
  - 作業者・日付が未入力なら保存しない
  - 日次進捗（`順調` / `遅れ`）が未選択なら保存しない
  - タスク行は `プロジェクト名` と `作業内容` が両方必要
- 保存時の更新単位
  - 対象は「選択中の作業者 × 今日」と「同作業者 × 明日」
  - 対象範囲を再構成して保存（既存データを置き換え）
- 作業者は Cookie `nippo_worker` に1年間保存し、次回起動時に復元

### 2. 日報確認 (`view-tab`)
- フィルタ: 日付（必須）・作業者（`全員` 含む）
- テーブル表示: `id / date / worker / project / content / est / act / progress / remarks`
- 日報テキストを作業者単位で表示し、各ブロックから `日報をコピー` 可能

### 3. 集計分析 (`analysis-tab`)
- フィルタ
  - 期間（From/To）
  - 作業者（複数選択）
  - プロジェクト（複数選択）
- プロジェクト別に `予想工数` と `実績工数` を横棒グラフ表示（Chart.js）
- サマリー表示
  - 合計予想工数
  - 合計実績工数
  - 差分（`予想 - 実績`）

## 日報コピー形式
`日報入力`/`日報確認` どちらも同じ定型フォーマットでコピーします。

- 見出し: `【日報】YYYY/MM/DD 作業者名`
- `【作業結果】`: 当日の `act > 0` タスク
- `【作業予定】`: 当日の `est > 0` タスク
- `【明日のタスク】`: 明日の `est > 0` タスク
- `【状況/所感】`: 進捗（🟢順調 / 🟡遅れ / 未設定）、所感
- `【連絡事項】`
- `【WBS】`（現状は固定で `なし`）

## データ保存・同期
### LocalStorage
- タスク: `nippo_db`
- 日次メタ情報: `nippo_daily_meta`

### Google Sheets (`js/gsheets.js`)
- 同期設定: `SYNC_CONFIG`
  - `enabled`: 同期の有効/無効
  - `scriptUrl`: Apps Script Webアプリ URL
- 読み込み: `GET`（`loadFromGSheets`）
- 保存: `POST` `_action: "upsert"`
- 削除: `POST` `_action: "delete"`
- 通信モード: `no-cors`
- 対応カラム:
  - `id,date,worker,project,content,est,act,progress,remarks,dailyProgress,impression,contact,wbs`
- 互換読み込み:
  - 旧8列フォーマット（idなし）を読み込み可能
  - 日本語/英語ヘッダー名の両方をマッピング

## URLハッシュで初期タブ指定
- `index.html#register-tab`
- `index.html#view-tab`
- `index.html#analysis-tab`

例: `index.html#view-tab` で「日報確認」を初期表示。

## ファイル構成
- `index.html`: 画面構造
- `css/style.css`: スタイル
- `js/app.js`: UI制御、入力バリデーション、LocalStorage管理、コピー処理
- `js/gsheets.js`: Google Sheets 同期、レスポンス正規化
