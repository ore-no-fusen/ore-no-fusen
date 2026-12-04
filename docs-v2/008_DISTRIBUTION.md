---
title: 403 配布設計（Microsoft Store MSIX）
outline: deep
---

<a id="_008-配布設計-microsoft-store-msix"></a>

# 403 配布設計（Microsoft Store MSIX）

<figure class="chapter-opener">
<img src="/screens/chapter-openers/403.webp" alt="開発者と運用担当からMicrosoft Storeを通じてWindowsの利用者へ配布する" width="1400" height="750">
</figure>

<p class="lead-text">
Microsoft Store向けMSIXを唯一の正式配布形式とし、既存MSI・NSIS利用者を安全に移行する方式を定義します。
</p>

<p class="version-info">
配布設計 v2.10 / 2026-12-04
</p>

---

> 2026-11-15の運用改定：①worktreeで対象テスト、②採用分をdevelopへまとめ候補の全体試験1回とMSIX実機確認、③同じ候補をmain/Storeへ反映する。正本は `docs/010_RELEASE.md` と `docs/201_TEST_SELECTION_POLICY.md`。以下の毎回全件CI・旧STEP番号・main→develop同期PRの記載は移行前の実装状態を示す。自動化の対応実装と検証前に、既存の必要チェックを無断で省略しない。
## 1 目的

本章では、Microsoft Store向けMSIXへの一本化、既存利用者の移行、更新、自動起動、winget、署名、データ保持を定義します。

<Note type="info">
5.0.0は移行開始版としてNSIS・MSI・Store MSIXの3形式を最後に提供します。5.1.0以降はStore MSIXだけを正式配布します。
</Note>

---

## 2 リリース段階

<p class="table-caption">表 2-1 配布形式の移行</p>

| No | 段階 | NSIS | MSI | Store MSIX | 更新経路 |
|:---|:---|:---|:---|:---|:---|
| 1 | 4.4.x以前 | 正式配布 | 正式配布 | 先行提供 | Tauri updater / Store |
| 2 | 5.0.0 | 最終移行版 | 最終移行版 | 正式な移行先 | 旧版はTauri updater、MSIXはStore |
| 3 | 5.1.0以降 | 新規公開しない | 新規公開しない | 唯一の正式版 | Microsoft Store |

5.0.0の旧形式は、既存利用者へStore移行案内を届けるための一度限りのブリッジです。新規利用者にはStore版を案内します。

---

## 3 配布・公開経路

5.1.0以降、アプリの入手と更新はMicrosoft Storeへ統一します。新しいGitHub Releaseや一般向けインストーラーは公開しません。6.1.0準備では、マニュアル・漫画・FAQ・規約・更新情報を公開用リポジトリ `ore-no-fusen/ore-no-fusen-guide` へ分離し、アプリとLPの利用者向けリンクを切り替えます。内部設計書とアプリコードは公開ガイドへ含めません。

wingetはcommunity repositoryではなく、Microsoft Storeカタログの`msstore`ソースを使います。

```powershell
winget install --id 9N4MW0V2MVVG --source msstore
```

<p class="table-caption">表 3-1 公開先の役割</p>

| No | 公開先 | 役割 |
|:---|:---|:---|
| 1 | Microsoft Store | MSIXの一般配布、署名、自動更新 |
| 2 | winget `msstore` | Store版をコマンドから導入・更新する補助経路 |
| 3 | 公開ガイド専用サイト | マニュアル、漫画、FAQ、問い合わせ案内、規約、更新情報 |
| 4 | Store提出用MSIXの保管（このPC） | 実機確認に合格した実行ファイルからこのPCで作成した未署名MSIXを固定提出先へ保存し、Partner Centerへ手動提出する。一般配布しない |

---

### 段階的な非公開化

現在の開発リポジトリは移行期間中は公開のまま維持する。6.1.0のStore公開後およそ3か月を目安に、6.2/7等の節目で非公開化を判断する。自動実行ではなく、旧リンクの残影響とCI/Vercel/Git認証を確認する。公開資料の更新手順は `docs/302_PUBLIC_GUIDE_MAINTENANCE.md` を参照する。

旧MSI/NSIS版（最終移行版5.0.0）の更新経路は、非公開化後も維持する要件から外す。今回の準備では既存Release資産を先行削除しない。公開ガイドの完成前に旧Pagesを停止しない。

