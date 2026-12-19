import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMainWindowResizePolicy } from './useMainWindowResizePolicy';

const windowMocks = vi.hoisted(() => ({
  setSize: vi.fn(),
  center: vi.fn(),
  show: vi.fn(),
  unminimize: vi.fn(),
  setFocus: vi.fn(),
  innerSize: vi.fn(() => Promise.resolve({ width: 780, height: 560 })),
}));

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main', ...windowMocks }),
}));
vi.mock('@tauri-apps/api/dpi', () => ({
  LogicalSize: class { constructor(public width: number, public height: number) {} },
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

const options = {
  setupRequired: false,
  isSettingsOpen: false,
  isCheckingSetup: false,
  showUpdateDialog: false,
  isSearchOpen: false,
};

describe('メイン窓のリサイズ', () => {
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

  it('バックアップ・ショートカット・エラー案内中は縮小せず、閉じた後に復帰する', async () => {
    const { rerender } = renderHook(({ visible }) => useMainWindowResizePolicy({
      ...options, showIphoneReturnDialog: false, showMessageDialog: visible,
    }), { initialProps: { visible: true } });
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 720, height: 560 })));
    expect(windowMocks.setSize).not.toHaveBeenCalledWith(expect.objectContaining({ width: 240, height: 300 }));
    rerender({ visible: false });
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 240, height: 300 })));
  });

  it('同意画面中は縮小せず、選択後に通常サイズへ戻す', async () => {
    const { rerender } = renderHook(({ pending }) => useMainWindowResizePolicy({
      ...options, showIphoneReturnDialog: false, showAnalyticsConsent: pending,
    }), { initialProps: { pending: true } });
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenCalledWith(expect.objectContaining({ width: 720, height: 560 })));
    expect(windowMocks.setSize).not.toHaveBeenCalledWith(expect.objectContaining({ width: 240, height: 300 }));
    rerender({ pending: false });
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 240, height: 300 })));
  });

  it('設定読み込み中は縮小しない', async () => {
    renderHook(() => useMainWindowResizePolicy({ ...options, isCheckingSetup: true, showIphoneReturnDialog: false }));
    await act(async () => { await vi.dynamicImportSettled(); });
    expect(windowMocks.setSize).not.toHaveBeenCalled();
  });

  it('iPhone返送の確認画面を表示すると左右比較できる大きさに広げる', async () => {
    renderHook(() => useMainWindowResizePolicy({ ...options, showIphoneReturnDialog: true }));
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenCalledWith(expect.objectContaining({ width: 780, height: 560 })));
    expect(windowMocks.show).toHaveBeenCalled();
    expect(windowMocks.show.mock.invocationCallOrder[0]).toBeLessThan(windowMocks.setSize.mock.invocationCallOrder[0]);
  });

  it('検索を表示してから680×500に広げ、閉じると通常サイズに戻す', async () => {
    const { rerender } = renderHook(({ open }) => useMainWindowResizePolicy({
      ...options, isSearchOpen: open, showIphoneReturnDialog: false,
    }), { initialProps: { open: true } });
    await waitFor(() => expect(windowMocks.setFocus).toHaveBeenCalled());
    expect(windowMocks.show.mock.invocationCallOrder[0]).toBeLessThan(windowMocks.setSize.mock.invocationCallOrder[0]);
    expect(windowMocks.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 680, height: 500 }));
    rerender({ open: false });
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenLastCalledWith(expect.objectContaining({ width: 240, height: 300 })));
  });

  it('通常画面では従来の小さいサイズへ戻す', async () => {
    renderHook(() => useMainWindowResizePolicy({ ...options, showIphoneReturnDialog: false }));
    await waitFor(() => expect(windowMocks.setSize).toHaveBeenCalledWith(expect.objectContaining({ width: 240, height: 300 })));
  });
});

