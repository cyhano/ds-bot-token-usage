# DeepSeek Harness 向け DS-Bot Token 使用量プラグイン

[简体中文](README.md) | [English](README.en.md) | 日本語 | [한국어](README.ko.md) | [Français](README.fr.md)

[DS-Bot](https://github.com/Fei-Craft/DS-Bot) から Token 使用量の台帳と使用量ページを切り出し、独立した DSH Web プラグインにしたものです。DS Bot を読み込まず、依存もしません。

![Token 使用量ダッシュボード](docs/screenshot.png)

## 機能

- サイドバーの **Token usage**（中国語 UI では **Token 用量**）から、メインカラムに全幅のダッシュボードを開きます。
- DSH の Session ログから時間単位の Token 台帳を再構築し、`$DSH_HOME/token-usage/usage.sqlite` に保存します。
- Session ログに残らないモデル呼び出し（セッションタイトル、コンパクション、ハンドオフ、その他の補助呼び出し）をリアルタイムに計測します。
- 期間は 1 日（今日をブラウザのタイムゾーンで 1 時間ごとに集計し、昨日の同じ経過時間と比較）、7 日、30 日、12 週、12 か月、カスタム範囲。
- モデル別に積み上げた Token 推移、キャッシュヒット率、出力 Token、呼び出し回数、前期間比。
- 概要ではモデルをランキング表示し、Token 推移はモデル別に積み上げます。凡例やモデル行をクリックするとドリルダウン（割合リング、Token 種別内訳、用途、年間アクティビティヒートマップ）が開きます。モデルのドリルダウンにはそのモデルを使ったセッションが表示されます。
- セッションの色凡例、ブラウザの localStorage に保存されるモデル色エディター。
- セッションまたはモデルをクリックすると、割合リング、Token 種別内訳、用途一覧、アクティビティヒートマップを含むドリルダウンが開き、すべての使用量へ戻れます。
- キーボードとスクリーンリーダーへの対応：チャートのバーはフォーカス可能で完全な Token 内訳ラベルを持ち、ヒートマップは視覚的に隠された日別テーブルを提供します。
- DSH のロケールとライト/ダークテーマのトークンに従う簡体字中国語・英語 UI。

## データモデル

課金対象のモデル呼び出し 1 回が 1 行で、Session、プロバイダー、モデル、用途種別、15 分の時間枠をキーにします。Token 数は `input`、`cacheRead`、`cacheWrite`、`output`、`calls` です。DS-Bot と同様にキャッシュ書き込みは入力として表示します。ある Session に紐づく使用量はその Session のタイトル（未設定なら短い id）を表示します。どの Session にも属さない補助呼び出しは **その他** に表示されます。

台帳は Session ログから導出されます。データベースを削除しても安全です。次のスキャンで DSH の Session ログから再構築され、失われるのは削除前にリアルタイム計測した呼び出しだけです。

## 設定

プラグイン行 `ds-bot-token-usage` は `config` の下で次の任意キーを指定できます：

| キー | 既定値 | 意味 |
| --- | --- | --- |
| `usageViewWaitMs` | `2000` | ビューリクエストが進行中のスキャンを待ち、その後は現在のデータで応答するまでの時間。 |
| `usageRescanAfterMs` | `5000` | ビューリクエストがきっかけで実行されるスキャンの最小間隔。 |
| `usageScanParallel` | CPU に応じて 4〜8 | スキャン中の Session 読み込みの並列数。 |
| `usageScanTimeoutMs` | `180000` | 1 回のスキャンの時間予算。 |
| `usageScanSliceMs` | `12` | Session 読み込みの間でイベントループに譲るスライス。 |

プラグインは行の設定からキーを読み取り、スキーマを宣言しません。特定のマシンを調整する場合を除き、省略してください。

## HTTP インターフェース

`GET api/token-usage/view?timeZone=<IANA zone>` は集約済みのビューを JSON で返します。このルートは DSH の `webServer` に登録されるため DSH の認証を継承し、オーナー主体のみがアクセスできます。認証情報を読み取らず、外部にもデータを送信しません。

## インストール

### npm から

公開パッケージを DSH profile にインストールします（例は `web` profile）：

```sh
dsh plugin --profile web add ds-bot-token-usage
```

または Web UI で **Plugins → Add plugin** を開き、npm パッケージを選んで確認します。プラグイン行の名前は `ds-bot-token-usage` です。

プラグインが即時に読み込まれない場合は DSH を再起動してください。その後、サイドバーの **Token usage**（Token 用量）を開きます。

### ローカル checkout から

開発や、未公開のコミットを動かすのに便利です：

```sh
git clone https://github.com/cyhano/ds-bot-token-usage.git
cd ds-bot-token-usage
npm install
npm run build
```

その後、このディレクトリを **Plugins → Add plugin** に追加するか、絶対パスを DSH プラグインマネージャーに渡します。コミット済みの `client.js` は最新なので、`npm run build` は `src/client` を編集した後だけ必要です。

### 要件と注意

- DeepSeek Harness 0.3 / 0.4 系の `0.3.0-rc.4` 以降（`engines.dsh`: `^0.3.0-rc.4 || ^0.4.0-rc.1`）。
- 使用量データは `$DSH_HOME/token-usage/usage.sqlite` に保存され、必要に応じて DSH の Session ログから再構築されます。プラグインを外してもデータディレクトリは残ります。
- パネルは DSH 自身の認証ルート `GET api/token-usage/view` でデータを読みます。追加のポートやサービスは開きません。

## 開発

```sh
npm run typecheck
npm run lint
npm run build:check
npm test
```

`client.js` は `scripts/build-client.mjs` によって `src/client` から生成されコミットされます。そのため、linked インストールではビルド手順は不要です。

## 帰属

DS Bot（Apache-2.0）を元にしています。詳細は [NOTICE](NOTICE) と [LICENSE](LICENSE) を参照してください。

## 検証

- `npm run check`：ホストモジュールの TypeScript checkJs、ESLint、バンドルの最新性、29 件の node:test ケース（集計、SQLite 台帳の時間枠とマイグレーション、増分スキャンと確定、fork のタイトル消去、補助呼び出しのリアルタイム計測、ビュー集約、HTTP ルート、辞書の一致、用途ラベル）。
- 実行中の DSH インスタンス（`http://127.0.0.1:3080`）：linked profile bundle としてインストールし、実ブラウザで中国語/英語、ライト/ダーク、1440/1024/390 px、期間、カスタム範囲、ホバーツールチップ、モデル色エディター、セッション/モデルのドリルダウンを確認し、コンソールエラーはありませんでした。
- クロスチェック：SQLite の `calls` テーブルは、最近の Session ログを各 Session の同期済みウォーターマークまで独立に集計した結果と一致しました。

## 掲載の許諾

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