## 4 署名とStore提出

Store提出用の未署名MSIXは、GitHub上では生成しません。このPCで実機確認（`docs/010_RELEASE.md` STEP 1）に合格した実行ファイルから作成します（同 STEP 2）。作成時に名前、発行者、バージョン、x64、未署名の5項目を確認します。

Microsoft Storeは審査後に配布用MSIXへ正式署名します。開発時に実機へサイドロードする場合だけ、開発用自己署名証明書を使います。

<p class="table-caption">表 4-1 署名の役割</p>

| No | 対象 | 署名者 | 用途 |
|:---|:---|:---|:---|
| 1 | Store提出用MSIX | 署名しない | Partner Centerへの提出 |
| 2 | Store配布用MSIX | Microsoft Store | 一般ユーザーへの正式配布 |
| 3 | 開発確認用MSIX | 開発用自己署名 | 証明書を信頼登録したテストPCだけで使用 |
| 4 | 5.0.0旧版updater成果物 | Tauri updater秘密鍵 | 最終移行版の改ざん検知 |

Store Identityは次を正とします。

- Identity Name: `ONFStudios.FUSEN`
- Publisher: `CN=4820A467-BFE8-46A3-A142-42A0E840F3A5`
- Store Product ID: `9N4MW0V2MVVG`
- Architecture: `x64`
- Version: アプリ`X.Y.Z`に対しMSIX`X.Y.Z.0`

---

## 5 データ移行

設定（`%APPDATA%`）と付箋保存フォルダは、旧版とMSIX版で同じ場所を使います。移行時はStore版を先に導入し、データを確認してから旧版をアンインストールします。

<Note type="warning">
旧版を先にアンインストールしません。アプリはStore版を自動インストールしたり、旧版を自動アンインストールしたりしません。
</Note>

移行手順は次のとおりです。

1. 5.0.0の移行案内からMicrosoft Storeを開く。
2. Store版をインストールし、Store画面の［開く］を押して初回起動する。
3. 初回確認で［作成する］を選び、デスクトップに「俺の付箋（Store版）」が作成されたことを確認する。［今回は作成しない］を選んだ場合は設定画面から後で作成できる。
4. 付箋、画像、タグ、設定、保存先、ショートカット、Drive設定を確認する。
5. Store版を終了する。
6. 旧NSIS・MSI版をアンインストールする。
7. Store版を再起動し、データが残っていることを確認する。

旧版とMSIX版はsingle-instanceにより同時起動できません。確認時は片方を終了してからもう一方を起動します。

---

## 6 自動起動

MSIXはmanifestのStartupTaskを使い、設定画面からON/OFFします。Windowsの「スタートアップ アプリ」でユーザーが無効化した場合、アプリから強制的に再有効化できないため、Windows設定を開く案内を表示します。

5.0.0の旧版だけはレジストリRunキー方式を維持します。5.1.0以降の正式版ではStartupTaskだけを使用します。

MSIX版の初回起動時は、旧デスクトップ版と共有している`auto_start`設定をOFFへ移行します。これは旧版の実行ファイルがレジストリRunキーを再登録することを防ぐためであり、MSIX版自身のStartupTask状態は変更しません。既にWindowsへ残っている旧版の項目は「スタートアップ アプリ」で一度無効化します。

<p class="table-caption">表 6-1 自動起動方式</p>

| No | 対象 | 方式 | 補足 |
|:---|:---|:---|:---|
| 1 | Store MSIX | StartupTask | 正式方式。Windows側で無効化された場合は設定画面へ案内する |
| 2 | 5.0.0旧版 | レジストリRunキー | 移行期間だけ維持する |
| 3 | 非パッケージ開発実行 | 開発用fallback | Store正式版には使用しない |

### 6.1 初回起動とデスクトップショートカット

Storeはインストール完了だけではアプリの初回処理を実行しない。LP、Store説明、移行マニュアルでは「インストール後にStore画面の［開く］を押す」までを一続きの導入手順として案内する。アプリが無断でインストール直後に起動することを前提にしない。

MSIX版を初めて起動した時、次の確認を1回だけ表示する。

