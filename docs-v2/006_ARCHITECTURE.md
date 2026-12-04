---
title: 401 4+1 Viewアーキテクチャ
outline: deep
---

<a id="📐-006-4-1-viewアーキテクチャ"></a>

# 📐 401 4+1 Viewアーキテクチャ

<figure class="chapter-opener">
<img src="/screens/chapter-openers/401.webp" alt="買い物リストをPCとiPhoneで送り合うシナリオを論理・開発・プロセス・物理の4ビューで示す" width="1400" height="846">
</figure>

<p class="lead-text">
4+1 View Model・システム全体俯瞰図
</p>

<p class="version-info">
設計書 v1.13 / 2026-12-04
</p>

---

## 1 4+1 View Model について

このドキュメントは、俺の付箋を「ユーザーが見る機能」「裏で動く処理」「開発者が保守するコード」「実際に置かれる場所」「代表的な使い方」の5つの視点で整理します。
一般的なアーキテクチャ用語を説明することよりも、PC / iPhone / Google Drive / Vercel / Push がどこで関わるかを確認することを目的にします。

<Note type="info">
本ドキュメントは「俺の付箋」の詳細設計ドキュメントを[設計書の目次](./index)からたどれるように束ねる**メタアーキテクチャ仕様書**です。各ビューから該当する詳細ドキュメントへとリンクします。
</Note>

---

## 2 論理ビュー

対象: ユーザー / 保守担当。システムが提供する機能要素とドメインモデルを定義します。

### 2.1 コアドメインモデル：付箋（Fusen）

本システムの最も重要な論理エンティティは「付箋（Fusen）」です。PCではMarkdownファイルとして、iPhoneではIndexedDBオブジェクトとして存在しますが、論理的には同一のエンティティとして扱われます。

```mermaid
classDiagram
    direction LR
    class Fusen {
      +String id
      +String title
      +String content
      +String color
      +Number width
      +Number height
      +Date updatedAt
    }
    class UserSettings {
      +String driveToken
      +String theme
      +Boolean stayOnTop
    }
    class DeviceInfo {
      +String deviceId
      +String pushToken
      +String platform
    }

    Fusen "*" -- "1" UserSettings : Managed by
    UserSettings "1" -- "*" DeviceInfo : Syncs across
```
<p class="mermaid-caption">図 6-1　論理ドメインモデル関係図</p>

### 2.2 フロントエンドの状態分離

- **ViewingMode（閲覧モード）:** HTML/CSSで高速レンダリングされた状態。
- **EditingMode（編集モード）:** CodeMirrorインスタンスが立ち上がった状態。

<Note type="warning">
<strong>詳細リンク:</strong> PCアプリのUIクラス構造やモードの詳細は <a href="./002_PC#sec3-3-クラス図依存関係">002_PC のクラス図</a> 参照。
</Note>

---

## 3 プロセスビュー

対象: 開発者 / 保守担当。並行処理、同期、IPC（プロセス間通信）、バックグラウンド非同期処理の実行モデルを定義します。

### 3.1 非同期メッセージングとイベント駆動処理

本システムは「ポーリング」と「イベント駆動（Push）」を適材適所で組み合わせて並行処理を実現します。
PC（Tauri）はバックグラウンドスレッドでイベントを監視（`tauri::async_runtime`）し、iPhone（PWA）は Service Worker を通じてブラウザのメインスレッドとは独立したプロセスでデータを受け取ります。

<Note type="info">
シーケンス図では、<strong>①②③</strong> はユーザーが実施する操作、<strong>❶❷❸</strong> はアプリ・Drive・Push基盤・Service Worker が自動実行する処理を表します。
</Note>

