import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const mocks = vi.hoisted(() => ({
    filter:vi.fn(), listeners:new Map<string, () => void>(), open:vi.fn(), store:vi.fn(), tag:vi.fn(), snapshot:vi.fn(), list:vi.fn(), hide:vi.fn(),
}));
vi.mock('../api/launcher', () => ({
    getLauncherState:async () => ({last_tab:'shortcut', selected_tags:{}}),
    quickOpenNotes:mocks.list, storageSnapshot:mocks.snapshot,
    openQuickNote:mocks.open, storeQuickNote:mocks.store, storeTag:mocks.tag,
    setLauncherLastTab:vi.fn().mockResolvedValue(undefined), setLauncherTagFilter:mocks.filter, removeFromShelf:vi.fn(), renameQuickNote:vi.fn(), reorderQuickNote:vi.fn(),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen:async (name:string, callback:() => void) => { mocks.listeners.set(name, callback); return () => mocks.listeners.delete(name); } }));
vi.mock('@tauri-apps/api/window', () => ({getCurrentWindow: () => ({ hide:mocks.hide, isFocused:async () => true, setFocus:vi.fn(), listen:async () => () => {} })}));
vi.mock('@/lib/settings-store', () => ({useSettings: () => ({settings:{language:'ja'}})}));
import QuickLauncher from './QuickLauncher';
const favorite={path:'D:/vault/favorite.md',title:'お気に入り本文',tags:['shortcut','仕事'], launches:0,is_recipe:false};
const plain={path:'D:/vault/plain.md',title:'普通の本文',tags:['仕事'], launches:0,is_recipe:false};
afterEach(cleanup);

it('格納情報が読めなくても登録一覧を残し、再試行成功まで操作を止める', async () => {
    mocks.snapshot.mockRejectedValue(new Error('offline'));
    render(<QuickLauncher />);
    const row = await screen.findByText('お気に入り本文');
    fireEvent.click(row);
    fireEvent.contextMenu(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(mocks.open).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('button', { name: 'お気に入り本文を画面から隠す' })).toBeNull();
    mocks.snapshot.mockResolvedValue({ paths: [], items: [], tags: [] });
    fireEvent.click(await screen.findByRole('button', { name: '再試行' }));
    await screen.findByRole('button', { name: 'お気に入り本文を画面から隠す' });
    fireEvent.click(screen.getByText('お気に入り本文'));
    await waitFor(() => expect(mocks.open).toHaveBeenCalledWith(favorite.path));
});

