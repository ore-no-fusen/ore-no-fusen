import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNoteFile } from './useNoteFile';
import { invoke } from '@tauri-apps/api/core';
import { trackLocalUsage } from '@/app/utils/localUsageFeatures';
const { save, read } = vi.hoisted(() => ({save:vi.fn(),read:vi.fn()}));
vi.mock('@/app/api/notes',()=>({readNote:read,saveNote:save}));
vi.mock('@sentry/nextjs',()=>({captureMessage:vi.fn()}));
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn()}));
vi.mock('@/app/utils/localUsageFeatures',()=>({trackLocalUsage:vi.fn(),trackLocalUsageOnce:vi.fn()}));
beforeEach(()=>{save.mockReset();read.mockReset();vi.mocked(trackLocalUsage).mockClear();vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});
describe('manual retry after autosave', () => {
  it('retains the draft through another failure and clears the warning only after success', async () => {
    vi.useFakeTimers();
    const path = 'C:/notes/a.md';
    const { result } = renderHook(() => useNoteFile({ path, isNew: true }));
    save.mockRejectedValue('disk full');
    act(() => {
      result.current.setContent('入力中の本文');
      result.current.setRawFrontmatter('tags: []');
      result.current.setSavePending(true);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(6900); });
    expect(save).toHaveBeenCalledTimes(3);
    await act(async () => { expect(await result.current.retrySave()).toBe(false); });
    expect(result.current.saveIssue?.body).toBe('入力中の本文');
    save.mockResolvedValue(path);
    await act(async () => { expect(await result.current.retrySave()).toBe(true); });
    expect(save).toHaveBeenLastCalledWith(path, '入力中の本文', 'tags: []', false);
    expect(result.current.saveIssue).toBeNull();
  });

  it('does not replay a failed write over a newer save', async () => {
    const path = 'C:/notes/a.md';
    const { result } = renderHook(() => useNoteFile({ path, isNew: true }));
    save.mockRejectedValueOnce('disk full').mockResolvedValue(path);
    await act(async () => {
      await expect(result.current.saveNoteContent('draft', 'old', true)).rejects.toBe('disk full');
    });
    const retry = result.current.retrySave;
    await act(async () => {
      const newer = result.current.saveNoteContent('draft', 'new', false);
      expect(await retry()).toBe(false);
      await newer;
    });
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe('save completion for feature usage',()=>{
  it('offers recovery for an unreadable original and keeps the failed text until the new note is saved', async () => {
    vi.mocked(invoke).mockReset();
    const { result } = renderHook(() => useNoteFile({ path: 'C:/notes/a.md', isNew: true }));
    save.mockRejectedValue('保存対象が移動・削除されたか読み直せないため、古い名前での再作成を止めました');
    await act(async () => {
      expect(await result.current.saveNoteContent('未保存の入力', '---\n---', false)).toBe(false);
    });
    expect(result.current.recoveryBody).toBe('未保存の入力');
    vi.mocked(invoke).mockRejectedValueOnce('保存先が読み取り専用');
    await act(async () => {
      await expect(result.current.saveAsNewNote()).rejects.toBe('保存先が読み取り専用');
    });
    expect(result.current.recoveryBody).toBe('未保存の入力');
    vi.mocked(invoke).mockResolvedValueOnce('C:/notes/new.md');
    await act(async () => {
      expect(await result.current.saveAsNewNote()).toBe(true);
    });
    expect(invoke).toHaveBeenLastCalledWith('fusen_save_recovered_note', { body: '未保存の入力' });
    expect(result.current.recoveryBody).toBeNull();
  });
  it('returns false without writing when an existing note has not loaded',async()=>{
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/a.md',isNew:false}));
    let saved: boolean | undefined;
    await act(async()=>{saved=await result.current.saveNoteContent('body','---\n---',false);});
    expect(saved).toBe(false);expect(save).not.toHaveBeenCalled();
    expect(trackLocalUsage).not.toHaveBeenCalled();
  });
  it('returns true only after the actual write succeeds and propagates write failure',async()=>{
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/a.md',isNew:true}));
    save.mockResolvedValue('C:/notes/a.md');
    let saved: boolean | undefined;
    await act(async()=>{saved=await result.current.saveNoteContent('body','---\n---',false);});
    expect(saved).toBe(true);
    save.mockRejectedValue(new Error('write failed'));
    await expect(result.current.saveNoteContent('changed','---\n---',false)).rejects.toThrow('write failed');
    expect(trackLocalUsage).toHaveBeenCalledExactlyOnceWith('markdown_save');
  });
});

describe('iPhone return and delayed auto-save',()=>{
  const staleError = 'iPhoneから反映した後に付箋が更新されました。古い画面の保存を止めました。付箋を開き直してください。';

  it('stops retrying without a false warning when the returned body is already on disk',async()=>{
    vi.useFakeTimers();
    const onSaveError=vi.fn();
    save.mockRejectedValue(staleError);
    read.mockResolvedValue({body:'---\niphone_return_hash: receipt\n---\n\n返送本文'});
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/a.md',isNew:true,onSaveError}));
    act(()=>{result.current.setContent('返送本文');result.current.setRawFrontmatter('---\n---');result.current.setSavePending(true);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(810);});
    expect(read).toHaveBeenCalledWith('C:/notes/a.md');
    expect(result.current.rawFrontmatter).toContain('iphone_return_hash: receipt');
    expect(onSaveError).not.toHaveBeenCalled();
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('keeps different unsaved editor text and warns without retrying',async()=>{
    vi.useFakeTimers();
    const onSaveError=vi.fn();
    save.mockRejectedValue(staleError);
    read.mockResolvedValue({body:'---\niphone_return_hash: receipt\n---\n\n返送本文'});
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/a.md',isNew:true,onSaveError}));
    act(()=>{result.current.setContent('PCで追記');result.current.setRawFrontmatter('---\n---');result.current.setSavePending(true);});
    await act(async()=>{await vi.advanceTimersByTimeAsync(810);});
    expect(result.current.content).toBe('PCで追記');
    expect(onSaveError).toHaveBeenCalledTimes(1);
    await act(async()=>{await vi.advanceTimersByTimeAsync(5000);});
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('reload after a new PC note is renamed',()=>{
  it('serializes overlapping saves and uses the renamed path before parent rerender',async()=>{
    let finishFirst!: (path:string)=>void;
    save.mockImplementationOnce(()=>new Promise<string>(resolve=>{finishFirst=resolve;}))
      .mockResolvedValue('C:/notes/ぶっちゃん.md');
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/画像.md',isNew:true}));
    let first!:Promise<boolean>, second!:Promise<boolean>;
    await act(async()=>{
      first=result.current.saveNoteContent('![写真](assets/a.jpg)\nぶっちゃん','---\n---',true);
      second=result.current.saveNoteContent('![写真](assets/a.jpg)\nぶっちゃん\n追記','---\n---',true);
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async()=>{finishFirst('C:/notes/ぶっちゃん.md');await Promise.all([first,second]);});
    expect(save.mock.calls.map(call=>call[0])).toEqual(['C:/notes/画像.md','C:/notes/ぶっちゃん.md']);
    expect(vi.mocked(trackLocalUsage).mock.calls).toEqual([['markdown_save'], ['filename_follow'], ['markdown_save']]);
    expect(result.current.content).toContain('追記');
  });

  it('allows a retry after a queued save fails',async()=>{
    save.mockRejectedValueOnce(new Error('disk failed')).mockResolvedValue('C:/notes/a.md');
    const {result}=renderHook(()=>useNoteFile({path:'C:/notes/a.md',isNew:true}));
    await act(async()=>{
      await expect(result.current.saveNoteContent('first','---\n---',true)).rejects.toThrow('disk failed');
      expect(await result.current.saveNoteContent('retry','---\n---',true)).toBe(true);
    });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('reads the returned file even when the rename skip is still pending',async()=>{
    save.mockResolvedValue('C:/notes/test.md');
    read.mockResolvedValue({body:'---\niphone_return_hash: receipt\n---\n\ntest\n- [x] 5',meta:{opacity:1}});
    const onPathChange=vi.fn();
    const {result,rerender}=renderHook(({path})=>useNoteFile({path,isNew:true,onPathChange}),{
      initialProps:{path:'C:/notes/untitled.md'},
    });
    await act(async()=>{await result.current.saveNoteContent('test\n- [ ] 5','---\n---',true);});
    expect(onPathChange).toHaveBeenCalledWith('C:/notes/test.md');
    rerender({path:'C:/notes/test.md'});
    let body='';
    await act(async()=>{body=await result.current.loadNote(true);});
    expect(read).toHaveBeenCalledWith('C:/notes/test.md');
    expect(body).toBe('test\n- [x] 5');
    expect(result.current.content).toBe('test\n- [x] 5');
  });

  it('still skips the immediate reload caused only by renaming',async()=>{
    save.mockResolvedValue('C:/notes/test.md');
    const {result,rerender}=renderHook(({path})=>useNoteFile({path,isNew:true}),{
      initialProps:{path:'C:/notes/untitled.md'},
    });
    await act(async()=>{await result.current.saveNoteContent('test','---\n---',true);});
    rerender({path:'C:/notes/test.md'});
    let body='';
    await act(async()=>{body=await result.current.loadNote();});
    expect(body).toBe('test');
    expect(read).not.toHaveBeenCalled();
  });
});
