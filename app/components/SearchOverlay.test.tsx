import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchOverlay from './SearchOverlay';

const mocks = vi.hoisted(() => {
    const webviewWindowConstructor = vi.fn();
    Object.assign(webviewWindowConstructor, {
        getByLabel: vi.fn().mockResolvedValue(null),
    });
    return {
        invoke: vi.fn(),
        existingWindow: {
            label: 'pool-window-existing',
            show: vi.fn().mockResolvedValue(undefined),
            unminimize: vi.fn().mockResolvedValue(undefined),
            setFocus: vi.fn().mockResolvedValue(undefined),
            emit: vi.fn().mockResolvedValue(undefined),
        },
        webviewWindowConstructor,
    };
});

vi.mock('@tauri-apps/api/core', () => ({
    invoke: mocks.invoke,
}));

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    WebviewWindow: mocks.webviewWindowConstructor,
    getAllWebviewWindows: vi.fn().mockResolvedValue([]),
}));

describe('SearchOverlay', () => {
    afterEach(cleanup);
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.invoke.mockResolvedValue([
            { path: 'D:\\notes\\existing.md', line: 3, content: '検索語を含む本文' },
        ]);
    });

    it('正常終了したときだけ0件を表示する', async () => {
        let finish!: (hits: never[]) => void;
        mocks.invoke.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        render(<SearchOverlay onClose={vi.fn()} getWindowLabel={() => 'note'} />);
        const input = screen.getByRole('textbox');
        fireEvent.change(input, { target: { value: '東京' } });
        expect(screen.getByRole('status').textContent).toBe('Enterで検索');
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(screen.getByRole('status').textContent).toBe('検索しています…');
        await act(async () => finish([]));
        expect(screen.getByRole('status').textContent).toBe('検索結果がありません');
        const status = screen.getByRole('status');
        expect(status.classList.contains('bg-gray-100')).toBe(true);
        expect(status.classList.contains('text-gray-800')).toBe(true);
        fireEvent.change(input, { target: { value: '' } });
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('失敗後は同じ検索語で再試行できる', async () => {
        mocks.invoke.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
        render(<SearchOverlay onClose={vi.fn()} getWindowLabel={() => 'note'} />);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '東京' } });
        fireEvent.click(screen.getByRole('button', { name: '検索' }));
        fireEvent.click(await screen.findByRole('button', { name: '再試行' }));
        await screen.findByText('検索結果がありません');
        expect(mocks.invoke).toHaveBeenNthCalledWith(2, 'fusen_search_notes', { query: '東京' });
    });

    it('古い検索の失敗は新しい結果を上書きしない', async () => {
        let fail!: () => void;
        mocks.invoke.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; })).mockResolvedValueOnce([]);
        render(<SearchOverlay language="en" onClose={vi.fn()} getWindowLabel={() => 'note'} />);
        const input = screen.getByRole('textbox');
        for (const value of ['a', 'b']) {
            fireEvent.change(input, { target: { value } });
            fireEvent.keyDown(input, { key: 'Enter' });
        }
        await screen.findByText('No results found');
        await act(async () => fail());
        expect(screen.getByRole('status').textContent).toBe('No results found');
    });

    it('変換中は検索せず、確定後に次・前へ移動し、変更時は再検索する', async () => {
        const resolve = vi.fn().mockResolvedValue(mocks.existingWindow);
        mocks.invoke.mockResolvedValue([
            { path: 'a.md', line: 1, preview: '東京' },
            { path: 'b.md', line: 2, preview: '東京' },
        ]);
        render(<SearchOverlay onClose={vi.fn()} getWindowLabel={() => 'note'} resolveOpenWindow={resolve} />);
        const input = screen.getByPlaceholderText('全付箋を検索...');
        fireEvent.change(input, { target: { value: '東京' } });
        fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
        expect(mocks.invoke).not.toHaveBeenCalled();
        fireEvent.keyDown(input, { key: 'Enter' });
        await waitFor(() => expect(resolve).toHaveBeenLastCalledWith('a.md'));
        fireEvent.keyDown(input, { key: 'Enter' });
        await waitFor(() => expect(resolve).toHaveBeenLastCalledWith('b.md'));
        fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
        await waitFor(() => expect(resolve).toHaveBeenCalledTimes(3));
        expect(resolve).toHaveBeenLastCalledWith('a.md');
        expect(mocks.invoke).toHaveBeenCalledTimes(1);
        fireEvent.change(input, { target: { value: '京都' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        await waitFor(() => expect(mocks.invoke).toHaveBeenLastCalledWith('fusen_search_notes', { query: '京都' }));
    });

    it('プール由来で開いている同じ付箋には新しい窓を作らず、既存窓を前面化する', async () => {
        const resolveOpenWindow = vi.fn().mockResolvedValue(mocks.existingWindow);

        render(
            <SearchOverlay
                onClose={vi.fn()}
                getWindowLabel={() => 'note-derived-label'}
                resolveOpenWindow={resolveOpenWindow}
            />,
        );

        fireEvent.change(screen.getByPlaceholderText('全付箋を検索...'), {
            target: { value: '検索語' },
        });
        fireEvent.click(screen.getByRole('button', { name: '検索' }));

        await waitFor(() => {
            expect(resolveOpenWindow).toHaveBeenCalledWith('D:\\notes\\existing.md');
        });
        expect(mocks.existingWindow.show).toHaveBeenCalledTimes(1);
        expect(mocks.existingWindow.unminimize).toHaveBeenCalledTimes(1);
        expect(mocks.existingWindow.setFocus).toHaveBeenCalledTimes(1);
        expect(mocks.existingWindow.emit).toHaveBeenCalledWith('fusen:scroll_to_line', {
            line: 3,
            query: '検索語',
            path: 'D:\\notes\\existing.md',
        });
        expect(mocks.webviewWindowConstructor).not.toHaveBeenCalled();
    });
});
