import { invoke } from '@tauri-apps/api/core';
import { trackEvent } from '../utils/analytics';

export type LauncherTab = 'shortcut' | 'qa' | 'term' | 'recipe';

export type QuickOpenItem = {
    path: string;
    title: string;
    tags: string[];
    launches: number;
    is_recipe: boolean;
};

export type LauncherState = {
    last_tab?: LauncherTab;
    orders: Record<LauncherTab, string[]>;
    selected_tags?: Partial<Record<LauncherTab, string>>;
};

export async function getLauncherState(): Promise<LauncherState> {
    return await invoke<LauncherState>('fusen_get_launcher_state');
}

export async function setLauncherLastTab(tab: LauncherTab): Promise<void> {
    await invoke('fusen_set_launcher_last_tab', { tab });
}

export async function setLauncherTagFilter(tab: LauncherTab, tag: string): Promise<void> {
    await invoke('fusen_set_launcher_tag_filter', { tab, tag });
}

export async function quickOpenNotes(tab: LauncherTab, query: string): Promise<QuickOpenItem[]> {
    return await invoke<QuickOpenItem[]>('fusen_quick_open_notes', { tab, query });
}

export type WebShareSyncSummary = { uploaded: number; applied: number; unchanged: number; revoked: number; held: string[] };
export async function syncQuickLauncherToWeb(): Promise<WebShareSyncSummary> {
    const result = await invoke<WebShareSyncSummary>('fusen_sync_quick_launcher_to_web');
    if (result.held.length === 0 || result.uploaded > 0 || result.applied > 0) {
        trackEvent('feature_used', { feature_name: 'web_sync' });
    }
    return result;
}

export async function openQuickNote(path: string): Promise<void> {
    await invoke('fusen_open_quick_note', { path, requestedAt: Date.now() });
}

export async function reorderQuickNote(
    tab: LauncherTab,
    path: string,
    direction: 'up' | 'down',
): Promise<void> {
    await invoke('fusen_reorder_quick_note', { tab, path, direction });
}

export async function removeFromShelf(path: string): Promise<void> {
    await invoke('fusen_remove_from_shelf', { path });
}

export async function renameQuickNote(path: string, title: string): Promise<void> {
    await invoke('fusen_rename_quick_note', { path, title });
}

export type StorageSnapshot = {recent?:QuickOpenItem[]; paths:string[]; items:QuickOpenItem[]; tags:string[]; tag_counts?:Record<string,number>};
export const storageSnapshot = (recentPaths: string[] = []) => invoke<StorageSnapshot>('fusen_storage_snapshot', { recentPaths });
export const storeQuickNote = (path:string) => invoke<void>('fusen_request_store', {path, requestedAt: Date.now()});
export const storeTag = (tag:string) => invoke<{stored:number;failed:string[]}>('fusen_store_tag', {tag});
export const registerTag = (tag:string) => invoke<{stored:number;failed:string[]}>('fusen_register_tag', {tag});
