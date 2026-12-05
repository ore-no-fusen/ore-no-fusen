---
layout: doc
aside: false
title: 俺の付箋 — 設計書ポータル
---

<style>
/* ===== DOC GRID ===== */
.doc-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 20px;
  align-items: start;
  margin-top: 24px;
}
@media (max-width: 768px) {
  .doc-grid { grid-template-columns: 1fr; }
}

/* ===== DOC CARD ===== */
.doc-card {
  break-inside: avoid;
  margin-bottom: 20px;
  background: white;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.05);
  border: 1px solid #e2e8f0;
  overflow: hidden;
}
html.dark .doc-card {
  background: #1e293b;
  border-color: #334155;
}

.doc-card-header {
  padding: 16px 20px;
  border-bottom: 1px solid #f1f5f9;
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
html.dark .doc-card-header {
  border-bottom-color: #334155;
}

.doc-badge {
  display: inline-block;
  font-size: 11px; font-weight: 800;
  border-radius: 6px;
  padding: 3px 8px;
  white-space: nowrap;
  margin-top: 2px;
}
.badge-000 { background: #ede9fe; color: #4c1d95; }
.badge-000i { background: #fae8ff; color: #86198f; }
.badge-001 { background: #dbeafe; color: #1e40af; }
.badge-002 { background: #dbeafe; color: #1e40af; }
.badge-003 { background: #dcfce7; color: #14532d; }
.badge-004 { background: #f3e8ff; color: #6b21a8; }
.badge-005 { background: #fee2e2; color: #991b1b; }
.badge-006 { background: #e0f2fe; color: #075985; }
.badge-007 { background: #fce7f3; color: #9d174d; }
.badge-008 { background: #ccfbf1; color: #115e59; }
.badge-100 { background: #ecfdf5; color: #065f46; }
.badge-101 { background: #fff7ed; color: #9a3412; }
.badge-200 { background: #fef3c7; color: #92400e; }

.doc-card-title {
  flex: 1;
  min-width: 0;
}
.doc-card-image {
  flex: 0 0 clamp(58px, 10vw, 96px);
  align-self: center;
}
.doc-card-title a {
  font-size: 15px; font-weight: 700;
  text-decoration: none;
}
.doc-card-title a:hover { text-decoration: underline; }
.doc-subtitle {
  font-size: 12px; color: #64748b;
  margin-top: 4px;
}

/* ===== TOC LIST ===== */
.toc-list {
  padding: 16px 20px;
}
.toc-section {
  margin-bottom: 8px;
}
.toc-sec-link {
  display: block;
  font-size: 13px; font-weight: 700;
  text-decoration: none;
  margin-bottom: 4px;
}

</style>

<div class="portal-header">
  <div style="display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 0.1em; color: #6d28d9; background: #ede9fe; border-radius: 99px; padding: 3px 10px; margin-bottom: 10px;">DESIGN DOCS PORTAL</div>
  <h1 style="font-size: 28px; font-weight: 800; margin-bottom: 6px; border: none;">俺の付箋 設計書</h1>
  <p style="font-size: 14px; color: #64748b;">Intention Layer、各設計書と関連文書の一覧。各リンクから該当箇所へ直接ジャンプできます。</p>
</div>

---

<script setup>
import DesignContents from './.vitepress/DesignContents.vue'
import ChapterThumbnail from './.vitepress/ChapterThumbnail.vue'
</script>

## 設計書の目次

<DesignContents />

設計書番号は3桁です。先頭の1桁が大区分、下2桁が区分内の通番です。新しい設計書は該当区分の次の通番を使い、既存番号は引き継ぎます。

この目次は利用目的から探す入口です。[103 機能ツリー](./000_FEATURE_TREE)では、機能を [すぐ書ける](./000_FEATURE_TREE#concept-write)・[強調できる](./000_FEATURE_TREE#concept-emphasize)・[そこにある](./000_FEATURE_TREE#concept-available) のコンセプトからたどれます。

基礎機能には、付箋やアプリとして日常的に必要な操作を置きます。拡張機能は、どの製品価値を伸ばすかを設計書に示します。既存の利用目的に操作を足す場合は該当ページへ置きます。問い合わせや配布など、アプリを支える仕事は共通設計と開発・運用で扱います。

## 各設計書の詳細

<div class="doc-grid">
  <!-- ===== 000-I ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-000i">101</span>
      <div class="doc-card-title">
        <a href="./000_INTENTION_LAYER">Intention Layer</a>
        <div class="doc-subtitle">AIエージェント時代の上位思想・プロダクト定義</div>
      </div>
      <a class="doc-card-image" href="./000_INTENTION_LAYER" aria-label="101 Intention Layerを開く">
        <ChapterThumbnail chapter="101" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#thesis">1. 中心となる主張（Thesis）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#problem">2. 解決したい問題（Problem）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#current-evidence">3. 現時点の根拠（Current Evidence）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#system-model">4. システムの考え方（System Model）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#ai-phone-direction">5. AIスマートフォンの方向性（AI Phone Direction）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#ai-partner-search">6. AI時代の協力相手を探す（AI Partner Search）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#ai%E3%82%A8%E3%83%BC%E3%82%B7%E3%82%99%E3%82%A7%E3%83%B3%E3%83%88%E6%99%82%E4%BB%A3%E3%81%AE-intention-layer">7. AIエージェント時代の Intention Layer</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_INTENTION_LAYER.html#%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">8. 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 000 ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-000">102</span>
      <div class="doc-card-title">
        <a href="./000_REQUIREMENTS">要求仕様</a>
        <div class="doc-subtitle">機能要件・非機能要件・USDM</div>
      </div>
      <a class="doc-card-image" href="./000_REQUIREMENTS" aria-label="102 要求仕様を開く">
        <ChapterThumbnail chapter="102" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_1-%E5%85%A8%E4%BD%93%E6%A6%82%E8%A6%81">1 全体概要</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_2-%E3%83%A9%E3%82%A4%E3%83%95%E3%82%B5%E3%82%A4%E3%82%AF%E3%83%AB%E8%A6%81%E4%BB%B6">2 ライフサイクル要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_3-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E7%AE%A1%E7%90%86%E8%A6%81%E4%BB%B6">3 データ管理要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_4-%E7%B7%A8%E9%9B%86%E3%83%BB%E8%A1%A8%E7%A4%BA%E8%A6%81%E4%BB%B6">4 編集・表示要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_5-%E6%A4%9C%E7%B4%A2%E3%83%BB%E6%95%B4%E7%90%86%E8%A6%81%E4%BB%B6">5 検索・整理要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_6-ui-ux-%E4%BB%95%E6%A7%98">6 UI/UX 仕様</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_7-%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%BC%E3%83%95%E3%82%A7%E3%83%BC%E3%82%B9%E4%BB%95%E6%A7%98">7 インターフェース仕様</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_8-%E9%9D%9E%E6%A9%9F%E8%83%BD%E8%A6%81%E4%BB%B6">8 非機能要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_9-iphone-%E9%80%A3%E6%90%BA%E8%A6%81%E4%BB%B6">9 iPhone 連携要件</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./000_REQUIREMENTS.html#_10-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">10 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 001 ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-001">104</span>
      <div class="doc-card-title">
        <a href="./001_OVERVIEW">システム全体像</a>
        <div class="doc-subtitle">登場人物・技術スタック・データフロー</div>
      </div>
      <a class="doc-card-image" href="./001_OVERVIEW" aria-label="104 システム全体像を開く">
        <ChapterThumbnail chapter="104" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_0-%E4%B8%8A%E4%BD%8D%E6%80%9D%E6%83%B3">0 上位思想</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_1-%E7%99%BB%E5%A0%B4%E4%BA%BA%E7%89%A9">1 登場人物</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_2-%E6%8A%80%E8%A1%93%E3%82%B9%E3%82%BF%E3%83%83%E3%82%AF">2 技術スタック</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_3-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%83%95%E3%83%AD%E3%83%BC%E6%A6%82%E8%A6%81-2%E3%81%A4%E3%81%AE%E3%83%95%E3%83%AD%E3%83%BC">3 データフロー概要（2つのフロー）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_4-%E3%81%AA%E3%81%9B%E3%82%99-vercel-%E3%81%8B%E3%82%99%E5%BF%85%E8%A6%81%E3%81%8B">4 なぜ Vercel が必要か</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./001_OVERVIEW.html#_5-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">5 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 002 ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-002">201</span>
      <div class="doc-card-title">
        <a href="./002_PC">PCローカル・UI設計</a>
        <div class="doc-subtitle">画面構成・モジュール構造・データ構造</div>
      </div>
      <a class="doc-card-image" href="./002_PC" aria-label="201 PCローカル・UI設計を開く">
        <ChapterThumbnail chapter="201" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_1-%E7%94%BB%E9%9D%A2%E6%A7%8B%E6%88%90">1 画面構成</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_2-%E3%83%A2%E3%82%B7%E3%82%99%E3%83%A5%E3%83%BC%E3%83%AB%E6%A7%8B%E9%80%A0">2 モジュール構造</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_3-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E6%A7%8B%E9%80%A0">3 データ構造</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_4-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%83%95%E3%83%AD%E3%83%BC">4 データフロー</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_5-ui-%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%A9%E3%82%AF%E3%82%B7%E3%83%A7%E3%83%B3">5 UI インタラクション</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_6-%E6%A9%9F%E8%83%BD%E4%B8%80%E8%A6%A7">6 機能一覧</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_7-%E3%82%A8%E3%83%A9%E3%83%BC%E3%83%8F%E3%83%B3%E3%83%88%E3%82%99%E3%83%AA%E3%83%B3%E3%82%AF%E3%82%99%E3%83%BB%E3%83%AA%E3%82%AB%E3%83%8F%E3%82%99%E3%83%AA%E6%96%B9%E9%87%9D">7 エラーハンドリング・リカバリ方針</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_8-%E7%92%B0%E5%A2%83%E5%A4%89%E6%95%B0%E3%83%BB%E3%82%B7%E3%83%BC%E3%82%AF%E3%83%AC%E3%83%83%E3%83%88">8 環境変数・シークレット</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_9-%E4%BB%98%E7%AE%8B%E3%81%AE%E6%95%B4%E5%88%97-%E3%82%AB%E3%83%B3%E3%83%8F%E3%82%99%E3%83%B3%E6%95%B4%E5%88%97">9 付箋の整列（カンバン整列）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_10-%E3%82%AF%E3%82%99%E3%83%AD%E3%83%BC%E3%83%8F%E3%82%99%E3%83%AB%E3%83%9B%E3%83%83%E3%83%88%E3%82%AD%E3%83%BC">10 グローバルホットキー</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_11-%E7%B5%90%E6%99%B6%E5%8C%96%E3%81%A8%E3%83%AC%E3%82%B7%E3%83%92%E3%82%9A%E6%A9%9F%E8%83%BD">11 結晶化とレシピ機能</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./002_PC.html#_12-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">12 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 003 ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-003">301</span>
      <div class="doc-card-title">
        <a href="./003_IPHONE">クラウド同期・iPhone設計</a>
        <div class="doc-subtitle">Service Worker・データ構造・データフロー</div>
      </div>
      <a class="doc-card-image" href="./003_IPHONE" aria-label="301 クラウド同期・iPhone設計を開く">
        <ChapterThumbnail chapter="301" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_1-%E7%94%BB%E9%9D%A2%E6%A7%8B%E6%88%90">1 画面構成</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_2-%E3%83%A2%E3%82%B7%E3%82%99%E3%83%A5%E3%83%BC%E3%83%AB%E6%A7%8B%E9%80%A0">2 モジュール構造</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_3-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E6%A7%8B%E9%80%A0">3 データ構造</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_4-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%83%95%E3%83%AD%E3%83%BC">4 データフロー</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_5-ui-%E3%82%A4%E3%83%B3%E3%82%BF%E3%83%A9%E3%82%AF%E3%82%B7%E3%83%A7%E3%83%B3">5 UI インタラクション</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_6-%E6%A9%9F%E8%83%BD%E4%B8%80%E8%A6%A7">6 機能一覧</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_7-%E3%82%A8%E3%83%A9%E3%83%BC%E3%83%8F%E3%83%B3%E3%83%88%E3%82%99%E3%83%AA%E3%83%B3%E3%82%AF%E3%82%99%E3%83%BB%E3%83%AA%E3%82%AB%E3%83%8F%E3%82%99%E3%83%AA%E6%96%B9%E9%87%9D">7 エラーハンドリング・リカバリ方針</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./003_IPHONE.html#_8-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">8 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 004 ===== -->
  <div class="doc-card">
    <div class="doc-card-header">
      <span class="doc-badge badge-004">402</span>
      <div class="doc-card-title">
        <a href="./004_TEST">テスト設計</a>
        <div class="doc-subtitle">テスト戦略・対象一覧・実行方法</div>
      </div>
      <a class="doc-card-image" href="./004_TEST" aria-label="402 テスト設計を開く">
        <ChapterThumbnail chapter="402" />
      </a>
    </div>
    <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_1-%E3%83%86%E3%82%B9%E3%83%88%E6%88%A6%E7%95%A5-%E3%83%92%E3%82%9A%E3%83%A9%E3%83%9F%E3%83%83%E3%83%88%E3%82%99">1 テスト戦略（ピラミッド）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_2-%E3%83%A6%E3%83%8B%E3%83%83%E3%83%88%E3%83%86%E3%82%B9%E3%83%88%E4%B8%80%E8%A6%A7-vitest">2 ユニットテスト一覧（Vitest）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_3-e2e%E3%83%86%E3%82%B9%E3%83%88%E4%B8%80%E8%A6%A7-playwright">3 E2Eテスト一覧（Playwright）</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#filedrop%E3%81%AE%E5%8F%97%E3%81%91%E5%85%A5%E3%82%8C%E3%83%BB%E5%9B%9E%E5%B8%B0%E7%A2%BA%E8%AA%8D">FileDropの受け入れ・回帰確認</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_4-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%83%AD%E3%82%B9%E3%83%88%E9%98%B2%E6%AD%A2%E3%82%B1%E3%82%99%E3%83%BC%E3%83%88">4 データロスト防止ゲート</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_5-%E3%83%86%E3%82%B9%E3%83%88%E5%AE%9F%E8%A1%8C%E6%96%B9%E6%B3%95">5 テスト実行方法</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_6-%E3%82%AB%E3%83%8F%E3%82%99%E3%83%AC%E3%83%83%E3%82%B7%E3%82%99%E5%A4%96%E3%81%AE%E9%A0%98%E5%9F%9F">6 カバレッジ外の領域</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./004_TEST.html#_7-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">7 改版履歴</a></div>
    </div>
  </div>

  <!-- ===== 005 / 006 ===== -->
  <div style="display: flex; flex-direction: column; gap: 20px;">
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-005">502</span>
        <div class="doc-card-title">
          <a href="./005_GLOSSARY">用語集</a>
          <div class="doc-subtitle">専門用語・略語一覧</div>
        </div>
        <a class="doc-card-image" href="./005_GLOSSARY" aria-label="502 用語集を開く">
          <ChapterThumbnail chapter="502" />
        </a>
      </div>
    </div>
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-006">401</span>
        <div class="doc-card-title">
          <a href="./006_ARCHITECTURE">4+1 Viewアーキテクチャ</a>
          <div class="doc-subtitle">4+1 View Model・システム全体俯瞰図</div>
        </div>
        <a class="doc-card-image" href="./006_ARCHITECTURE" aria-label="401 4+1 Viewアーキテクチャを開く">
          <ChapterThumbnail chapter="401" />
        </a>
      </div>
    </div>
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-007">404</span>
        <div class="doc-card-title">
          <a href="./007_COMMUNICATION">コミュニケーション設計</a>
          <div class="doc-subtitle">ユーザーと開発者の 1 対 1 掲示板</div>
        </div>
        <a class="doc-card-image" href="./007_COMMUNICATION" aria-label="404 コミュニケーション設計を開く">
          <ChapterThumbnail chapter="404" />
        </a>
      </div>
    </div>
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-008">403</span>
        <div class="doc-card-title">
          <a href="./008_DISTRIBUTION">配布設計（MSIX / MSI）</a>
          <div class="doc-subtitle">Microsoft Store MSIXへの一本化と既存版からの移行設計</div>
        </div>
        <a class="doc-card-image" href="./008_DISTRIBUTION" aria-label="403 配布設計（MSIX / MSI）を開く">
          <ChapterThumbnail chapter="403" />
        </a>
      </div>
      <div class="toc-list">
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_1-%E7%9B%AE%E7%9A%84">1 目的</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_2-%E3%83%AA%E3%83%AA%E3%83%BC%E3%82%B9%E6%AE%B5%E9%9A%8E">2 リリース段階</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_3-%E9%85%8D%E5%B8%83%E3%83%BB%E5%85%AC%E9%96%8B%E7%B5%8C%E8%B7%AF">3 配布・公開経路</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_4-%E7%BD%B2%E5%90%8D%E3%81%A8store%E6%8F%90%E5%87%BA">4 署名とStore提出</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_5-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E7%A7%BB%E8%A1%8C">5 データ移行</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_6-%E8%87%AA%E5%8B%95%E8%B5%B7%E5%8B%95">6 自動起動</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_7-%E6%9B%B4%E6%96%B0">7 更新</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_8-%E3%83%AA%E3%83%AA%E3%83%BC%E3%82%B9%E3%83%95%E3%83%AD%E3%83%BC">8 リリースフロー</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_9-%E5%88%B6%E7%B4%84%E3%81%A8%E6%A4%9C%E8%A8%BC">9 制約と検証</a></div>
      <div class="toc-section"><a class="toc-sec-link" href="./008_DISTRIBUTION.html#_10-%E6%94%B9%E7%89%88%E5%B1%A5%E6%AD%B4">10 改版履歴</a></div>
      </div>
    </div>
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-100">503</span>
        <div class="doc-card-title">
          <a href="./100_PRIVACY">プライバシーポリシー</a>
          <div class="doc-subtitle">Google Drive連携・ログ・データ削除方針</div>
        </div>
        <a class="doc-card-image" href="./100_PRIVACY" aria-label="503 プライバシーポリシーを開く">
          <ChapterThumbnail chapter="503" />
        </a>
      </div>
    </div>
    <div class="doc-card" style="margin-bottom: 0;">
      <div class="doc-card-header">
        <span class="doc-badge badge-101">504</span>
        <div class="doc-card-title">
          <a href="./101_TERMS">利用規約</a>
          <div class="doc-subtitle">利用条件・免責事項・外部サービスの扱い</div>
        </div>
        <a class="doc-card-image" href="./101_TERMS" aria-label="504 利用規約を開く">
          <ChapterThumbnail chapter="504" />
        </a>
      </div>
    </div>
  </div>
</div>