> デスクトップにショートカットを作成しますか？
> 毎日使う場合は作成をおすすめします。
> 後から設定画面でも作成できます。
>
> ［作成する］ ［今回は作成しない］

MSIX版のショートカット名は「俺の付箋（Store版）」とし、5.0.0移行期間に旧NSIS・MSI版のショートカットを上書きしない。起動先にはバージョンごとに変化するWindowsApps配下の実行ファイルを直接保存せず、MSIXのPackage Family NameとApplication Idから構成した固定Application User Model IDを使う。設定画面では作成、作り直し、削除ができ、［今回は作成しない］を選んだ利用者も後から作成できる。

---

## 7 更新

Store MSIXの更新はMicrosoft Storeが管理します。Store版では起動時にStoreが返す更新の有無だけを確認し、更新があればStoreを開く案内を表示します。アプリ自身によるダウンロード・インストールは行いません。

更新確認はメインウィンドウだけが起動後に行います。配布形式の取得失敗・未知の形式では確認を止め、旧デスクトップ用の更新へ進みません。Store確認の失敗もデスクトップ用更新への切替理由にはしません。非MSIXと正常判定した場合だけ、互換経路としてTauri updaterを使用します。

```mermaid
sequenceDiagram
    participant Main as メイン画面
    participant Rust as Rust配布判定
    participant Update as 更新サービス
    Main->>Rust: 配布形式を取得
    alt MSIX
        Main->>Rust: Store更新確認
        Rust->>Update: Windows StoreContext
        Update-->>Rust: 更新結果・失敗
        Rust-->>Main: 更新結果・失敗
        alt Store確認に失敗
            Main->>Main: 確認を停止
        else 確認成功
            Main->>Main: 更新があれば案内
        end
    else desktop
        Main->>Update: Tauri updaterで確認
        Update-->>Main: 更新案内の有無
    else 判定失敗・不明
        Main->>Main: 確認を停止
    end
```

<p class="mermaid-caption">図 7-1 配布形式別の更新確認と失敗時の停止</p>

更新案内は付箋の復元完了後も表示を維持し、利用者が「あとで」「Storeを開く」またはウィンドウを閉じる操作をするまで、自動では非表示・最小化しません。更新がない場合は従来どおり起動画面を最小化します。

Tauri updaterは5.0.0を既存NSIS利用者へ届けるためだけに維持し、5.1.0で新規成果物の生成を終了します。

<p class="table-caption">表 7-1 更新方式</p>

| No | 対象 | 更新方式 |
|:---|:---|:---|
| 1 | Store MSIX | Microsoft Storeの自動更新 |
| 2 | 5.0.0 NSIS移行版 | Tauri updaterで最終案内版を配信 |
| 3 | 5.1.0以降 | `latest.json`・`.sig`・Tauri updater秘密鍵のCI利用を終了 |

---

## 8 リリースフロー

5.1.0以降の現行フローは図 8-2 のとおりとし、手順の正本は `docs/010_RELEASE.md` とします。図 8-1 は5.0.0移行時の旧フロー（廃止済み）の記録です。

5.0.0では、既存版へ更新通知を送る前にStore版を利用可能にしていました。

```mermaid
flowchart TD
    A["修正・自動テスト・実機確認"] --> B["developへコミット・プッシュ"]
    B --> C["Build Store Packageで5.0.0 MSIXを非公開生成"]
    C --> D["Actions artifactから未署名MSIXを取得"]
    D --> E["Partner Centerへ提出"]
    E --> F["Microsoft Store審査・署名・一般公開"]
    F --> G["Store導入・winget msstoreを実機確認"]
    G --> H["Do Release 5.0.0で最終NSIS・MSIと更新通知を公開"]
    H --> I["Do Non-App ReleaseでLPをStore主導へ切替"]
```

<p class="mermaid-caption">図 8-1 5.0.0のStore先行公開フロー（旧フロー・廃止済み）</p>

5.0.0当時の`Build Store Package`は入力版をActions runner内だけへ一時反映し、タグ、GitHub Release、NSIS、MSI、updater metadata、LP、リポジトリの版番号を変更しませんでした。このCI生成方式は廃止済みで、現行フローは図 8-2 のとおりこのPCでMSIXを作成します。