```mermaid
%%{init: {'sequence': {'messageMargin': 8, 'mirrorActors': false, 'height': 24, 'boxMargin': 4, 'noteMargin': 6}}}%%
sequenceDiagram
    participant PC as PC App (Rust/Tauri)
    participant Drive as Google Drive
    participant Push as APNs / FCM (Push Server)
    participant SW as Service Worker (iPhone)
    participant IDB as IndexedDB
    
    rect rgba(59, 130, 246, 0.15)
    Note over PC,IDB: Process 1: イベント駆動型バックグラウンド転送 (PC -> iPhone)
    PC->>Drive: ❶ notes_to_iphone.json を read-modify-write
    PC->>Drive: ❷ 添付画像 fusen_img_* をアップロード
    PC->>Push: ❸ Web Push trigger を送信（async）
    Push-->>SW: ❹ Service Worker を起床
    SW->>Drive: ❺ 添付画像を取得
    SW->>IDB: ❻ transaction write（draft + images）
    SW->>Drive: ❼ 処理済み item / 画像を削除
    SW-->>SW: ❽ self.registration.showNotification
    end

    rect rgba(34, 197, 94, 0.15)
    Note over PC,Drive: Process 2: ポーリング型受信 (iPhone -> PC)
    loop Every 30 seconds (tokio::time::interval)
        PC->>Drive: ❶ notes_from_iphone.json を確認
        alt Found data
            PC->>Drive: ❷ 添付画像・動画・files[]をダウンロード
            PC->>PC: ❸ Vault に .md / assets / assets/video / assets/files を保存
            PC->>PC: ❹ React へ受信イベントを emit
            PC->>Drive: ❺ 付箋保存成功後のackで item / 画像・動画・ファイルを削除
        end
    end
    end
```
<p class="mermaid-caption">図 6-2　通信およびバックグラウンドプロセスのタイムライン</p>

<Note type="info">
<strong>詳細リンク:</strong> プロセス間通信（IPC）やService Workerの詳細な動作シーケンスは <a href="./001_OVERVIEW#sec3-システムデータフロー">001_OVERVIEW の データフロー</a> および <a href="./003_IPHONE#sec4-データフロー">003_IPHONE の シーケンス</a> 参照。
</Note>

<Note type="warning">
<strong>添付メディアの境界：</strong>iPhone → PC 方向の画像・動画は、付箋本文と同じ意味に統合しない。
ユーザー本文は <code>body</code>、添付動画は <code>videos[]</code>、Drive 一時ファイル名は <code>fusen_video_*</code>、PC 保存先は <code>assets/video/</code> のパスとして別々に扱う。
FileDropは <code>files[]</code> / <code>fusen_file_*</code> / <code>assets/files/</code> を使い、全添付保存成功後だけ付箋作成へ進める。失敗時はackせず未処理キューを保持する。
</Note>

---

## 4 開発ビュー

対象: 開発者。ソフトウェアモジュールの階層構造、ディレクトリ構成、ライブラリスタックを定義します。

### 4.1 モノレポアーキテクチャ

本プロジェクトは単一のリポジトリ（モノレポ）で「PC（Tauri）」「iPhone（PWA）」「Vercel（API）」のすべてのコードを管理しています。フロントエンドを Next.js（React） で統一することで、UIコンポーネントや型定義（TypeScript）を共通化しています。

<p class="table-caption">表 4.1-1　モノレポアーキテクチャ概要</p>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:4px 0 12px 0;">
<table class="module-table">
  <tr><th style="width:32px">No</th><th>ディレクトリ</th><th>責任範囲</th><th>技術スタック</th></tr>
  <tr><td>1</td><td><code>src-tauri/</code></td><td>PCアプリのコアロジック、OSネイティブAPI（ウィンドウ操作、トレイ）、ローカルファイルI/O</td><td>Rust (tokio, tauri, reqwest)</td></tr>
  <tr><td>2</td><td><code>app/viewer/</code></td><td>iPhone PWA および Vercel API Routes のエントリーポイント</td><td>Next.js (App Router), React, Google APIs</td></tr>
  <tr><td>3</td><td><code>app/page.tsx</code> 等</td><td>PCアプリ用のフロントエンド・UIコンポーネント群</td><td>Next.js, Tailwind CSS, CodeMirror</td></tr>
