import { countMemberFeature } from './memberUsageQueue';

export const localOnlyUsageFeatures = [
  'note_pin', 'window_fold', 'notes_import', 'manual_backup',
  'note_opacity', 'markdown_save', 'filename_follow', 'monthly_backup', 'settings_open',
] as const;
export type LocalUsageFeature = typeof localOnlyUsageFeatures[number];
export function isLocalOnlyUsageFeature(feature: string) {
  return localOnlyUsageFeatures.some(name => name === feature);
}

export function trackLocalUsage(feature: LocalUsageFeature) {
  if (typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) {
    countMemberFeature(feature, 'local');
  }
}