```mermaid
flowchart TD
    A["STEP 0：修正・対象テスト・PRの全CI・develop統合"] --> B["このPCで候補を固定し、本番exeを1回ビルド"]
    B --> C["STEP 1：開発署名MSIXを作成・導入し、実機確認"]
    C -->|合格| D["STEP 2：同じexeからStore用未署名MSIXを作成・5項目確認"]
    D --> E["固定提出先へ保存"]
    E --> F["main PR・develop同期PR（全CI成功後にマージ、候補tree一致を確認）"]
    F --> G["STEP 3：本人の承認後にPartner Centerへ手動提出"]
    G --> H["Microsoft Store審査・署名・公開"]
    H --> I["Store自動更新・winget msstore反映確認"]
```

<p class="mermaid-caption">図 8-2 5.1.0以降のリリースフロー</p>

Store提出用MSIXは、このPCで実機確認に合格した実行ファイルから作り、GitHub上で同じ実行ファイルを再コンパイルしません。Gitタグ、GitHub Release、GitHub ActionsからのMicrosoft Store自動提出は行いません。Microsoft Storeで公開された時点を一般公開完了とします。各STEPの詳細は `docs/010_RELEASE.md` を正本とします。

### 8.1 AIが使えない場合のリリースマシン

現在の運用手順は `docs/010_RELEASE.md` を正本とする。AIが使えない場合は、修正・テスト・必要な確認を終えたdevelop（STEP 0完了）から、ローカル管理画面の2つの実行ボタンと固定の実機確認チェック1つでSTEP 1〜2・提出ファイル準備を行う。確認項目の動的生成は行わない。Partner Center申請とStore公開後の確認は利用者が手動で行う。

```mermaid
sequenceDiagram
    actor U as 利用者
    participant M as リリースマシン
    participant P as このPC・既存スクリプト
    U->>M: リリース準備を押す（develop確認済み）
    M->>P: 未保存変更・分岐・実行中処理・環境を検査
    alt 開始条件に不合格
        P-->>M: 停止理由
        M-->>U: 作業を停止・理由を表示
    else 開始可能
        M->>P: 版番号限定コミット・mainへfast-forward
        M->>P: 本番ビルド・exe/resources保全
        M->>P: 開発署名MSIX作成・導入・起動
        M-->>U: 実機確認待ち・実行ログ
        U->>U: 起動・保存・再起動・修正箇所を確認
        U->>M: 実機合格チェック・提出用作成を押す
        M->>P: 候補コミット・保全物・導入済み版を照合
        M->>P: 同じ保全exeからStore MSIX作成・形式とSHA256検証
        M->>P: 固定提出先へコピー・main/developをpush確認
        M-->>U: 提出準備完了・作成ボタン無効・Store提出案内
    end
```

<p class="mermaid-caption">図 8-3 AIが使えない場合のローカルリリース準備</p>

`scripts/release-machine/` はAIや外部サービスからの指示なしで既存スクリプトを実行する。実行コマンド・作業場所・結果・所要時間・停止工程を基本フォルダーの `my/release-machine/` に保存する。失敗時は完了済み工程を繰り返さず再開し、手動引継ぎでは同じ記録を使用する。Store用のexeを再ビルドせず、実機確認済みのコミット・exe/resourcesと提出物を一致させる。

本書またはリリース手順書の工程・コマンド・保存先・検証条件・復旧方法を変更するときは、ツールと画面の作業説明も同じ変更に合わせ、成功・失敗時の停止を確認する。

---

