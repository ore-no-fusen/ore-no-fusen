import { countMemberFeature } from './memberUsageQueue';

export const localOnlyUsageFeatures = [
  'note_pin', 'window_fold', 'notes_import', 'manual_backup',
  'note_opacity', 'markdown_save', 'filename_follow', 'monthly_backup', 'settings_open',
  'pool_window', 'hotkey_ctrl_n', 'double_modifier_trigger', 'tray_new_note', 'new_note_button',
  'autostart_enable', 'screen_capture', 'clipboard_image_paste', 'drop_image_paste',
  'auto_save', 'explicit_save', 'auto_filename', 'initial_vault_setup',
  'bold_highlight', 'floating_format_bar', 'editor_hotkey',
  'image_annotate', 'image_crop', 'image_resize',
  'heading_format', 'checklist_format', 'table_format', 'mermaid_diagram', 'insert_datetime',
  'note_color', 'note_font_size', 'startup_restore', 'multi_monitor_rescue',
  'kanban_arrange', 'tag_filter', 'toggle_all_notes', 'quick_launcher_open',
  'atomic_save', 'backup_restore', 'note_trash', 'trash_cleanup_90d',
  'vault_change', 'privacy_view', 'sound_effect', 'language_switch',
  'desktop_shortcut', 'diagnostics_open', 'note_crystallize',
  'member_number_view', 'usage_analytics_view', 'feedback_hotline',
  'developer_board', 'support_developer', 'update_check',
] as const;
export type LocalUsageFeature = typeof localOnlyUsageFeatures[number];
export function isLocalOnlyUsageFeature(feature: string) {
  return localOnlyUsageFeatures.some(name => name === feature);
}

const recordedInSession = new Set<string>();

export function trackLocalUsage(feature: LocalUsageFeature) {
  if (typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) {
    countMemberFeature(feature, 'local');
  }
}

/** Record once per window/session so high-frequency or background features add zero ongoing overhead. */
export function trackLocalUsageOnce(feature: LocalUsageFeature) {
  if (recordedInSession.has(feature)) return;
  recordedInSession.add(feature);
  trackLocalUsage(feature);
}

export function resetLocalUsageOnceCache() {
  recordedInSession.clear();
}