</table>
<table class="module-table">
  <tr><th style="width:32px">No</th><th>ディレクトリ</th><th>責任範囲</th><th>技術スタック</th></tr>
  <tr><td>4</td><td><code>public/worker/</code></td><td>iPhone バックグラウンド同期と通知処理</td><td>Vanilla JS (Service Worker API), IndexedDB</td></tr>
  <tr><td>5</td><td><code>docs-v2/</code></td><td>設計書、用語集、プライバシーポリシー、利用規約</td><td>VitePress, Markdown</td></tr>
  <tr><td>6</td><td><code>wiki-temp/</code></td><td>GitHub Wiki 用の一時ドキュメント置き場。公開前の Wiki 原稿やリンク確認に使う</td><td>Markdown, GitHub Wiki</td></tr>
  <tr><td>7</td><td><code>.github/workflows/</code></td><td>CI/CD パイプライン（自動ビルド、Winget自動リリース）</td><td>GitHub Actions</td></tr>
</table>
</div>

<Note type="warning">
<strong>データ指向設計 (DOD):</strong> Rust側は状態管理（`AppState`）を Single Source of Truth とし、副作用（Side-Effect）を分離する Effect Pattern を採用。
</Note>

---

## 5 物理ビュー

対象: 開発者 / 保守担当。システムがデプロイされる場所、ネットワーク、実行コンテキストを定義します。

### 5.1 ランタイム環境とネットワーク・トポロジー

俺の付箋は、付箋本文を保存する中央データベースを持たない。付箋本文はユーザーの PC、iPhone 連携中の一時ファイルはユーザー自身の Google Drive に置く。
設定画面内の 1 対 1 掲示板は、Vercel API が Firebase / Firestore にユーザーが自分で送信した本文、開発者返信、会話 ID、既読状態を保存する。会員台帳と、PC内で低負荷に集計してGA4へ週次送信する機能利用分析は[405 会員番号と機能利用分析](./009_MEMBERSHIP)に定義する。利用履歴をVercel・Firestoreへ送らず、既存付箋本文も送らない。
Vercel は iPhone PWA の配信、Google OAuth のトークン交換・更新、掲示板 API、会員認証・採番・同意済み利用集計および開発者向け認証付き集計取得に使う。

```mermaid
flowchart LR
    subgraph "Local Execution Environment (Edge)"
        PC["PC (Windows / macOS)<br>Tauri + Local Filesystem"]
        IPHONE["iPhone / iPad<br>Safari WebKit + IndexedDB"]
    end

    subgraph "User Cloud Infrastructure"
        DRIVE["Google Drive API <br> (User's Storage)"]
    end

    subgraph "Vendor Infrastructure"
        VERCEL["Vercel Serverless Edge<br>Hosted App"]
        FEEDBACK["Feedback Conversation API<br>Anonymous Conversation Endpoint"]
        FIRESTORE["Firebase / Firestore<br>Conversation Store"]
        OAUTH["Google OAuth2<br>Token Endpoint"]
        APNS["Apple Push Notification Service"]
    end

    PC <-->|HTTPS API / Polling| DRIVE
    PC -->|Feedback submit / Daily conversation check| FEEDBACK
    IPHONE <-->|HTTPS API| DRIVE
    IPHONE -->|Fetch PWA / Token API| VERCEL
    PC -->|Trigger Push| APNS
    APNS -->|Deliver Push| IPHONE
    VERCEL -.->|client_secret で token 交換| OAUTH
    VERCEL --- FEEDBACK
    FEEDBACK -->|Server-side credentials| FIRESTORE
```
<p class="mermaid-caption">図 6-3　物理デプロイトポロジー</p>

<Note type="success">
<strong>セキュリティ原則:</strong> 開発者が管理するサーバー（Vercel）と Firestore には、ユーザーの既存メモ本文、添付画像、添付動画、Drive 中継ファイル、Google Drive 用トークンを保存しない。掲示板 API が扱うのは、ユーザーが自分で送信した掲示板メッセージ、匿名の会話 ID、開発者からの返信本文、既読状態に限定する。
</Note>

---

### 5.2 Tauri WebViewのセキュリティ境界

本番WebViewにはContent Security Policyを設定する。スクリプト・通信・画像・動画の読込元をアプリが実際に使用するプロトコルと外部サービスへ限定し、`object-src 'none'` と `frame-ancestors 'none'` を適用する。`unsafe-eval` は開発時のNext.jsデバッグにだけ許可し、本番CSPには含めない。

<p class="table-caption">表 5.2-1　Tauri WebViewの許可範囲</p>

