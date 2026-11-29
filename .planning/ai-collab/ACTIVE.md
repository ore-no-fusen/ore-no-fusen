{
    "schema":  1,
    "verified":  true,
    "currentSha256":  "6fc4073ff1dd6f7705e2c4c20ed365ba74a76c4434f704200c2331345aa283fc",
    "tasks":  [
                  {
                      "id":  "version-6.1-release-preparation",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードはdevelopへ反映済み、旧ワークツリーとブランチは資料保全後削除。常設develop側で残る確認を実施。従来の残条件: 本人承認後Store Submission31へ6.1.0.0送信、認定中。同期PR121全CI成功後develop 5be6ea9b統合、統合後CI 42156609447待ち。基本フォルダーfast-forward、公開後のStore更新・起動確認未了。",
                      "completion":  "6.1.0候補を全CIで確定、同じrelease exe/Dev MSIXを保全し版/署名/hash確認、変更と設計/試験/未確認の実機手順を提示する。実機合格前にStore提出物の合格や申請完了としない"
                  },
                  {
                      "branch":  "develop",
                      "state":  "pending",
                      "id":  "github-private-migration-decision",
                      "next":  "2026-10-28利用者指定：当面公開を維持し、不要成果物/終了PRキャッシュ整理とCI削減後の推移を見て非公開化を別途判断。正式6.1実機/Store/API・Worker反映、CI保護/秘密情報検出の対応、監視の未確認5件/請求閲覧など従来の前提も保持。",
                      "worktree":  ".",
                      "completion":  "実行依頼後に公開資料分離と6.1.0導線を検証し、猶予/旧リンク残影響/認証/CI/Vercelを確認して別途承認後に現repoをprivate化。計画だけで完了としない"
                  },
                  {
                      "id":  "web-feature-production-verification",
                      "state":  "pending",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "Web計測PR106と見える化PR108はdevelop9a1b52cbへ全CI成功後統合・通常環境反映済み。正式配信後に成功/失敗操作、Web接続/一覧/保存、PC閲覧/入口/同期の到着と作者ブラウザー除外設定を確認。未配信・旧版・未到着を未使用としない。",
                      "completion":  "対応する正式配信版と実機操作の成功/失敗を明記し、Web操作別週次集計とPC会員集計への反映を確認する。旧版や画面アクセスだけを操作成功の証拠にしない"
                  },
                  {
                      "id":  "maintenance-design-documentation",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードはdevelopへ反映済み、旧ワークツリーとブランチは資料保全後削除。常設develop側で残る確認を実施。従来の残条件: PR112の修正後全CI・develop統合後CI成功、46e8d32c。Store版終了後の実機確認と保全整理待ち。",
                      "completion":  "承認された公開範囲でPRとCI後develop統合・表示確認・tree整理"
                  },
                  {
                      "id":  "member-10248-tray-hotkey",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードdevelop統合・旧tree削除済み。6.2.0.3設定表示成功、設定内クリックはCUA別窓判定で拒否し回復1回も同じ。本人の実キー無効化/再起動保持/ON復帰確認待ち。",
                      "completion":  "トレイ新規が画面内表示、個別無効と再起動後維持、他アプリキー復帰、PR全CI/統合/実機確認"
                  },
                  {
                      "id":  "image-paragraph-operations-investigation",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードはdevelopへ反映済み、旧ワークツリーとブランチは資料保全後削除。常設develop側で残る確認を実施。従来の残条件: 本人が画像編集も6.1.0に含めると指定。別担当の実機再現・修正後確認・PR/CI/統合を待つ。CURRENT参照。",
                      "completion":  "当該担当が調査結果・利用者指定の作業を確認し、必要な統合と作業tree整理を判断する。"
                  },
                  {
                      "id":  "hotkey-disable-label",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードdevelop統合・旧tree削除済み。6.2.0.3設定表示成功、設定内クリックはCUA別窓判定で拒否し回復1回も同じ。本人の実キー無効化/再起動保持/ON復帰確認待ち。",
                      "completion":  "表示と切替を確認し、全CI後develop統合・通常環境確認・treeと枝を整理する。"
                  },
                  {
                      "id":  "image-indent-edit-fold",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "コードはdevelopへ反映済み、旧ワークツリーとブランチは資料保全後削除。常設develop側で残る確認を実施。従来の残条件: 本人が修正版開発版を確認。PR117全CI後ffd4a602統合、統合後CI成功。開発版は本人が終了。通常develop起動と作業tree整理待ち。",
                      "completion":  "画像の空白とカーソル、編集・表示の折りたたみ共有と隠れた本文の保護を検証し、設計/公開ガイドを整合、全CI後developへ統合し6.1新候補で確認、tree/枝を整理。"
                  },
                  {
                      "id":  "release-6.2-device-verification",
                      "state":  "in_progress",
                      "branch":  "codex/release-v6.2.2-73fa8c07",
                      "worktree":  ".w/正式リリース-6.2.2",
                      "next":  "6.2.2.1実機/同期9.6秒保留0合格、同exeStore6.2.2.0完成。main PR150/develop同期PR151と統合後CI全成功、常設develop4a9a283a。本人送信のSubmission32は認定中を実画面確認済み。公開後Store更新/版と起動確認、正式tree保全整理待ち。",
                      "completion":  "全適用CI成功、確認用MSIX実機合格とiPhone Preview確認、同じexeのStore用MSIX照合後main PR全CI/統合、本人承認後Store申請/公開更新確認。"
                  },
                  {
                      "id":  "feedback-text-on-image-failure",
                      "state":  "in_progress",
                      "branch":  "codex/お便り画像失敗時の本文送信",
                      "worktree":  ".w/お便り画像失敗時の本文送信",
                      "next":  "別作業。PR140はdevelop a2ee0dabへ統合済み。通常develop/検証版の確認・保全・tree整理の完了は確認できていないため保持。CURRENTの担当記録を参照。",
                      "completion":  "担当が最新CI/develop統合/必要な実機確認と保全・完了tree整理を確認するまで保持する。"
                  },
                  {
                      "id":  "development-feedback-api-destination",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "develop e7c8a3d3へ統合済み・旧tree削除済み。6.3.1.2 Dev MSIXでの実機確認待ち。",
                      "completion":  "担当が接続先分離/既存会話保持/画像と本文の成功失敗を検証し、PR/全CI/developと実機確認・保全整理を完了する。"
                  },
                  {
                      "id":  "release-dependabot-security-updates",
                      "state":  "in_progress",
                      "branch":  "codex/release-v6.2.2-73fa8c07",
                      "worktree":  ".w/正式リリース-6.2.2",
                      "next":  "6.2.2.1実機/同期9.6秒保留0合格、同exeStore6.2.2.0完成。main PR150/develop同期PR151と統合後CI全成功、常設develop4a9a283a。本人送信のSubmission32は認定中を実画面確認済み。公開後Store更新/版と起動確認、正式tree保全整理待ち。",
                      "completion":  "本人判断に基づく具体案を示し、必要な依存修正と全CI/候補再確認または明示的に承認された規則整理を行い、失敗を黙って無視せずリリースを復旧する。"
                  },
                  {
                      "id":  "requirements-test-case-reaudit",
                      "state":  "pending",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "520bf729で21→9件の置換完了、短時間追加検索で見つけた色読取4件も43c7688eで製品試験3件へ置換、JS13/Rust6成功・develop統合/整理済み。全ケース監査とは別。本人は検索費用を縮小したため、追加の広い監査は新たな範囲判断なしに開始しない。 2026-11-20の本人指定短時間検索では独自処理候補4/値確認候補20を確認し追加の削除確定0。結果はmy/保全/テスト追加見直し-20261120。網羅監査は未実施。",
                      "completion":  "要求対応・重複/不足/要確認を最新ケースで照合し、実施範囲と結果を記録する。既存成功件数だけで全監査済みとしない。"
                  },
                  {
                      "id":  "iphone-video-production-worktree-cleanup",
                      "state":  "in_progress",
                      "branch":  "codex/iPhone動画本番配信",
                      "worktree":  ".w/iPhone動画本番配信",
                      "next":  "別担当の最新CURRENTで本番配信と本人合格、正式手順反映5a4cc6be済み。資料・未保存変更・実行プロセスの保全とtree/枝整理が残る記録のため保持。",
                      "completion":  "担当が資料/未保存変更/プロセスを確認保全し、完了した本番配信treeと枝を削除して記録する。Store公開確認は別件。"
                  },
                  {
                      "id":  "screenshot-share-pending",
                      "state":  "pending",
                      "branch":  "codex/キャプチャ画像の共有",
                      "worktree":  ".w/キャプチャ画像の共有",
                      "next":  "画像共有branch 29b4bdb0へ表3-2の画像を追加、HTTP 200/image/png確認。共有用treeの安全な整理/移設は別件未完了。",
                      "completion":  "適切な共有方法の確定、資料/未保存変更/プロセス保全後に今回の画像treeと枝を整理"
                  },
                  {
                      "id":  "tag-operations-isolated-validation",
                      "state":  "in_progress",
                      "branch":  "codex/タグ操作の検証",
                      "worktree":  ".w/タグ操作の検証",
                      "next":  "本人判断で追加実機試験は不要。隔離Rust保存11件と画面モック17件成功、実機での2タグ割付・削除は未実施。使用中developのアプリ終了後に追加テストを安全に統合し、tree/枝を整理。",
                      "completion":  "追加テストをdevelopへ安全に統合し、資料・未保存変更・プロセスを確認後に作業tree/枝を整理する。実機追加試験は本人判断で不要、未実施を合格扱いしない。"
                  },
                  {
                      "id":  "test-design-user-screen-review",
                      "state":  "pending",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "02b486d8の設計書Action除去と元一覧の反映をキャプチャ2枚で提示。利用者確認待ち。 51097856で選択表表11〜13の毎回照合/更新条件を明記、固定キャプチャ提示。今回の利用者確認も待ち。 987d01e1でdocs番号整理、実索引/ファイル一覧のキャプチャも提示。 保管タグの表3-2キャプチャも提示、本人確認待ち。",
                      "completion":  "利用者の確認または指摘への修正・再提示を記録する。"
                  },
                  {
                      "id":  "feedback-image-storage-migration",
                      "state":  "in_progress",
                      "branch":  "codex/お便り画像の保存先移行",
                      "worktree":  ".w/お便り画像の保存先移行",
                      "next":  "CURRENTの担当記録参照。Preview実Blob保存・期限・失敗フォールバックと接続先分離を確認。",
                      "completion":  "Previewと実機確認、本番配布、統合とtree整理。"
                  },
                  {
                      "id":  "pc-local-usage-report",
                      "state":  "pending",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "develop cda1b705。3分類・番号の架空画面を確認。本機で新UIの表示、再起動保持、検証APIの着信は待ち。",
                      "completion":  "常設develop通常起動、月別表示と再起動保持、選んだ月のみ／全期間の明示送信と検証環境到着を確認。"
                  },
                  {
                      "id":  "all-feature-usage-achievements",
                      "state":  "in_progress",
                      "branch":  "develop",
                      "worktree":  ".",
                      "next":  "develop 11c24111へ統合済み・旧tree削除済み。全71機能のうち67イベント計測フック＋4外部連携状態表示を実装。6.3.1.2 Dev MSIXでの実機表示確認待ち。",
                      "completion":  "全機能マスターの調査、イベント実装の照合、グラフ表示、各コンセプトと総合称号、送信の任意性、対象試験と実画面を確認。"
                  }
              ],
    "completed":  [
                      {
                          "evidence":  "my/保全/CURRENT自動整理-本運用導入-20261024",
                          "completedAt":  "2026-10-24T23:30:59.1623464+09:00",
                          "id":  "cockpit-current-maintenance"
                      },
                      {
                          "id":  "pre-release-security",
                          "completedAt":  "2026-10-25T00:14:32.1428287+09:00",
                          "evidence":  "my/保全/脆弱性調査-20261024"
                      },
                      {
                          "id":  "completed-worktree-cleanup",
                          "completedAt":  "2026-10-25T00:14:32.1477379+09:00",
                          "evidence":  "常設developと正式リリースmainの2か所。完了した作業ツリーと枝を削除済み"
                      },
                      {
                          "id":  "version-6-release",
                          "completedAt":  "2026-10-25T06:11:43.8120472+09:00",
                          "evidence":  "my/保全/リリース最終確認-20261024/Store6.0.0導入確認.json、正式版起動.jpg、正式QL.jpg"
                      },
                      {
                          "id":  "pr-ci-merge-recovery",
                          "completedAt":  "2026-10-25T01:36:34.754Z",
                          "evidence":  "my/保全/PRとCI運用是正-20261025/作業報告.md、85/86/87全CIと統合後Test成功、Ruleset25801862、常設1tree復帰"
                      },
                      {
                          "id":  "ci-release-followups",
                          "completedAt":  "2026-10-25T22:11:53.4968192+09:00",
                          "evidence":  "PR83クローズ・open0件、CLI本人push/admin権限確認済み。将来のGit認証は通常リリース確認事項。my/保全/作業残り整理-20261025/整理結果.md"
                      },
                      {
                          "id":  "public-guide-6.1-preparation",
                          "evidence":  "PR91/92、公開guide PR1〜4、develop201055ce統合後CI40201899519成功。my/保全/公開ガイド分離-20261025",
                          "completedAt":  "2026-10-25T23:36:32.4577619+09:00"
                      },
                      {
                          "completedAt":  "2026-10-26T19:04:50.013799+09:00",
                          "evidence":  "PR98/develop5de3b211・統合後Test40270628175全成功・開発Worker89fe7900定期確認・my/保全/自動化連携修正-20261026/作業報告.md",
                          "id":  "automation-coordination-hardening"
                      },
                      {
                          "id":  "document-ci-and-test-inventory",
                          "evidence":  "PR99/100、統合後Test40394874399/40397596254・Vercel成功、45実行単位/237ファイル・my/保全/文書CI見直し-20261027/作業報告.md",
                          "completedAt":  "2026-10-27T05:42:09.0614375+09:00"
                      },
                      {
                          "evidence":  "PR101/develop12ef2406・統合後Test40400253738/Vercel成功・9大分類/45実行単位/14機能/237ファイル・my/保全/検査分類-20261027/作業報告.md",
                          "id":  "test-inventory-categorization",
                          "completedAt":  "2026-10-27T06:01:06.574197+09:00"
                      },
                      {
                          "evidence":  "Astra二段階レビュー/追加2点採用・PR102/a1cd5b67/統合後Test40412117698とVercel成功・my/保全/検査順序-20261027/作業報告.md",
                          "completedAt":  "2026-10-27T07:26:29.7574945+09:00",
                          "id":  "test-execution-order-review"
                      },
                      {
                          "id":  "development-phase-taxonomy",
                          "evidence":  "PR103/develop1fa7e950・統合後Test40415889556/Vercel成功・開発工程9/工程作業15と既存45検査/237参照維持・my/保全/開発工程の分類-20261027/作業報告.md",
                          "completedAt":  "2026-10-27T07:57:42.3962007+09:00"
                      },
                      {
                          "id":  "usecase-test-matrix",
                          "completedAt":  "2026-10-27T12:37:28.5963831+09:00",
                          "evidence":  "my/保全/ユースケース検査マトリクス-20261027/マトリクス.md（9UC×45検査×2表、810セル照合）"
                      },
                      {
                          "id":  "test-only-taxonomy",
                          "completedAt":  "2026-10-27T22:54:33.5825887+09:00",
                          "evidence":  "PR104/develop038439ae・統合後Test40515791552/Vercel成功・Astra再レビュー・my/保全/ユースケース検査マトリクス-20261027/テスト専用分類・作業報告.md"
                      },
                      {
                          "id":  "ci-tauri-build-dedup",
                          "completedAt":  "2026-10-28T06:43:08.7629582+09:00",
                          "evidence":  "PR105/develop2509caca、PR Test40517873160/統合後Test40520349578・Vercel成功、MSIX画面build1回/導入起動成功、my/保全/CI画面ビルド重複削減-20261027/作業報告.md"
                      },
                      {
                          "id":  "web-feature-usage-measurement",
                          "completedAt":  "2026-10-28T07:02:53.8777181+09:00",
                          "evidence":  "PR106/develop18bbc2b0・統合後Test40589191570/Vercel全成功・通常3002/3005確認・tree/枝整理・my/保全/Web機能の利用計測-20261027/作業報告.md"
                      },
                      {
                          "id":  "local-ci-validation-reuse",
                          "completedAt":  "2026-10-28T18:50:00.8642417+09:00",
                          "evidence":  "PR107/develop51bbeaed・全件CI40663882847/統合後40666517414とVercel成功、3suite Verified/gate Audited・19分16→1分48・常設1tree復帰・my/保全/検査重複の運用改善-20261028/作業報告.md"
                      },
                      {
                          "id":  "release-device-verification",
                          "completedAt":  "2026-10-28T19:53:57.2016807+09:00",
                          "evidence":  "2026-10-28利用者判断で終了。追加測定/未確認を合格とはせず、問題発生時に再対応。CURRENTの残案件整理記録を参照。"
                      },
                      {
                          "id":  "performance-and-resource-verification",
                          "completedAt":  "2026-10-28T19:53:57.2165113+09:00",
                          "evidence":  "2026-10-28利用者判断で終了。追加測定/未確認を合格とはせず、問題発生時に再対応。CURRENTの残案件整理記録を参照。"
                      },
                      {
                          "id":  "usage-visibility-improvements",
                          "completedAt":  "2026-10-29T04:57:02.4052836+09:00",
                          "evidence":  "PR108/develop9a1b52cb・CI40676811522/40758256425とVercel成功、3005実画面/3002確認、今回tree/枝整理済み。my/保全/利用状況の見える化改善-20261028/作業報告.md"
                      },
                      {
                          "id":  "historical-unfinished-work-reconciliation",
                          "completedAt":  "2026-10-28T20:03:08.707Z",
                          "evidence":  "my/保全/旧作業の照合-20261028/照合結果.md・旧9枝.bundle verify/SHA256成功。旧枝保持、未採用計画を完了実装と扱わない"
                      },
                      {
                          "id":  "post-release-trash-cleanup",
                          "completedAt":  "2026-10-28T20:46:45.159Z",
                          "evidence":  "PR109/develop19e59f8c・全CI40762527773/統合後40765460368/Vercel成功。Windows11/UI5/E2E50・初期OFF/画像保持・常設1tree復帰。my/保全/ごみ箱90日整理-20261028/作業報告.md"
                      },
                      {
                          "id":  "release-procedure-visual-reorganization",
                          "completedAt":  "2026-10-30T16:46:08.8832954+09:00",
                          "evidence":  "PR113/3feadbfc・統合後Test41021211638/Vercel成功・8図表示確認・tree整理済み"
                      },
                      {
                          "id":  "release-procedure-consolidation",
                          "completedAt":  "2026-11-06T12:40:58.6451319+09:00",
                          "evidence":  "PR119・Astra再レビュー重大高なし・develop d43f0e1a・CI 42157727061成功・PC同期・旧手順書保全・作業tree整理"
                      },
                      {
                          "id":  "github-msix-dedup-review",
                          "completedAt":  "2026-11-06T13:33:02.274847+09:00",
                          "evidence":  "PR122 develop 8c5b672c、PR CI 42160973129・統合後CI 42162219374成功、MSIX省略・PC同期・作業tree整理"
                      },
                      {
                          "id":  "launcher-expand-tags",
                          "completedAt":  "2026-11-11T23:13:53.554Z",
                          "evidence":  "my/保全/ランチャータグ展開-20261112/実機試験結果.md、PR137/develop216eb1cb、タグ展開実機01〜07成功。位置復元は別修正PR138。"
                      },
                      {
                          "id":  "launcher-geometry-restore",
                          "completedAt":  "2026-11-12T09:36:21.523Z",
                          "evidence":  "my/保全/ランチャータグ展開-20261112/実機試験結果.md、PR138/developba61f037・全CI、6.2.0.3実機/20原本一致・tree/branch削除。"
                      },
                      {
                          "id":  "startup-screen-visibility",
                          "completedAt":  "2026-11-14T17:45:28.1670992+09:00",
                          "evidence":  "PR143/144全CI、develop6e598937通常起動、本人一般⑧確認、新Dev6.2.0.6 PC/QR/順序同期実機と原本21byte一致。my/保全/起動画面の表示設定-20261114、修正tree/branch整理済み。"
                      },
                      {
                          "id":  "launcher-web-environment",
                          "completedAt":  "2026-11-14T17:45:28.1824248+09:00",
                          "evidence":  "PR143/144全CI、develop6e598937通常起動、本人一般⑧確認、新Dev6.2.0.6 PC/QR/順序同期実機と原本21byte一致。my/保全/起動画面の表示設定-20261114、修正tree/branch整理済み。"
                      },
                      {
                          "id":  "web-sync-and-pwa-runtime-fixes",
                          "completedAt":  "2026-11-14T17:46:38.2336095+09:00",
                          "evidence":  "PR139/142/144全CI・develop6e598937、新MSIX0.6同期10.9秒/12件順序/21原本一致、本人iPhone赤字と現Preview順序一致確認。修正tree整理済み。"
                      },
                      {
                          "id":  "sent-video-local-playback",
                          "completedAt":  "2026-11-15T21:41:01.78Z",
                          "evidence":  "develop d82636a1、my/保全/4件完了-20261116、本人iPhone .3合格、今回作業tree/枝削除済み"
                      },
                      {
                          "id":  "release-procedure-targeted-tests-design",
                          "completedAt":  "2026-11-15T21:41:01.782Z",
                          "evidence":  "develop d82636a1、my/保全/4件完了-20261116、本人iPhone .3合格、今回作業tree/枝削除済み"
                      },
                      {
                          "id":  "web-iphone-feature-comparison",
                          "completedAt":  "2026-11-15T21:41:01.782Z",
                          "evidence":  "develop d82636a1、my/保全/4件完了-20261116、本人iPhone .3合格、今回作業tree/枝削除済み"
                      },
                      {
                          "id":  "release-procedure-role-visuals",
                          "completedAt":  "2026-11-15T21:41:01.782Z",
                          "evidence":  "develop d82636a1、my/保全/4件完了-20261116、本人iPhone .3合格、今回作業tree/枝削除済み"
                      },
                      {
                          "id":  "all-feature-targeted-test-selection-guideline",
                          "completedAt":  "2026-11-15T23:02:06.99Z",
                          "evidence":  "develop f8b1b710、docs/TEST_SELECTION_MATRIX.md、71機能/20分岐の照合と表示、今回tree/枝整理済み。アプリ試験実行なし。"
                      },
                      {
                          "id":  "requirements-function-source-test-traceability",
                          "completedAt":  "2026-11-16T19:43:51.123Z",
                          "evidence":  "develop05bf0e17、004_TEST方針正本・マスター要求16/機能71・共有ケース/環境/実機条件、文書照合/表示、今回tree枝整理。アプリ試験の追加0。my/保全/要求機能ソースのテスト対応-20261117"
                      },
                      {
                          "id":  "test-traceability-list-finish",
                          "completedAt":  "2026-11-17T23:52:20.7813555+09:00",
                          "evidence":  "bb716820、my/保全/テスト対応表の仕上げ-20261117。18表205行/要求16機能71/日本語概要と掲載対応照合、実ポータル撮影、今回tree/枝整理済み。試験不足は不足として保持。"
                      },
                      {
                          "id":  "test-list-integrated-into-004",
                          "completedAt":  "2026-11-18T06:22:31.1138144+09:00",
                          "evidence":  "c7c096cb、004の1.3節へ全205行内容不変で統合、実ポータル/旧リンク確認、画像44f8a0a6、今回tree/枝削除。my/保全/テスト仕様へ一覧を統合-20261118"
                      },
                      {
                          "id":  "tag-archive-folder-integration",
                          "completedAt":  "2026-11-19T05:19:48.9317187+09:00",
                          "evidence":  "develop b06a088c、通常tauri dev起動、CURRENT 2026-11-19記録"
                      }
                  ],
    "verifiedAt":  "2026-11-29T11:27:54.4317674+09:00",
    "reviewValidUntil":  "2026-11-30T11:27:54.4452469+09:00",
    "reviewedWorktrees":  "worktree D:/Users/uck/Documents/curry-project/ore-no-fusen\r\nHEAD 23c34cf92f23e87d9812b9a07e99eda9fcea2b24\r\nbranch refs/heads/develop\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/Discordからの画像返信\r\nHEAD 4885cf3d631541cee78b3e1fba4db3a57a44262d\r\nbranch refs/heads/codex/Discordからの画像返信\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/Drive画像の安全な整理\r\nHEAD fe6baff8e02cb7ec929a48278277596e67dc1372\r\nbranch refs/heads/codex/Drive画像の安全な整理\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/iPhone動画本番配信\r\nHEAD a50f24cbd765533fb36b38bccc68c19abb6d036f\r\nbranch refs/heads/codex/iPhone動画本番配信\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/お便り画像の保存先移行\r\nHEAD a5ed66fff4c67fad2f8c086bb8b6f944035d902e\r\nbranch refs/heads/codex/お便り画像の保存先移行\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/お便り画像失敗時の本文送信\r\nHEAD b4fa7267794856f91edc846f11cf671ab389b484\r\nbranch refs/heads/codex/お便り画像失敗時の本文送信\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/キャプチャ画像の共有\r\nHEAD 3f64ed5f1014cc3548b9c0475db3d652d093d504\r\nbranch refs/heads/codex/キャプチャ画像の共有\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/タグ操作の検証\r\nHEAD 0028ffd9758f7fafb3c281481ad45804a7217603\r\nbranch refs/heads/codex/タグ操作の検証\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/次回リリース準備\r\nHEAD a8fa8e612e97fee798b08fc91fb590e5fc6396c4\r\nbranch refs/heads/codex/次回リリース準備\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/正式リリース-6.2.2\r\nHEAD 95689d3134676300ee350630d274cdbf888d4718\r\nbranch refs/heads/codex/release-v6.2.2-73fa8c07\r\n\r\nworktree D:/Users/uck/Documents/curry-project/ore-no-fusen/.w/正式リリース-6.3.0\r\nHEAD f16ee379bb8063d46ef7f9999f770bff524dd3ce\r\nbranch refs/heads/codex/正式リリース-6.3.0\r\n\r\n"
}
