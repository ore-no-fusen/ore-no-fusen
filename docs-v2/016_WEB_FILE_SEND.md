---
layout: doc
aside: false
---

<a id="_016-webからpcにファイルを送る"></a>

# 303 WebからPCにファイルを送る

> 実装ブランチの仕様。対応するWindowsアプリとWeb配信が必要です。iPad SafariとGoogle Driveを使った実機確認は未実施です。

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
    B --> C["③ 家のPCと同じGoogleアカウントでログインし、送信先を確認"]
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
    Web->>Google: 受信先の登録情報を読み取る
    Google-->>Web: 母艦と一致する登録情報
    Note over Web: 確認できたときだけ送信できる
    Note over Web: ファイルを選び、必要ならメモを添える
    Web->>Google: 添付本体とメモを合わせて1件登録
    Google-->>Web: DriveのファイルIDで登録を確認
    Note over Web: 「送信しました」を表示し、タブを閉じられる
    Note over Google,PC: 家のPCが受け取るまでDriveで待機
    PC->>Google: この母艦宛ての受信待ち項目と添付を取得
    Google-->>PC: ファイルとメモ
    Note over PC: 添付と付箋を保存し、同じ送信IDを受領済みにする
    PC->>Google: 保存完了した項目だけを受領処理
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
| 2 | Google ログイン | [3・処理A](#sequence) | 家の PC と同じ Google アカウントでログインし、送信画面に戻る。母艦を確認できたら送信できる。 | [![家のPCと同じGoogleアカウントを選ぶ](/screens/web-file-send/web-file-send-feature-2.svg)](/screens/web-file-send/web-file-send-feature-2.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>母艦と同じ受け渡し先につなぐ | ※1 |
| 3 | ファイル選択・メモ入力 | [2・画面B](#screens) | ファイルを選び、名前を確認する。選び直しや任意のメモ入力ができる。 | [![iPadで資料を選び、送信画面でファイル名とメモを確認する](/screens/web-file-send/web-file-send-feature-3.svg)](/screens/web-file-send/web-file-send-feature-3.svg) | [すぐ書ける](./000_FEATURE_TREE#concept-write)<br>ファイルにその場で一言添える | 1回1件。10 MBまで。ファイル名120文字、メモ1,000文字まで |
| 4 | ファイルとメモを送信 | [2・画面B](#screens)、[3・処理B](#sequence) | 添付本体とメモをDriveの独立したファイルとして一度に登録する。 | [![ファイルとメモをGoogle Driveに保存し、Windowsの受信待ちにする](/screens/web-file-send/web-file-send-feature-4.svg)](/screens/web-file-send/web-file-send-feature-4.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>帰宅後に開けるよう送る | ※2 |
| 5 | 送信結果の表示・再試行 | [2・画面B](#screens)、[3・処理B](#sequence) | 登録後に「送信しました」と表示する。失敗時はファイルとメモを画面に残す。 | [![送信成功ならタブを閉じ、失敗ならファイルとメモを残して再試行する](/screens/web-file-send/web-file-send-feature-5.svg)](/screens/web-file-send/web-file-send-feature-5.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>到着待ちに入ったか分かる<br>[すぐ書ける](./000_FEATURE_TREE#concept-write)<br>失敗しても書いたメモから再開できる | ※2 |
| 6 | Windowsで添付付き付箋を受信 | [3・処理C](#sequence) | 母艦宛ての項目を取得し、既存の添付・付箋保存処理を使って取り込む。付箋から元の名前で開けるようにする。 | [![帰宅後、Windowsの俺の付箋から元のファイル名でPDFを開く](/screens/web-file-send/web-file-send-feature-6.svg)](/screens/web-file-send/web-file-send-feature-6.svg) | [そこにある](./000_FEATURE_TREE#concept-available)<br>家のPCで添付付き付箋を開ける | ※3 |

</div>

※1　Windows 側の Drive が未接続の場合は既存の接続操作へ案内する。Web 側は初回やセッション切れのときにログインする。

※2　Drive の受信待ち項目への登録をもって送信完了とする。重複防止と、失敗・再試行の扱いは[第5節](#delivery-contract)に従う。

※3　母艦のアプリを閉じたまま iPad で PDF を送り、送信完了後に Safari を閉じる。母艦のアプリを起動し、添付付き付箋から PDF を開けることを実機で確認する。


<a id="delivery-contract"></a>

## 5. 送信先の確認と受信待ちの保護

### 5.1 送信先を確認する（画面A・B、処理A）

WindowsでDrive接続済みのとき、母艦の識別子を含む受信先の登録情報をユーザー自身のDriveに作る。QR・コピーURLには、送信ページのURL、母艦の識別子、登録フォルダーIDのSHA-256値を含める。別アカウントに同じPCの過去の登録が残っていても、現在のQRと登録フォルダーが一致しなければ送信できない。トークンや資格情報は含めない。登録先のDriveへのアクセス権と、有効な母艦の登録情報の一致をもって送信を許可する。ブラウザーは登録情報を読み取る。

<p class="table-caption">表16-2　送信先を確認できないときの表示</p>

| No | 状態 | 画面の案内と動作 |
| --- | --- | --- |
| 1 | 未ログイン・認証期限切れ | 「Googleでログイン」を表示。同じ送信用URLに戻り、受信先を確認し直す。 |
| 2 | このアカウントのDriveで母艦の登録情報が見つからない、または一致しない | 「このアカウントでは送信先を確認できません。家のPCと同じGoogleアカウントを選んでください」と表示。「アカウントを切り替える」と「PCで送信用QRを確認」の導線を置く。アップロードと送信登録は行わない。 |
| 3 | Driveの通信エラー・一時的な確認失敗 | 「送信先を確認できませんでした。もう一度確認してください」と表示し、同じ画面から確認をやり直せるようにする。 |
| 4 | 登録情報が一致する | ファイル選択と送信を許可する。母艦の電源や起動状態にかかわらず、受信待ちに登録できる。 |

登録が見つからない原因には、別アカウントのほか、PC側の設定未完了や登録解除もある。OAuthの戻り先と、PC側が作った登録情報をWeb側の権限で読めることを、検証環境で先に確認する。

### 5.2 同時送信・再試行で消失と重複を防ぐ（処理B・C）

既存のiPhone送信とWindowsの受領処理は、共有JSON全体を更新する。Web送信は送信IDごとに独立した受信待ち項目をDriveへ登録する。Windowsでは取得元を追加し、保存には既存の添付・付箋処理を使う。

<p class="table-caption">表16-3　送信と受領の合格条件</p>

| No | 場面 | 合格条件 |
| --- | --- | --- |
| 1 | 送信開始 | 送信IDを一度だけ発行する。Driveで先に発行したファイルIDを送信IDに使い、添付本体・母艦ID・元ファイル名・サイズ・任意のメモを1回の登録で保存する。登録確認後に「送信しました」を表示する。 |
| 2 | 応答が途切れた、または登録に失敗した | 同じタブでは送信IDとメモをセッションに保持する。通常の通信エラーではファイルも保持する。ログインし直した場合は同じファイルを選び直す。再試行は同じIDを指定し、既存項目と照合して二重登録を防ぐ。 |
| 3 | PCが受信・保存した | 母艦IDが一致する項目だけを受け取る。添付と付箋の保存後、新しい付箋をiPhone受信と同じようにデスクトップに開く。保存済みの項目は受領処理を行う。同じ送信IDを再取得した場合は、Windowsの保存記録を確認して受領処理だけを再開する。受領したDrive項目はゴミ箱に移す。 |
| 4 | PCが未起動、または添付・付箋の保存に失敗した | 受信待ち項目と添付を保持する。保存完了前は受領済みにしない。 |
| 5 | 複数タブの送信、既存iPhone・Siri送信、Windowsの受領や掃除が重なった | 操作対象の送信IDに処理を限定する。Webと既存経路の未受領項目と添付が消えない。別の送信が作成した項目を上書きしない。 |

Web送信専用のファイル名で受信項目を分け、既存iPhone送信の一時ファイル掃除の対象から外す。ブラウザーでは同じファイルIDへの再試行を、Windowsでは受領記録を使った中断後の復旧を確認する。最初の実機確認では、別アカウントで送信が止まること、PCを終了したまま送信し再起動後にPDFを開けること、送信直後に通信が切れても再試行で付箋が1枚だけ作られることを確かめる。

## 6. 大容量・複数ファイルの送信（次期設計）

Webで写真、資料、動画をまとめて選び、母艦Windowsの付箋1枚に届ける。実例は6分59秒で1.22 GB。同じ撮影設定の10分は約1.75 GB。より大きい動画も扱えるよう、次期Web送信の上限は1ファイル5 GB（5,000,000,000バイト）を目標とする。複数選択時は合計サイズを表示し、Driveの空き容量が不足する場合は送信前に案内する。

```mermaid
flowchart LR
    A["iPad / Web<br>写真と動画を選ぶ"] --> B["送信画面<br>ファイルごとの進捗"]
    B --> C["Google Drive<br>全件登録後に受信待ち"]
    C --> D["Windows<br>ディスクへ順次保存"]
    D --> E["デスクトップの付箋1枚<br>元のファイル名で開く"]
```

図　複数ファイルをまとめて送って受け取る流れ

| No | 確認箇所 | 設計・合格条件 |
|---|---|---|
| 1 | Web送信画面 | 複数選択、個別解除、名前・容量・進捗を表示。動画の転送中はSafariを開いておく案内を出し、全件登録後に「送信しました」と表示する。 |
| 2 | Driveへの登録 | 送信単位と各ファイルに安定したIDを持たせる。ファイルごとに再開可能アップロードを使い、失敗分だけを再試行する。全件揃ってから母艦向けの受信待ちを確定する。 |
| 3 | Windowsでの受信 | 一時ファイルへ順次書き込み、サイズが一致した添付を確定する。全件保存後、元の名前で開ける付箋を1枚作って表示する。再受信・PC再起動で付箋が重複しないことを確認する。 |
| 4 | 実機試験 | 488 MBと1.22 GBのMOVで、転送時間とWindowsでの再生を確認する。2 GBで中間確認し、5 GBの成功と上限超過の拒否、写真と動画の混在、通信切断後の再試行、PC再起動、空き容量不足も確認する。 |

Windowsへの全添付と付箋の保存が完了したら、再試行の照合に使う受領記録をDriveに残し、その送信の転送用コピーだけを完全削除する。通信断や削除失敗から再開しても付箋が重複しないことを確認する。次期Web送信の5 GBは既存iPhone PWAの上限には適用しない。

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

<p class="table-caption">表16-4　改版履歴</p>

| 日付 | 内容 |
| --- | --- |
| 2026-12-04 | 文書番号を016から303へ変更。漫画、画面案、送受信シーケンス、価値との対応を含む設計案を掲載。 |
| 2026-12-05 | 母艦を確認できない場合の案内、Web専用の受信待ち項目、再試行と受領の合格条件を追記。 |
| 2026-12-05 | 実装に合わせ、ファイル本体とメモをDriveへ一度に登録する方式、5 MB上限、同じ送信の再開方法を明記。 |
| 2026-12-06 | 上限を10 MBに変更。5 MBを超えるときはDriveの再開可能アップロードを使い、同じ送信IDで再試行する。 |
| 2026-12-06 | 次期設計として大容量・複数ファイル送信と実機試験の条件を追記。 |
| 2026-12-06 | 次期Web送信の上限目標を5 GBに変更。空き容量の事前案内と転送用コピーの完全削除を追記。 |