通常開発の全件Vitest・型検査はGitHubのPR検査へ集約する。PC hookは差分検査と対象時のアプリE2E（--grep-invert @ci-guide）を担当し、ガイド日英2件はCIで検査する。修正中の対象テストと実機確認はPCに残す。develop統合後のfrontend・rustは、現在SHAで同じrepoの最新成功PR、親base/head、ソースtree全体、OS image版・Node/Rust・関連環境設定、24時間以内の証跡を照合する。artifactのdigestと単一JSONを検証し、gateも参照元の最新成功を再確認する。欠落・期限切れ・不一致・API障害は通常の全検査に戻る。再利用後に参照元が変わればgateを失敗させる。main・PR・手動実行・2回目以降のattemptは全検査を行う。正式提出物・実機確認は従来どおり実施する。全検査へ戻す際はActionsのRe-run all jobs（全ジョブ再実行）を選び、成功済みの再利用jobも再実行する。通常CIは変更範囲を判定します。文書コンテンツだけの場合は文書の差分と必要な文書build/リンク検査を実施し、フロント・Rust・分析・MSIX検査は起動しません。文書内の設定/スクリプト/依存やアプリ変更が混在する場合は、全単体・型・Rustを検査し、コード変更ではWeb/API production buildとTauri向けフロントビルドを検証します。GitHubではMSIXを作成せず、梱包・署名・導入・起動はこのPCで正本 `docs/010_RELEASE.md` に従って検証します。必要な検査の失敗や不明はgateで拒否し、docs-v2のbuildも同じTestに集約します。このPCでMSIXを作成する場合も前提のCI・実機確認を省略しません。工程ごとの期限とrun固有の状態・1日保持の診断成果物を使い、共有statusブランチへ書込みません。ローカル静的ビルドは隔離コピーを用い、元APIソースを移動せず、生成物切替えをtransactionで回復します。詳細は開発リポジトリの `docs/016_AUTOMATION_OPERATIONS.md`を参照します。

## 9 制約と検証

- WindowsApps配下・exe配下などの危険パスを保存先にしない。
- シンボリックリンクは配布形式に関係なく作成しない。
- 未署名MSIXを一般ユーザーへ配布しない。
- Store公開前にLPの旧導線を消さない。
- 5.0.0から5.1.0へのStore自動更新を実機確認してから一本化完了とする。
- NSIS、MSI、旧community wingetの各経路からデータ移行を確認する。
- Partner Centerの取得数・インストール数をGitHub asset download数と混同しない。

---

## 10 改版履歴

<div class="history-table">
<p class="table-caption">表 10-1 改版履歴</p>

| No | バージョン | 日付 | 変更内容 |
|:---|:---|:---|:---|
| 1 | v1.0 | 26-06-15 | MSIXお試し版とMSI/NSIS本気版の二系統設計を初版として作成 |
| 2 | v2.0 | 26-07-19 | 5.0.0を移行開始版、5.1.0以降をMicrosoft Store MSIX単一配布とする設計へ全面改版 |
| 3 | v2.1 | 26-07-19 | Storeの［開く］を初回起動導線とし、旧版と区別した「俺の付箋（Store版）」ショートカットの初回確認・設定画面からの再作成・固定アプリID利用を追加 |
| 4 | v2.2 | 26-08-16 | MSIX初回起動時に旧デスクトップ版の共有自動起動設定をOFFへ移行し、旧Runキーの再登録を防止する仕様を追加 |
| 5 | v2.3 | 26-10-06 | 起動時の更新案内を付箋復元完了後も維持し、利用者の操作まで自動で最小化・非表示にしない仕様を明記 |
| 6 | v2.4 | 26-10-10 | AI利用不可時の簡易リリースマシン、固定実機確認、保全exe再利用、実行記録・手動引継ぎと手順同時更新を追加 |
| 7 | v2.5 | 26-10-26 | 隔離静的ビルド・生成物復旧・CI検査集約・工程期限と診断成果物を追記 |
| 8 | v2.6 | 26-10-27 | 文書コンテンツだけのCIを分離し、設計書buildとgate判定をTestへ集約 |
| 9 | v2.7 | 26-10-28 | PC/CIの検査分担とPR成功証跡による統合後検証を追加 |
| 10 | v2.8 | 26-11-09 | §3・§4・§8を正本 `docs/010_RELEASE.md` の現行フローへ整合。CI生成MSIX・Store自動提出・タグ作成の旧フロー記述を現行手順から外し、図 8-1 を廃止済みの旧フローとして明示 |
| 11 | v2.9 | 26-11-14 | 配布形式の判定失敗・不明時に旧更新へ進まない停止条件と更新確認シーケンスを追加 |
| 12 | v2.10 | 26-12-04 | 文書番号を008から403へ変更。本文の設計書参照を新番号に整合。 |

</div>

画面は上から順に2つの操作を縦に配置する。開始可否・現在の工程を上部に表示し、停止理由の詳細、実行コマンド・ログ、利用前提は折りたたんで確認する。提出先は完了後に表示する。
