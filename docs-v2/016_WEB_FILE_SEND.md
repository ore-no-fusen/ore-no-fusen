---
layout: doc
aside: false
---

<a id="_016-webからpcにファイルを送る"></a>

# 303 WebからPCにファイルを送る

> 設計案。ブラウザ送信機能は実装前。

<figure class="chapter-opener">
<img src="/screens/chapter-openers/303.webp" alt="出先のiPadからPDFを送り、帰宅後にWindowsの付箋から開く" width="1400" height="781">
</figure>

<a id="concept"></a>

**主コンセプトは[そこにある](./000_FEATURE_TREE#concept-available)。** 出先で作った資料を送っておくと、帰宅後にいつものPCで添付付きの付箋を開けます。[すぐ書ける](./000_FEATURE_TREE#concept-write)は、送るときに一言を添えられる操作が支えます。

## 1. UMLユースケース図

![利用者とシステム境界、利用者が使う3つの機能](/screens/web-file-send/web-file-send-uml.svg)

図16-1　利用者が「俺の付箋」の機能をどう使うか

### 下準備と利用の手順

```mermaid
flowchart LR
  subgraph setup["下準備　最初の一度"]
    direction TB
    A["① 家のPCで送信用QRを表示"] --> B["② iPadで読み取り、ブックマーク"]
    B --> C["③ 家のPCと同じGoogleアカウントでログイン"]
  end
  subgraph usecase["出先で作ったファイルを家のPCに送りたい"]
    direction TB
    D["① ブックマークから開く"] --> E["② iPadの「ファイル」から資料を選ぶ"]
    E --> F["③ メモを添えてPCへ送る（メモは任意）"]
    F --> G["④ 送信完了を見てタブを閉じる"]
    G --> H["⑤ 帰宅後、家のPCで添付付き付箋を開く"]
  end
  C -. 次回から .-> D
```

図16-2　家での下準備と、出先で送って帰宅後に開くまでの5手順

<a id="screens"></a>

## 2. 画面案

![Windowsの設定にある送信用QRと、iPadのファイル選択後の画面](/screens/web-file-send/web-file-send-screens.png)

図16-3　**画面A（左）** WindowsのQR案内　／　**画面B（右）** iPadのファイル送信

<a id="sequence"></a>

## 3. シーケンス図

```mermaid
sequenceDiagram
    participant Web as iPadのSafari
    participant Google as Google認証・Drive
    participant PC as 母艦Windows
    opt ログインが必要なとき
        Web->>Google: 家のPCと同じアカウントでログイン
        Google-->>Web: 送信画面へ戻る
    end
    Note over Web: ファイルを選び、必要ならメモを添える
    Web->>Google: 添付ファイルをアップロード
    Web->>Google: 既存の送信キューに付箋を登録
    Google-->>Web: キュー登録成功
    Note over Web: 「送信しました」を表示し、タブを閉じられる
    Note over Google,PC: 家のPCが受け取るまでDriveで待機
    PC->>Google: 既存の受信処理で付箋と添付を取得
    Google-->>PC: ファイルとメモ
    Note over PC: 「俺の付箋」で添付付き付箋を開く
```

図16-4　**処理A** ログイン　／　**処理B** ファイル保存・送信登録　／　**処理C** Windowsで受信

<a id="functions"></a>

## 4. 機能一覧

<div class="file-send-function-table">

表16-1　各機能と画面・処理の対応

| No | 機能名 | 紐づけ（2・3） | 機能概要 | イメージ | コンセプト | 備考 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 送信用QR・URLの案内 | [2・画面A](#screens) | Windows の「設定」左メニューで、「iPhone連携」と「ホットキー」の間に「WebからPCにファイルを送る」を追加する。項目を選ぶと、右側に QR 表示と URL コピーの操作が出る。 | [![設定左メニューの iPhone連携の直下に追加する位置の案](/screens/web-file-send/web-file-send-settings-entry.svg)](/screens/web-file-send/web-file-send-settings-entry.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>次に出先で使う入口を手元に置く | ※1 |
| 2 | Google ログイン | [3・処理A](#sequence) | 家の PC と同じ Google アカウントでログインし、送信画面に戻る。 | [![家のPCと同じGoogleアカウントを選ぶ](/screens/web-file-send/web-file-send-feature-2.svg)](/screens/web-file-send/web-file-send-feature-2.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>母艦と同じ受け渡し先につなぐ | ※1 |
| 3 | ファイル選択・メモ入力 | [2・画面B](#screens) | ファイルを選び、名前を確認する。選び直しや任意のメモ入力ができる。 | [![iPadで資料を選び、送信画面でファイル名とメモを確認する](/screens/web-file-send/web-file-send-feature-3.svg)](/screens/web-file-send/web-file-send-feature-3.svg) | [すぐ書ける](./000_FEATURE_TREE#concept-write)<br>ファイルにその場で一言添える | ファイル選択後に送信可能 |
| 4 | ファイルとメモを送信 | [2・画面B](#screens)、[3・処理B](#sequence) | 添付を Drive に保存し、既存の送信キューに付箋を登録する。 | [![ファイルとメモをGoogle Driveに保存し、Windowsの受信待ちにする](/screens/web-file-send/web-file-send-feature-4.svg)](/screens/web-file-send/web-file-send-feature-4.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>帰宅後に開けるよう送る | ※2 |
| 5 | 送信結果の表示・再試行 | [2・画面B](#screens)、[3・処理B](#sequence) | 登録後に「送信しました」と表示する。失敗時はファイルとメモを画面に残す。 | [![送信成功ならタブを閉じ、失敗ならファイルとメモを残して再試行する](/screens/web-file-send/web-file-send-feature-5.svg)](/screens/web-file-send/web-file-send-feature-5.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>到着待ちに入ったか分かる<br>[すぐ書ける](./000_FEATURE_TREE#concept-write)<br>失敗しても書いたメモから再開できる | ※2 |
| 6 | Windowsで添付付き付箋を受信 | [3・処理C](#sequence) | 既存の受信処理で取り込み、付箋から元の名前でファイルを開けるようにする。 | [![帰宅後、Windowsの俺の付箋から元のファイル名でPDFを開く](/screens/web-file-send/web-file-send-feature-6.svg)](/screens/web-file-send/web-file-send-feature-6.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>家のPCで添付付き付箋を開ける | ※3 |

</div>

※1　Windows 側の Drive が未接続の場合は既存の接続操作へ案内する。Web 側は初回やセッション切れのときにログインする。

※2　Drive のキュー登録をもって送信完了とする。再試行時の重複受信と、iPhone からの送信や Windows の取込が重なった場合のキュー保護を確認する。

※3　母艦のアプリを閉じたまま iPad で PDF を送り、送信完了後に Safari を閉じる。母艦のアプリを起動し、添付付き付箋から PDF を開けることを実機で確認する。


## 関連仕様

- [201 PCローカル・UI設計](./002_PC)の設定画面
- [301 クラウド同期・iPhone設計](./003_IPHONE)の汎用ファイル添付とWindows受信
- [501 Web版とiPhone版の機能比較](./015_WEB_IPHONE_COMPARISON)

<style>
.file-send-function-table { overflow-x: auto; }
.file-send-function-table table { min-width: 840px; }
.file-send-function-table td:nth-child(5) { min-width: 270px; }
</style>

## 改版履歴

<p class="table-caption">表16-2　改版履歴</p>

| 日付 | 内容 |
| --- | --- |
| 2026-12-04 | 文書番号を016から303へ変更。漫画、画面案、送受信シーケンス、価値との対応を含む設計案を掲載。 |
