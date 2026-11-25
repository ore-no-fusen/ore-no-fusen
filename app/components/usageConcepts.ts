export const usageConcepts = [
  { ja: 'すぐ書ける', en: 'Quick to write', features: [
    ['1-01', 'note_created', '付箋の作成', 'Create note'],
    ['1-02', 'note_edited', '付箋の編集', 'Edit note'],
    ['1-03', 'note_duplicate', '付箋の複製', 'Duplicate note'],
    ['1-04', 'image_attach', '画像の添付', 'Attach image'],
    ['1-05', 'notes_import', 'インポート', 'Import notes'],
  ] },
  { ja: '強調できる', en: 'Easy to emphasize', features: [
    ['2-01', 'outline_toggle', '本文の折りたたみ', 'Fold note outline'],
    ['2-02', 'alarm_set', 'アラームの設定', 'Set alarm'],
    ['2-03', 'window_fold', '付箋全体の折りたたみ', 'Fold note window'],
    ['2-04', 'note_pin', '最前面に固定', 'Pin note on top'],
  ] },
  { ja: 'そこにある', en: 'Always at hand', features: [
    ['3-01', 'note_read', '付箋の閲覧確認', 'Note viewing'],
    ['3-02', 'search_open', '検索画面を開く', 'Open search'],
    ['3-03', 'tag_add', 'タグの追加', 'Add tag'],
    ['3-04', 'note_archive', 'フォルダーへしまう', 'Move to folder'],
    ['3-05', 'launcher_store', 'ランチャーへしまう', 'Store in launcher'],
    ['3-06', 'iphone_send', 'iPhoneへ送信', 'Send to iPhone'],
    ['3-07', 'iphone_receive', 'iPhoneから受信', 'Receive from iPhone'],
    ['3-08', 'web_sync', 'Webと同期', 'Sync with Web'],
    ['3-09', 'web_guide_open', 'Web連携の入口を開く', 'Open Web setup'],
    ['3-10', 'manual_backup', '手動バックアップ', 'Manual backup'],
  ] },
] as const;
