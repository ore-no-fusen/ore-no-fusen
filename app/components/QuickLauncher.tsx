'use client';

import { recentPaths, rememberNote, clearRecent } from './recentNotes';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SharedWebQr from './SharedWebQr';
import LauncherTagActions, { type LauncherTagMenu } from './LauncherTagActions';
import LauncherTagFilter from './LauncherTagFilter';
import LauncherAppActions from './LauncherAppActions';
import { formatWebSyncProgress } from '../utils/webSyncProgress';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
    storageSnapshot,
    storeQuickNote,
    getLauncherState,
    openQuickNote,
    quickOpenNotes,
    QuickOpenItem,
    LauncherTab,
    removeFromShelf,
    renameQuickNote,
    reorderQuickNote,
    setLauncherLastTab,
    setLauncherTagFilter,
    syncQuickLauncherToWeb,
} from '../api/launcher';
import { truncateRecipeName } from '../utils/recipeFormat';
import { getUserTags } from '../utils/reservedTags';
import PinTackIcon from './PinTackIcon';
import { playPinToggleSound } from '../utils/pinToggleSound';
import { LAUNCHER_SHELF_CHANGED_EVENT, shouldReloadLauncherForEvent } from '../utils/launcherEvents';
import { useSettings } from '@/lib/settings-store';
import { getTranslation, type Language } from '@/lib/i18n';
import { trackLocalUsageOnce } from '../utils/localUsageFeatures';

type LauncherTabConfig = {
    key: LauncherTab;
    label: string;
};

type ContextMenuState = {
    x: number;
    y: number;
    item: QuickOpenItem;
} | null;

export const LAUNCHER_TABS: LauncherTabConfig[] = [
    { key: 'shortcut', label: 'ランチャー' },
    { key: 'qa', label: 'QA' },
    { key: 'term', label: '用語集' },
    { key: 'recipe', label: '手順' },
];

export function isLauncherTab(value: string | undefined | null): value is LauncherTab {
    return value === 'shortcut' || value === 'qa' || value === 'term' || value === 'recipe';
}

export function normalizeLauncherTab(value: string | undefined | null): LauncherTab {
    return isLauncherTab(value) ? value : 'recipe';
}

export function tabToReservedTag(tab: LauncherTab): LauncherTab {
    return tab;
}

export function emptyMessageForTab(tab: LauncherTab, language: Language = 'ja'): string {
    const isEnglish = language === 'en';
    switch (tab) {
        case 'recipe':
            return isEnglish ? 'Right-click a blue note and choose “Create Recipe” to make your first recipe.' : '青付箋を右クリック → レシピにする で最初のレシピを作れます。';
        case 'shortcut':
            return isEnglish ? 'Right-click a note and choose “Register in Launcher” to add it here.' : '付箋を右クリック → ランチャーに登録 で追加できます。';
        case 'qa':
            return isEnglish ? 'Right-click a note and choose “❓ Create Q&A” to make your first Q&A.' : '付箋を右クリック → ❓ QAにする で最初のQAを作れます。';
        case 'term':
            return isEnglish ? 'Right-click a note and choose “📖 Create Term” to make your first term.' : '付箋を右クリック → 📖 用語にする で最初の用語を作れます。';
    }
}

export function nextSelectionIndex(current: number, itemCount: number, direction: 'up' | 'down'): number {
    if (itemCount <= 0) {
        return 0;
    }

    if (direction === 'up') {
        return current <= 0 ? itemCount - 1 : current - 1;
    }

    return current >= itemCount - 1 ? 0 : current + 1;
}

export function nextTab(current: LauncherTab, direction: 'left' | 'right'): LauncherTab {
    const currentIndex = LAUNCHER_TABS.findIndex((tab) => tab.key === current);
    const safeIndex = currentIndex >= 0 ? currentIndex : LAUNCHER_TABS.length - 1;
    const delta = direction === 'left' ? -1 : 1;
    const nextIndex = (safeIndex + delta + LAUNCHER_TABS.length) % LAUNCHER_TABS.length;
    return LAUNCHER_TABS[nextIndex].key;
}

export function removeActionLabel(tab: LauncherTab, language: Language = 'ja'): string {
    return language === 'en'
        ? (tab === 'shortcut' ? 'Remove from Launcher' : 'Move to Trash')
        : (tab === 'shortcut' ? getTranslation(language)('menu.favoriteRemove') : 'ゴミ箱へ移動');
}

export function isLatestLauncherRequest(requestId: number, currentRequestId: number): boolean {
    return requestId === currentRequestId;
}