| No | 対象 | 許可方針 |
|:---|:---|:---|
| 1 | スクリプト | アプリ自身とGoogle Tag Managerに限定。本番では `unsafe-eval` を禁止 |
| 2 | 通信 | Tauri IPC、俺の付箋Vercel、Google OAuth / Drive、Sentry、Google Analyticsに限定。Google Analyticsは公式CSP仕様の `*.google-analytics.com`、`*.analytics.google.com`、`www.googletagmanager.com` を許可する |
| 3 | 画像・動画 | アプリ自身、Tauri asset protocol、`data:`、`blob:`、通常画像表示用のHTTPSを許可。Mermaid図の外部参照は5.2.1の入力検査で制限 |
| 4 | asset protocol scope | 付箋保存先をユーザーが任意の場所へ変更できる仕様のため `**` を維持する。表示URLの生成とファイル操作はRustコマンド側で管理する |

#### 5.2.1 図の入力検証と外部資源参照の制限

品質特性はセキュリティ（機密性・完全性）とする。PC・Web共通のMermaid描画では、付箋内の図を信頼しない入力として扱い、描画中の通信を表示後のSVG除去だけに依存して防がない。

- Mermaidの既定の保護キーを維持し、サニタイザー、HTMLラベル、flowchart設定、テーマCSS・変数、フォント設定を図の入力から変更できないよう固定する。
- 描画前に解析結果を検査する。flowchart系（swimlaneを含む）の画像ノードとsequenceの画像アイコンは拒否する。既知の解析APIの形が一致しない場合も描画へ進まない。
- 直接・クラス・入れ子のスタイルをCSS構文木で検査し、URL、規則の追加、解析できない値、許可していない関数を拒否する。通常の色と線、色・数値の許可関数は維持する。
- 初期化、解析、検査、描画を直列化する。5秒で呼出元の待機を打ち切るが、未終了の描画と次の描画を重ねない。本文は変更しない。
- 表示直前にもSVGから実行要素、イベント属性、外部参照を除去する。通常の画像添付は、この図の検査とは分離する。

```mermaid
sequenceDiagram
    participant U as 付箋画面
    participant V as 図の安全検証
    participant M as Mermaid
    U->>V: 図の描画を要求
    V->>M: 入力を解析
    M-->>V: 解析結果
    V->>V: 画像・CSSを検査
    alt 禁止指定・検査不能
        V-->>U: 図のエラーを表示
    else 検査成功
        V->>M: 描画
        M-->>V: SVG
        V->>V: SVGを無害化
        V-->>U: 図を表示
    end
```

<p class="figure-caption">図 5.2.1-1　図の描画前検査と表示前の無害化</p>

検証では本番の描画コードと実ライブラリをブラウザで実行する。描画開始から挿入・クリック後まで通信・実行の記録を保持し、正常な図と禁止指定の両方を確認する。

### 5.3 障害監視

クライアントとVercel上のNode.js / Edge処理で発生した未処理例外はSentryへ通知する。個人情報を既定で収集せず、サーバー側ではリクエスト本文、Cookie、ヘッダー、クエリ文字列を送信前に除去する。性能トレースは無効とし、障害発見に必要な例外情報だけを扱う。

### 5.4 周期処理と運用費 {#recurring-cost}

ユーザー発の個別お便りは送信時に開発者のDiscordに届け、個別返信もできるだけ早く表示する。開発者発の一斉告知とその既読集計には日次の確認を許容する。個別会話の速度を見直すときは、告知の頻度を上げず、図7-1のどこで待っているかを確認する。

表5-1　周期処理の設計値と影響

