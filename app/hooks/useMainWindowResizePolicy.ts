/**
 * メインウィンドウ リサイズポリシー Hook
 *
 * 責務:
 * - 設定画面・セットアップ画面の開閉に応じてウィンドウサイズを自動切替
 *   - 設定/セットアップ表示中: 画面に合わせて適応（横は内容が切れないように、縦はスクロール前提でほどよく）
 *   - 通常のダッシュボード: 240x300（中央）
 *   - 検索表示中: 表示後に680×500へ拡大
 *   - アップデートダイアログ表示中: リサイズしない（useUpdateCheckが420x280に設定済み）
 *
 * 元コード: page.tsx 178〜200行目 と 269〜294行目 の重複を統合
 */

import { useEffect } from 'react';

/**
 * モニタサイズに応じて設定ウィンドウのサイズを決める。
 * 横: モニタの 90%、ただし [1280, 1600] に収める（内容が切れないよう最低 1280）
 * 縦: モニタの 85%、ただし [720, 1000] に収める（スクロール前提のためそこまで大きくしない）
 * モニタ取得に失敗した場合は安全側のデフォルト 1280x860 にフォールバック。
 */
export async function calcSettingsWindowSize(): Promise<{ width: number; height: number }> {
    try {
        const { currentMonitor } = await import('@tauri-apps/api/window');
        const monitor = await currentMonitor();
        if (monitor) {
            const sf = monitor.scaleFactor ?? 1;
            const logicalW = monitor.size.width / sf;
            const logicalH = monitor.size.height / sf;
            const width = Math.round(Math.min(1600, Math.max(1280, logicalW * 0.9)));
            const height = Math.round(Math.min(1000, Math.max(720, logicalH * 0.85)));
            return { width, height };
        }
    } catch (e) {
        console.warn('[calcSettingsWindowSize] currentMonitor failed, falling back:', e);
    }
    return { width: 1280, height: 860 };
}

type UseMainWindowResizePolicyOptions = {
    showAnalyticsConsent?: boolean;
    showMessageDialog?: boolean;
    setupRequired: boolean;
    isSettingsOpen: boolean;
    isCheckingSetup: boolean;
    showUpdateDialog: boolean;
    isSearchOpen: boolean;
    showIphoneReturnDialog: boolean;
};

export function useMainWindowResizePolicy({
    showAnalyticsConsent = false,
    showMessageDialog = false,
    setupRequired,
    isSettingsOpen,
    isCheckingSetup,
    showUpdateDialog,
    isSearchOpen,
    showIphoneReturnDialog,
}: UseMainWindowResizePolicyOptions): void {
    useEffect(() => {
        let cancelled = false;
        const resize = async () => {
            try {
                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                const { LogicalSize } = await import('@tauri-apps/api/dpi');
                const win = getCurrentWindow();

                // メインウィンドウ以外（付箋・プールウィンドウなど）はリサイズしない
                if (win.label !== 'main') return;

                const settingsVisible = !isCheckingSetup && (setupRequired || isSettingsOpen);
                if (cancelled) return;

                if (showAnalyticsConsent || showMessageDialog) {
                    await win.show();
                    await win.unminimize();
                    if (cancelled) return;
                    await win.setSize(new LogicalSize(720, 560));
                    if (cancelled) return;
                    await win.center();
                    await win.setFocus();
                    return;
                }

                if (isSearchOpen) {
                    // A hidden or minimized main window can retain the dashboard bounds on restore.
                    await win.unminimize();
                    if (cancelled) return;
                    await win.show();
                    if (cancelled) return;
                    await win.setSize(new LogicalSize(680, 500));
                    if (cancelled) return;
                    await win.center();
                    if (!cancelled) await win.setFocus();
                    return;
                }

                // アップデートダイアログ表示中はリサイズしない（useUpdateCheckが制御済み）
                if (showUpdateDialog) return;

                // 返送画面の表示が確定した後に広げる。起動時の通常サイズ変更と競合させない。
                if (showIphoneReturnDialog) {
                    await win.unminimize();
                    await win.show();
                    if (cancelled) return;
                    await win.setSize(new LogicalSize(780, 560));
                    await win.center();
                    await win.setFocus();
                    const actualSize = await win.innerSize();
                    const { invoke } = await import('@tauri-apps/api/core');
                    await invoke('fusen_debug_log', { message: `[iPhone return window] label=${win.label} requested=780x560 actual=${actualSize.width}x${actualSize.height}` });
                    return;
                }

                if (settingsVisible) {
                    // セットアップ中 or 設定画面表示中 → モニタに合わせて大きく
                    const { width, height } = await calcSettingsWindowSize();
                    if (cancelled) return;
                    await win.show();
                    await win.unminimize();
                    if (cancelled) return;
                    await win.setSize(new LogicalSize(width, height));
                    await win.center();
                    await win.setFocus();
                } else if (!isCheckingSetup && !isSettingsOpen) {
                    // 通常のダッシュボード → 小さく表示
                    if (cancelled) return;
                    await win.setSize(new LogicalSize(240, 300));
                    await win.center();
                }
            } catch (e) {
                console.error('[useMainWindowResizePolicy] failed:', e);
                if (showIphoneReturnDialog) {
                    import('@tauri-apps/api/core').then(({ invoke }) =>
                        invoke('fusen_debug_log', { message: `[iPhone return window] resize failed: ${String(e)}` })).catch(() => {});
                }
            }
        };
        resize();
        return () => {
            cancelled = true;
        };
    }, [showAnalyticsConsent, showMessageDialog, setupRequired, isSettingsOpen, isCheckingSetup, showUpdateDialog, isSearchOpen, showIphoneReturnDialog]);
}