export const ALL_TAGS_FILTER = '__all__';
export const UNCLASSIFIED_TAG_FILTER = '__unclassified__';

export function launcherTagOptions(items: QuickOpenItem[]): string[] {
    const seen = new Set<string>();
    let hasUnclassified = false;
    for (const item of items) {
        const userTags = getUserTags(item.tags);
        if (userTags.length === 0) hasUnclassified = true;
        userTags.forEach((tag) => seen.add(tag));
    }
    const tags = Array.from(seen).sort((a, b) => a.localeCompare(b, 'ja'));
    return hasUnclassified ? [...tags, UNCLASSIFIED_TAG_FILTER] : tags;
}

export function filterLauncherItemsByTag(items: QuickOpenItem[], filter: string): QuickOpenItem[] {
    if (!filter || filter === ALL_TAGS_FILTER) return items;
    if (filter === UNCLASSIFIED_TAG_FILTER) {
        return items.filter((item) => getUserTags(item.tags).length === 0);
    }
    return items.filter((item) => getUserTags(item.tags).includes(filter));
}


function useDebouncedValue(value: string, delayMs: number): string {
    const [debounced, setDebounced] = useState(value);

    useEffect(() => {
        const timer = window.setTimeout(() => setDebounced(value), delayMs);
        return () => window.clearTimeout(timer);
    }, [value, delayMs]);

    return debounced;
}

async function closeLauncherWindow() {
    // 閉じずに隠す（作り置き方式。次回の Ctrl+P を速くする）
    await getCurrentWindow().hide();
}