| 番号 | 処理 | 実行条件と利用者・運用費への影響 |
|---|---|---|
| 01 | Discord返信の取り込み | 本番のCloudflare Workerが15分ごとにVercel APIを起動し、Discordの新着をFirestoreへ保存する。全会話共通で両方のPCが停止中でも動く。検証用WorkerとVercel Cronの定期実行は無効。急ぐ場合や検証時は開発者の「取り込み実行」を使う。開発者PCの約1分ごとの自動取り込みは任意設定で、常用するとWorkerと重複する。 |
| 02 | 表示中の個別会話 | ユーザーPCで会話画面を開いた直後と表示中の約1分ごとにVercel APIを確認する。手動更新も可能。取り込み後の表示待ちが短くなる。1台で約60回/時。往復の時間は[404の図7-1](./007_COMMUNICATION#reply-delivery-rationale)を参照。 |
| 03 | 個別会話の未読確認 | PCアプリ常駐中、投稿後24時間は最短10分ごと。それ以外は日本時間4時以降に日次で確認する。PC内の期限判定は1分ごとで、Vercelに通信するのは期限に達した場合。 |
| 04 | お知らせ・既読 | 本番・検証とも既定の確認間隔は24時間。起動後や常駐中に期限を判定し、期限前は通信しない。既読集計が有効なら初回既読日時を次の通信にまとめる。失敗後は60分待つ。Vercel側の `MEMBER_ANNOUNCEMENT_INTERVAL_MINUTES` で3時間〜7日に調整できる。 |
| 05 | 会員報告・機能利用 | 会員報告は原則24時間に1回。初回やバージョン変更時も対象。機能利用はPC内で集計し、同意・変更の条件を満たした分だけ送る。約3時間ごとの同期確認と週次GA4送信は[405 会員番号と機能利用分析](./009_MEMBERSHIP)を参照。 |
| 06 | Drive同期・端末内保守 | PCのiPhone付箋受信確認は約30秒ごと。Drive画像期限の確認は起動時と約1時間ごと。Driveの使用量とVercelのOAuth通信量は別々に追う。PC内のバックアップ・ごみ箱保守の期限確認は起動から約1時間後、その後は約24時間ごと。 |

表はdevelopの設計値。実際の頻度はStore版、Vercel API、Cloudflare Workerの配信済み版と設定を照合する。PC内のタイマーが動く回数と外部サービスへの通信回数を区別する。

#### 運用費の見積もりと確認

- **全会話共通の費用**。Workerを1分から15分に変更すると予定起動は1日1,440回から96回になる。実行履歴では手動、開発者PCからの取り込み、再試行による増加分も確認する。
- **利用台数に比例する費用**。毎日稼働する1万台の30日分では、お知らせ確認は3時間間隔で約240万回、24時間間隔で約30万回。87.5%減は確認回数の試算で、CPUは1回の処理量やデータ量にも左右される。
- **比較方法**。リリース時刻と配信版を残し、同じ長さの期間で本番・検証のActive CPU、Invocations、Provisioned Memory、転送量の値と変化率を確認する。取得できる粒度でAPI別の回数と1回あたりのCPUも見る。ビルドCPU、Firestoreの読み書き、Blobの保存と転送は各使用量を追う。 [Vercelの計測・課金指標](https://vercel.com/docs/functions/usage-and-pricing)
- **見直し条件**。枠や月額予算の75%を運用上の注意ラインにする。回数が増えたら検証の常時実行、重複、再試行を、1回あたりのCPUが増えたら画像処理や全件読み込みを調べる。変更後は利用者の待ち時間と使用量の両方を確認する。

## 6 ユースケース（Scenarios）

対象: ユーザー / 開発者 / 保守担当。4つのビューを実証する代表的なユースケースのシナリオです。

### 6.1 中心シナリオ: 「出先での確認と返信」

本アーキテクチャの存在意義と4つのビューの連携をもっとも色濃く反映している一連のシナリオ（ユースケース）です。

<p class="table-caption">表 6.1-1　中心シナリオ展開</p>

| No | ステップ | ユーザー視点のシナリオ展開 | アーキテクチャの関与ビュー |
|:---|:---|:---|:---|
| 1 | **PCで入力** | ユーザーがPC上で「買い物リスト」を書き、「iPhoneに送る」ボタンを押す。 | **[Logical]** Fusen オブジェクトの生成<br>**[Development]** RustモジュールによるファイルI/O |
| 2 | **クラウド中継** | 数秒以内にノートがクラウドにアップロードされ、通知発火のトリガーが引かれる。 | **[Physical]** Local PC → Google Drive 通信<br>**[Process]** APNs への非同期 Push API 呼び出し |
| 3 | **iPhoneで受信** | ユーザーが外出先でiPhoneを見ると、ポケットの中で既に通知（新着ノート）が届いている。 | **[Process]** Service Workerのバックグラウンド起床とDrive取得<br>**[Physical]** Safariサンドボックス内でのIndexedDB保管 |
| 4 | **返信して削除** | iPhoneから「牛乳買ったよ」と追記してPCに送り返し、手元のノートを消す。画像や動画を添付した場合も、本文はそのまま保持される。 | **[Logical]** Viewing/Editing Mode の遷移（PWA）<br>**[Process]** PCの30秒ポーリングによる即時回収と自動削除 |

<Note type="info">
このシナリオをプログラムで自動検証する E2E テストの仕様と結果については、<a href="./004_TEST">402 テスト設計</a> を参照してください。
</Note>

---

### 6.2 補助シナリオ: 「開発者とのやりとり掲示板」

ユーザーと開発者の 1 対 1 の掲示板 UI、Discord を開発者側 UI として使う流れ、ユーザーとの距離感を守る制約は <a href="./007_COMMUNICATION">404 コミュニケーション設計</a> で定義します。表示中と常駐中にPCアプリがVercel掲示板APIを確認する条件は[表5-1](#recurring-cost)を参照します。

---

## 7 改版履歴

<div class="history-table">
<p class="table-caption">表 7-1　改版履歴</p>

| No | バージョン | 日付 | 変更内容 |
|:---|:---|:---|:---|
| 1 | 1.0 | 26-04-21 | 新規作成。4+1 View Model（論理・プロセス・開発・物理・シナリオ）全ビューを整理。 |
| 2 | 1.1 | 26-04-24 | classDiagram・物理ビュー flowchart を `LR`（横向き）に変更。スクロールなしで全体が見えるよう改善。 |
| 3 | 1.2 | 26-05-06 | 1 4+1 View Model、4.1 モノレポアーキテクチャ、5.1 物理ビュー、6.1 中心シナリオを修正。各ビューの対象者を明記し、4.1 に `docs-v2/` と `wiki-temp/` を追加。6.1 の表に No を追加。Vercel / Google OAuth の物理トポロジーを修正し、client_secret は Drive ではなく Google OAuth のトークン交換に使うことを明確化。 |
| 4 | 1.3 | 26-05-25 | iPhone → PC のポーリング型受信に VideoDrop を追加。動画を `assets/video/` に保存し、本文・添付・一時ファイル名・保存パスを分離する境界を明記。 |
| 5 | 1.4 | 26-06-01 | 5.1 にフィードバック返信 API を追加。6.2 から 007 コミュニケーション設計への参照を追加し、ユーザーと開発者の会話 UI の詳細を独立章へ分離。 |
| 6 | 1.5 | 26-06-01 | 返信付箋方式を廃止し、設定画面内の 1 対 1 掲示板 API として物理ビュー・補助シナリオを更新。 |
| 7 | 1.6 | 26-06-01 | 掲示板 API の永続保存先を Firebase / Firestore と明記し、Vercel と Firestore の責務を分離。 |
| 8 | 1.7 | 26-06-01 | 007 章の表現に合わせ、ユーザーとの距離感を守る制約として参照文言を更新。 |
| 9 | 1.8 | 26-07-31 | 5.2 にTauri WebViewのCSP、外部接続先、asset protocolの許可方針を追加。 |
| 10 | 1.9 | 26-08-26 | 5.2 のGoogle Analytics通信許可を公式CSP仕様の全送信先へ修正。 |
| 11 | 1.10 | 26-10-08 | FileDropの汎用添付保存・失敗時保持・付箋保存後ackを通信シーケンスへ追加。 |
| 12 | 1.11 | 26-10-24 | 図の描画前入力検証、CSS構文解析、外部画像制限、直列化とブラウザ検証を5.2.1へ追加。 |
| 13 | 1.12 | 26-11-30 | 5.4に周期処理と運用費の見積もり・観測方法を追加。 |
| 14 | 1.13 | 26-12-04 | 文書番号を006から401へ変更。本文の設計書参照を新番号に整合。 |

</div>

<div style="margin-top:60px;text-align:center;font-size:12px;color:#94a3b8">
  © 2026 Ore No Fusen Project. 4+1 View Architecture Design.
</div>