it('登録一覧の失敗時も取得済みの履歴を表示する', async () => {
    mocks.list.mockRejectedValue(new Error('offline'));
    mocks.snapshot.mockResolvedValue({ paths: [], items: [], tags: [], recent: [plain] });
    render(<QuickLauncher />);
    await screen.findByText(/一覧を読み込めませんでした/);
    expect(screen.getByText('普通の本文')).toBeTruthy();
});
beforeEach(() => { mocks.listeners.clear();
    vi.clearAllMocks(); mocks.filter.mockResolvedValue(undefined);
    mocks.list.mockResolvedValue([favorite]);
    mocks.snapshot.mockResolvedValue({paths:[],items:[],tags:['仕事','生活']});
    mocks.store.mockResolvedValue(undefined); mocks.open.mockResolvedValue(undefined);
    mocks.tag.mockResolvedValue({stored:2,failed:[]});
});
describe('launcher storage buttons', () => {
    it('stores the selected favorite without opening its row or hiding the launcher', async () => {
        render(<QuickLauncher/>);
        fireEvent.click(await screen.findByRole('button',{name:'お気に入り本文を画面から隠す'}));
        await waitFor(() => expect(mocks.store).toHaveBeenCalledWith(favorite.path));
        expect(mocks.open).not.toHaveBeenCalled();
        expect(mocks.hide).not.toHaveBeenCalled();
    });
    it('takes out a non-favorite from stored notes without adding favorite registration', async () => {
        mocks.snapshot.mockResolvedValue({paths:[plain.path],items:[plain],tags:['仕事']});
        render(<QuickLauncher/>);
        fireEvent.click(await screen.findByRole('button',{name:'ランチャーで隠した付箋 (1)'}));
        fireEvent.click(await screen.findByRole('button',{name:'普通の本文を画面に表示'}));
        await waitFor(() => expect(mocks.open).toHaveBeenCalledWith(plain.path));
        expect(mocks.store).not.toHaveBeenCalled();
    });
    it('stores the entire selected tag even when the favorite list is empty', async () => {
        mocks.list.mockResolvedValue([]);
        render(<QuickLauncher/>);
        fireEvent.contextMenu(await screen.findByRole('button',{name:'仕事'}));
        fireEvent.click(await screen.findByRole('menuitem',{name:'このタグの付箋をランチャーに登録して画面から隠す'}));
        await waitFor(() => expect(mocks.tag).toHaveBeenCalledWith('仕事'));
    });
    it('reports a save failure and leaves the favorite accessible', async () => {
        mocks.store.mockRejectedValue(new Error('保存失敗'));
        render(<QuickLauncher/>);
        fireEvent.click(await screen.findByRole('button',{name:'お気に入り本文を画面から隠す'}));
        expect(await screen.findByText('Error: 保存失敗')).toBeTruthy();
        expect(mocks.open).not.toHaveBeenCalled();
        expect(screen.getByRole('button',{name:'お気に入り本文を画面から隠す'})).toBeTruthy();
    });
    it('does not reload for each storage event during its own transaction', async () => {
        render(<QuickLauncher/>);
        const button=await screen.findByRole('button',{name:'お気に入り本文を画面から隠す'});
        await waitFor(() => expect(mocks.listeners.has('fusen:storage_changed')).toBe(true));
        const before=mocks.snapshot.mock.calls.length;
        mocks.store.mockImplementation(async () => {
            mocks.listeners.get('fusen:storage_changed')?.();
            mocks.listeners.get('fusen:launcher_shelf_changed')?.();
        });
        fireEvent.click(button);
        await waitFor(() => expect(mocks.store).toHaveBeenCalledOnce());
        await waitFor(() => expect(mocks.snapshot.mock.calls.length).toBe(before+1));
    });
    it('enables taking out immediately after commit while reconciliation is still pending', async () => {
        render(<QuickLauncher/>);
        const button=await screen.findByRole('button',{name:'お気に入り本文を画面から隠す'});
        mocks.snapshot.mockReturnValue(new Promise(() => {}));
        fireEvent.click(button);
        await waitFor(() => expect((screen.getByRole('button',{name:'お気に入り本文を画面に表示'}) as HTMLButtonElement).disabled).toBe(false));
    });

});

describe('launcher tag row', () => {
    it('keeps server usage order and All at the far left, including zero-use tags', async () => {
        mocks.snapshot.mockResolvedValue({ paths: [], items: [], tags: ['多数', '少数', '新しい未使用', '古い未使用'] });
        render(<QuickLauncher/>);
        await screen.findByRole('button', { name: '多数' });
        fireEvent.click(screen.getByRole('button', { name: 'すべてのタグ ▾' }));
        const group = screen.getByLabelText('タグ区分');
        expect([...group.querySelectorAll('button')].map(x => x.textContent)).toEqual(['すべて', '多数', '少数', '新しい未使用', '古い未使用', '折りたたむ ▴', 'タグ管理', '＋']);
    });
    it('resets a removed filter only after a successful new snapshot', async () => {
        render(<QuickLauncher/>);
        fireEvent.click(await screen.findByRole('button', { name: '仕事' }));
        mocks.filter.mockClear();
        mocks.snapshot.mockResolvedValue({ paths: [], items: [], tags: ['生活'] });
        mocks.listeners.get('fusen:storage_changed')?.();
        await waitFor(() => expect(mocks.filter).toHaveBeenCalledWith('shortcut', '__all__'));
        expect(screen.queryByRole('button', { name: '仕事' })).toBeNull();
    });
    it('keeps a valid tag selected when text search has no results', async () => {
        render(<QuickLauncher/>);
        fireEvent.click(await screen.findByRole('button', { name: '仕事' }));
        mocks.filter.mockClear(); mocks.list.mockResolvedValue([]);
        fireEvent.change(screen.getByRole('textbox'), { target: { value: '見つからない本文' } });
        await waitFor(() => expect(mocks.list).toHaveBeenCalledWith('shortcut', '見つからない本文'));
        expect(screen.getByRole('button', { name: '仕事' }).className).toContain('bg-sky-500');
        expect(mocks.filter).not.toHaveBeenCalled();
    });
});