export default function QuickLauncher() {
    const { settings } = useSettings();
    const language = settings.language;
    const t = getTranslation(language);
    const isEnglish = language === 'en';
    const launcherTabs = LAUNCHER_TABS.map((tab) => ({
        ...tab,
        label: isEnglish
            ? ({ shortcut: 'Launcher', qa: 'Q&A', term: 'Terms', recipe: 'Recipes' } as const)[tab.key]
            : tab.label,
    }));
    const [activeTab, setActiveTab] = useState<LauncherTab>('recipe');
    const [query, setQuery] = useState('');
    const [storedPaths, setStoredPaths] = useState<string[]>([]);
    const [recent, setRecent] = useState<QuickOpenItem[]>([]);
    const [storedItems, setStoredItems] = useState<QuickOpenItem[]>([]);
    const [allTags, setAllTags] = useState<string[]>([]);
    const [showStored, setShowStored] = useState(false);
    const [tagMenu, setTagMenu] = useState<LauncherTagMenu>(null);
    const [busy, setBusy] = useState(false);
    const [webSyncBusy, setWebSyncBusy] = useState(false);
    const [alwaysOnTop, setAlwaysOnTop] = useState(true);
    const [pinBusy, setPinBusy] = useState(true);
    const operationRef = useRef(false);
    const [items, setItems] = useState<QuickOpenItem[]>([]);
    const [tagFilters, setTagFilters] = useState<Partial<Record<LauncherTab, string>>>({});
    const tagFiltersRef = useRef(tagFilters);
    tagFiltersRef.current = tagFilters;
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [webSyncMessage, setWebSyncMessage] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
    const [renameTarget, setRenameTarget] = useState<{ path: string; value: string } | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const [storageFailed, setStorageFailed] = useState(false);
    const [listFailed, setListFailed] = useState(false);
    const storageLocked = activeTab === 'shortcut' && storageFailed;
    const requestGenerationRef = useRef(0);
    const debouncedQuery = useDebouncedValue(query, 120);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const active = await getCurrentWindow().isAlwaysOnTop();
                if (!cancelled) setAlwaysOnTop(active);
            } catch { /* Keep the existing window default if the query fails. */ }
            finally { if (!cancelled) setPinBusy(false); }
        })();
        return () => { cancelled = true; };
    }, []);

    const toggleAlwaysOnTop = async () => {
        if (pinBusy) return;
        setPinBusy(true);
        try {
            const next = !alwaysOnTop;
            await getCurrentWindow().setAlwaysOnTop(next);
            setAlwaysOnTop(next);
            playPinToggleSound(!next);
        } catch {
            setError(isEnglish ? 'Could not change always-on-top.' : '最前面の設定を変更できませんでした。');
        } finally { setPinBusy(false); }
    };

    const reloadItems = useCallback(async (tab: LauncherTab, search: string) => {
        const requestId = ++requestGenerationRef.current;
        setIsLoading(true);
        setError(null);
        try {
            const [list, snapshot] = await Promise.allSettled([quickOpenNotes(tabToReservedTag(tab), search), storageSnapshot(recentPaths())]);
            if (!isLatestLauncherRequest(requestId, requestGenerationRef.current)) return;
            const nextItems = list.status === 'fulfilled' ? list.value : [];
            setListFailed(list.status === 'rejected');
            setItems(nextItems);
            setSelectedIndex(current => Math.min(current, Math.max(nextItems.length - 1, 0)));
            setStorageFailed(snapshot.status === 'rejected');
            if (snapshot.status === 'rejected') {
                setRecent([]);
                setStoredPaths([]);
                setStoredItems([]);
                setAllTags([]);
                setShowStored(false);
                setTagMenu(null);
                setContextMenu(null);
                return;
            }
            const storage = snapshot.value;
            setRecent(storage.recent ?? []);
            setStoredPaths(storage.paths);
            setStoredItems(storage.items);
            setAllTags(storage.tags);
            const selectedTag = tagFiltersRef.current.shortcut;
            if (tab === 'shortcut' && selectedTag && selectedTag !== ALL_TAGS_FILTER && !storage.tags.includes(selectedTag)) {
                setTagFilters(current => ({ ...current, shortcut: ALL_TAGS_FILTER }));
                void setLauncherTagFilter('shortcut', ALL_TAGS_FILTER).catch(() => {});
            }
        } catch (e) {
            if (!isLatestLauncherRequest(requestId, requestGenerationRef.current)) return;
            console.error('[QuickLauncher] Failed to load items:', e);
            setItems([]);
            setError(isEnglish ? 'Could not load items. Please try again.' : (e instanceof Error ? e.message : String(e)));
        } finally {
            if (isLatestLauncherRequest(requestId, requestGenerationRef.current)) {
                setIsLoading(false);
            }
        }
    }, [isEnglish]);

    useEffect(() => {
        let disposed = false;
        let dispose: (() => void) | undefined;
        listen('fusen:storage_changed', () => { if (!operationRef.current) void reloadItems(activeTab, debouncedQuery); }).then(fn => { if(disposed) fn(); else dispose=fn; });
        return () => { disposed=true; dispose?.(); };
    }, [activeTab, debouncedQuery, reloadItems]);
    useEffect(() => {
        let cancelled = false;
        getLauncherState()
            .then((state) => {
                if (cancelled) return;
                setActiveTab(normalizeLauncherTab(state.last_tab));
                setTagFilters(state.selected_tags ?? {});
            })
            .catch(() => {
                if (!cancelled) setActiveTab('recipe');
            })
            .finally(() => {
                if (!cancelled) inputRef.current?.focus();
            });

        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        reloadItems(activeTab, debouncedQuery);
    }, [activeTab, debouncedQuery, reloadItems]);

    useEffect(() => {
        let cancelled = false;
        let unlisten: (() => void) | undefined;

        listen(LAUNCHER_SHELF_CHANGED_EVENT, () => {
            if (!operationRef.current && shouldReloadLauncherForEvent(LAUNCHER_SHELF_CHANGED_EVENT)) {
                reloadItems(activeTab, debouncedQuery);
            }
        })
            .then((cleanup) => {
                if (cancelled) {
                    cleanup();
                    return;
                }
                unlisten = cleanup;
            })
            .catch((e) => {
                console.error('[QuickLauncher] failed to listen shelf changes:', e);
            });

        return () => {
            cancelled = true;
            unlisten?.();
        };
    }, [activeTab, debouncedQuery, reloadItems]);

    useEffect(() => {
        let cancelled = false;
        let unlisten: (() => void) | undefined;

        listen('fusen:launcher_shown', () => {
            reloadItems(activeTab, debouncedQuery);
            setSelectedIndex(0);
            inputRef.current?.focus();
            inputRef.current?.select();
        })
            .then((cleanup) => {
                if (cancelled) {
                    cleanup();
                    return;
                }
                unlisten = cleanup;
            })
            .catch((e) => {
                console.error('[QuickLauncher] failed to listen shown event:', e);
            });

        return () => {
            cancelled = true;
            unlisten?.();
        };
    }, [activeTab, debouncedQuery, reloadItems]);

    useEffect(() => {
        const closeContextMenu = () => setContextMenu(null);
        window.addEventListener('click', closeContextMenu);
        return () => window.removeEventListener('click', closeContextMenu);
    }, []);

    const switchTab = useCallback(async (tab: LauncherTab) => {
        setActiveTab(tab);
        setSelectedIndex(0);
        setContextMenu(null);
        inputRef.current?.focus();
        try {
            await setLauncherLastTab(tab);
        } catch {
            // UI state should remain responsive even if persistence fails.
        }
    }, []);

    const openItem = useCallback(async (item: QuickOpenItem) => {
        if (operationRef.current || storageLocked) return;
        await openQuickNote(item.path);
        if (!item.tags.some(t => ['qa', 'recipe', 'term'].includes(t))) rememberNote(item.path);
    }, [storageLocked]);

    const activeTagFilter = storageLocked ? ALL_TAGS_FILTER : tagFilters[activeTab] ?? ALL_TAGS_FILTER;
    const storageSource = activeTab === 'shortcut' && showStored ? storedItems.filter(i => !query.trim() || (i.title+' '+i.tags.join(' ')).toLowerCase().includes(query.trim().toLowerCase())) : items;
    const tagOptions = useMemo(() => activeTab === 'shortcut' ? allTags : launcherTagOptions(storageSource), [activeTab, allTags, storageSource]);
    const changeStorage = async (item: QuickOpenItem) => {
        if (operationRef.current || storageLocked) return;
        operationRef.current = true; setBusy(true); setError(null);
        try {
            const takingOut = storedPaths.includes(item.path);
            if (takingOut) await openQuickNote(item.path);
            else await storeQuickNote(item.path);
            setStoredPaths(prev => takingOut ? prev.filter(path => path !== item.path) : Array.from(new Set([...prev, item.path])));
            setStoredItems(prev => takingOut ? prev.filter(note => note.path !== item.path) : [...prev.filter(note => note.path !== item.path), item]);
            // The transaction is done; reconciliation must not hold the action buttons disabled.
            void reloadItems(activeTab, debouncedQuery);
        } catch(e) { setError(String(e)); }
        finally { operationRef.current = false; setBusy(false); }
    };
    const displayTagOptions = useMemo(() => {
        if (activeTab !== 'shortcut' && activeTagFilter !== ALL_TAGS_FILTER && !tagOptions.includes(activeTagFilter)) {
            return [activeTagFilter, ...tagOptions];
        }
        return tagOptions;
    }, [activeTab, activeTagFilter, tagOptions]);
    const visibleItems = useMemo(
        () => filterLauncherItemsByTag(storageSource, activeTagFilter),
        [storageSource, activeTagFilter],
    );
    const selectedItem = useMemo(() => visibleItems[selectedIndex] ?? null, [visibleItems, selectedIndex]);

    const selectTagFilter = useCallback((tag: string) => {
        setTagFilters((current) => ({ ...current, [activeTab]: tag }));
        setSelectedIndex(0);
        setContextMenu(null);
        inputRef.current?.focus();
        setLauncherTagFilter(activeTab, tag).catch(() => {});
        trackLocalUsageOnce('tag_filter');
    }, [activeTab]);

    useEffect(() => {
        setSelectedIndex((current) => Math.min(current, Math.max(visibleItems.length - 1, 0)));
    }, [visibleItems.length]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === 'Escape') {
            if (contextMenu) {
                setContextMenu(null);
                return;
            }
            e.preventDefault();
            closeLauncherWindow().catch(() => {});
            return;
        }

        if (operationRef.current || (e.target as HTMLElement).closest('button')) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            switchTab(nextTab(activeTab, e.key === 'ArrowLeft' ? 'left' : 'right')).catch(() => {});
            return;
        }

        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex((current) =>
                nextSelectionIndex(current, visibleItems.length, e.key === 'ArrowUp' ? 'up' : 'down'),
            );
            return;
        }

        if (e.key === 'Enter' && selectedItem) {
            e.preventDefault();
            openItem(selectedItem).catch((error) => {
                console.error('[QuickLauncher] Failed to open item:', error);
                setError(isEnglish ? 'Could not open the item. Please try again.' : String(error));
            });
        }
    }, [activeTab, contextMenu, isEnglish, openItem, selectedItem, switchTab, visibleItems.length]);

    const handleReorder = useCallback(async (direction: 'up' | 'down', item?: QuickOpenItem) => {
        const targetItem = item ?? contextMenu?.item;
        if (!targetItem) return;
        const targetPath = targetItem.path;
        setContextMenu(null);
        try {
            await reorderQuickNote(activeTab, targetPath, direction);
            await reloadItems(activeTab, debouncedQuery);
            setSelectedIndex((current) => nextSelectionIndex(current, Math.max(items.length, 1), direction));
        } catch (e) {
            console.error('[QuickLauncher] Failed to reorder item:', e);
            setError(isEnglish ? 'Could not reorder the item. Please try again.' : (e instanceof Error ? e.message : String(e)));
        }
    }, [activeTab, contextMenu, debouncedQuery, isEnglish, items.length, reloadItems]);

    const handleRemove = useCallback(async (item?: QuickOpenItem) => {
        const targetItem = item ?? contextMenu?.item;
        if (!targetItem) return;
        const targetPath = targetItem.path;
        setContextMenu(null);
        if (activeTab === 'shortcut' && !window.confirm(isEnglish
            ? 'Remove this item from Launcher? The note will not be deleted.'
            : 'ランチャーから登録解除しますか？（付箋は消えません）')) {
            return;
        }

        try {
            if (storedPaths.includes(targetPath)) { await openQuickNote(targetPath); }
            await removeFromShelf(targetPath);
            await reloadItems(activeTab, debouncedQuery);
        } catch (e) {
            console.error('[QuickLauncher] Failed to remove item:', e);
            setError(isEnglish ? 'Could not remove the item. Please try again.' : (e instanceof Error ? e.message : String(e)));
        }
    }, [activeTab, contextMenu, debouncedQuery, isEnglish, reloadItems, storedPaths]);

    const startRename = useCallback((item?: QuickOpenItem) => {
        const targetItem = item ?? contextMenu?.item;
        if (!targetItem) return;
        setContextMenu(null);
        setRenameTarget({ path: targetItem.path, value: targetItem.title });
    }, [contextMenu]);

    const submitRename = useCallback(async () => {
        if (!renameTarget) return;
        const { path, value } = renameTarget;
        if (!value.trim()) return;
        setRenameTarget(null);
        try {
            await renameQuickNote(path, value);
            await reloadItems(activeTab, debouncedQuery);
        } catch (e) {
            console.error('[QuickLauncher] Failed to rename item:', e);
            setError(isEnglish ? 'Could not rename the item. Please try again.' : (e instanceof Error ? e.message : String(e)));
        }
    }, [renameTarget, activeTab, debouncedQuery, isEnglish, reloadItems]);

    const syncLauncherToWeb = useCallback(async () => {
        if (webSyncBusy) return;
        setWebSyncBusy(true);
        const started = performance.now();
        setWebSyncMessage(isEnglish ? 'Connecting to Google Drive…' : 'Google Driveに接続しています…');
        let unlistenProgress: (() => void) | undefined;
        try {
            unlistenProgress = await listen<unknown>('fusen:web_sync_progress', ({ payload }) => {
                const text=formatWebSyncProgress(payload,isEnglish);
                if(text) setWebSyncMessage(text);
            }).catch(() => undefined);
            const result = await syncQuickLauncherToWeb();
            const seconds = ((performance.now() - started) / 1000).toFixed(1);
            const summary = isEnglish
                ? `Web sync (${seconds}s): ${result.uploaded} sent, ${result.applied} received, ${result.revoked} removed from Web, ${result.unchanged} unchanged, ${result.held.length} held.`
                : `Web同期（${seconds}秒）：${result.uploaded}件を送信、${result.applied}件を受信、${result.revoked}件をWebから解除、${result.unchanged}件は変更なし、${result.held.length}件を保留。`;
            setWebSyncMessage(result.held.length ? `${summary} ${result.held.join(' / ')}` : summary);
        } catch (e) {
            setWebSyncMessage(isEnglish ? `Web sync failed: ${String(e)}` : `Web同期に失敗しました：${e instanceof Error ? e.message : String(e)}`);
        } finally {
            unlistenProgress?.();
            setWebSyncBusy(false);
        }
    }, [webSyncBusy, isEnglish]);

    return (
        <div
            className="h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100"
            onKeyDown={handleKeyDown}
            tabIndex={-1}
        >
            <div
                data-tauri-drag-region
                className="flex h-8 items-center justify-between border-b border-zinc-800 bg-zinc-900 px-3 text-xs text-zinc-400"
            >
                <span data-tauri-drag-region className="font-medium tracking-normal">Quick Launcher</span>
                <div className="flex items-center gap-1">
                <LauncherAppActions english={isEnglish} disabled={busy || storageFailed} onBusy={value => { operationRef.current = value; setBusy(value); }} onError={setError} />
                <button type="button" disabled={pinBusy} aria-label={isEnglish ? 'Always on Top' : '最前面'} title={isEnglish ? 'Always on Top' : '最前面'} aria-pressed={alwaysOnTop} onClick={() => void toggleAlwaysOnTop()} className={`flex h-6 w-7 items-center justify-center rounded ${alwaysOnTop ? 'bg-red-50 text-red-600' : 'text-zinc-400 hover:bg-zinc-700'}`}><PinTackIcon active={alwaysOnTop}/></button>
                <button type="button" aria-label={isEnglish ? 'Close Launcher' : 'ランチャーを閉じる'} title={isEnglish ? 'Close Launcher' : 'ランチャーを閉じる'} onClick={() => void closeLauncherWindow().catch(() => {})} className="flex h-6 w-7 items-center justify-center rounded text-lg text-zinc-300 hover:bg-zinc-700 hover:text-white">×</button>
                </div>
            </div>

            <div className="flex h-[calc(100vh-2rem)] flex-col gap-2 p-2">
                <div className="grid grid-cols-4 gap-1">
                    {launcherTabs.map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            disabled={busy}
                            onClick={() => switchTab(tab.key).catch(() => {})}
                            className={`h-8 rounded text-xs font-medium ${
                                activeTab === tab.key
                                    ? 'bg-sky-500 text-white'
                                    : 'bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <LauncherTagFilter key={activeTab} english={isEnglish} value={activeTagFilter} allValue={ALL_TAGS_FILTER}
                    options={displayTagOptions.map(tag => ({ value: tag, label: tag === UNCLASSIFIED_TAG_FILTER ? (isEnglish ? 'Unclassified' : '未分類') : tag }))}
                    onChange={selectTagFilter}
                    onCollapse={() => setTagMenu(null)}
                    actionTitle={tag => activeTab === 'shortcut' && tag !== UNCLASSIFIED_TAG_FILTER ? (isEnglish ? 'Right-click for tag actions' : '右クリックでランチャーに登録・画面から隠す・タグ名変更・削除') : undefined}
                    onContextMenu={(tag, event) => {
                        if (activeTab !== 'shortcut' || tag === UNCLASSIFIED_TAG_FILTER || busy) return;
                        event.preventDefault(); setTagMenu({ tag, x: event.clientX, y: event.clientY });
                    }}>
                    {activeTab === 'shortcut' && <LauncherTagActions english={isEnglish} disabled={busy || storageLocked} menu={tagMenu}
                        closeMenu={() => setTagMenu(null)} onBusy={value => { operationRef.current = value; setBusy(value); }} onError={setError}
                        onChanged={async (old, name) => {
                            if (old && activeTagFilter === old) {
                                const next = name ?? ALL_TAGS_FILTER;
                                setTagFilters(current => ({ ...current, shortcut: next }));
                                await setLauncherTagFilter('shortcut', next);
                            }
                            await reloadItems(activeTab, debouncedQuery);
                        }} />}
                </LauncherTagFilter>

                {activeTab === 'shortcut' && <div className="flex flex-wrap gap-2 text-xs">
                    <button type="button" onClick={() => setShowStored(false)} className={showStored ? 'text-zinc-400' : 'text-sky-300'}>{t('launcher.registeredNotes')}</button>
                    <button type="button" disabled={storageLocked} onClick={() => setShowStored(true)} className={showStored ? 'text-sky-300' : 'text-zinc-400'}>{t('launcher.hiddenNotes')} ({storageLocked ? '—' : storedItems.length})</button>
                    <SharedWebQr isEnglish={isEnglish} webSyncBusy={webSyncBusy} onSync={() => void syncLauncherToWeb()} onOpen={async (url) => {
                        try {
                            if ('__TAURI_INTERNALS__' in window) {
                                const { open } = await import('@tauri-apps/plugin-shell');
                                await open(url);
                            } else { window.open(url, '_blank', 'noopener,noreferrer'); }
                        } catch { setWebSyncMessage(isEnglish ? 'Could not open the Web page.' : 'Web画面を開けませんでした。'); }
                    }} />
                </div>}
                {webSyncMessage && activeTab === 'shortcut' && <div role="status" className="rounded border border-sky-500/30 bg-sky-950/30 px-2 py-1 text-xs text-sky-100">{webSyncMessage}</div>}

                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setSelectedIndex(0);
                    }}
                    className="h-9 rounded border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-400"
                    placeholder={isEnglish ? 'Search' : '検索'}
                    autoFocus
                />

                {(storageLocked || listFailed) && (
                    <div role="alert" className="rounded bg-amber-950 px-2 py-1 text-xs text-amber-100">
                        {listFailed && (isEnglish ? 'Could not load the list. ' : '一覧を読み込めませんでした。')}
                        {storageLocked && (isEnglish ? 'Hidden status unavailable. List is read-only.' : '格納状態を確認できないため、一覧の閲覧のみ可能です。')}
                        <button type="button" disabled={isLoading || busy} className="ml-2 underline"
                            onClick={() => void reloadItems(activeTab, debouncedQuery)}>{isEnglish ? 'Retry' : '再試行'}</button>
                    </div>
                )}
                {error && (
                    <div className="rounded border border-red-500/40 bg-red-950/50 px-2 py-1 text-xs text-red-200">
                        {error}
                    </div>
                )}

                <div className="min-h-0 flex-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-900/70">
                    {activeTab === 'shortcut' && !showStored && !query.trim() && activeTagFilter === ALL_TAGS_FILTER && recent.length > 0 && (
                        <details className="border-b border-zinc-700 p-2 text-xs text-zinc-300" onKeyDown={e => e.stopPropagation()}>
                            <summary className="cursor-pointer text-sky-200">{isEnglish ? 'Recent notes' : '最近使った付箋'}</summary>
                            {recent.map(item => <button type="button" key={item.path} disabled={busy}
                                className="block w-full truncate rounded p-2 text-left hover:bg-zinc-700"
                                onClick={() => openItem(item).catch(err => setError(String(err)))}>
                                {item.title || item.path.split(/[\\/]/).pop()}
                            </button>)}
                            <button type="button" className="p-1 text-zinc-400 hover:text-white"
                                onClick={() => { clearRecent(); setRecent([]); }}>{isEnglish ? 'Clear history' : '履歴を消去'}</button>
                        </details>
                    )}
                    {visibleItems.length === 0 && !isLoading && (!listFailed || showStored) ? (
                        <div className="flex h-full items-center justify-center px-5 text-center text-sm leading-6 text-zinc-500">
                            {showStored && activeTab === 'shortcut' && storageSource.length === 0 ? <span>{t('launcher.noHiddenNotes')} <button type="button" className="text-sky-300 underline" onClick={() => setShowStored(false)}>{t('launcher.showRegistered')}</button></span> : items.length === 0 ? emptyMessageForTab(activeTab, language) : (isEnglish ? 'No items match this tag.' : 'このタグに該当する項目はありません。')}
                        </div>
                    ) : (
                        <div className="py-1">
                            {visibleItems.map((item, index) => (
                                <div
                                    key={item.path}
                                    role="button"
                                    aria-disabled={storageLocked}
                                    tabIndex={-1}
                                    onClick={() => openItem(item).catch((error) => {
                                        console.error('[QuickLauncher] Failed to open item:', error);
                                        setError(isEnglish ? 'Could not open the item. Please try again.' : String(error));
                                    })}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        if (storageLocked) return;
                                        setSelectedIndex(index);
                                        setContextMenu({ x: e.clientX, y: e.clientY, item });
                                    }}
                                    onMouseEnter={() => setSelectedIndex(index)}
                                    className={`group grid h-9 w-full cursor-default grid-cols-[1.75rem_1fr_9rem] items-center gap-2 px-2 text-left text-sm ${
                                        selectedIndex === index
                                            ? 'bg-sky-500/25 text-white'
                                            : 'text-zinc-200 hover:bg-zinc-800'
                                    }`}
                                >
                                    <span className="text-base">{activeTab === 'shortcut' && !item.tags.includes('shortcut') ? '📦' : activeTab === 'qa' ? '❓' : activeTab === 'term' ? '📖' : item.is_recipe ? '🍳' : '📌'}</span>
                                    <span className="truncate">{truncateRecipeName(item.title || (isEnglish ? 'Untitled' : '無題'), 20)}</span>
                                    <span className="flex items-center justify-end gap-0.5">
                                        {activeTab === 'shortcut' && !storageLocked && <button type="button" disabled={busy} aria-label={`${item.title}${isEnglish ? ': ' : 'を'}${t(storedPaths.includes(item.path) ? 'launcher.show' : 'launcher.hide')}`} onClick={(e) => { e.stopPropagation(); void changeStorage(item); }} className="mr-1 min-w-14 shrink-0 rounded border border-zinc-600 px-2 py-1 text-[11px] text-sky-200 hover:bg-zinc-700 disabled:opacity-50">{t(storedPaths.includes(item.path) ? 'launcher.show' : 'launcher.hide')}</button>}
                                        <span className="relative flex w-16 shrink-0 items-center justify-end gap-0.5">
                                        <span className="absolute right-1 text-[11px] text-zinc-500 group-hover:invisible">{item.launches}</span>
                                        {(activeTab !== 'shortcut' || item.tags.includes('shortcut')) && <><button
                                            type="button"
                                            title={isEnglish ? 'Move up' : '上へ'}
                                            aria-label={isEnglish ? 'Move up' : '上へ'}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedIndex(index);
                                                handleReorder('up', item).catch(() => {});
                                            }}
                                            className="invisible inline-flex h-6 w-5 items-center justify-center rounded text-[11px] text-zinc-300 hover:bg-zinc-700 hover:text-white group-hover:visible"
                                        >
                                            ↑
                                        </button>
                                        <button
                                            type="button"
                                            title={isEnglish ? 'Move down' : '下へ'}
                                            aria-label={isEnglish ? 'Move down' : '下へ'}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedIndex(index);
                                                handleReorder('down', item).catch(() => {});
                                            }}
                                            className="invisible inline-flex h-6 w-5 items-center justify-center rounded text-[11px] text-zinc-300 hover:bg-zinc-700 hover:text-white group-hover:visible"
                                        >
                                            ↓
                                        </button>
                                        <button
                                            type="button"
                                            title={removeActionLabel(activeTab, language)}
                                            aria-label={removeActionLabel(activeTab, language)}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedIndex(index);
                                                handleRemove(item).catch(() => {});
                                            }}
                                            className="invisible inline-flex h-6 w-5 items-center justify-center rounded text-[11px] text-red-200 hover:bg-red-950 hover:text-red-100 group-hover:visible"
                                        >
                                            ×
                                        </button></>}
                                        </span>
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="flex h-5 items-center justify-between text-[11px] text-zinc-600">
                    <span>{isLoading ? (isEnglish ? 'Loading' : '読み込み中') : `${visibleItems.length} / ${storageSource.length}${isEnglish ? '' : ' 件'}`}</span>
                    <span>{isEnglish ? 'Close with × / Esc / Ctrl+P' : '× / Esc / Ctrl+P で閉じる'}</span>
                </div>
            </div>

            {contextMenu && (
                <div
                    className="fixed z-50 min-w-32 overflow-hidden rounded border border-zinc-700 bg-zinc-900 py-1 text-sm text-zinc-100 shadow-xl"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={(e) => e.stopPropagation()}
                >
                    <button
                        type="button"
                        className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
                        onClick={() => handleReorder('up')}
                    >
                        {isEnglish ? 'Move Up' : '上へ移動'}
                    </button>
                    <button
                        type="button"
                        className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
                        onClick={() => handleReorder('down')}
                    >
                        {isEnglish ? 'Move Down' : '下へ移動'}
                    </button>
                    <button
                        type="button"
                        className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
                        onClick={() => startRename()}
                    >
                        {isEnglish ? 'Rename' : '名前を変更'}
                    </button>
                    <div className="my-1 h-px bg-zinc-800" />
                    <button
                        type="button"
                        className="block w-full px-3 py-1.5 text-left text-red-200 hover:bg-red-950"
                        onClick={() => handleRemove()}
                    >
                        {removeActionLabel(activeTab, language)}
                    </button>
                </div>
            )}

            {renameTarget && (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
                    onClick={() => setRenameTarget(null)}
                >
                    <div
                        className="flex w-full max-w-sm flex-col gap-3 rounded-lg bg-zinc-900 p-4 shadow-xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="text-sm font-bold text-zinc-100">{isEnglish ? 'Rename' : '名前を変更'}</div>
                        <input
                            autoFocus
                            type="text"
                            className="rounded border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
                            value={renameTarget.value}
                            onChange={(e) => setRenameTarget({ ...renameTarget, value: e.target.value })}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    submitRename();
                                } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setRenameTarget(null);
                                }
                            }}
                        />
                        <div className="flex justify-end gap-2 text-sm">
                            <button
                                type="button"
                                className="px-3 py-1.5 text-zinc-400 hover:text-zinc-200"
                                onClick={() => setRenameTarget(null)}
                            >
                                {isEnglish ? 'Cancel' : 'キャンセル'}
                            </button>
                            <button
                                type="button"
                                className="rounded bg-sky-600 px-4 py-1.5 font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                                disabled={!renameTarget.value.trim()}
                                onClick={submitRename}
                            >
                                {isEnglish ? 'Rename' : '変更'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
